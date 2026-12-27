import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { characterRecordSchema, echoSetRecordSchema, weaponRecordSchema } from '../../src/schema/validate';
import type { CalcInput, GameData, Provenance } from '../../src/schema/types';

const DATA = join(__dirname, '..', '..', 'data', 'wuwa');
const ANNA = 'char.an-na';
const YANYU = 'weapon.w1582828759345307648';
const JIUCHI = 'weapon.w1584196849151541248';
const XUEJI = 'echoset.xue-ji-quan-yu-zhi-lu';
const XINHUAI = 'echoset.xin-huai-ming-ri-zhi-shi';

let cached: GameData | undefined;
async function load(): Promise<GameData> {
  cached ??= await wuwaPlugin.loadData();
  return cached;
}

function provenances(value: unknown, out: Provenance[] = []): Provenance[] {
  if (Array.isArray(value)) value.forEach((v) => provenances(v, out));
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.sources) && typeof o.gameVersion === 'string') out.push(o as unknown as Provenance);
    for (const v of Object.values(o)) provenances(v, out);
  }
  return out;
}

function annaInput(d: GameData, o: { skillId: string; hitLabel?: string; chain?: number; toggles?: string[]; echoes?: CalcInput['main']['echoes']; weaponId?: string; refine?: number }): CalcInput {
  return {
    gameId: 'wuwa',
    dataVersion: d.manifest.dataVersion,
    main: {
      characterId: ANNA,
      level: 90,
      chain: o.chain ?? 0,
      weaponId: o.weaponId ?? YANYU,
      weaponLevel: 90,
      refine: o.refine ?? 1,
      echoes: o.echoes ?? [],
    },
    teammates: [],
    enemy: { level: 90, res: { fusion: 0.1 } },
    rotation: {
      name: 'anna',
      steps: [{ action: { id: 'a', skillId: o.skillId, ...(o.hitLabel ? { hitLabel: o.hitLabel } : {}), skillLevel: 10 }, count: 1, toggles: o.toggles ?? [] }],
    },
    customModifiers: [],
  };
}

const zone = (r: ReturnType<typeof evaluate>, key: string) => r.steps[0]!.zones.find((z) => z.key === key)!.value;

describe('4.0 first batch: manifest pin and provenance', () => {
  it('manifest keeps the 3.8 data version and lists the new files', async () => {
    const d = await load();
    expect(d.manifest.dataVersion).toBe('3.8-m2-draft.5');
    const paths = d.manifest.files.map((f) => f.path);
    for (const p of ['characters/an-na.json', 'weapons/w1582828759345307648.json', 'weapons/w1584196849151541248.json', 'echo-sets/xue-ji-quan-yu-zhi-lu.json', 'echo-sets/xin-huai-ming-ri-zhi-shi.json']) {
      expect(paths, p).toContain(p);
    }
  });

  it('every provenance of the new records is gameVersion 4.0, wiki secondary draft', () => {
    for (const rel of ['characters/an-na.json', 'weapons/w1582828759345307648.json', 'weapons/w1584196849151541248.json', 'echo-sets/xue-ji-quan-yu-zhi-lu.json', 'echo-sets/xin-huai-ming-ri-zhi-shi.json']) {
      const list = provenances(JSON.parse(readFileSync(join(DATA, rel), 'utf8')));
      expect(list.length, rel).toBeGreaterThan(0);
      for (const p of list) {
        expect(p.gameVersion, rel).toBe('4.0');
        expect(p.status, rel).toBe('draft');
        expect(p.confidence, rel).toBe('secondary');
        expect(p.sources.every((s) => s.kind === 'wiki-crosscheck'), rel).toBe(true);
      }
    }
  });

  it('existing 3.8 records keep their own gameVersion', async () => {
    const d = await load();
    expect(d.characters['char.mo-ning']?.provenance.gameVersion).toBe('wiki 未标注');
  });
});

