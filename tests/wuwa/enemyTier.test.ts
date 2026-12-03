// 敌人档位查表。表内是夹具，不是震谐实测基数。缺省档位字段时直伤仍走面板。
import { describe, expect, it } from 'vitest';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import { calcInputSchema, characterRecordSchema } from '../../src/schema/validate';
import type { SkillRecord } from '../../src/schema/types';
import { gameData, hero, input, member, skill } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const tierTable = { points: [{ tier: 1, value: 100 }, { tier: 3, value: 400 }] };

function tierSkill(): SkillRecord {
  const s = skill({ id: 'fx.tier.s1', mechanism: 'resonance' });
  (s as SkillRecord & { tierBase?: typeof tierTable }).tierBase = tierTable;
  return s;
}

function withEnemyTier(tier?: number) {
  const i = input({
    main: member({ characterId: 'fx.tier' }),
    rotation: {
      name: 'r',
      steps: [{ action: { id: 'a', skillId: 'fx.tier.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }],
    },
  });
  if (tier !== undefined) (i.enemy as { tier?: number }).tier = tier;
  return i;
}

describe('enemy tier base', () => {
  it('keeps parsing an enemy and a skill that omit the new fields', () => {
    expect(calcInputSchema.safeParse(input()).success).toBe(true);
    expect(characterRecordSchema.safeParse(hero()).success).toBe(true);
    const enemy = JSON.parse(JSON.stringify(input())) as { enemy: { tier?: number } };
    enemy.enemy.tier = 3;
    expect(calcInputSchema.safeParse(enemy).success).toBe(true);
    const record = JSON.parse(JSON.stringify(hero())) as { skills: { tierBase?: typeof tierTable }[] };
    record.skills[0]!.tierBase = tierTable;
    expect(characterRecordSchema.safeParse(record).success).toBe(true);
  });

  it('rejects a non-integer tier and an empty tier table', () => {
    const enemy = JSON.parse(JSON.stringify(input())) as { enemy: { tier?: number } };
    enemy.enemy.tier = 1.5;
    expect(calcInputSchema.safeParse(enemy).success).toBe(false);
    const record = JSON.parse(JSON.stringify(hero())) as { skills: { tierBase?: { points: unknown[] } }[] };
    record.skills[0]!.tierBase = { points: [] };
    expect(characterRecordSchema.safeParse(record).success).toBe(false);
  });

  it('ignores an enemy tier on a direct skill that has no tier table', () => {
    const plain = calc();
    const marked = input();
    (marked.enemy as { tier?: number }).tier = 3;
    expect(calc(marked).totalExpected).toBeCloseTo(plain.totalExpected, 9);
  });

  it('uses the exact tier row instead of the panel or a neighbour row', () => {
    const data = gameData([hero({ id: 'fx.tier', skills: [tierSkill()] })]);
    const r = calc(withEnemyTier(3), data);
    expect(r.ok).toBe(true);
    expect(zoneValue(r, 'base')).toBeCloseTo(400, 9);
    expect(r.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    const low = calc(withEnemyTier(1), data);
    expect(zoneValue(low, 'base')).toBeCloseTo(100, 9);
  });

  it('rejects a repeated tier instead of keeping the first row', () => {
    const record = JSON.parse(JSON.stringify(hero())) as {
      skills: { tierBase?: { points: { tier: number; value: number }[] } }[];
    };
    record.skills[0]!.tierBase = { points: [{ tier: 1, value: 100 }, { tier: 1, value: 999 }] };
    expect(characterRecordSchema.safeParse(record).success).toBe(false);
  });

  it('rejects a skill that has both tierBase and fixedBase', () => {
    const record = JSON.parse(JSON.stringify(hero())) as {
      skills: { fixedBase?: { points: { level: number; value: number }[] }; tierBase?: typeof tierTable }[];
    };
    record.skills[0]!.fixedBase = { points: [{ level: 90, value: 50 }] };
    record.skills[0]!.tierBase = tierTable;
    expect(characterRecordSchema.safeParse(record).success).toBe(false);
  });

  it('rejects enemy tier 0 and 100, and the same bounds on a tier row', () => {
    for (const tier of [0, 100]) {
      const enemy = JSON.parse(JSON.stringify(input())) as { enemy: { tier?: number } };
      enemy.enemy.tier = tier;
      expect(calcInputSchema.safeParse(enemy).success, `enemy ${tier}`).toBe(false);
      const record = JSON.parse(JSON.stringify(hero())) as {
        skills: { tierBase?: { points: { tier: number; value: number }[] } }[];
      };
      record.skills[0]!.tierBase = { points: [{ tier, value: 10 }] };
      expect(characterRecordSchema.safeParse(record).success, `row ${tier}`).toBe(false);
    }
  });

  it('keeps enemy.tier across export and import', () => {
    const i = input();
    (i.enemy as { tier?: number }).tier = 4;
    const back = importBuild(exportBuild(i));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.value.input.enemy.tier).toBe(4);
  });

  it('errors when the tier is missing or not in the table, without interpolating', () => {
    const data = gameData([hero({ id: 'fx.tier', skills: [tierSkill()] })]);
    const missing = calc(withEnemyTier(), data);
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((i) => i.code === 'base.tier-missing')).toBe(true);
    const gap = calc(withEnemyTier(2), data);
    expect(gap.ok).toBe(false);
    expect(gap.issues.some((i) => i.code === 'base.tier-missing')).toBe(true);
    expect(gap.issues.some((i) => i.code === 'base.level-missing')).toBe(false);
  });
});
