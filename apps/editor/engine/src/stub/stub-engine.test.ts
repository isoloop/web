import { describeEngineConformance } from '../contract/conformance.ts';
import { createStubEngine } from './stub-engine.ts';

describeEngineConformance('stub', createStubEngine, {
  withMemoryCap: (maxBytes) => createStubEngine({ memoryMaxBytes: maxBytes }),
});
