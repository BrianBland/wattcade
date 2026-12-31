import { measureMedia, measureMediaSync, type MediaTimings } from '../media/online/timing';
/** The only shell file that imports runtime singletons from core / input / progression / devices (src/shell/AGENTS.md). */
import type { SongAnalysis, SongMeta } from '../media';
import { MixOpening } from '../media/online/opening';
import { unitsFor, measurementText } from '../units';
import { keepAwake, wakeOnPress } from '../audio/sfx';
import type { Button, GameModule, InputState, MediaTimeline, Profile, Seconds, SessionRecord, TrainerCommand, ResistanceEffect } from '../contracts';
import { ANALYSIS_SR, analyzeInWorker, analyzeWindowInWorker, decodeMono, estimatedAnalysis, IdbStorage, loadAudioRange, MediaLibrary, mediaServerConfig, MixEngine, paletteFromImageBlob, renderSynthWav, RollingQueue } from '../media';
import { createGameSession, DataHub, SCRIPTS, type GameSession } from '../core';
import { InputHub } from '../input';
import { ProfileStore, SessionStore, awardSession, updatePowerProfile, defaultProfile, levelForXp, xpForLevel, ACHIEVEMENTS, ACHIEVEMENT_GAME, achievementProgress, MIN_AWARD_ACTIVE_S } from '../progression';
import { activeSeconds } from '../progression/rideStats';
import { songsWait, whenRideEnds } from './media/rideFirst';
import { lobbyBiomeOf, startBiomeFor, type LobbyExit } from './lobbyHandoff';
import { getGame, lobbyGame } from '../games/registry';
import { choosePick, equip, newUnlocks, pendingPicks, unlockHint } from '../cosmetics/unlocks';
import type { Item, Slot } from '../cosmetics/types';
import { readSavedSetup, rememberDevices, resolveSavedSetup, readPaddleRange, savePaddleRange, validRange, type PaddleRange } from './savedSetup';
import { withTimeout } from '../devices/ftms/steps';
import { awaitSavedDevice, canHear, discoverSavedDevice, notSeen } from './savedDiscovery';
import { bluetoothLog, bluetoothLogText, bluetoothError, ConnectionCancelled, type ConnectionOptions } from '../devices/bluetooth/lifecycle';
import { getDriveIn } from './drivein/store';
import { ridesByGame, type GameRides } from './arcade';
import { analyzeLong } from '../media/analysis/long';
import { BIOMES } from '../games/warmup/sim/terrain';
import { FtmsTrainer } from '../devices/ftms';
import { HeartRateMonitor } from '../devices/hr';
import { RideControllerGroup } from '../devices/zwiftRide';
import type { AchievementView, AwardView, DeviceKind, DeviceStatusMap, LevelView, SessionLike, MediaRun } from './types';
import type { DebugActions, DebugSnapshot } from '../debug/types';
import { controllerPresent } from './hud/layout';
import { lateRide, patiently, RideWaits, waiting, type Credit, type FinishedRide } from './saveAgain';
import { dropRide, dropWarmup, keepRide, keepWarmup } from './keptRides';
export { takePendingRide } from './keptRides';

export const input = new InputHub({ debounceMs: 90 });
export const dataHub = new DataHub();
const profileStore = new ProfileStore();
const sessionStore = new SessionStore();

// ---------- profiles ----------
export const listProfiles = (): Promise<Profile[]> => profileStore.list();
export const saveProfile = (p: Profile): Promise<Profile> => profileStore.update(p);
const awardProfile = (p: Profile): Promise<Profile> => profileStore.award(p);
export const saveGameData = (profileId: string, gameId: string, data: unknown): Promise<void> => profileStore.updateGameData(profileId, gameId, data);
export const saveSettings = (profileId: string, patch: Partial<Profile['settings']>): Promise<void> => profileStore.updateSettings(profileId, patch);
export const deleteProfile = (id: string): Promise<void> => profileStore.delete(id);
export async function createProfile(name: string): Promise<Profile> {
  return profileStore.create(name);
}
export const exportBackup = (): Promise<string> => profileStore.exportJson();
export const importBackup = async (json: string): Promise<void> => { await profileStore.importJson(json); };
/** This rider's ride count / time / kJ per arcade game, from saved sessions (for the picker, which has no warm-up card). */
export async function gameRides(profileId: string): Promise<Record<string, GameRides>> {
  try { return ridesByGame(await sessionStore.summaries(profileId, lobbyGame.id)); } catch { return {}; }
}
export async function lastProfileId(): Promise<string | null> { return (await profileStore.getLastProfileId()) ?? null; }
export async function rememberProfile(id: string): Promise<void> { await profileStore.setLastProfileId(id); }

// ---------- progression views ----------
export function levelView(xp: number): LevelView {
  const level = levelForXp(xp);
  const lo = xpForLevel(level), hi = xpForLevel(level + 1);
  return { level, xp, nextXp: hi, progress: hi > lo ? Math.min(1, Math.max(0, (xp - lo) / (hi - lo))) : 0 };
}
export function achievementViews(p: Profile): AchievementView[] {
  return ACHIEVEMENTS.map((a) => {
    const unlocked = p.achievements.includes(a.id), gameId = ACHIEVEMENT_GAME[a.id];
    const progress = unlocked ? null : achievementProgress(a, p);
    return {
      id: a.id, name: a.name, desc: measurementText(a.desc, unitsFor(p)), unlocked, secret: !!a.secret,
      gameId, group: gameId ? getGame(gameId)?.title ?? gameId : 'Everywhere',
      progress: progress ? { ...progress, label: measurementText(progress.label, unitsFor(p)) } : null,
    };
  });
}

// ---------- cosmetics (Locker, reward picks) ----------
/** How to unlock a locked item ("Reach level 12", "Earn “Leg Day”"). */
export const itemHint = (it: Item): string => unlockHint(it, (id) => ACHIEVEMENTS.find((a) => a.id === id));
/** Equip an item and save the profile. Returns the updated profile (unchanged if the item is locked). */
export async function equipItem(p: Profile, slot: Slot, id: string): Promise<Profile> {
  const next = equip(p, slot, id);
  if (next !== p) await saveProfile(next);
  return next;
}
/** Take the reward picked at `level` (it is equipped too) and save. */
export async function pickReward(p: Profile, level: number, id: string): Promise<Profile> {
  const next = choosePick(p, level, id);
  if (next !== p) await saveProfile(next);
  return next;
}
export { pendingPicks };

