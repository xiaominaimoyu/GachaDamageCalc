// Mechanism chains: effect and 偏谐 damage neither crit nor scale with the panel.
// Base values here are fixtures, not game numbers (placeholder provenance).
import { describe, expect, it } from 'vitest';
import { evalArithmetic, factorParts, splitFactors } from '../../src/engine';
import { gameData, hero, input, member, mod, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';
import type { CalcInput, GameData } from '../../src/schema/types';

const fixedBase = { points: [{ level: 90, value: 1000 }, { level: 80, value: 800 }] };
const mechHero = (id: string, mechanism: string) =>
  hero({ id, skills: [skill({ id: `${id}.s1`, mechanism, fixedBase })] });

const data = (): GameData => gameData([mechHero('fx.effect', 'effect'), mechHero('fx.res', 'resonance')]);

const mechInput = (id: string, extra: Partial<CalcInput> = {}): CalcInput =>
  input({
    main: member({ characterId: id }),
    rotation: { name: 'r', steps: [{ action: { id: 'a', skillId: `${id}.s1`, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }] },
    ...extra,
  });

describe('mechanism zone chains', () => {
  it('effect drops crit / bonus / amplify and keeps its own deepen zone', () => {
    const r = calc(mechInput('fx.effect'), data());
    expect(r.steps[0]!.mechanism).toBe('effect');
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(['base', 'mv', 'effectAmplify', 'def', 'res', 'final']);
    expect(r.steps[0]!.single.noCrit).toBeCloseTo(r.steps[0]!.single.crit, 9);
    expect(r.steps[0]!.single.crit).toBeCloseTo(r.steps[0]!.single.expected, 9);
  });

  it('effect base is the fixed table, immune to panel and generic bonus mods', () => {
    const plain = calc(mechInput('fx.effect'), data());
    expect(plain.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    expect(plain.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
    const boosted = calc(
      mechInput('fx.effect', { customModifiers: [mod('stat.atkPct', 0.5), mod('zone.bonus', 0.5), mod('stat.critDmg', 1)] }),
      data(),
    );
    expect(zoneValue(plain, 'base')).toBeCloseTo(1000, 9);
    expect(zoneValue(boosted, 'base')).toBeCloseTo(1000, 9);
    expect(boosted.steps[0]!.single.expected).toBeCloseTo(plain.steps[0]!.single.expected, 9);
  });

  it('effect deepen and the fixed base level lookup apply', () => {
    const r = calc(mechInput('fx.effect', { customModifiers: [mod('zone.effectAmplify', 0.2)] }), data());
    expect(zoneValue(r, 'effectAmplify')).toBeCloseTo(1.2, 12);
    const low = calc(mechInput('fx.effect', { main: member({ characterId: 'fx.effect', level: 80 }) }), data());
    expect(zoneValue(low, 'base')).toBeCloseTo(800, 9);
  });

  it('resonance keeps defence and the harmony zone but not crit', () => {
    const r = calc(mechInput('fx.res', { customModifiers: [mod('zone.harmony', 0.3)] }), data());
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(['base', 'mv', 'harmony', 'def', 'res', 'final']);
    expect(zoneValue(r, 'harmony')).toBeCloseTo(1.3, 12);
    expect(zoneValue(r, 'def')).toBeLessThan(1);
    expect(r.steps[0]!.single.noCrit).toBeCloseTo(r.steps[0]!.single.expected, 9);
  });

  it('mechanism chain expressions re-compute to the same damage', () => {
    for (const id of ['fx.effect', 'fx.res']) {
      const r = calc(mechInput(id, { customModifiers: [mod('zone.effectAmplify', 0.2), mod('zone.harmony', 0.3), mod('zone.final', 0.1)] }), data());
      const zones = r.steps[0]!.zones;
      const stepExpr = zones.map((z) => z.expr!).join(' * ');
      expect(splitFactors(stepExpr).length).toBe(zones.length);
      let product = 1;
      for (const z of zones) product *= evalArithmetic(factorParts(z.expr!).expr);
      expect(Math.abs(product - r.steps[0]!.single.expected) / r.steps[0]!.single.expected).toBeLessThan(1e-9);
    }
  });

  it('a rotation may mix mechanisms; each step keeps its own chain', () => {
    const mixedHero = hero({
      id: 'fx.mix',
      skills: [
        skill({ id: 'fx.mix.e', mechanism: 'effect', fixedBase }),
        skill({ id: 'fx.mix.d' }),
      ],
    });
    const mixed = input({
      main: member({ characterId: 'fx.mix' }),
      rotation: {
        name: 'r',
        steps: [
          { action: { id: 'a', skillId: 'fx.mix.e', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] },
          { action: { id: 'b', skillId: 'fx.mix.d', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] },
        ],
      },
    });
    const r = calc(mixed, gameData([mixedHero]));
    expect(r.ok).toBe(true);
    expect(r.steps[0]!.zones.some((z) => z.key === 'crit')).toBe(false);
    expect(r.steps[1]!.zones.some((z) => z.key === 'crit')).toBe(true);
  });
});