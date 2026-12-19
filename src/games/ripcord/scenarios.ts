import type { HeadlessResult } from '../../core/headless';

export const scenarios = ['follow-cue', 'idle', 'z2', 'mash', 'spin'].map((script) => ({
  name: 'cathedral-' + script,
  script,
  seed: 3,
  minutes: 12,
  assert(
    s: HeadlessResult['summary'],
    _stats: HeadlessResult['stats'],
    run: Pick<HeadlessResult, 'isOver' | 'mixerCommands' | 'events'>,
  ) {
    const fail: string[] = [];
    if (!run.isOver) fail.push('Ride did not end at 12 minutes');
    if (!run.mixerCommands.some((c) => c.mode === 'resistance')) fail.push('Missing resistance');
    if (run.events.filter((e) => e.type === 'ripcord-finish').length !== 3) fail.push('Wrong finish count');
    if (script === 'follow-cue') {
      if (s.surges !== 3 || s.bonusRolls !== 2 || s.rips !== 3 || s.archbishop !== 'Slain')
        fail.push('Missed a cue reward');
      if (!s.casts || !s.triples || !s.kills) fail.push('No combat');
    } else if (s.surges || s.bonusRolls || s.archbishop === 'Slain') fail.push('Free bonus');
    if (script === 'idle' && (s.score || s.rolls)) fail.push('Idle rewards');
    return fail;
  },
}));