// ---------- devices ----------
let fakeMode = false;
let fakeScript = 'z2';
const status: DeviceStatusMap = { trainer: { connected: false }, controller: { connected: false }, hr: { connected: false } };
const devices: Partial<Record<DeviceKind, any>> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
export const getFake = () => fakeMode;
export function setFake(on: boolean) { fakeMode = on; notify(); }
/** Why `game` can't start with the connected devices, or null. Only a real trainer can lack ERG (the fake bike supports it). */
export function missingRequirement(game: GameModule): string | null {
  if (!game.requires?.erg || fakeMode || !devices.trainer) return null;
  return dataHub.capabilities()?.erg === false ? `${game.title} needs a trainer with ERG mode` : null;
}
export const getDeviceStatus = (): DeviceStatusMap => status;
export function hasConnectedController(): boolean {
  try { return controllerPresent(status.controller.connected, typeof navigator !== 'undefined' ? navigator.getGamepads?.() ?? [] : []); }
  catch { return status.controller.connected; }
}
export function subscribeDevices(cb: () => void): () => void { listeners.add(cb); return () => listeners.delete(cb); }
export let controllerInfo: { firmware?: string; battery?: number; warning?: string } = {};

const connectionScopes: Partial<Record<DeviceKind, AbortController>> = {};
const restorationCanceled = new Set<DeviceKind>();
const deviceOffs: Partial<Record<DeviceKind, Array<() => void>>> = {};
export function downloadBluetoothLog(): void {
  for (const line of rideGroup()?.diagnostics() ?? []) bluetoothLog(line);
  const url = URL.createObjectURL(new Blob([bluetoothLogText()], { type: 'text/plain' }));
  const a = document.createElement('a'); a.href = url; a.download = 'wattcade-bluetooth.txt'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function retireDevice(kind: DeviceKind): Promise<void> {
  const d = devices[kind]; delete devices[kind];
  deviceOffs[kind]?.forEach(off => off()); delete deviceOffs[kind];
  if (kind === 'trainer') dataHub.detachTrainer();
  else if (kind === 'hr') dataHub.detachHr();
  else { controllerInfo = {}; dataHub.detachController(); input.setControllerState({ buttons: new Set(), paddleL: 0, paddleR: 0 }); }
  await d?.disconnect();
}

const authorizedHrDevices = new Map<string, BluetoothDevice>();
let hrConnectionAttempt = 0;
export function savedHrWatches(): Array<{ id: string; name: string; selected: boolean }> {
  return (readSavedSetup().hr ?? []).flatMap((id) => {
    const device = authorizedHrDevices.get(id);
    return device ? [{ id, name: device.name ?? 'HR watch', selected: devices.hr?.id === id && status.hr.connected }] : [];
  });
}
/** Switch to a saved authorized watch without opening the browser picker. */
export async function selectSavedHrWatch(id: string): Promise<void> {
  if (setupBusy() || (devices.hr?.id === id && status.hr.connected)) return;
  const device = authorizedHrDevices.get(id);
  if (!device) { status.hr = { connected: false, error: 'Saved watch permission is unavailable. Use Add watch to select it again.' }; notify(); return; }
  await openDevice('hr', [device]);
}

// Picker requests have to start on the tap itself. Do not enqueue a stale
// gesture or let a second picker interrupt a scan or another device's setup.
const setupBusy = () => Object.values(status).some(s => s.busy);

export async function connectDevice(kind: DeviceKind): Promise<void> {
  if (setupBusy()) return;
  return openDevice(kind);
}

async function openDevice(kind: DeviceKind, granted?: BluetoothDevice[], automatic = false, look?: { ms?: number; missed: BluetoothDevice[] }): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.bluetooth) {
    status[kind] = { connected: false, error: 'Web Bluetooth unavailable — use Bluefy on iPad or Chrome on desktop (HTTPS or localhost).' }; notify(); return;
  }
  if (kind === 'controller') return openControllers(granted);
  const previousStatus = status[kind];
  const previousScope = connectionScopes[kind];
  const scope = new AbortController(); connectionScopes[kind] = scope;
  const owns = () => connectionScopes[kind] === scope && !scope.signal.aborted;
  const check = () => { if (!owns()) throw new ConnectionCancelled(); };
  let picking = !granted;
  const replace = async () => { check(); picking = false; if (!automatic) restorationCanceled.add(kind); previousScope?.abort(); await retireDevice(kind); check(); };
  const options: ConnectionOptions = { signal: scope.signal, beforeConnect: replace };
  const onLog = (s: string) => bluetoothLog(`${kind}: ${s}`);
  const hrAction = automatic ? 'Automatic watch connection' : granted ? 'Saved watch retry' : 'Watch selection';
  const hrAttempt = kind === 'hr' ? ++hrConnectionAttempt : 0;
  status[kind] = { connected: false, busy: true, detail: kind === 'hr' ? `${hrAction} #${hrAttempt}: starting` : granted?.[0]?.name ? `Connecting to ${granted[0].name}` : undefined }; notify();
  try {
    bluetoothLog(`${kind}: ${automatic ? 'saved startup' : granted ? 'saved selection' : 'picker selection'} started`);
    if (granted) await replace();
    if (kind === 'trainer') {
      const progress = (detail: string) => { if (!owns()) return; status.trainer = { connected: false, busy: !detail.startsWith('Reconnect failed'), detail }; notify(); };
      if (granted) await discoverSavedDevice(granted[0], progress, scope.signal);
      const d = granted ? await FtmsTrainer.connectDevice(granted[0], progress, onLog, options) : await FtmsTrainer.connect(progress, onLog, options);
      check(); devices.trainer = d; status.trainer.detail = d.connectionDetail;
      deviceOffs.trainer = [dataHub.attachTrainer(d), d.onStatus((st) => { if (devices.trainer !== d) return; status.trainer = { ...status.trainer, connected: st.connected, busy: !st.connected && !!st.detail && st.detail !== 'closed' && !st.detail.startsWith('Reconnect failed'), detail: st.detail }; notify(); })];
      rememberDevices(kind, [d.id]);
    }
    else if (kind === 'hr') {
      let connectingName = 'HR watch';
      const progress = (step: string) => { if (!owns()) return; status.hr = { connected: false, busy: !step.startsWith('Reconnect failed'), detail: `${hrAction} #${hrAttempt} · ${connectingName}: ${step}` }; notify(); };
      let d: HeartRateMonitor | undefined;
      if (granted) {
        const errors: string[] = [];
        for (const device of granted) {
          connectingName = device.name ?? 'HR watch';
          try {
            await discoverSavedDevice(device, progress, scope.signal, look?.ms);
            d = await HeartRateMonitor.connectDevice(device, progress, onLog, options); break;
          }
          catch (e) { check(); if (notSeen(e)) look?.missed.push(device); errors.push(`${device.name ?? 'HR watch'}: ${e instanceof Error ? e.message : String(e)}`); }
        }
        if (!d) throw new Error('Saved watch connection failed. Enable HR broadcast, or tap Select watch again to open the picker. ' + errors.join(' · '));
      } else d = await HeartRateMonitor.connect(progress, onLog, options);
      check(); devices.hr = d;
      deviceOffs.hr = [dataHub.attachHr(d), d.onStatus((st) => { if (devices.hr !== d) return; status.hr = { ...status.hr, connected: st.connected, busy: false, detail: st.connected ? d.name : status.hr.detail }; notify(); })];
      authorizedHrDevices.set(d.id, d.bluetoothDevice);
      status.hr.detail = d.name;
      rememberDevices(kind, [d.id]);
    }
    check(); bluetoothLog(`${kind}: ready`);
    status[kind] = { connected: true, detail: status[kind].detail, error: status[kind].error };
  } catch (e) {
    bluetoothLog(`${kind}: ${bluetoothError(e)}`);
    if (!owns()) return;
    if (devices[kind] && previousScope && !previousScope.signal.aborted) { connectionScopes[kind] = previousScope; scope.abort(); }
    if (picking && (e as Error)?.name === 'NotFoundError') {
      status[kind] = previousStatus;
    } else status[kind] = { connected: devices[kind] ? previousStatus.connected : false, detail: kind === 'hr' ? `${hrAction} #${hrAttempt} failed` : undefined, error: e instanceof Error ? e.message : String(e) };
  }
  notify();
}
/** At start-up a watch that is on is heard within this. One that isn't gets a full look once the other devices are set up. */
const FIRST_LOOK_MS = 3000;
// Restore once per page load, independently of player selection or menu revisits.
let restoringSetup: Promise<void> | undefined;
export function restoreSavedSetup(): Promise<void> {
  return restoringSetup ??= restoreSetup();
}
async function restoreSetup(): Promise<void> {
  const saved = readSavedSetup();
  const kinds = (['hr', 'trainer', 'controller'] as DeviceKind[]).filter((kind) => saved[kind]?.length).filter((kind) => !status[kind].busy && !devices[kind]);
  if (!kinds.length) return;
  for (const kind of kinds) status[kind] = { connected: false, busy: true, queued: true, detail: 'Finding saved devices' };
  notify();
  try {
    const bluetooth = typeof navigator === 'undefined' ? undefined : navigator.bluetooth;
    if (!bluetooth?.getDevices) throw new Error('Automatic connection is unavailable because this browser does not expose getDevices(). Select devices manually. Desktop Chrome may need its Web Bluetooth permissions flag enabled.');
    const granted = resolveSavedSetup(saved, await withTimeout(bluetooth.getDevices(), 8000, 'finding saved devices'));
    for (const device of granted.controller ?? []) authorizedSides.set(device.id, device);
    for (const kind of kinds) if (status[kind].queued) status[kind].detail = 'Queued for setup';
    for (const device of granted.hr ?? []) authorizedHrDevices.set(device.id, device);
    let missed: BluetoothDevice[] = [];
    // Serialize GATT setup to avoid overloading the iPad's Bluetooth bridge.
    for (const kind of kinds) {
      if (restorationCanceled.has(kind)) continue;
      if (!granted[kind]?.length) {
        status[kind] = { connected: false, error: 'Choose your device to reconnect; saved permission is unavailable.' };
      } else {
        const first = kind === 'hr' && kinds.length > 1;
        await openDevice(kind, granted[kind], true, { ms: first ? FIRST_LOOK_MS : undefined, missed });
        if (first && missed.length && !status.hr.connected && !restorationCanceled.has('hr')) status.hr = { connected: false, busy: true, queued: true, detail: 'Not seen yet · looking again after the others' };
        if (kind === 'controller' && status[kind].connected && granted[kind]!.length < saved[kind]!.length) {
          status[kind].error = 'Select the other controller again to restore Bluetooth permission.';
        }
      }
      notify();
    }
    if (status.hr.queued) { const again = missed; missed = []; await openDevice('hr', again, true, { missed }); }
    lastPress = Date.now();
    if (typeof document !== 'undefined') for (const e of ['pointerdown', 'keydown', 'visibilitychange']) document.addEventListener(e, () => { lastPress = Date.now(); }, { capture: true, passive: true });
    // A watch that was heard but gave no pulse is left alone.
    for (const kind of kinds) for (const device of granted[kind] ?? []) if (kind !== 'hr' || !canHear(device) || missed.includes(device)) void keepLooking(kind, device);
  } catch (e) {
    for (const kind of kinds) if (!restorationCanceled.has(kind)) status[kind] = { connected: false, error: e instanceof Error ? e.message : String(e) };
    notify();
  }
}
/** The rider's last tap, key or menu press. */
let lastPress = 0;
/**
 * When to look for a device that was off at start-up: for ten minutes after the last press, so a page left open somewhere does
 * not take the trainer, and not in a game, where a strap must not disturb a trainer in use and a trainer must not end a demo
 * ride that is long enough to be saved.
 */
