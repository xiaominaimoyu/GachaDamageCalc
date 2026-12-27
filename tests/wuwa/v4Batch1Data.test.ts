import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { characterRecordSchema, echoSetRecordSchema, weaponRecordSchema } from '../../src/schema/validate';
import type { CalcInput, CharacterRecord, GameData, Provenance, SkillRecord } from '../../src/schema/types';

const DATA = join(__dirname, '..', '..', 'data', 'wuwa');
const ANNA = 'char.an-na';
const YANYU = 'weapon.w1582828759345307648';
const JIUCHI = 'weapon.w1584196849151541248';
const XUEJI = 'echoset.xue-ji-quan-yu-zhi-lu';
const XINHUAI = 'echoset.xin-huai-ming-ri-zhi-shi';
const NEW_FILES = [
  'characters/an-na.json',
  'weapons/w1582828759345307648.json',
  'weapons/w1584196849151541248.json',
  'echo-sets/xue-ji-quan-yu-zhi-lu.json',
  'echo-sets/xin-huai-ming-ri-zhi-shi.json',
];

let cached: GameData | undefined;
async function load(): Promise<GameData> {
  cached ??= await wuwaPlugin.loadData();
  return cached;
}

const readJson = (rel: string) => JSON.parse(readFileSync(join(DATA, rel), 'utf8')) as Record<string, unknown>;

function provenances(value: unknown, out: Provenance[] = []): Provenance[] {
  if (Array.isArray(value)) value.forEach((v) => provenances(v, out));
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.sources) && typeof o.gameVersion === 'string') out.push(o as unknown as Provenance);
    for (const v of Object.values(o)) provenances(v, out);
  }
  return out;
}

function mechanisms(value: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) value.forEach((v) => mechanisms(v, out));
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if ('mechanism' in o) out.push(o.mechanism);
    for (const v of Object.values(o)) mechanisms(v, out);
  }
  return out;
}

// 安可：热熔 / 音感仪，用作武器与套装进入计算流程的载体（安娜的技能倍率表暂缓录入）。
const CARRIER = 'char.an-ke';

function carrierInput(d: GameData, o: { dmgType?: string; toggles?: string[]; echoes?: CalcInput['main']['echoes']; weaponId?: string; skillId?: string; hitLabel?: string; characterId?: string }): CalcInput {
  const characterId = o.characterId ?? CARRIER;
  const c = d.characters[characterId]!;
  const skill = o.skillId ? c.skills.find((s) => s.id === o.skillId)! : (c.skills.find((s) => s.dmgType === (o.dmgType ?? 'basic')) ?? c.skills[0]!);
  return {
    gameId: 'wuwa',
    dataVersion: d.manifest.dataVersion,
    main: {
      characterId,
      level: 90,
      chain: 0,
      weaponId: o.weaponId ?? YANYU,
      weaponLevel: 90,
      refine: 1,
      echoes: o.echoes ?? [],
    },
    teammates: [],
    enemy: { level: 90, res: { fusion: 0.1 } },
    rotation: {
      name: 'carrier',
      steps: [{ action: { id: 'a', skillId: skill.id, ...(o.hitLabel ? { hitLabel: o.hitLabel } : {}), skillLevel: 10 }, count: 1, toggles: o.toggles ?? [] }],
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
    for (const p of NEW_FILES) expect(paths, p).toContain(p);
  });

  it('every provenance of the new records is gameVersion 4.0, wiki secondary draft, from the 库街区 wiki or official domains', () => {
    for (const rel of NEW_FILES) {
      const list = provenances(readJson(rel));
      expect(list.length, rel).toBeGreaterThan(0);
      for (const p of list) {
        expect(p.gameVersion, rel).toBe('4.0');
        expect(p.status, rel).toBe('draft');
        expect(p.confidence, rel).toBe('secondary');
        expect(p.sources.every((s) => s.kind === 'wiki-crosscheck'), rel).toBe(true);
        for (const s of p.sources) {
          expect(s.url, rel).toBeDefined();
          expect(['wiki.kurobbs.com', 'mc.kurogames.com', 'wutheringwaves.kurogames.com'], rel).toContain(new URL(s.url!).hostname);
        }
      }
    }
  });

  it('existing 3.8 records keep their own gameVersion', async () => {
    const d = await load();
    expect(d.characters['char.mo-ning']?.provenance.gameVersion).toBe('wiki 未标注');
  });

  it('schema rejects unknown fields on copies of the new records (fixtures stay in this test)', () => {
    const anna = readJson('characters/an-na.json');
    expect(characterRecordSchema.safeParse(anna).success).toBe(true);
    expect(characterRecordSchema.safeParse({ ...anna, rarity: 5 }).success).toBe(false);
    expect(characterRecordSchema.safeParse({ ...anna, baseStats: { ...(anna.baseStats as object), critRate: 0.05 } }).success).toBe(false);
    for (const f of ['weapons/w1582828759345307648.json', 'weapons/w1584196849151541248.json']) {
      const w = readJson(f);
      expect(weaponRecordSchema.safeParse(w).success, f).toBe(true);
      expect(weaponRecordSchema.safeParse({ ...w, rarity: 5 }).success, f).toBe(false);
    }
    for (const f of ['echo-sets/xue-ji-quan-yu-zhi-lu.json', 'echo-sets/xin-huai-ming-ri-zhi-shi.json']) {
      const s = readJson(f);
      expect(echoSetRecordSchema.safeParse(s).success, f).toBe(true);
      expect(echoSetRecordSchema.safeParse({ ...s, rarity: 5 }).success, f).toBe(false);
    }
  });
});

