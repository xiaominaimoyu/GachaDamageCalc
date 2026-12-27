// Shipped Lv90 电磁 record. Community values marked secondary / draft / unverified.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { effectRecordSchema } from '../../src/schema/validate';
import type { GameData } from '../../src/schema/types';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { gameData, hero, input, member } from '../helpers/builders';
import { calc, zoneValue } from '../helpers/calc';

const ID = 'effect.electro-flare';
const VALUES: [number, number][] = [
  [1, 1837],
  [2, 3330.481],
  [3, 4823.962],
  [4, 6317.443],
  [5, 7810.924],
  [6, 9304.405],
  [7, 10797.886],
  [8, 12291.367],
  [9, 13784.848],
  [10, 15278.329],
];

function withEffects(shipped: GameData): GameData {
  return { ...gameData([hero()]), effects: shipped.effects, manifest: shipped.manifest };
}

function effectInput(stacks: number, extra: Parameters<typeof input>[0] = {}) {
  return input({
    main: member(),
    enemy: { level: 90, res: { electro: 0 } },
    rotation: {
      name: 'r',
      steps: [{ action: { id: 'a', effectId: ID, skillLevel: 10, stacks }, count: 1, toggles: [] }],
    },
    ...extra,
  });
}

describe('shipped Lv90 电磁 record', () => {
  it('loads the record with secondary / draft provenance and passes the effect schema', async () => {
    const shipped = await wuwaPlugin.loadData();
    const rec = shipped.effects![ID]!;
    expect(rec.name).toBe('电磁');
    expect(rec.element).toBe('electro');
    expect(effectRecordSchema.safeParse(rec).success).toBe(true);
    expect(rec.provenance.confidence).toBe('secondary');
    expect(rec.provenance.status).toBe('draft');
    expect(rec.provenance.placeholder).toBeUndefined();
    expect(rec.provenance.sources.every((s) => s.kind === 'forum-crosscheck')).toBe(true);
    expect(rec.fixedBase.points).toEqual([{ level: 90, value: 1837 }]);
  });

  it('records exactly Lv90 stacks 1–10 with the exact pre-mitigation values', async () => {
    const shipped = await wuwaPlugin.loadData();
    const rec = shipped.effects![ID]!;
    expect(rec.stackBase.points.map((p) => [p.stacks, p.value])).toEqual(VALUES);
    expect(rec.stackBase.points.some((p) => p.stacks >= 11)).toBe(false);
    expect(rec.fixedBase.points.map((p) => p.level)).toEqual([90]);
    expect(rec).not.toHaveProperty('maxStacks');
  });

  it('discloses the 0.0484% cross-check, unverified independence and the unused formula-page coefficient', async () => {
    const shipped = await wuwaPlugin.loadData();
    const notes = shipped.effects![ID]!.provenance.sources.map((s) => s.note ?? '').join('\n');
    expect(notes).toContain('0.0484%');
    expect(notes).toContain('上游是否独立未完全核实');
    expect(notes).toContain('冲突来源，不采用');
    expect(notes).toContain('电磁系数 1');
  });

  it('manifest lists the new file with a matching SHA-256 and keeps dataVersion', async () => {
    const shipped = await wuwaPlugin.loadData();
    expect(shipped.manifest.dataVersion).toBe('3.8-m2-draft.5');
    expect(shipped.manifest.files).toHaveLength(239);
    const entry = shipped.manifest.files.find((f) => f.path === 'effects/electro-flare.json');
    const bytes = readFileSync(join(__dirname, '..', '..', 'data', 'wuwa', 'effects', 'electro-flare.json'));
    expect(entry?.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it.each(VALUES)('Lv90 × %i stacks yields the recorded base with F30', async (stacks, value) => {
    const data = withEffects(await wuwaPlugin.loadData());
    const r = calc(effectInput(stacks), data);
    expect(r.ok).toBe(true);
    expect(zoneValue(r, 'base')).toBeCloseTo(value, 9);
    expect(r.warnings.some((w) => w.startsWith('F30'))).toBe(true);
    expect(r.steps[0]!.zones.find((z) => z.key === 'base')!.expr!.endsWith('（未核实）')).toBe(true);
  });

  it.each([11, 12, 16])('unrecorded stack %i reports base.stacks-missing and is not interpolated', async (stacks) => {
    const data = withEffects(await wuwaPlugin.loadData());
    const r = calc(effectInput(stacks), data);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);
    expect(r.steps).toEqual([]);
  });

  it.each([1, 80, 89])('main character level %i reports base.level-missing', async (level) => {
    const data = withEffects(await wuwaPlugin.loadData());
    const r = calc(effectInput(1, { main: member({ level }) }), data);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === 'base.level-missing')).toBe(true);
    expect(r.steps).toEqual([]);
  });
});
