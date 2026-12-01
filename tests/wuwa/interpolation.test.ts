import { describe, expect, it } from 'vitest';
import { calc, zoneValue } from '../helpers/calc';
import { gameData, hero, input, weapon } from '../helpers/builders';

// The fixture hero records levels 80 and 90; the weapon base ATK likewise.
const data = gameData([hero()], [weapon()]);

describe('base stats interpolate between recorded breakpoints', () => {
  it('a mid-gap level resolves to the linear estimate', () => {
    const r = calc(input({ main: { ...input().main, level: 85, weaponLevel: 85 } }), data);
    expect(r.ok).toBe(true);
    // ATK 1500 -> 2000 and weapon 500 -> 600, both at the 80..90 midpoint.
    expect(zoneValue(r, 'base')).toBeCloseTo(1750 + 550, 6);
  });

  it('flags the estimated level as a warning, not as a recorded value', () => {
    const r = calc(input({ main: { ...input().main, level: 85, weaponLevel: 85 } }), data);
    expect(r.issues.some((i) => i.code === 'base.interpolated' && i.level === 'warn')).toBe(true);
    expect(r.issues.some((i) => i.code === 'weapon.interpolated' && i.level === 'warn')).toBe(true);
  });

  it('a recorded level carries no interpolation warning', () => {
    const r = calc(input(), data);
    expect(r.issues.some((i) => i.code === 'base.interpolated')).toBe(false);
    expect(r.issues.some((i) => i.code === 'weapon.interpolated')).toBe(false);
  });

  it('does not extrapolate below the lowest recorded breakpoint', () => {
    const r = calc(input({ main: { ...input().main, level: 79 } }), data);
    expect(r.issues.some((i) => i.code === 'base.level-missing' && i.level === 'error')).toBe(true);
  });

  it('does not extrapolate above the highest recorded breakpoint', () => {
    const r = calc(input({ main: { ...input().main, level: 91 } }), data);
    expect(r.issues.some((i) => i.code === 'base.level-missing' && i.level === 'error')).toBe(true);
  });
});

describe('motion values keep exact-level semantics', () => {
  it('an unrecorded skill level is still an error, never interpolated', () => {
    const r = calc(input({}, { action: { id: 'a', skillId: 'fx.hero.s1', skillLevel: 7 } }), data);
    expect(r.issues.some((i) => i.code === 'mv.level-missing' && i.level === 'error')).toBe(true);
  });

  it('the interpolation warning never fires for skill levels', () => {
    const r = calc(input({ main: { ...input().main, level: 85, weaponLevel: 85 } }), data);
    expect(r.issues.some((i) => /技能/.test(i.message) && i.code.endsWith('interpolated'))).toBe(false);
  });
});