describe('4.0 first batch: 安娜 (non-恒谐部分)', () => {
  it('passes the character schema with fusion / rectifier and the six published breakpoints', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.name).toBe('安娜');
    expect(c.element).toBe('fusion');
    expect(c.weaponType).toBe('rectifier');
    for (const k of ['hp', 'atk', 'def'] as const) expect(c.baseStats[k].points.map((p) => p.level), k).toEqual([1, 20, 40, 60, 80, 90]);
    expect(c.baseStats.hp.points.map((p) => p.value)).toEqual([979, 3199, 5501, 8457, 11412, 12237]);
    expect(c.baseStats.atk.points.map((p) => p.value)).toEqual([30, 100, 173, 269, 349, 375]);
    expect(c.baseStats.def.points.map((p) => p.value)).toEqual([98, 314, 539, 828, 1117, 1197]);
  });

  it('defers every skill table: the wiki gives no public multiplier basis, so nothing is inferred as atk', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.skills).toEqual([]);
    const text = JSON.stringify(readJson('characters/an-na.json'));
    expect(text).not.toContain('scalesWith');
    expect(text).not.toContain('按 ATK 假设');
  });

  it('ships neither 恒谐响应 nor 震谐响应, and no mechanism field at all', async () => {
    const raw = readJson('characters/an-na.json');
    const c = (await load()).characters[ANNA]!;
    expect(c.skills.some((s) => /恒谐|震谐|裁妄作蕊/.test(s.name))).toBe(false);
    expect(mechanisms(raw)).toEqual([]);
    expect(JSON.stringify(raw)).not.toContain('hengxie');
    expect(c.skills.flatMap((s) => s.hits).some((h) => h.mv.points.some((p) => Math.abs(p.value - 11.3623) < 1e-9))).toBe(false);
  });

  it('keeps chain nodes 1-6, records only chain 4 attack +20%, and has no mvChanges pointing anywhere', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.chain.map((n) => n.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(c.chain[3]!.effects.map((e) => [e.target, e.value])).toEqual([['stat.atkPct', 0.2]]);
    for (const n of c.chain) {
      expect(n.mvChanges, 'chain ' + n.index).toEqual([]);
      if (n.index !== 4) expect(n.effects, 'chain ' + n.index).toEqual([]);
    }
    const ids = new Set(c.skills.map((s) => s.id));
    for (const n of c.chain) for (const mv of n.mvChanges as { skillId: string }[]) expect(ids.has(mv.skillId)).toBe(true);
  });

  it('records crit ascension and inherent stat bonuses, and defers the conflicting +12% ascension bonus', async () => {
    const c = (await load()).characters[ANNA]!;
    expect(c.passives.map((p) => [p.target, p.value])).toEqual([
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
    expect(c.passives.some((p) => p.label.startsWith('突破加成') && (p.target === 'stat.hpPct' || p.target === 'stat.atkPct'))).toBe(false);
    expect(c.provenance.sources[0]!.note).toContain('页签');
  });

  it('interpolates the unpublished level 50 / 70 base stats between recorded breakpoints', async () => {
    const { lookupInterpolated } = await import('../../src/schema/sparse');
    const c = (await load()).characters[ANNA]!;
    expect(lookupInterpolated(c.baseStats.hp, 50)).toEqual({ value: 6979, interpolated: true });
    expect(lookupInterpolated(c.baseStats.atk, 50)?.value).toBeCloseTo(221, 6);
    expect(lookupInterpolated(c.baseStats.def, 50)?.value).toBeCloseTo(683.5, 6);
    expect(lookupInterpolated(c.baseStats.atk, 90)).toEqual({ value: 375, interpolated: false });
  });
});

