// A native entry that imports an Isoloop package: no-isoloop.test.ts builds it.
import { mfSource } from '@isoloop/federation';

console.log(typeof mfSource);
