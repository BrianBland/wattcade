import { describe } from 'vitest';
import { watershedScenarios } from './scenarioRun';

describe('watershed scenarios: riders who only spin, or idle', () => { watershedScenarios('spin reaches the sea', 'idle'); });
