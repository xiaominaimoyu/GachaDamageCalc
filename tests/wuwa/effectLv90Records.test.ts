// Shipped Lv90 光噪 / 风蚀 records. Values are community readings marked unverified.
import { describe, expect, it } from 'vitest';
import { effectRecordSchema } from '../../src/schema/validate';
import type { GameData } from '../../src/schema/types';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { gameData, hero, input, member } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

function withEffects(shipped: GameData): GameData {
  return {
    ...gameData([hero()]),
    effects: shipped.effects,
    manifest: shipped.manifest,
  };
}

function effectInput(effectId: string, stacks: number, extra: Parameters<typeof input>[0] = {}) {
  return input({
    main: member(),
    enemy: { level: 90, res: { fxfire: 0, spectro: 0, aero: 0 } },
    rotation: {
      name: 'r',
      steps: [{ action: { id: 'a', effectId, skillLevel: 10, stacks }, count: 1, toggles: [] }],
    },
    ...extra,
  });
}

describe('shipped Lv90 frazzle and erosion records', () => {
  let shipped: GameData;

  it('loads both records, keeps 65 characters, and passes the effect schema', async () => {
    shipped = await wuwaPlugin.loadData();
    expect(Object.keys(shipped.characters)).toHaveLength(66);
    const frazzle = shipped.effects!['effect.spectro-frazzle']!;
    const erosion = shipped.effects!['effect.aero-erosion']!;
    expect(frazzle.name).toBe('光噪');
    expect(erosion.name).toBe('风蚀');
    expect(effectRecordSchema.safeParse(frazzle).success).toBe(true);
    expect(effectRecordSchema.safeParse(erosion).success).toBe(true);
    expect(frazzle.provenance.placeholder).toBeUndefined();
    expect(erosion.provenance.placeholder).toBeUndefined();
    expect(frazzle.provenance.confidence).toBe('secondary');
    expect(erosion.provenance.confidence).toBe('secondary');
    expect(frazzle.stackBase.points.map((p) => p.stacks)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(erosion.stackBase.points.map((p) => p.stacks)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('contains only the three unbound effects, with no 骇破 record, and no 风蚀 stacks 7–9', () => {
    const ids = Object.keys(shipped.effects ?? {}).sort();
    expect(ids).toEqual(['effect.aero-erosion', 'effect.electro-flare', 'effect.spectro-frazzle']);
    expect(ids.some((id) => /haipo|resonance|hack|fusion|frost|havoc/.test(id))).toBe(false);
    for (const rec of Object.values(shipped.effects ?? {})) {
      expect(rec).not.toHaveProperty('maxStacks');
      expect((rec as { mechanism: string }).mechanism).toBe('effect');
    }
    expect(shipped.effects!['effect.aero-erosion']!.stackBase.points.some((p) => p.stacks >= 7)).toBe(false);
  });

  it('Lv90 × 1 stack and a recorded multi-stack both yield a finite result with F30', () => {
    const data = withEffects(shipped);
    const one = calc(effectInput('effect.spectro-frazzle', 1), data);
    expect(one.ok).toBe(true);
    expect(Number.isFinite(one.totalExpected)).toBe(true);
    expect(one.warnings.some((w) => w.startsWith('F30: 机制固定基数来源未核实，按已录等级表估算'))).toBe(true);
    expect(one.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
    expect(zoneValue(one, 'base')).toBeCloseTo(1103.754, 9);

    const ten = calc(effectInput('effect.spectro-frazzle', 10), data);
    expect(ten.ok).toBe(true);
    expect(Number.isFinite(ten.totalExpected)).toBe(true);
    expect(ten.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    expect(ten.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
    expect(zoneValue(ten, 'base')).toBeCloseTo(9171.091986, 9);

    const erosionOne = calc(effectInput('effect.aero-erosion', 1), data);
    expect(erosionOne.ok).toBe(true);
    expect(zoneValue(erosionOne, 'base')).toBeCloseTo(1655.63, 9);
    expect(erosionOne.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);

    const erosionSix = calc(effectInput('effect.aero-erosion', 6), data);
    expect(erosionSix.ok).toBe(true);
    expect(zoneValue(erosionSix, 'base')).toBeCloseTo(20695.3875, 9);
  });

  it('Lv80 reports base.level-missing and does not invent a value', () => {
    const data = withEffects(shipped);
    const r = calc(effectInput('effect.spectro-frazzle', 1, { main: member({ level: 80 }) }), data);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'base.level-missing')).toBe(true);
    expect(r.steps).toEqual([]);
  });

  it('an unrecorded 风蚀 stack 7 reports base.stacks-missing and does not cap to 6', () => {
    const data = withEffects(shipped);
    const six = calc(effectInput('effect.aero-erosion', 6), data);
    expect(six.ok).toBe(true);
    expect(zoneValue(six, 'base')).toBeCloseTo(20695.3875, 9);
    const seven = calc(effectInput('effect.aero-erosion', 7), data);
    expect(seven.ok).toBe(false);
    expect(seven.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
    expect(seven.issues.some((i) => i.code === 'base.level-missing')).toBe(false);
    expect(seven.steps).toEqual([]);
  });

  it('pointing skillId at an effect id reports skill.unknown', () => {
    const data = withEffects(shipped);
    const r = calc(
      input({
        rotation: {
          name: 'r',
          steps: [{ action: { id: 'a', skillId: 'effect.spectro-frazzle', skillLevel: 10 }, count: 1, toggles: [] }],
        },
      }),
      data,
    );
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'skill.unknown')).toBe(true);
  });
});
