import { defineConfig } from 'vitest/config';

// Unit tests only: next to the code in src/, scripts/ and comparison/, and the CSP's beside its config.
export default defineConfig({
  test: { include: ['src/**/*.test.ts', 'scripts/*.test.ts', 'comparison/*.test.ts', '*.test.ts'] },
});
