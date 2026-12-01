import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { substatTableSchema } from '../../src/schema/validate';
import type { SubstatTable } from '../../src/schema/types';

const raw = JSON.parse(readFileSync(join(__dirname, '..', '..', 'data', 'wuwa', 'substats.json'), 'utf8'));
const table: SubstatTable = substatTableSchema.parse(raw);

/** The disclosure rounds to four decimal places of a percent, so sums are not exactly 1. */
const SUM_TOLERANCE = 1e-4;

describe('substat ladder table', () => {
  it('parses under the strict schema and is labelled as a disclosure, not an in-game reading', () => {
    expect(table.provenance.sources.every((s) => s.kind === 'official-disclosure')).toBe(true);
    expect(table.provenance.status).toBe('draft');
    expect(table.provenance.confidence).toBe('secondary');
  });

  it('covers exactly the 13 published substat types', () => {
    expect(table.types).toHaveLength(13);
    expect(new Set(table.types.map((t) => t.stat)).size).toBe(13);
  });

  it('every ladder stat is enterable in the plugin stat options', () => {
    const offered = new Set((wuwaPlugin.statOptions ?? []).map((o) => o.value));
    for (const t of table.types) expect(offered, t.stat).toContain(t.stat);
  });

  it.each(table.types.map((t) => [t.stat, t] as const))('%s rolls sum to 1 within disclosure rounding', (_stat, t) => {
    const sum = t.rolls.reduce((a, r) => a + r.p, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(SUM_TOLERANCE);
  });

  it.each(table.types.map((t) => [t.stat, t] as const))('%s has ascending distinct rolls', (_stat, t) => {
    const values = t.rolls.map((r) => r.value);
    expect(new Set(values).size).toBe(values.length);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('flat types are the three fixed-value stats and carry absolute numbers', () => {
    const flat = table.types.filter((t) => t.unit === 'flat').map((t) => t.stat);
    expect(flat.sort()).toEqual(['atkFlat', 'defFlat', 'hpFlat']);
    for (const t of table.types.filter((x) => x.unit === 'flat')) {
      for (const r of t.rolls) expect(r.value).toBeGreaterThanOrEqual(1);
    }
  });

  it('percentage types stay below 1 so they are decimals, not percent numbers', () => {
    for (const t of table.types.filter((x) => x.unit === 'pct')) {
      for (const r of t.rolls) expect(r.value).toBeLessThan(1);
    }
  });

  it('matches the published crit ladders', () => {
    const rate = table.types.find((t) => t.stat === 'critRate')!;
    expect(rate.rolls.map((r) => r.value)).toEqual([0.063, 0.069, 0.075, 0.081, 0.087, 0.093, 0.099, 0.105]);
    expect(rate.rolls.map((r) => r.p)).toEqual([0.233333, 0.233333, 0.233333, 0.08, 0.08, 0.08, 0.03, 0.03]);
    const dmg = table.types.find((t) => t.stat === 'critDmg')!;
    expect(dmg.rolls.map((r) => r.value)).toEqual([0.126, 0.138, 0.15, 0.162, 0.174, 0.186, 0.198, 0.21]);
  });

  it('matches the published fixed-attack ladder, which is weighted to the middle', () => {
    const atk = table.types.find((t) => t.stat === 'atkFlat')!;
    expect(atk.rolls).toEqual([
      { value: 30, p: 0.067961 },
      { value: 40, p: 0.524272 },
      { value: 50, p: 0.378641 },
      { value: 60, p: 0.029126 },
    ]);
  });

  it('defence bonus uses its own ladder, distinct from attack and HP bonus', () => {
    const def = table.types.find((t) => t.stat === 'defPct')!;
    const atk = table.types.find((t) => t.stat === 'atkPct')!;
    expect(def.rolls.map((r) => r.value)).toEqual([0.081, 0.09, 0.1, 0.109, 0.118, 0.128, 0.138, 0.147]);
    expect(def.rolls.map((r) => r.value)).not.toEqual(atk.rolls.map((r) => r.value));
  });
});

describe('substat appearance probability', () => {
  it('follows P = 1 / (13 - activated) for the tuner', () => {
    expect(table.appearance.byActivated.map((r) => r.count)).toEqual([0, 1, 2, 3, 4]);
    for (const row of table.appearance.byActivated) {
      expect(Math.abs(row.p - 1 / (13 - row.count))).toBeLessThan(SUM_TOLERANCE);
    }
  });

  it('follows P = 1 / (13 - locked) for the reconstructor, locked + rerolled = 5', () => {
    expect(table.appearance.byLocked.map((r) => r.locked)).toEqual([1, 2, 3, 4]);
    for (const row of table.appearance.byLocked) {
      expect(row.locked + row.rerolled).toBe(5);
      expect(Math.abs(row.p - 1 / (13 - row.locked))).toBeLessThan(SUM_TOLERANCE);
    }
  });

  it('a fully upgraded echo has five substats, so no row locks all five', () => {
    for (const row of table.appearance.byLocked) expect(row.locked).toBeLessThan(5);
  });
});