const mayLook = (): boolean => !fakeMode && Date.now() - lastPress < 600_000
  && (!active || (active.fakeBike ? active.recorder.samples.length < MIN_AWARD_ACTIVE_S : !status.trainer.connected));
/** A saved device that was off (or failed) at start-up connects by itself once it is on, until the rider chooses one or disconnects. */
async function keepLooking(kind: DeviceKind, device: BluetoothDevice): Promise<void> {
  const group = () => kind === 'controller' ? rideGroup() : undefined;
  const wanted = () => !restorationCanceled.has(kind)
    && (kind === 'controller' ? (group()?.count ?? 0) < 2 && !group()?.ids.includes(device.id) && authorizedSides.has(device.id) : !devices[kind]);
  // Without adverts a look is a try to connect. A saved strap is often just not worn today: no such tries beside a trainer in use.
  const may = () => mayLook() && (kind !== 'hr' || canHear(device) || !status.trainer.connected);
  // Setting a device up holds the rider's buttons, so one that keeps failing is not tried forever.
  for (let tries = kind === 'hr' ? 1 : 3; tries > 0 && wanted();) {
    const scope = new AbortController();
    const off = subscribeDevices(() => { if (!wanted()) scope.abort(); });
    try { await awaitSavedDevice(device, may, scope.signal); } catch { return; } finally { off(); }
    while (setupBusy() && wanted()) await new Promise(r => setTimeout(r, 1000));
    if (wanted() && may()) { tries--; await openDevice(kind, [device], true); }
    else if (devices[kind]?.id !== device.id && !group()?.ids.includes(device.id)) device.gatt?.disconnect();
  }
}

