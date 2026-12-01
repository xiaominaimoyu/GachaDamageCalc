import { describe, expect, it } from 'vitest';
import { matchTarget } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { GameData } from '../../src/schema/types';

const BASELINE = ['weapon.ages-of-harvest', 'weapon.blooming-jadehaven', 'weapon.stellar-symphony'];

let data: GameData;
async function load() {
  data ??= await wuwaPlugin.loadData();
  return data;
}

describe('wiki weapon layer', () => {
  it('keeps the three in-game baseline weapons and adds the wiki layer to 128', async () => {
    const d = await load();
    expect(Object.keys(d.weapons)).toHaveLength(128);
    for (const id of BASELINE) {
      expect(d.weapons[id]?.provenance.sources.some((s) => s.kind === 'ingame'), id).toBe(true);
    }
  });

  it('wiki weapons are secondary draft with an http link and a known type', async () => {
    const d = await load();
    const types = new Set(['broadblade', 'swiftblade', 'pistols', 'gauntlets', 'rectifier']);
    for (const w of Object.values(d.weapons)) {
      if (BASELINE.includes(w.id)) continue;
      expect(w.provenance.sources.every((s) => s.kind === 'wiki-crosscheck'), w.id).toBe(true);
      expect(w.provenance.status, w.id).toBe('draft');
      expect(w.provenance.confidence, w.id).toBe('secondary');
      expect(types, w.id).toContain(w.type);
      for (const s of w.provenance.sources) expect(s.url, w.id).toMatch(/^https:\/\//);
    }
  });

  it('records the published level-90-only panel honestly (single point, no invented curve)', async () => {
    const d = await load();
    for (const w of Object.values(d.weapons)) {
      if (BASELINE.includes(w.id)) continue;
      expect(w.baseAtk.points, w.id).toEqual([{ level: 90, value: expect.any(Number) }]);
      expect(w.subStat.value.points, w.id).toEqual([{ level: 90, value: expect.any(Number) }]);
    }
  });

  it('every refine rank 1-5 is present and its modifiers use offered stats / tags', async () => {
    const d = await load();
    const stats = new Set((wuwaPlugin.statOptions ?? []).map((o) => o.value));
    const tags = new Set(wuwaPlugin.tags);
    for (const w of Object.values(d.weapons)) {
      // Baseline weapons record only the refine rank the user actually runs.
      if (!BASELINE.includes(w.id)) expect(w.passive.map((p) => p.rank), w.id).toEqual([1, 2, 3, 4, 5]);
      expect(stats, w.id).toContain(w.subStat.stat);
      for (const p of w.passive) {
        for (const m of p.effects) {
          const collected = wuwaPlugin.zones.some((z) => z.collect.some((pat) => matchTarget(pat, m.target)));
          expect(collected, `${m.id} -> ${m.target}`).toBe(true);
          if (m.target === 'zone.bonus' && m.appliesTo !== 'always') {
            for (const t of (m.appliesTo as { any?: string[] }).any ?? []) expect(tags, m.id).toContain(t);
          }
          if (m.target.startsWith('stat.')) expect(stats, m.id).toContain(m.target.slice('stat.'.length));
        }
      }
    }
  });

  it('refine values are monotonic non-decreasing across ranks for the same modifier slot', async () => {
    const d = await load();
    for (const w of Object.values(d.weapons)) {
      if (BASELINE.includes(w.id)) continue;
      const slots = new Map<string, number[]>();
      for (const p of w.passive) {
        for (const m of p.effects) {
          const slot = m.id.replace(/\.r\d\./, '.rX.');
          slots.set(slot, [...(slots.get(slot) ?? []), m.value]);
        }
      }
      for (const [slot, values] of slots) {
        const sorted = [...values].sort((a, b) => a - b);
        expect(values, `${w.id} ${slot}`).toEqual(sorted);
      }
    }
  });
});