describe('4.0 first batch: 安娜 (non-恒谐部分)', () => {
  it('passes the character schema with fusion / rectifier and the six published breakpoints', async () => {
    const raw = JSON.parse(readFileSync(join(DATA, 'characters', 'an-na.json'), 'utf8'));
    expect(characterRecordSchema.safeParse(raw).success).toBe(true);
    const c = (await load()).characters[ANNA]!;
    expect(c.name).toBe('安娜');
    expect(c.element).toBe('fusion');
    expect(c.weaponType).toBe('rectifier');
    const lv = (k: 'hp' | 'atk' | 'def') => c.baseStats[k].points.map((p) => p.level);
    expect(lv('hp')).toEqual([1, 20, 40, 60, 80, 90]);
    expect(c.baseStats.hp.points.map((p) => p.value)).toEqual([979, 3199, 5501, 8457, 11412, 12237]);
    expect(c.baseStats.atk.points.map((p) => p.value)).toEqual([30, 100, 173, 269, 349, 375]);
    expect(c.baseStats.def.points.map((p) => p.value)).toEqual([98, 314, 539, 828, 1117, 1197]);
  });

  it('records the five damage tables with row-summed Lv1 / Lv10 multipliers', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.skills.map((s) => s.id)).toEqual(['char.an-na.basic', 'char.an-na.skill', 'char.an-na.circuit', 'char.an-na.liberation', 'char.an-na.intro']);
    const at = (id: string, hit: number, level: number) => c.skills.find((s) => s.id === id)!.hits[hit]!.mv.points.find((p) => p.level === level)!.value;
    expect(c.skills.map((s) => s.hits.length)).toEqual([14, 2, 4, 1, 1]);
    expect(at('char.an-na.basic', 0, 1)).toBeCloseTo(0.1926, 6);
    expect(at('char.an-na.basic', 1, 1)).toBeCloseTo(0.5953, 6); // 23.81%+17.86%*2
    expect(at('char.an-na.basic', 2, 10)).toBeCloseTo(3.58, 6); // 17.90%*20
    expect(at('char.an-na.skill', 0, 1)).toBeCloseTo(0.5855, 6);
    expect(at('char.an-na.liberation', 0, 1)).toBeCloseTo(4.8, 6);
    expect(at('char.an-na.liberation', 0, 10)).toBeCloseTo(9.5429, 6);
    expect(at('char.an-na.intro', 0, 1)).toBeCloseTo(0.6729, 6);
    for (const s of c.skills) {
      expect(s.scalesWith, s.id).toBe('atk');
      expect(s.mechanism, s.id).toBeUndefined();
      for (const h of s.hits) expect(h.mv.points.map((p) => p.level), s.id).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
  });

  it('does not ship the 恒谐响应·裁妄作蕊 row (multiplier base type unpublished)', async () => {
    const c = (await load()).characters[ANNA]!;
    const circuit = c.skills.find((s) => s.id === 'char.an-na.circuit')!;
    // remaining circuit rows: 震谐响应·裁妄作蕊, 繁欲烬身, 妄欲·月蚀, 妄欲·永夜
    expect(circuit.hits.map((h) => h.mv.points[0]!.value)).toEqual([11.3623, 1.0805, 6.4, 1.6].map((v) => expect.closeTo(v, 6)));
    const all = c.skills.flatMap((s) => s.hits.map((h) => h.mv.points[0]!.value));
    expect(all.some((v) => Math.abs(v - 1) < 1e-9)).toBe(false);
    expect(c.skills.some((s) => s.name.includes('恒谐'))).toBe(false);
  });

  it('models chain 1 / 3 / 5 multiplier grants and chain 4 attack; leaves state-based chains empty', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.chain.map((n) => n.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(c.chain[0]!.mvChanges.map((m) => m.hitLabel)).toEqual(['h5', 'h6', 'h7', 'h8', 'h9', 'h10']);
    expect(c.chain[0]!.mvChanges.every((m) => m.skillId === 'char.an-na.basic' && m.kind === 'multiplicative' && m.value === 1)).toBe(true);
    expect(c.chain[1]!.effects).toEqual([]);
    expect(c.chain[2]!.mvChanges).toEqual([
      { skillId: 'char.an-na.circuit', hitLabel: 'h3', kind: 'multiplicative', value: 0.8 },
      { skillId: 'char.an-na.circuit', hitLabel: 'h4', kind: 'multiplicative', value: 0.8 },
    ]);
    expect(c.chain[3]!.effects.map((e) => [e.target, e.value])).toEqual([['stat.atkPct', 0.2]]);
    expect(c.chain[4]!.mvChanges).toEqual([{ skillId: 'char.an-na.liberation', kind: 'multiplicative', value: 0.5 }]);
    expect(c.chain[5]!.effects).toEqual([]);
  });

  it('records ascension and inherent stat bonuses', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.passives.map((p) => [p.target, p.value])).toEqual([
      ['stat.hpPct', 0.12],
      ['stat.critRate', 0.08],
      ['stat.critRate', 0.012],
      ['stat.critRate', 0.028],
      ['stat.atkPct', 0.018],
      ['stat.atkPct', 0.042],
      ['stat.atkPct', 0.018],
      ['stat.atkPct', 0.042],
      ['stat.critRate', 0.012],
      ['stat.critRate', 0.028],
    ]);
  });

  it('chain 5 raises the liberation multiplier by 50% and chain 1 doubles a 黯月轮舞 hit', async () => {
    const d = await load();
    const base = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.liberation', chain: 4 }));
    const s5 = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.liberation', chain: 5 }));
    expect(base.ok && s5.ok).toBe(true);
    expect(zone(s5, 'mv') / zone(base, 'mv')).toBeCloseTo(1.5, 6);
    const b0 = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h5', chain: 0 }));
    const b1 = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h5', chain: 1 }));
    expect(zone(b1, 'mv') / zone(b0, 'mv')).toBeCloseTo(2, 6);
    const k0 = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h1', chain: 0 }));
    const k1 = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h1', chain: 1 }));
    expect(zone(k1, 'mv') / zone(k0, 'mv')).toBeCloseTo(1, 6);
  });
});

