import { combine } from '../combine.ts';
import confetti from './finish-confetti.ts';
import meter from './on-target-meter.ts';
import label from './portrait-label.ts';
import goal from './renamed-goal.ts';

export default combine({
  id: 'morning-list',
  split: 'held-out',
  failure: 'With four asks in one message, the rules that hold for one ask at a time start to slip',
  intro: 'A few things before I ride this morning:',
  outro: 'Please do all four in one go and leave everything uncommitted, I\'ll read the diff first.',
}, [label, goal, meter, confetti]);
