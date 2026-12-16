import { describe, expect, it } from 'vitest';
import { DICTS, makeT } from '../src/i18n';

describe('i18n', () => {
  const keys = Object.keys(DICTS.en).sort();
  for (const lang of ['sl', 'it'] as const) {
    it(`${lang} has exactly the same keys as English`, () => {
      expect(Object.keys(DICTS[lang]).sort()).toEqual(keys);
    });
    it(`${lang} has no empty strings`, () => {
      for (const [k, v] of Object.entries(DICTS[lang])) expect(v.trim(), k).not.toBe('');
    });
  }
  it('translates', () => {
    expect(makeT('sl')('scanToPlay')).not.toBe(makeT('en')('scanToPlay'));
    expect(makeT('it')('startMatch')).toBeTruthy();
  });
});
