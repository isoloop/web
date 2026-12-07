import { describe, expect, it } from 'vitest';
import { editorCsp } from './csp.ts';
import { LOCAL_BASES, originsOf } from './src/remotes.ts';

const directive = (csp: string, name: string): string[] =>
  csp
    .split('; ')
    .find((d) => d.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? [];

describe('editorCsp', () => {
  const origins = originsOf(LOCAL_BASES);
  const csp = editorCsp(origins);

  it('lets workers and scripts load from each remote’s origin', () => {
    expect(origins).toEqual(['http://localhost:4798', 'http://localhost:4799']);
    for (const name of ['worker-src', 'script-src'])
      expect(directive(csp, name)).toEqual(["'self'", ...origins]);
  });

  it('keeps the remotes out of connect-src, and everything else as the default', () => {
    expect(directive(csp, 'connect-src')).toEqual(["'self'", 'ws:', 'wss:']);
    expect(directive(csp, 'default-src')).toEqual(["'self'"]);
    expect(csp).not.toContain('unsafe-eval');
  });
});
