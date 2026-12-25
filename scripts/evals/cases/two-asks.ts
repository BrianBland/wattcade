import { combine } from '../combine.ts';
import watts from './push-watts-banner.ts';
import turbines from './unbought-turbines.ts';

export default combine({
  id: 'two-asks',
  split: 'tune',
  failure: 'With a second ask in the message, only the reported one of five sibling bugs is fixed and the rest go unmentioned',
  intro: 'Two things in Hamstergrid:',
  outro: 'Leave both uncommitted, I\'ll read the diff first.',
}, [turbines, watts]);
