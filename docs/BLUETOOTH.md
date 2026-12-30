# Bluetooth lifecycle and iPad verification

Wattcade connects directly to BLE peripherals in Bluefy on iPad. Saved IDs belong to
this browser and origin, independently of player profiles. Only one HR watch is active;
the saved watch pool retains other household watches, with the last-used first.

## Connection flow

1. On startup, feature-detect `getDevices()` and resolve saved IDs against authorized
   objects. If this takes longer than eight seconds or grants are missing, offer
   manual selection. Startup never opens a picker.
2. Restore HR first, then trainer, then both controller sides. When available,
   `watchAdvertisements()` waits up to 10 seconds for fresh discovery before saved
   GATT setup; scanning is aborted and listeners removed on success/failure/cancel.
   The first look for each saved watch is only 3 seconds, so one that is off does not hold
   up the trainer. A watch not heard by then gets a full look after the controller sides,
   and stays queued (it can be skipped) until then.
   A device that was off, or failed, is then looked for like a lost one (step 6) and connects
   by itself once it is on: a 3-second listen, or one 8-second connect attempt without
   advertisement support (a watch then gets none while a trainer is connected). The looks
   stop ten minutes after the rider's last tap, key or menu press and go on at the next one.
   In a game they run only while no trainer is in use, and in a demo ride only for its first
   two minutes. They end when the rider disconnects that device or picks another, after
   three failed setups, and for a watch that was heard but gave no pulse.
3. A shared queue coordinates discovery and complete setup transactions across roles,
   including manual connections and recovery. The Connect screen distinguishes queued
   devices from active work. Skip removes a queued role from this startup. A new picker
   needs a fresh tap after setup. Canceling a picker leaves existing connections intact.
4. Each adapter freshly discovers services/characteristics, subscribes, and performs
   its protocol setup. GATT connect has a 15-second deadline; other native setup steps
   have 8 seconds. HR additionally waits up to 15 seconds for a valid measurement.
   Bluefy's subscription promise may remain pending while measurements arrive, so
   the first valid beat can satisfy subscription readiness; both outcomes are logged.
5. Initial setup retries once, after disconnect cleanup, a 500-ms cancellation grace,
   and 2-second backoff. Final factory failure closes the adapter and removes listeners.
6. An unexpected disconnect starts at most one recovery sequence per adapter: four
   attempts after 2/4/8/15 seconds, through the same queue. Recovery re-discovers GATT
   objects, resets trainer control, and removes old listeners. Exhaustion enables manual
   retry, and from then on the app looks for the device by itself: one ordinary attempt
   every 15 seconds, after 20 of them every 30, after 40 every minute, until it is back,
   disconnected or replaced. Lost devices take turns. A look never starts while a picker is
   open, another setup or recovery is under way or the page is hidden; it stops at once when
   one of those setups or a picker starts; and it says nothing until it succeeds, so the
   manual buttons keep working. Offline Ride sides don't retain held inputs or count as
   connected; selecting an offline side again replaces its old adapter while retaining the
   working side.
7. Cancel/disconnect invalidates ownership before native disconnect; stale results
   cannot publish connected status or attach to DataHub. Cancellation also covers roles
   waiting for startup permissions, scans, queued setup, recovery, and adding a side.

### Identifying the Ride sides

The first working side is usable immediately. When two devices share the same name,
press the D-pad on the left and Y on the right. This can correct an early
guess from a wake button or paddle. Wattcade identifies each device before
merging its input and remembers the label by Bluetooth ID in this browser.
If both devices report the same side, the screen asks for those buttons again.

**Raw pull** shows each paddle's strength before the deadzone or calibration.
If a full pull consistently falls short of 100 and returns to zero, choose
**Calibrate paddles** with both controllers connected. Fully squeeze and release
each paddle twice. Check that the peaks are repeatable, then choose **Save range**.
The saved peaks count as full travel for this pair in all games and profiles in
this browser. **Reset both to 100** restores standard travel. A missing or
erratic signal needs troubleshooting before calibration.

If both controllers stop responding, download the Bluetooth log before reloading.
It includes each controller's packet count, time since the last notification and
the status bytes for its strongest pulls. Wattcade checks every two seconds for a
GATT connection that went from connected to disconnected without an event. A
controller that simply sends no input while idle stays connected.

If only one side connects, wake the missing side and tap **Retry**. This uses the
saved device directly. **Choose controller** opens the picker for a replacement.
Without permission, **Add** opens the picker. Canceling a second connection or
its recovery keeps the working controller attached.

