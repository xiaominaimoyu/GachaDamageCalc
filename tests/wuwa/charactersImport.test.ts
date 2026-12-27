import { describe, expect, it } from 'vitest';
import { evaluate, matchTarget } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { CalcInput, GameData } from '../../src/schema/types';

const BASELINE = ['char.hsin', 'char.jinhsi', 'char.shorekeeper'];
const BREAKPOINTS = [1, 20, 40, 50, 60, 70, 80, 90];

let data: GameData;
async function load() {
  data ??= await wuwaPlugin.loadData();
  return data;
}

describe('wiki character layer (batches 1-6)', () => {
  it('keeps the three in-game baseline characters and adds sixty-two wiki characters', async () => {
    const d = await load();
    expect(Object.keys(d.characters)).toHaveLength(66);
    for (const id of BASELINE) {
      expect(d.characters[id]?.provenance.sources.some((s) => s.kind === 'ingame'), id).toBe(true);
    }
  });

  it('wiki characters are secondary draft with an http link and a known element', async () => {
    const d = await load();
    for (const c of Object.values(d.characters)) {
      if (BASELINE.includes(c.id)) continue;
      expect(c.provenance.sources.every((s) => s.kind === 'wiki-crosscheck'), c.id).toBe(true);
      expect(c.provenance.status, c.id).toBe('draft');
      expect(c.provenance.confidence, c.id).toBe('secondary');
      expect(wuwaPlugin.tags, c.id).toContain(`element:${c.element}`);
      for (const s of c.provenance.sources) expect(s.url, c.id).toMatch(/^https:\/\//);
    }
  });

  it('records only published breakpoints (some wiki cells are empty); span covers 1-90', async () => {
    const d = await load();
    for (const c of Object.values(d.characters)) {
      if (BASELINE.includes(c.id)) continue;
      for (const key of ['hp', 'atk', 'def'] as const) {
        const levels = c.baseStats[key].points.map((p) => p.level);
        expect(levels.length, `${c.id}.${key}`).toBeGreaterThanOrEqual(2);
        expect(levels[0], `${c.id}.${key}`).toBe(1);
        expect(levels.at(-1), `${c.id}.${key}`).toBe(90);
        for (const l of levels) expect(BREAKPOINTS, `${c.id}.${key}@${l}`).toContain(l);
        expect([...levels].sort((a, b) => a - b), `${c.id}.${key}`).toEqual(levels);
      }
    }
  });

  it('scaling basis follows the motion-cell suffix, not HP-cost wording', async () => {
    const d = await load();
    const expectBasis: Record<string, string> = {
      'char.yuan-wu': 'def',
      'char.tao-qi': 'def',
      'char.bai-zhi': 'hp',
      'char.dan-jin': 'atk',
      'char.chang-li': 'atk',
      'char.sui-sui': 'hp',
      'char.qian-xiao': 'atk',
      'char.li-li': 'hp',
      'char.ka-ti-xi-ya': 'hp',
    };
    for (const [id, basis] of Object.entries(expectBasis)) {
      const c = d.characters[id];
      expect(c, id).toBeDefined();
      for (const s of c!.skills) expect(s.scalesWith, `${id}.${s.id}`).toBe(basis);
    }
  });

  it('interpolation covers 1-90 but never extrapolates past the recorded span', async () => {
    const d = await load();
    const { lookupInterpolated } = await import('../../src/schema/sparse');
    for (const c of Object.values(d.characters)) {
      if (BASELINE.includes(c.id)) continue;
      expect(lookupInterpolated(c.baseStats.atk, 45)?.interpolated).toBe(true);
      expect(lookupInterpolated(c.baseStats.atk, 90)?.interpolated).toBe(false);
      expect(lookupInterpolated(c.baseStats.atk, 91)).toBeUndefined();
      expect(lookupInterpolated(c.baseStats.atk, 0)).toBeUndefined();
    }
  });

  it('chain nodes are 1-6 and every modifier target is collected by a zone', async () => {
    const d = await load();
    for (const c of Object.values(d.characters)) {
      if (BASELINE.includes(c.id)) continue;
      expect(c.chain.map((n) => n.index), c.id).toEqual([1, 2, 3, 4, 5, 6]);
      const mods = [...c.passives, ...c.chain.flatMap((n) => n.effects)];
      for (const m of mods) {
        const collected = wuwaPlugin.zones.some((z) => z.collect.some((p) => matchTarget(p, m.target)));
        expect(collected, `${m.id} -> ${m.target}`).toBe(true);
      }
      for (const n of c.chain) {
        for (const mv of n.mvChanges) expect(c.skills.some((s) => s.id === mv.skillId), mv.skillId).toBe(true);
      }
    }
  });
});

describe('wiki characters evaluate end-to-end at an interpolated level', () => {
  it('every wiki character produces a finite damage with no errors at level 45, chain 6', async () => {
    const d = await load();
    for (const c of Object.values(d.characters)) {
      if (BASELINE.includes(c.id)) continue;
      // Skill tables whose multiplier basis has no published source are deferred, so there is nothing to evaluate.
      if (c.skills.length === 0) continue;
      const weapon = Object.values(d.weapons).find((w) => w.type === c.weaponType && w.id.startsWith('weapon.w'));
      expect(weapon, `${c.id} needs a ${c.weaponType}`).toBeDefined();
      const input: CalcInput = {
        gameId: 'wuwa',
        dataVersion: d.manifest.dataVersion,
        main: { characterId: c.id, level: 45, chain: 6, weaponId: weapon!.id, weaponLevel: 90, refine: 1, echoes: [] },
        teammates: [],
        enemy: { level: 90, res: { [c.element]: 0 } },
        rotation: {
          name: 'smoke',
          steps: [{ action: { id: 'a', skillId: c.skills[0]!.id, skillLevel: 10 }, count: 1, toggles: [] }],
        },
        customModifiers: [],
      };
      const r = evaluate(wuwaPlugin, d, input);
      expect(r.issues.filter((i) => i.level === 'error'), c.id).toEqual([]);
      expect(r.ok, c.id).toBe(true);
      expect(Number.isFinite(r.totalNoCrit), c.id).toBe(true);
      expect(r.totalNoCrit, c.id).toBeGreaterThan(0);
      expect(r.issues.some((i) => i.code === 'base.interpolated'), c.id).toBe(true);
    }
  });
});