describe('4.0 first batch: weapons 魇欲 and 旧齿', () => {
  it('魇欲: 5-star rectifier panel and four modelled clauses per refine', async () => {
    const raw = JSON.parse(readFileSync(join(DATA, 'weapons', 'w1582828759345307648.json'), 'utf8'));
    expect(weaponRecordSchema.safeParse(raw).success).toBe(true);
    const w = (await load()).weapons[YANYU]!;
    expect(w.name).toBe('魇欲');
    expect(w.type).toBe('rectifier');
    expect(w.baseAtk.points).toEqual([{ level: 90, value: 587 }]);
    expect(w.subStat).toEqual({ stat: 'critRate', value: { points: [{ level: 90, value: 0.243 }] } });
    expect(w.passive.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(w.passive.map((p) => p.effects.map((e) => e.value))).toEqual([
      [0.12, 0.12, 0.24, 0.24],
      [0.15, 0.15, 0.3, 0.3],
      [0.18, 0.18, 0.36, 0.36],
      [0.21, 0.21, 0.42, 0.42],
      [0.24, 0.24, 0.48, 0.48],
    ]);
    const r1 = w.passive[0]!.effects;
    expect(r1.map((e) => e.target)).toEqual(['stat.atkPct', 'zone.bonus', 'zone.bonus', 'zone.bonus']);
    expect(r1[1]!.toggle).toBeDefined();
    expect(r1[2]!.toggle).toBeDefined();
    expect(r1[3]!.toggle).toBeDefined();
  });

  it('魇欲 rank 1: conditional basic-damage and team-damage toggles add to the bonus zone', async () => {
    const d = await load();
    const off = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h1' }));
    const on = evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.basic', hitLabel: 'h1', toggles: ['toggle.weapon.w1582828759345307648.r1.0-1', 'toggle.weapon.w1582828759345307648.r1.1-1'] }));
    expect(off.ok && on.ok).toBe(true);
    expect(zone(on, 'bonus') - zone(off, 'bonus')).toBeCloseTo(0.36, 6); // 普攻伤害 12% + 全队伤害 24%
  });

  it('旧齿: 4-star broadblade panel; unconditional liberation bonus, conditional clauses gated', async () => {
    const raw = JSON.parse(readFileSync(join(DATA, 'weapons', 'w1584196849151541248.json'), 'utf8'));
    expect(weaponRecordSchema.safeParse(raw).success).toBe(true);
    const w = (await load()).weapons[JIUCHI]!;
    expect(w.name).toBe('旧齿');
    expect(w.type).toBe('broadblade');
    expect(w.baseAtk.points).toEqual([{ level: 90, value: 462 }]);
    expect(w.subStat).toEqual({ stat: 'critRate', value: { points: [{ level: 90, value: 0.121 }] } });
    expect(w.passive.map((p) => p.effects[0]!.value)).toEqual([0.12, 0.15, 0.18, 0.21, 0.24]);
    for (const p of w.passive) {
      expect(p.effects[0]!.toggle).toBeUndefined();
      expect(p.effects[1]!.toggle).toBeDefined();
      expect(p.effects[1]!.stacks).toEqual({ max: 3, default: 0 });
      expect(p.effects[1]!.appliesTo).toEqual({ any: ['liberation'] });
      expect(p.effects[2]!.toggle).toBeDefined();
      expect(p.effects[2]!.value).toBe(1);
    }
  });
});

describe('4.0 first batch: echo sets (2-piece only)', () => {
  it('血棘权欲之路 2-piece is fusion bonus +10%; 心怀明日之誓 2-piece is healing bonus +10%; no 5-piece recorded', async () => {
    for (const f of ['xue-ji-quan-yu-zhi-lu', 'xin-huai-ming-ri-zhi-shi']) {
      const raw = JSON.parse(readFileSync(join(DATA, 'echo-sets', f + '.json'), 'utf8'));
      expect(echoSetRecordSchema.safeParse(raw).success, f).toBe(true);
    }
    const d = await load();
    const a = d.echoSets[XUEJI]!;
    const b = d.echoSets[XINHUAI]!;
    expect(a.name).toBe('血棘权欲之路');
    expect(b.name).toBe('心怀明日之誓');
    expect(Object.keys(a.pieces)).toEqual(['2']);
    expect(Object.keys(b.pieces)).toEqual(['2']);
    expect(a.pieces[2]!.map((e) => [e.target, e.value, e.appliesTo])).toEqual([['zone.bonus', 0.1, { any: ['element:fusion'] }]]);
    expect(b.pieces[2]!.map((e) => [e.target, e.value])).toEqual([['stat.healingBonus', 0.1]]);
  });

  it('血棘权欲之路 2-piece adds 0.10 to the bonus zone of a fusion action; 心怀明日之誓 does not change damage', async () => {
    const d = await load();
    const echoes = (setId: string, n: number) => Array.from({ length: n }, (_, i) => ({ setId, cost: 1 as const, echoName: 'fixture-' + i, mainStats: [], subStats: [] }));
    const run = (setId?: string, n = 0) => evaluate(wuwaPlugin, d, annaInput(d, { skillId: 'char.an-na.liberation', echoes: setId ? echoes(setId, n) : [] }));
    const none = run();
    const two = run(XUEJI, 2);
    const heal = run(XINHUAI, 2);
    expect(none.ok && two.ok && heal.ok).toBe(true);
    expect(zone(two, 'bonus') - zone(none, 'bonus')).toBeCloseTo(0.1, 6);
    expect(heal.totalNoCrit).toBeCloseTo(none.totalNoCrit, 6);
  });
});