### Native cancellation

Timeout is a deadline for the application, not proof of native cancellation. On failed
setup the queue waits up to two seconds for outstanding operations, then 500 ms for
bridge cleanup. An unresolved `gatt.connect()` stays tracked by device ID: a subsequent
attempt waits up to five seconds and fails without issuing another connect if the old
promise still hasn't settled. Other devices can proceed after that bounded wait.
Notifications and ordinary trainer commands remain concurrent across devices; trainer
control-point commands retain their existing per-device queue. Native hardware behavior
cannot be proven by these promise-level guarantees.

## Documentation versus observations

| Evidence | Consequence |
| --- | --- |
| [Web Bluetooth GATT specification](https://bluetooth.spec.whatwg.org/#bluetoothremotegattserver) describes Bluetooth-system-busy failures and recommends serialized connect requests; disconnect aborts active GATT algorithms. | Coordinate setup, explicitly disconnect failed attempts, and guard all async results. |
| [Chrome Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth) recommends queuing GATT operations and obtaining fresh service/characteristic objects after reconnecting. | Re-run adapter setup with fresh objects; retain the FTMS command queue. |
| [Chrome advertisement/connect sample](https://googlechrome.github.io/samples/web-bluetooth/watch-advertisements-and-connect.html) discovers saved devices via advertisements before connecting. | Keep this feature-detected sequence, previously observed to work after a Bluefy reload. |
| [Chrome reconnect sample](https://googlechrome.github.io/samples/web-bluetooth/automatic-reconnect.html) uses bounded retry and exponential backoff. | Use one recovery task with a finite budget of quick retries, then rare ones that make way for everything else. |
| [Apple cancelPeripheralConnection](https://developer.apple.com/documentation/corebluetooth/cbcentralmanager/cancelperipheralconnection(_:)) is nonblocking and may not physically disconnect a peripheral used elsewhere. | A JavaScript timeout or returned disconnect call does not establish that the native bridge has settled. |

Bluefy's bare numeric rejection `2` has no verified app-specific meaning in the
[Bluefy guide](https://bluefy.app/guide.html). Do not label it as an Apple/CoreBluetooth
error without a domain/code mapping. The watch-only iPhone success and four-device iPad
failure suggest contention or stale native work, but neither proves a four-device limit
nor identifies the watch or browser as the cause. The queue, cleanup, and stale-result
regressions are covered by mock tests; resolution of the observed iPad failure remains
an on-device test.

## Short hardware test

Record iPad/iPhone model, iOS/Bluefy versions, watch firmware and broadcast mode. Close
other apps using these peripherals, wake the trainer/controllers, and enable HR broadcast.

1. Authorize the watch, trainer, and both sides. Verify live HR and trainer readings and
   both sides' inputs. Reload three times; then quit/reopen Bluefy three times. Saved
   setup should connect without a picker, and the log should show sequential setup.
2. With all four active, disconnect/reconnect HR and switch between the two saved
   watches five times. Cancel Add watch's picker once: the active watch should remain.
   Compare the same sequence on the watch-only iPhone if error `2` recurs.
3. Stop HR broadcast, request a saved connection, and cancel while scanning/connecting.
   Re-enable broadcast and retry. No old attempt should mark the watch connected. Stop
   broadcast through recovery exhaustion and verify the busy state clears for retry.
   Re-enable it without touching the iPad: the watch should be back within a minute.
   Do the same with the trainer mid-ride: unplug it for five minutes, plug it back in and
   pedal. Resistance should return within a minute, at the current hill, without a tap; then
   unplug it again, tap **Connect** while it is away and check that the picker opens normally.
4. Power off one Ride side while holding a button/paddle. Inputs should clear for that
   side while the other remains usable. Verify the correct missing side after a reload
   without pressing anything. Wake it and retry without a picker. Repeat on the other
   side. Cancel a second side mid-setup and verify the first still responds. Skip a
   queued device and check it stays skipped after other roles finish.
5. After any failure, choose **Download Bluetooth log** before reloading. Capture the
   visible error and whether a picker appeared. The last 600 log lines include timestamps,
   role, device IDs/names, attempt IDs, setup steps, native rejections, cancellation, late
   results and first HR data. Logs remain in memory and are only exported on request;
   they include device identifiers and browser/origin metadata but no HR sample values.

Acceptance: valid HR on each successful connection, no repeated picker for retained
permissions, no overlapping GATT connects to a still-pending device, no orphan retry
after cancellation, no stuck busy state after exhaustion, and usable surviving devices.
