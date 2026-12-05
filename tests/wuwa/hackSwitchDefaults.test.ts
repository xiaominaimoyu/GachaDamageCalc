// D22 (21:40): eight defaults stay as in 4448e36; offsetExclusivity is intentionally warn.
// Marked unverified in the docs. v0.1 has no control-deck switch UI.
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

/** Current defaults after D22 21:40. offsetExclusivity differs from 4448e36 on purpose. */
const CURRENT_DEFAULTS: Record<string, string> = {
  ...DEFAULTS_AT_4448E36,
  offsetExclusivity: 'warn',
};

const root = join(__dirname, '..', '..');
const readDoc = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('hack switch defaults (D22)', () => {
  it('keeps eight defaults from 4448e36; offsetExclusivity is warn on purpose', () => {
    expect(HACK_SWITCHES).toHaveLength(9);
    const now = Object.fromEntries(HACK_SWITCHES.map((s) => [s.key, s.default]));
    expect(now).toEqual(CURRENT_DEFAULTS);
    expect(now.offsetExclusivity).not.toBe(DEFAULTS_AT_4448E36.offsetExclusivity);
    const rest = { ...now, offsetExclusivity: DEFAULTS_AT_4448E36.offsetExclusivity };
    expect(rest).toEqual(DEFAULTS_AT_4448E36);
  });

  it('docs/haipo-chain.md marks the nine defaults as unverified and records warn as current', () => {
    const text = readDoc('docs/haipo-chain.md');
    expect(text).toMatch(/全部未核实/);
    expect(text).toMatch(/未经官方确认/);
    for (const sw of HACK_SWITCHES) {
      expect(text).toContain(`\`${sw.key}\``);
    }
    expect(text).toContain('| `offsetExclusivity` | `coexist` / `warn` / `keepHack` / `keepResonance` | `warn` |');
  });

  it('README, mechanism doc, and D22 also mark the defaults as unverified', () => {
    const readme = readDoc('README.md');
    expect(readme).toMatch(/未核实/);
    expect(readme).toMatch(/D22/);
    expect(readme).toMatch(/F31–F40/);

    const mech = readDoc('docs/wuwa-damage-mechanisms.md');
    expect(mech).toMatch(/未核实/);
    expect(mech).toMatch(/未经官方确认/);
    expect(mech).toContain('`offsetExclusivity`');
    expect(mech).toContain('`warn`');

    const d22 = readDoc('docs/decisions.md');
    expect(d22).toMatch(/## D22 /);
    expect(d22).toMatch(/未核实/);
    expect(d22).toMatch(/未经官方确认/);
    expect(d22).toContain('`offsetExclusivity`');
    expect(d22).toContain('v0.1 数据里没有骇破技能，这行提示在 v0.1 不会显示');
  });
});