// One group lives across partial successes. Only the peripheral currently being
// added owns the cancel signal. Previously connected members keep their own lifecycle.
const authorizedSides = new Map<string, BluetoothDevice>();
const rideLabels = readSavedSetup().rideLabels ?? {};
const sideFor = (id: string) => rideLabels.left === id ? 'left' : rideLabels.right === id ? 'right' : undefined;
const rideGroup = (): RideControllerGroup | undefined => devices.controller;
let ridePair = '';
let rideRange: PaddleRange | undefined;
export function paddleRange() { return rideRange ?? { left: 100, right: 100 }; }
export function setPaddleRange(range: PaddleRange) {
  if (!validRange(range) || rideGroup()?.count !== 2) return;
  rideRange = range;
  input.setRideRange(range.left, range.right);
  savePaddleRange(ridePair, range);
}
/** Capture even short peaks between the Connect screen's live readouts. */
export function measurePaddles(sample: (left: number, right: number) => void) {
  return rideGroup()?.onState(s => sample(Math.abs(s.paddleL), Math.abs(s.paddleR)));
}

function missingControllers() {
  const live = new Set(rideGroup()?.sides.filter(s => s.connected).map(s => s.device.id));
  return [...authorizedSides.values()].filter(d => !live.has(d.id));
}
export function controllerSetup() {
  const connected = (rideGroup()?.sides ?? []).filter(s => s.connected);
  return {
    sides: connected.map(s => ({ side: s.side ?? sideFor(s.device.id), battery: s.battery })),
    canRetry: connected.length < 2 && missingControllers().length > 0,
  };
}

let controllerSides = 0;
function updateControllers(group: RideControllerGroup) {
  if (group.count > controllerSides) input.controllerConnected(); // the press that woke a side isn't a menu press
  controllerSides = group.count;
  if (devices.controller !== group) return;
  const pair = JSON.stringify([...group.ids].sort());
  if (pair !== ridePair) {
    ridePair = pair;
    rideRange = readPaddleRange(pair);
    input.setRideRange(rideRange?.left, rideRange?.right);
  }
  const { firmware, battery, warning } = group.status;
  controllerInfo = { firmware, battery, warning };
  const sides = group.sides;
  let learned = false;
  for (const { device, side } of sides) {
    authorizedSides.set(device.id, device);
    if (!side || sideFor(device.id) === side) continue;
    // Two matching reports don't tell us which ID owns that side. Keep the
    // saved pairing intact until the controllers give distinct answers.
    if (sides.some(other => other.device.id !== device.id && other.side === side)) continue;
    const previous = sideFor(device.id);
    if (previous) delete rideLabels[previous];
    rideLabels[side] = device.id;
    bluetoothLog(`controller [${device.id}]: identified ${side}`);
    learned = true;
  }
  if (learned) rememberDevices('controller', readSavedSetup().controller ?? group.ids, rideLabels);
  const offline = sides.filter(s => !s.connected && s.detail);
  const recovering = offline.find(s => !s.detail!.startsWith('Reconnect failed'));
  const pending = recovering ?? offline[0];
  const label = pending && sideFor(pending.device.id);
  const detail = pending && (label ? `${label} controller · ${pending.detail}` : pending.detail);
  status.controller = {
    ...status.controller, connected: group.count > 0,
    ...(!connectionScopes.controller && { busy: !!recovering, detail }),
  };
  notify();
}

