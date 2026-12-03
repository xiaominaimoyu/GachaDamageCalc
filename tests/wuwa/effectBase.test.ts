// Unbound effect bases. Numbers here are fixtures, not published game values.
import { describe, expect, it } from 'vitest';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import { calcInputSchema, effectRecordSchema } from '../../src/schema/validate';
import type { EffectRecord } from '../../src/schema/types';
import { effectRecord, gameData, hero, input, member } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const fixture = effectRecord({ id: 'effect.fx-blight' });

function effectInput(extra: Parameters<typeof input>[0] = {}, stacks = 1) {
  return input({
    main: member(),
    rotation: {
      name: 'r',
      steps: [
        {
          action: { id: 'a', effectId: 'effect.fx-blight', skillLevel: 10, stacks },
          count: 1,
          toggles: [],
        },
      ],
    },
    ...extra,
  });
}

const data = () => gameData([hero()], undefined, [fixture]);

describe('unbound effect base', () => {
  it('Lv90 × 1 stack and a recorded multi-stack both yield a finite result with F30', () => {
    const one = calc(effectInput(), data());
    expect(one.ok).toBe(true);
    expect(Number.isFinite(one.totalExpected)).toBe(true);
    expect(one.steps[0]!.mechanism).toBe('effect');
    expect(one.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    expect(one.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
    expect(zoneValue(one, 'base')).toBeCloseTo(100, 9);

    const two = calc(effectInput({}, 2), data());
    expect(two.ok).toBe(true);
    expect(Number.isFinite(two.totalExpected)).toBe(true);
    expect(two.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    expect(two.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
    expect(zoneValue(two, 'base')).toBeCloseTo(180, 9);
    expect(zoneValue(two, 'base')).not.toBeCloseTo(zoneValue(one, 'base'), 9);
  });

  it('Lv80 reports base.level-missing and does not invent a value', () => {
    const r = calc(effectInput({ main: member({ level: 80 }) }), data());
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'base.level-missing')).toBe(true);
    expect(r.issues.some((i) => i.code === 'base.stacks-missing')).toBe(false);
    expect(r.steps).toEqual([]);
  });

  it('an unrecorded stack (for example 7) reports base.stacks-missing and does not cap or extrapolate', () => {
    const atSix = calc(effectInput({}, 6), data());
    expect(atSix.ok).toBe(true);
    expect(zoneValue(atSix, 'base')).toBeCloseTo(400, 9);

    const seven = calc(effectInput({}, 7), data());
    expect(seven.ok).toBe(false);
    expect(seven.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
    expect(seven.issues.some((i) => i.code === 'base.level-missing')).toBe(false);
    expect(seven.steps).toEqual([]);
  });

  it('rejects a record that omits provenance, or that combines fixedBase with tierBase', () => {
    const raw = JSON.parse(JSON.stringify(fixture)) as Record<string, unknown>;
    delete raw.provenance;
    expect(effectRecordSchema.safeParse(raw).success).toBe(false);

    const withTier = {
      ...JSON.parse(JSON.stringify(fixture)),
      tierBase: { points: [{ tier: 1, value: 50 }] },
    };
    const parsed = effectRecordSchema.safeParse(withTier);
    expect(parsed.success).toBe(false);
  });

  it('rejects placeholder:true paired with a real source, duplicate stacks, and a non-effect mechanism', () => {
    const mixed: EffectRecord = {
      ...fixture,
      provenance: {
        ...fixture.provenance,
        placeholder: true,
        sources: [{ kind: 'forum-crosscheck', accessedAt: '2026-11-28', locator: 'fixture' }],
      },
    };
    expect(effectRecordSchema.safeParse(mixed).success).toBe(false);
    expect(effectRecordSchema.safeParse(fixture).success).toBe(true);

    const dup = JSON.parse(JSON.stringify(fixture)) as EffectRecord;
    dup.stackBase = { points: [{ stacks: 1, value: 100 }, { stacks: 1, value: 999 }] };
    expect(effectRecordSchema.safeParse(dup).success).toBe(false);

    const wrongMech = { ...JSON.parse(JSON.stringify(fixture)), mechanism: 'resonance' };
    expect(effectRecordSchema.safeParse(wrongMech).success).toBe(false);

    const withCap = { ...JSON.parse(JSON.stringify(fixture)), maxStacks: 1 };
    expect(effectRecordSchema.safeParse(withCap).success).toBe(false);
  });

  it('keeps parsing and evaluating a build that omits the new action fields', () => {
    const plain = input();
    expect(calcInputSchema.safeParse(plain).success).toBe(true);
    const withEffects = gameData([hero()], undefined, [fixture]);
    const unchanged = calc(plain, withEffects);
    const baseline = calc(plain, gameData());
    expect(unchanged.ok).toBe(true);
    expect(JSON.stringify(unchanged)).toBe(JSON.stringify(baseline));
  });

  it('round-trips effectId and stacks through export and import, and leaves old builds unchanged', () => {
    const fresh = effectInput({}, 2);
    const back = importBuild(exportBuild(fresh));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.input.rotation.steps[0]!.action.effectId).toBe('effect.fx-blight');
    expect(back.value.input.rotation.steps[0]!.action.stacks).toBe(2);
    expect(back.value.input.rotation.steps[0]!.action.skillId).toBeUndefined();

    const old = importBuild(exportBuild(input()));
    expect(old.ok).toBe(true);
    if (!old.ok) return;
    expect(old.value.input.rotation.steps[0]!.action.effectId).toBeUndefined();
    expect(old.value.input.rotation.steps[0]!.action.stacks).toBeUndefined();
    expect(old.value.input.rotation.steps[0]!.action.skillId).toBe('fx.hero.s1');
  });
});
