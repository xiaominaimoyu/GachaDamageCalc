// D22: nine hack-switch defaults stay as in 4448e36 and are marked unverified in the docs.
// v0.1 does not add a control-deck UI.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HACK_SWITCHES } from '../../src/games/wuwa/mechanisms';

/** Defaults frozen at pub/m3-engine@4448e36 / b927fa8. */
const DEFAULTS_AT_4448E36: Record<string, string> = {
  hackCanCrit: 'off',
  hackEatsAmplify: 'off',
  hackEatsBonus: 'off',
  hackEatsDef: 'on',
  hackEatsRes: 'on',
  hackEatsHarmony: 'on',
  offsetExclusivity: 'coexist',
  hackBoostStacking: 'add',
  hackBoostCombine: 'sameZone',
};

describe('hack switch defaults (D22)', () => {
  it('keeps the nine defaults from 4448e36', () => {
    expect(HACK_SWITCHES).toHaveLength(9);
    expect(Object.fromEntries(HACK_SWITCHES.map((s) => [s.key, s.default]))).toEqual(DEFAULTS_AT_4448E36);
  });

  it('docs/haipo-chain.md marks the nine defaults as unverified', () => {
    const text = readFileSync(join(__dirname, '..', '..', 'docs', 'haipo-chain.md'), 'utf8');
    expect(text).toMatch(/全部未核实/);
    expect(text).toMatch(/未经官方确认/);
    for (const sw of HACK_SWITCHES) {
      expect(text).toContain(`\`${sw.key}\``);
    }
  });
});