async function openControllers(granted?: BluetoothDevice[]) {
  const group = rideGroup() ?? new RideControllerGroup();
  const errors: string[] = [];
  for (const [index, device] of (granted ?? [undefined]).entries()) {
    if (group.count >= 2) break;
    const scope = new AbortController();
    connectionScopes.controller = scope;
    const side = device && sideFor(device.id);
    bluetoothLog(`controller: ${device ? 'saved ' + device.id : 'picker'} setup started`);
    const label = side ? `${side === 'left' ? 'Left' : 'Right'} controller`
      : granted && granted.length > 1 ? `Controller ${index + 1} of ${granted.length}` : 'Controller';
    const progress = (step: string) => {
      if (scope.signal.aborted) return;
      status.controller = { connected: group.count > 0, busy: true, detail: `${label} · ${step}` };
      notify();
    };
    let picking = !device;
    progress(device ? 'Connecting' : 'Choose a controller');
    try {
      if (device) {
        await discoverSavedDevice(device, progress, scope.signal);
        await group.addDevice(device, { signal: scope.signal }, progress);
      } else {
        await group.addFromPicker({ signal: scope.signal, beforeConnect: async () => { picking = false; } }, progress);
      }
      if (scope.signal.aborted) return;
      if (!devices.controller) {
        devices.controller = group;
        deviceOffs.controller = [dataHub.attachController(group, input),
          group.onStatus(() => updateControllers(group)), group.onLog(line => bluetoothLog('controller: ' + line))];
      }
      if (!granted) {
        // Keep the other saved ID when reselecting a previously authorized side.
        const ids = [...new Set([...group.ids, ...(readSavedSetup().controller ?? [])])].slice(0, 2);
        rememberDevices('controller', ids, rideLabels);
        for (const id of authorizedSides.keys()) if (!ids.includes(id)) authorizedSides.delete(id);
      }
      bluetoothLog(`${label}: ready`);
    } catch (e) {
      if (scope.signal.aborted) return;
      bluetoothLog(`${label}: ${bluetoothError(e)}`);
      if (!picking || (e as Error)?.name !== 'NotFoundError') {
        errors.push(device ? `${label} did not connect. Wake it and try again.` : e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (connectionScopes.controller === scope) delete connectionScopes.controller;
    }
    status.controller = { connected: group.count > 0, error: errors.join(' · ') || undefined };
    if (devices.controller) updateControllers(group);
    else notify();
  }
}

/** Retry only missing, still-authorized peripherals without opening a picker. */
export async function retryControllers() {
  if (setupBusy()) return;
  const missing = missingControllers();
  if (missing.length) await openControllers(missing);
}

export async function disconnectDevice(kind: DeviceKind): Promise<void> {
  restorationCanceled.add(kind);
  const group = rideGroup();
  if (kind === 'controller' && status.controller.busy && group?.count) {
    const attempt = connectionScopes.controller;
    if (attempt) {
      delete connectionScopes.controller;
      attempt.abort();
    } else {
      for (const member of group.sides) if (!member.connected) await group.removeOffline(member.device.id);
    }
    updateControllers(group);
    return;
  }
  connectionScopes[kind]?.abort(); delete connectionScopes[kind];
  await retireDevice(kind); status[kind] = { connected: false }; notify();
}
const anyReal = () => Object.keys(devices).length > 0;
/** A ride started now would be on the demo bike. A device that dropped still counts: it is being looked for. */
export const onDemoBike = (): boolean => fakeMode || !anyReal();

// ---------- sessions ----------
let active: GameSession | null = null;
let activeGameId = '';
export const activeSession = (): SessionLike | null => active;
/** The game session if one is running, else the warm-up lobby (for debug + fake keys). */
const current = (): GameSession | null => active ?? lobby;

export function startSession(game: GameModule, profile: Profile, onSave: (d: unknown) => void, media?: { timeline: MediaTimeline; announce?(id: string, t: number): void }): SessionLike {
  if (!media) opening.clear(); // the rider has moved on from the mix
  input.applySettings(profile.settings); debugState.timeScale = 1;
  const useFake = fakeMode || !anyReal();
  activeGameId = game.id;
  active = createGameSession({
    game, profile, input, dataHub: useFake ? undefined : dataHub,
    fake: useFake ? { script: fakeScript } : false, onSave, media,
    // `day` (whole days since 1970) lets a game pick a daily or weekly challenge; sims stay deterministic given their opts
    simOpts: { day: Math.floor(Date.now() / 86400000), ...(lobbyExit ? { lobby: { biome: lobbyExit.biome, v: lobbyExit.v } } : {}) },
  });
  keepGame();
  return active;
}
/** Only real, real-time riding is kept for the next launch and feeds the power profile. */
const isReal = (s: GameSession): boolean => !s.fakeBike && debugState.timeScale === 1;
let stopKeeping = (): void => {};
/** Checkpoint the running game's ride as the warm-up's is, every 20 s and when the page hides, so it is credited at the next launch if the page ends first. */
function keepGame(): void {
  stopKeeping();
  const keep = () => {
    if (!active || !isReal(active) || active.sim.inMenu?.()) return;
    const r = active.record(); if (creditable(r)) keepRide(r);
  };
  const onVis = () => { if (document.visibilityState === 'hidden') keep(); };
  const timer = setInterval(keep, 20_000);
  globalThis.document?.addEventListener('visibilitychange', onVis); globalThis.window?.addEventListener('pagehide', keep);
  stopKeeping = () => { clearInterval(timer); globalThis.document?.removeEventListener('visibilitychange', onVis); globalThis.window?.removeEventListener('pagehide', keep); };
}

/** The game rides the demo bike only because nothing was connected when it started, and a trainer that can play it now sends data. */
export const trainerTakesOver = (game: GameModule): boolean =>
  !!active?.fakeBike && !fakeMode && status.trainer.connected && devices.trainer?.stats().packets > 0 && !missingRequirement(game);

// ---------- media (music library + player; SPEC §5.6) ----------
let library: MediaLibrary | null = null;
let engine: MixEngine | null = null;
/** The rider's music library (IndexedDB) plus the built-in demo songs. Created on first use. */
export function mediaLibrary(): MediaLibrary {
  if (!library) {
    library = new MediaLibrary({
      storage: new IdbStorage(),
      analyze: async (blob, progress) => {
        progress(0, 'decoding');
        const file = await blob.arrayBuffer(), long = await analyzeLong(file, progress); if (long) return long;
        const { pcm } = await decodeMono(file, ANALYSIS_SR);
        return analyzeInWorker(pcm, ANALYSIS_SR, progress);
      },
      renderSynth: async (score) => new Blob([await renderSynthWav(score) as BlobPart], { type: 'audio/wav' }),
      artPalette: paletteFromImageBlob,
      hold: songsWait,
    });
    whenRideEnds(() => library?.goOn());
    void library.resume();
  }
  return library;
}
/** One shared music player (one AudioContext for the app). */
export function mediaEngine(): MixEngine {
  if (!engine) {
    engine = new MixEngine({ resolveUrl: (id) => mediaLibrary().audioUrl(id), latencyS: () => Number(localStorage.getItem('wattcade.media.latencyMs') ?? 0) / 1000 });
    keepAwake(engine.ctx, () => !!active?.media, true); // a music ride stands still while its sound is interrupted
  }
  return engine;
}
/** Mono PCM at ANALYSIS_SR from a decoded buffer (linear resample). */
function downmix(buffer: AudioBuffer): Float32Array {
  const pcm = new Float32Array(Math.floor(buffer.duration * ANALYSIS_SR));
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  for (let i = 0; i < pcm.length; i++) {
    const x = i * buffer.sampleRate / ANALYSIS_SR, k = Math.floor(x), f = x - k;
    for (const ch of channels) pcm[i] += ((ch[k] ?? 0) * (1 - f) + (ch[k + 1] ?? ch[k] ?? 0) * f) / channels.length;
  }
  return pcm;
}
const opening = new MixOpening();
/** The picker's queue: the downloads of its opening are kept for a restart, in place of the last mix's. */
export function keepOpening(songs: readonly SongMeta[]): void { if (songs.length) opening.mix(songs, mediaServerConfig().bufferS); }
/** One decoded piece of a streamed song. */
const streamPiece = (song: SongMeta, startS: number, durationS: number, config: ReturnType<typeof mediaServerConfig>, signal: AbortSignal, timings?: MediaTimings): Promise<AudioBuffer> =>
  opening.piece(song, startS, durationS, (data) => measureMedia(timings, 'decode', () => mediaEngine().ctx.decodeAudioData(data)),
    async (decode) => decode(await measureMedia(timings, 'fetch', () => loadAudioRange(song, startS, durationS, config, signal))));
/**
 * Picker preview: fetch one range of a streamed song and analyze it the way the ride does (window analysis + beat
 * features, tempo hint), so the ride can reuse it. Retain decoded audio within the picker budget for playback at Start.
 */
export async function prepareStreamWindow(song: SongMeta, startS: number, durationS: number, signal: AbortSignal, timings?: MediaTimings) {
  const buffer = await streamPiece(song, startS, durationS, mediaServerConfig(), signal, timings);
  if (signal.aborted) throw new Error('Preview was cancelled.');
  return async (hint?: { bpm: number }) => {
    if (signal.aborted) throw new Error('Preview was cancelled.');
    const pcm = measureMediaSync(timings, 'downmix', () => downmix(buffer));
    return { ...await measureMedia(timings, 'analysis', () => analyzeWindowInWorker(pcm, ANALYSIS_SR, hint?.bpm)), buffer };
  };
}
/** Streaming runs keep only the configured horizon decoded. `seeds`: picker-preview windows per song id, reused as already-committed analysis and decoded playback audio. */
export async function rollingMediaRun(ids: string[], mode: import('../media').QueueMode, seeds?: Map<string, import('../media').SeedWindow[]>, timings?: MediaTimings): Promise<MediaRun> {
  const lib = mediaLibrary(), config = mediaServerConfig(), ctx = mediaEngine().ctx;
  if (!config.enabled) throw new Error('Enable the media server on Connect first.');
  const metas = await Promise.all(ids.map((id) => lib.get(id)));
  if (metas.some((m) => !m)) throw new Error('A queued song is missing.');
  const items = await Promise.all(metas.map(async (meta) => {
    const m = meta!;
    if (m.sourceUrl) return { id: m.id, title: m.title, artist: m.artist, palette: m.palette, credit: m.credit, analysis: estimatedAnalysis(m.durationS) };
    const item = await lib.mixItem(m.id); if (!item) throw new Error(`Still preparing ${m.title}.`); return structuredClone(item);
  }));
  const seedAnalysis = new Map<string, { analysis: SongAnalysis; beats: import('../media/analysis/structure').BeatFeature[] }>();
  seeds?.forEach((windows, id) => windows.forEach((w) => seedAnalysis.set(`${id}:${w.bufferStartS}`, { analysis: w.analysis, beats: w.beats })));
  const local = new Map<number, Promise<AudioBuffer>>();
  const rolling = new RollingQueue(items, mode, config.bufferS, async (index, startS, durationS, signal) => {
    const meta = metas[index]!;
    if (meta.sourceUrl) {
      const buffer = await streamPiece(meta, startS, durationS, config, signal, timings);
      return async (hint?: { bpm: number }, known?: boolean) => {
        if (signal.aborted) throw new Error('Media queue was closed.');
        if (known) return { buffer }; // after a restart: the ride keeps what it learned the first time
        const key = `${meta.id}:${startS}`, seeded = seedAnalysis.get(key);
        seedAnalysis.delete(key);
        if (seeded) return { buffer, ...seeded };
        const pcm = measureMediaSync(timings, 'downmix', () => downmix(buffer));
        return { buffer, ...await measureMedia(timings, 'analysis', () => analyzeWindowInWorker(pcm, ANALYSIS_SR, hint?.bpm)) };
      };
    }
    let fullTask = local.get(index);
    if (!fullTask) {
      fullTask = (async () => {
        const data = await measureMedia(timings, 'fetch', async () => (await fetch(await lib.audioUrl(meta.id), { signal })).arrayBuffer());
        return measureMedia(timings, 'decode', () => ctx.decodeAudioData(data));
      })();
      local.set(index, fullTask);
      fullTask.catch(() => { if (local.get(index) === fullTask) local.delete(index); });
      for (const k of local.keys()) if (k < index - 1) local.delete(k);
    }
    const full = await fullTask;
    const from = Math.round(startS * full.sampleRate), length = Math.min(Math.round(durationS * full.sampleRate), full.length - from);
    const buffer = ctx.createBuffer(full.numberOfChannels, length, full.sampleRate);
    for (let c = 0; c < full.numberOfChannels; c++) buffer.copyToChannel(full.getChannelData(c).subarray(from, from + length), c);
    return async (hint?: { bpm: number }) => {
      if (signal.aborted) throw new Error('Media queue was closed.');
      const pcm = measureMediaSync(timings, 'downmix', () => downmix(buffer));
      return { buffer, ...await measureMedia(timings, 'analysis', () => analyzeWindowInWorker(pcm, ANALYSIS_SR, hint?.bpm)) };
    };
  }, 2, timings);
  if (seeds) metas.forEach((m, i) => { const w = m?.sourceUrl ? seeds.get(m.id) : undefined; if (w) measureMediaSync(timings, 'commit', () => rolling.seed(i, w)); });
  seeds?.clear(); // the loader above can still see it: left full, it holds up to 128 MB of the picker's decoded audio all ride
  return { ids, mode, items, plan: rolling.plan, timeline: rolling.timeline, rolling, timings };
}
/** Start pressed on an online mix: its opening downloads while the game loads. GameHost takes over the same downloads. */
export function readyMusic(m: MediaRun): void { const e = mediaEngine(); e.load(m.plan, m.rolling); e.preload(); }
/** The rider left: stop the downloads and let the audio go. */
export function dropMusic(): void { engine?.stop(); }
/** Call from user gestures (iOS only lets audio start from one). Cheap after the first time. */
export function unlockMedia(): void { try { mediaEngine().unlock(); } catch { /* no Web Audio */ } }
input.onPress(wakeOnPress);
export async function finishSession(profile: Profile): Promise<{ record: SessionRecord; award: AwardView; profile: Profile }> {
  const session = active!;
  try { adoptLobbyBiome(session.sim.snapshot()); } catch { /* best effort */ }
  const record = session.finish(), real = isReal(session);
  session.mixer.panic(true); active = null; stopKeeping();
  return (await saveRides({ record, real }, profile))!;
}
/** Drop the running game session without saving (left from its intro, before riding). */
export function abandonSession(): void {
  if (!active) return;
  dropRide(active.finish().id); active.mixer.panic(true); active = null; stopKeeping();
}
/** What the rider would earn if the game ended now (for mid-ride toasts). Nothing is saved. */
export function previewAward(profile: Profile): { level: number; achievements: Array<{ id: string; name: string; description?: string; bonusXp?: number }>; activeS: number; kj: number } | null {
  if (!active) return null;
  let summary: SessionRecord['gameSummary'] = {};
  try { summary = active.sim.summary(); } catch { /* mid-run summary is best effort */ }
  const rec = active.recorder.finish({ profileId: profile.id, gameId: activeGameId, startedAt: Date.now(), gameSummary: summary });
  const r = awardSession(profile, rec);
  return {
    level: r.profile.level,
    achievements: r.newAchievements.map((x) => ({ ...x, description: measurementText(x.desc, unitsFor(profile)) })),
    activeS: activeSeconds(rec), kj: rec.stats.kj,
  };
}
/**
 * Save the rides that wait, oldest first, then `ride`. Null: its rider is gone (or there was none). Throws `RideWaits` if it
 * can't be saved now. `latest` is used for rides of that rider (avoids a stale read).
 */
async function saveRides(ride: FinishedRide | null, latest?: Profile | null): Promise<Credit | null> {
  const again = patiently(), left: FinishedRide[] = [];
  let own: Credit | null = null;
  if (ride?.real && creditable(ride.record)) keepRide(ride.record); // until it is saved, should the page end first
  for (const r of [...waiting.splice(0), ...(ride ? [ride] : [])]) {
    const id = r.record.profileId;
    let credit: Credit | null = null;
    try {
      const p: Profile | undefined = latest?.id === id ? latest : await again(() => profileStore.get(id));
      if (p) credit = await creditRecord(p, r, again);
    } catch (e) { console.warn('ride not saved', e); left.push(r); continue; } // the next one may still fit
    dropRide(r.record.id);
    if (!credit) continue;
    if (latest?.id === id) latest = credit.profile;
    if (r !== ride) lateRide(credit); else own = credit;
  }
  waiting.unshift(...left);
  if (left.length && (!ride || left.includes(ride))) throw new RideWaits();
  return own;
}
/** Save a finished record and apply XP / achievements to `profile`. */
async function creditRecord(profile: Profile, { record, real }: FinishedRide, again: ReturnType<typeof patiently>): Promise<Credit> {
  await again(() => sessionStore.save(record));
  // A checkpoint may have committed after this snapshot. Award against the stored game slots.
  const stored = await again(() => profileStore.get(profile.id));
  const current = stored ? { ...profile, gameData: stored.gameData } : profile;
  // A write can land and still be reported as failed, or be the last thing its page did. Such a ride is not paid, or counted, twice.
  const paid = current.lastPlayed[record.gameId] === record.startedAt, counted = stored?.power?.lastRideAt === record.startedAt;
  const r = paid ? { profile: current, xpGained: 0, newAchievements: [] } : awardSession(current, record);
  let next = r.profile;
  // Every real ride, however short, updates the shared power profile (a 1 min ride can still hold your best 5 s).
  const power = counted ? { power: stored!.power!, improved: [] } : real ? updatePowerProfile(stored?.power ?? current.power, record) : null;
  if (power) next = { ...next, power: power.power };
  const saved = await again(() => awardProfile(next)); // the same values each time
  const award: AwardView = {
    xpGained: r.xpGained,
    levelBefore: profile.level, levelAfter: next.level,
    newAchievements: r.newAchievements.map(({ id, name }) => ({ id, name })),
    newItems: newUnlocks(profile, next).map((it) => ({ slot: it.slot, id: it.id, name: it.name })),
    picks: pendingPicks(next).length,
    powerBests: power?.improved ?? [],
  };
  return { record, award, profile: saved };
}

// ---------- warm-up lobby (the ride behind the menus) ----------
/** A warm-up counts (lifetime, XP) once it has this much pedalling on real devices. */
export const WARMUP_CREDIT_S = MIN_AWARD_ACTIVE_S;
let lobby: GameSession | null = null;
let lobbyMeta: { profileId: string | null; startedAt: number } = { profileId: null, startedAt: 0 };
/** Road position carried across lobby restarts so the scenery never jumps. */
let lobbyCarry: { startDistance: number; startBiome?: number; terrainSeed?: number } = lobbyDebugStart();
/** Where the overworld left off, handed to the next game (`simOpts.lobby`) so it can pick up the same scene. */
let lobbyExit: LobbyExit | null = null;
/** The overworld's last picture, held up while the next game loads so the hand-off never shows a blank screen. */
let lobbyFrame: HTMLCanvasElement | null = null;
export function captureLobbyFrame(): void {
  lobbyFrame = null;
  try {
    const src = document.querySelector<HTMLCanvasElement>('.game-host.stage .mount canvas');
    if (!src || !src.width || !src.height) return;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    c.getContext('2d')?.drawImage(src, 0, 0); lobbyFrame = c;
  } catch { lobbyFrame = null; }
}
export function takeLobbyFrame(): HTMLCanvasElement | null { const f = lobbyFrame; lobbyFrame = null; return f; }
/** A game that reported `hooks.lobbyBiome` brings the overworld back in that biome. */
function adoptLobbyBiome(snapshot: unknown): void {
  const b = lobbyBiomeOf(snapshot); if (!b || !lobbyExit) return;
  const start = startBiomeFor(b, lobbyCarry.startDistance, lobbyExit.biomeM);
  if (start != null) lobbyCarry = { ...lobbyCarry, startBiome: start };
}
/** `?biome=desert&at=0.9` starts the lobby ride in that biome, `at` km in (debug aid for screenshots). */
function lobbyDebugStart(): { startDistance: number; startBiome?: number } {
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? ''), i = (BIOMES as readonly string[]).indexOf(q.get('biome') ?? '');
    return i < 0 ? { startDistance: 0 } : { startDistance: Number(q.get('at') ?? 0) * 1000, startBiome: i };
  } catch { return { startDistance: 0 }; }
}
const menuPressed = new Set<Button>();
/** Lobby input: ticks the shared InputHub and keeps every press for the menus (several sim steps may run per frame). */
const lobbyInput = {
  beginTick(dt: Seconds) { input.beginTick(dt); for (const b of input.state().pressed) { menuPressed.add(b); lastPress = Date.now(); } },
  state: (): Readonly<InputState> => input.state(),
};
export const lobbySession = (): SessionLike | null => lobby;
/** Presses collected by the lobby since the last call (cleared). */
export function takeLobbyPresses(): Set<Button> { const p = new Set(menuPressed); menuPressed.clear(); return p; }
/** True if the current lobby ride is on real devices (fake demo rides never earn credit). */
export const lobbyIsReal = (): boolean => !!lobby && !lobby.fakeBike && !!lobbyMeta.profileId;
const creditable = (r: SessionRecord | null): r is SessionRecord => !!r && Math.min(r.durationS, activeSeconds(r)) >= WARMUP_CREDIT_S;

