import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { CalcInput, GameData, Modifier } from '../../src/schema/types';

const BASELINE = ['echoset.fuxing-qu-an', 'echoset.xianmeng-zhaoshi', 'echoset.yinshi-huiguang'];

let data: GameData;

async function load() {
  data ??= await wuwaPlugin.loadData();
  return data;
}

function allMods(d: GameData): Modifier[] {
  return Object.values(d.echoSets).flatMap((s) => Object.values(s.pieces).flat());
}

describe('wiki echo-set layer', () => {
  it('keeps the three in-game baseline sets and adds the wiki layer to 37', async () => {
    const d = await load();
    expect(Object.keys(d.echoSets)).toHaveLength(37);
    for (const id of BASELINE) {
      expect(d.echoSets[id]?.provenance.sources.some((s) => s.kind === 'ingame'), id).toBe(true);
    }
  });

  it('wiki-derived sets are labelled secondary draft with an http source link', async () => {
    const d = await load();
    for (const s of Object.values(d.echoSets)) {
      if (BASELINE.includes(s.id)) continue;
      expect(s.provenance.sources.every((x) => x.kind === 'wiki-crosscheck'), s.id).toBe(true);
      expect(s.provenance.status, s.id).toBe('draft');
      expect(s.provenance.confidence, s.id).toBe('secondary');
      for (const src of s.provenance.sources) expect(src.url, s.id).toMatch(/^https:\/\//);
    }
  });

  it('every modifier target and tag is one the plugin actually offers', async () => {
    const d = await load();
    const stats = new Set((wuwaPlugin.statOptions ?? []).map((o) => o.value));
    const tags = new Set(wuwaPlugin.tags);
    for (const m of allMods(d)) {
      if (m.target === 'zone.bonus') {
        if (m.appliesTo === 'always') continue;
        const any = (m.appliesTo as { any?: string[] }).any ?? [];
        for (const t of any) expect(tags, `${m.id} -> ${t}`).toContain(t);
      } else if (m.target.startsWith('stat.')) {
        expect(stats, m.id).toContain(m.target.slice('stat.'.length));
      } else {
        throw new Error(`unexpected target ${m.target} on ${m.id}`);
      }
    }
  });

  it('piece thresholds are real set sizes and stacks are sane', async () => {
    const d = await load();
    for (const s of Object.values(d.echoSets)) {
      for (const key of Object.keys(s.pieces)) expect([1, 2, 3, 5], s.id).toContain(Number(key));
      for (const m of Object.values(s.pieces).flat()) {
        if (!m.stacks) continue;
        expect(m.stacks.max, m.id).toBeGreaterThanOrEqual(1);
        expect(m.stacks.default, m.id).toBeLessThanOrEqual(m.stacks.max);
      }
    }
  });

  it('conditional grants carry a toggle so the user can switch them off', async () => {
    const d = await load();
    for (const m of allMods(d)) {
      if (/（/.test(m.label)) expect(m.toggle, m.id).toBeDefined();
    }
  });
});

describe('wiki set bonuses reach the damage pipeline', () => {
  function withSet(setId: string, d: GameData): CalcInput {
    const input = wuwaPlugin.sampleInput!(d);
    return {
      ...input,
      main: {
        ...input.main,
        echoes: ['a', 'b', 'c', 'd', 'e'].map((n) => ({
          setId,
          cost: 1 as const,
          echoName: `fixture-${n}`,
          mainStats: [],
          subStats: [],
        })),
      },
    };
  }

  const bonusOf = (r: ReturnType<typeof evaluate>) => r.steps[0]!.zones.find((z) => z.key === 'bonus')!.value;

  it('a spectro 2-piece bonus adds exactly 0.10 to the bonus zone of a spectro action', async () => {
    const d = await load();
    const withSpectro = evaluate(wuwaPlugin, d, withSet('echoset.ci-jian-yong-zhu-zhi-guang', d));
    const control = evaluate(wuwaPlugin, d, withSet('echoset.bu-jue-yu-yin', d));
    expect(withSpectro.ok).toBe(true);
    expect(control.ok).toBe(true);
    expect(bonusOf(withSpectro) - bonusOf(control)).toBeCloseTo(0.1, 6);
  });
});