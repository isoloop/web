import { describe, expect, it } from 'vitest';
import { installCommand, installLabel } from '../src/copy.ts';

describe('the install section follows the docs pin', () => {
  it('a release says it is out, with plain package names', () => {
    expect(installLabel('0.1.1')).toBe(
      'Isoloop 0.1 is out. On 0.x a minor release may contain breaking changes and a patch doesn’t; the parts marked experimental may change in any minor.',
    );
    const command = installCommand('0.1.1');
    expect(command).toContain('pnpm add @isoloop/host @isoloop/runtime @isoloop/bus');
    expect(command).not.toContain('@next');
  });

  it('a preview names its version and installs every package at @next', () => {
    expect(installLabel('0.2.0-next.1')).toBe(
      'Isoloop 0.2 is in preview (0.2.0-next.1): the next release, published under npm’s next tag. On 0.x a minor release may contain breaking changes and a patch doesn’t; the parts marked experimental may change in any minor.',
    );
    const command = installCommand('0.2.0-next.1');
    expect(command).toContain(
      'pnpm add @isoloop/host@next @isoloop/runtime@next @isoloop/bus@next',
    );
    expect(command).toContain('pnpm add -D @isoloop/vite@next');
    expect(command).toContain('pnpm add @isoloop/react@next   # or @isoloop/preact@next');
    const packages = command.match(/@isoloop\/[a-z]+(@next)?/g) ?? [];
    expect(packages.every((p) => p.endsWith('@next'))).toBe(true);
    expect(command).toContain('pnpm add zod\n');
  });

  it('refuses a string that is not a version', () => {
    expect(() => installLabel('main')).toThrow(/not a version/);
  });
});
