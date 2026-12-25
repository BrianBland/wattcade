import { combine } from '../combine.ts';
import zoom from './ease-zoom.ts';
import prune from './prune-list.ts';
import jet from './spin-up-trigger.ts';
import streak from './streak-bonus.ts';

export default combine({
  id: 'weekend-list',
  split: 'tune',
  failure: 'With four asks in one message, the rules that hold for one ask at a time start to slip',
  intro: 'My list for the weekend:',
  outro: 'Do all four in one go. Leave everything uncommitted, I\'ll read the diff first.',
}, [jet, streak, prune, zoom]);
