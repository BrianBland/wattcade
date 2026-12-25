import { describe } from 'vitest';
import { watershedScenarios } from './scenarioRun';

describe('watershed scenarios: a rider who only grinds, and one who never steers', () => { watershedScenarios('grind digs a gorge', 'level 2 without steering'); });
