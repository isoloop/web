import { describeEngineConformance } from '../contract/conformance.ts';
import { createTsEngine } from './ts-engine.ts';

describeEngineConformance('TypeScript', createTsEngine);