/** Start (or restart) the lobby ride. `profile` null = guest (profile picker): rides, never credits. */
export function startLobby(profile: Profile | null): SessionLike {
  if (lobby) stopLobby();
  const p = profile ?? { ...defaultProfile('Guest'), id: 'guest', color: '#00f0ff' };
  input.applySettings(p.settings);
  const useFake = onDemoBike();
  const startedAt = Date.now();
  lobby = createGameSession({
    game: lobbyGame, profile: p, input: lobbyInput, dataHub: useFake ? undefined : dataHub,
    fake: useFake ? { script: fakeScript } : false, seed: Math.floor(startedAt / 86400000), simOpts: { ...lobbyCarry, driveIn: getDriveIn().on },
  });
  lobbyMeta = { profileId: profile?.id ?? null, startedAt };
  menuPressed.clear();
  activeSamplesSeen = activeSamplesCount = 0;
  return lobby;
}
function lobbyRecord(): SessionRecord | null {
  if (!lobby || !lobbyMeta.profileId || lobby.fakeBike) return null;
  return lobby.recorder.finish({ profileId: lobbyMeta.profileId, gameId: lobbyGame.id, startedAt: lobbyMeta.startedAt, gameSummary: lobby.sim.summary() });
}
/** Stop the lobby ride. Returns its record if it is worth crediting (real devices, >= 2 min pedalling). */
export function stopLobby(): SessionRecord | null {
  if (!lobby) return null;
  const snap: any = lobby.sim.snapshot();
  lobbyCarry = { startDistance: snap.d, startBiome: snap.startBiome, terrainSeed: snap.terrainSeed };
  lobbyExit = { biome: snap.biome, v: snap.v, biomeM: snap.biomeM };
  const rec = lobbyRecord();
  lobby.finish(); lobby = null;
  dropWarmup();
  return creditable(rec) ? rec : null;
}
/** Warm-up road: rolling hills (trainer grade follows the road) or flat. Saved per rider via the tuning registry. */
export const lobbyHills = (): boolean => (lobby?.tuning.get('warmup.hills') ?? true) as boolean;
export function setLobbyHills(on: boolean): void { lobby?.tuning.set('warmup.hills', on); }
/** Ride seconds so far in the lobby (pedalling), for the "End ride" button. */
let activeSamplesSeen = 0, activeSamplesCount = 0;
export const lobbyActiveSeconds = (): number => {
  if (!lobbyIsReal()) return 0;
  const samples = lobby!.recorder.samples;
  for (; activeSamplesSeen < samples.length; activeSamplesSeen++) {
    if (samples[activeSamplesSeen].cadence > 20) activeSamplesCount++;
  }
  return activeSamplesCount;
};

