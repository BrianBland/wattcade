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
      if (s.surges !== 3 || s.captures !== 2 || s.rips !== 3 || s.archbishop !== 'Slain')
        fail.push('Missed a cue reward');
      if (!s.kills || !s.score) fail.push('No combat');
    } else if (s.surges || s.captures || s.archbishop === 'Slain') fail.push('Free bonus');
    if (script === 'idle' && (s.score || s.awakenings)) fail.push('Idle rewards');
    if (s.rerolls || s.sacrifices || s.placed) fail.push('Spent a hand without rider input');
    return fail;
  },
}));
