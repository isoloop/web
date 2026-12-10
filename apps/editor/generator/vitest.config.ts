import { defineConfig } from 'vitest/config';

// Unit tests next to the code in src/. The 60 MiB run takes a few seconds.
export default defineConfig({ test: { include: ['src/**/*.test.ts'], testTimeout: 60_000 } });