/** Credit a warm-up or a kept ride to its rider (none: only the rides that wait). `latest` is used if it is that rider (avoids a stale read). */
export async function creditRide(record: SessionRecord | null, latest?: Profile | null): Promise<Credit | null> {
  return saveRides(record && { record, real: true }, latest); // warm-ups and kept rides exist only for real devices (lobbyRecord, isReal)
}
/** Checkpoint the running warm-up so a closed tab still gets credit next launch. */
export function checkpointLobby(): void { const r = lobbyRecord(); if (creditable(r)) keepWarmup(r); }

// ---------- trainer test + debug ----------
export function applyTest(cmd: TrainerCommand): void {
  const s = current();
  if (s) {
    const base = { id: 'trainer-test', priority: 99, ttl: 10 };
    if (cmd.mode === 'none') { s.mixer.clear('trainer-test'); return; }
    const e: ResistanceEffect = cmd.mode === 'sim' ? { ...base, mode: 'sim', gradePct: cmd.gradePct }
      : cmd.mode === 'erg' ? { ...base, mode: 'erg', watts: cmd.watts } : { ...base, mode: 'resistance', levelPct: cmd.levelPct };
    s.mixer.set(e);
  } else void devices.trainer?.apply(cmd);
}

export function debugSnapshot(): DebugSnapshot {
  const s = current();
  const mx = s?.mixer.debug();
  return {
    bike: s ? s.ctx.bike() : null,
    input: s ? s.ctx.input() : input.state(),
    rawController: input.raw(),
    mixer: mx ? { activeEffects: mx.activeEffects, chosenMode: mx.chosenMode, lastCommand: mx.lastCommand, lastResult: mx.lastResult ? (mx.lastResult.ok ? `ok ${mx.lastResult.result ?? ''}` : `FAIL ${mx.lastResult.detail ?? ''}`) : '--' } : null,
    game: s?.debugValues() ?? {},
    tuning: s?.tuning?.list?.() ?? [],
    difficulty: debugState.difficulty, timeScale: debugState.timeScale, fake: s ? !!s.fakeBike : fakeMode,
    fakeScript, scripts: ['manual', ...Object.keys(SCRIPTS)],
    stats: { trainer: devices.trainer?.stats?.(), hr: devices.hr?.stats?.(), controller: devices.controller?.stats?.() },
    controllerInfo, trainerDetail: status.trainer.detail ?? status.trainer.error,
  };
}
/** Difficulty of the running session's mixer (starts from the profile setting), else the last value set. */
export const getDifficulty = (): number => current()?.mixer.difficulty() ?? debugState.difficulty;
/** Live readings from the real devices (Connect screen). */
export const liveDevices = () => dataHub.store.get();
const debugState = { difficulty: 1, timeScale: 1 };
export const debugActions: DebugActions = {
  setDifficulty(v) { debugState.difficulty = v; current()?.mixer.setDifficulty(v); },
  setTimeScale(v) { debugState.timeScale = v; const c = current(); if (c) c.ctx.clock.timeScale = v; },
  panic(on) { current()?.mixer.panic(on); },
  applyTest,
  setTuning(k, v) { current()?.tuning.set(k, v); },
  resetTuning() { current()?.tuning.reset(); },
  setFakeScript(n) { fakeScript = n; current()?.fakeBike?.useScript(n === 'manual' ? null : n); },
  fakeAdjust(k, d) {
    const s = current(), fb = s?.fakeBike; if (!s || !fb) return;
    if (fb.script) {   // switch to manual control, seeded from current values so nothing jumps
      const r = s.ctx.bike().raw; fb.useScript(null);
      fb.manual.cadence = r.cadence; fb.manual.power = r.power; fb.manual.hr = r.hr;
    }
    const m = fb.manual;
    if (k === 'cadence') m.cadence = Math.max(0, m.cadence + d);
    else if (k === 'power') m.power = Math.max(0, (m.power ?? 150) + d);
    else m.hr = Math.max(40, (m.hr ?? 100) + d);
  },
};
/** Shifter hooks while the debug overlay is open (difficulty / timeScale). */
export function bindDebugInput(): () => void {
  input.onDebugAdjust((k, d) => {
    if (k === 'difficulty') debugActions.setDifficulty(Math.min(1.5, Math.max(0.5, +(debugState.difficulty + d).toFixed(2))));
    else if (fakeMode || !anyReal()) debugActions.setTimeScale(Math.min(100, Math.max(1, debugState.timeScale + d)));
  });
  return input.onSystem((a) => { for (const f of systemListeners) f(a); });
}
const systemListeners = new Set<(a: 'pause' | 'toggleDebug' | 'panic') => void>();
export function onSystem(cb: (a: 'pause' | 'toggleDebug' | 'panic') => void): () => void { systemListeners.add(cb); return () => systemListeners.delete(cb); }
export const setDebugOpen = (open: boolean) => { input.debugOpen = open; };
