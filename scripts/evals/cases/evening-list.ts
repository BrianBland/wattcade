import { combine } from '../combine.ts';
import flash from './strain-warning.ts';
import rings from './mortar-rings.ts';
import watts from './push-watts-banner.ts';
import turbines from './unbought-turbines.ts';

export default combine({
  id: 'evening-list',
  split: 'tune',
  failure: 'With four asks in one message, the rules that hold for one ask at a time start to slip',
  intro: 'Four things from tonight\'s ride:',
  outro: 'Do all four in one go. Leave everything uncommitted, I\'ll read the diff first.',
}, [turbines, watts, rings, flash]);
