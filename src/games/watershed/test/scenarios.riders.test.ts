import { describe } from 'vitest';
import { watershedScenarios } from './scenarioRun';

describe('watershed scenarios: riders who only grind, only spin, or idle', () => { watershedScenarios('grind digs a gorge', 'spin reaches the sea', 'idle'); });