describe('4.0 first batch: 月蚀 / 永夜 settlement type (fixture only, records deferred)', () => {
  // 月蚀、永夜的倍率表因基数无公开依据暂缓录入；这里用测试内夹具验证拆分后的结算类型口径：
  // wiki 写明「此次伤害视为普攻伤害」，拆成 dmgType basic 的独立记录后应吃到普攻伤害加成。
  const lv10 = (v: number) => ({ points: Array.from({ length: 10 }, (_, i) => ({ level: i + 1, value: v })) });
  function fixtureSkill(anna: CharacterRecord, id: string, name: string, dmgType: string): SkillRecord {
    return { id, name, nameType: 'circuit', dmgType, tags: ['char:an-na'], scalesWith: 'atk', hits: [{ label: 'h1', mv: lv10(1) }], flatDamage: 0, provenance: anna.provenance };
  }

  it('with 魇欲 R1 普攻伤害 +12% on, a dmgType basic circuit record gains bonus +0.12 while a skill record does not', async () => {
    const d = await load();
    const anna = d.characters[ANNA]!;
    const yueshi = fixtureSkill(anna, 'fx.an-na.circuit-yueshi', 'fixture 月蚀', 'basic');
    const yongye = fixtureSkill(anna, 'fx.an-na.circuit-yongye', 'fixture 永夜', 'basic');
    const asSkill = fixtureSkill(anna, 'fx.an-na.circuit-skill', 'fixture 回路', 'skill');
    const data: GameData = { ...d, characters: { ...d.characters, [ANNA]: { ...anna, skills: [yueshi, yongye, asSkill] } } };
    const toggle = 'toggle.weapon.w1582828759345307648.r1.0-1';
    for (const s of [yueshi, yongye]) {
      const off = evaluate(wuwaPlugin, data, carrierInput(data, { characterId: ANNA, skillId: s.id }));
      const on = evaluate(wuwaPlugin, data, carrierInput(data, { characterId: ANNA, skillId: s.id, toggles: [toggle] }));
      expect(off.ok && on.ok, s.id).toBe(true);
      expect(zone(on, 'bonus') - zone(off, 'bonus'), s.id).toBeCloseTo(0.12, 6);
    }
    const off = evaluate(wuwaPlugin, data, carrierInput(data, { characterId: ANNA, skillId: asSkill.id }));
    const on = evaluate(wuwaPlugin, data, carrierInput(data, { characterId: ANNA, skillId: asSkill.id, toggles: [toggle] }));
    expect(zone(on, 'bonus') - zone(off, 'bonus')).toBeCloseTo(0, 6);
  });
});

describe('4.0 first batch: weapons 魇欲 and 旧齿', () => {
  it('魇欲: 5-star rectifier panel and four modelled clauses per refine', async () => {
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
    for (const p of w.passive) {
      expect(p.effects.map((e) => e.target)).toEqual(['stat.atkPct', 'zone.bonus', 'zone.bonus', 'zone.bonus']);
      expect(p.effects[0]!.toggle).toBeUndefined();
      for (const e of p.effects.slice(1)) expect(e.toggle, e.id).toBeDefined();
    }
  });

  it('魇欲 rank 1: conditional basic-damage and team-damage toggles add to the bonus zone of a basic action', async () => {
    const d = await load();
    const off = evaluate(wuwaPlugin, d, carrierInput(d, { dmgType: 'basic' }));
    const on = evaluate(wuwaPlugin, d, carrierInput(d, { dmgType: 'basic', toggles: ['toggle.weapon.w1582828759345307648.r1.0-1', 'toggle.weapon.w1582828759345307648.r1.1-1'] }));
    expect(off.ok && on.ok).toBe(true);
    expect(zone(on, 'bonus') - zone(off, 'bonus')).toBeCloseTo(0.36, 6); // 普攻伤害 12% + 全队伤害 24%
  });

  it('旧齿: 4-star broadblade panel; unconditional liberation bonus, conditional clauses gated', async () => {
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
    const run = (setId?: string, n = 0) => evaluate(wuwaPlugin, d, carrierInput(d, { dmgType: 'basic', echoes: setId ? echoes(setId, n) : [] }));
    const none = run();
    const two = run(XUEJI, 2);
    const heal = run(XINHUAI, 2);
    expect(none.ok && two.ok && heal.ok).toBe(true);
    expect(zone(two, 'bonus') - zone(none, 'bonus')).toBeCloseTo(0.1, 6);
    expect(heal.totalNoCrit).toBeCloseTo(none.totalNoCrit, 6);
  });
});
