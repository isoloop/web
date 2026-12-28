import { defineConfig } from 'vitest/config';

// Unit tests and the conformance suite's runs sit next to the code in src/.
// The 10 MB fixture takes a few seconds per engine, hence the longer timeout.
export default defineConfig({ test: { include: ['src/**/*.test.ts'], testTimeout: 60_000 } });
