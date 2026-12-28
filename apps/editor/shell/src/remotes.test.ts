import { describe, expect, it } from 'vitest';
import { basesFrom, LOCAL_BASES } from './remotes.ts';

describe('basesFrom', () => {
  it('takes the base a build was pointed at', () => {
    const bases = { editor: 'https://editor.example/', engine: 'https://engine.example/' };
    expect(basesFrom(bases)).toEqual(bases);
  });

  it('falls back on the local port when a base is unset or empty', () => {
    expect(basesFrom({})).toEqual(LOCAL_BASES);
    expect(basesFrom({ editor: undefined, engine: '' })).toEqual(LOCAL_BASES);
  });

  it('falls back on the local port for a base of only spaces, and trims one around a URL', () => {
    expect(basesFrom({ editor: '  ', engine: '\t\n' })).toEqual(LOCAL_BASES);
    expect(basesFrom({ editor: ' https://editor.example/ ', engine: '' })).toEqual({
      editor: 'https://editor.example/',
      engine: LOCAL_BASES.engine,
    });
  });
});
