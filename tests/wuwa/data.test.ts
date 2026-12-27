import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { STACK_IDS, TOGGLES } from '../../src/games/wuwa/scenario';
import type { GameData, Modifier } from '../../src/schema/types';

const dataDir = join(__dirname, '..', '..', 'data', 'wuwa');
const DIRS = ['characters', 'weapons', 'echo-sets', 'effects'];

function dataFiles(): { rel: string; text: string }[] {
  const out: { rel: string; text: string }[] = [];
  for (const dir of DIRS) {
    const folder = join(dataDir, dir);
    if (!readdirSync(dataDir).includes(dir)) continue;
    for (const name of readdirSync(folder).filter((n) => n.endsWith('.json'))) {
      out.push({ rel: `${dir}/${name}`, text: readFileSync(join(folder, name), 'utf8') });
    }
  }
  out.push({ rel: 'manifest.json', text: readFileSync(join(dataDir, 'manifest.json'), 'utf8') });
  for (const name of readdirSync(dataDir).filter((n) => n.endsWith('.json') && n !== 'manifest.json')) {
    out.push({ rel: name, text: readFileSync(join(dataDir, name), 'utf8') });
  }
  return out;
}

/** Collect every `provenance` object found anywhere in a record. */
function provenances(value: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(value)) value.forEach((v) => provenances(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'provenance') out.push(v as Record<string, unknown>);
      else provenances(v, out);
    }
  }
  return out;
}

function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => numbers(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => numbers(v, out));
  return out;
}

function allModifiers(data: GameData): Modifier[] {
  const out: Modifier[] = [];
  for (const c of Object.values(data.characters)) {
    out.push(...c.passives);
    for (const n of c.chain) out.push(...n.effects);
  }
  for (const w of Object.values(data.weapons)) for (const p of w.passive) out.push(...p.effects);
  for (const s of Object.values(data.echoSets)) for (const list of Object.values(s.pieces)) out.push(...list);
  return out;
}

describe('M2 data (game version 3.8)', () => {
  let data: GameData;
  it('loads and passes schema validation', async () => {
    data = await wuwaPlugin.loadData();
    expect(Object.keys(data.characters)).toHaveLength(66);
    expect(Object.keys(data.effects ?? {}).sort()).toEqual(['effect.aero-erosion', 'effect.electro-flare', 'effect.spectro-frazzle']);
    expect(data.effects!['effect.electro-flare']?.name).toBe('电磁');
    expect(data.effects!['effect.spectro-frazzle']?.name).toBe('光噪');
    expect(data.effects!['effect.aero-erosion']?.name).toBe('风蚀');
    for (const id of ['char.hsin', 'char.jinhsi', 'char.shorekeeper']) {
      expect(Object.keys(data.characters), id).toContain(id);
    }
    expect(Object.keys(data.weapons)).toHaveLength(130);
    for (const id of ['weapon.ages-of-harvest', 'weapon.blooming-jadehaven', 'weapon.stellar-symphony']) {
      expect(Object.keys(data.weapons), id).toContain(id);
    }
    expect(Object.keys(data.echoSets)).toHaveLength(39);
    for (const id of ['echoset.fuxing-qu-an', 'echoset.xianmeng-zhaoshi', 'echoset.yinshi-huiguang']) {
      expect(Object.keys(data.echoSets), id).toContain(id);
    }
  });

  it('contains the first-batch characters of plan Q1', () => {
    expect(data.characters['char.jinhsi']?.name).toBe('今汐');
    expect(data.characters['char.hsin']?.name).toBe('心');
    expect(data.characters['char.shorekeeper']?.name).toBe('守岸人');
    expect(data.characters['char.hsin']?.element).toBe('electro');
  });

  it('no data file carries a placeholder or example marker', () => {
    for (const { rel, text } of dataFiles()) {
      expect(text, rel).not.toMatch(/placeholder|示例|占位|example/i);
      for (const p of provenances(JSON.parse(text) as unknown)) {
        expect(p.placeholder, rel).toBeUndefined();
        expect((p.sources as { kind: string }[]).some((s) => s.kind === 'placeholder'), rel).toBe(false);
        // The 3.8 pin applies to wholly in-game-entered M2 records; wiki-derived rows
        // (even with an in-game screenshot source for the scaling basis) state their own version.
        if ((p.sources as { kind: string }[]).every((s) => s.kind === 'ingame')) expect(p.gameVersion, rel).toBe('3.8');
        expect(p.status, rel).toBe('draft');
      }
    }
  });

  it('white ATK W = 412 + 587.5 = 999.5; 1119 and 1119 − 587 are not used anywhere', () => {
    const jinhsi = data.characters['char.jinhsi']!;
    const weapon = data.weapons['weapon.ages-of-harvest']!;
    const own = jinhsi.baseStats.atk.points.find((p) => p.level === 90)?.value;
    const wpn = weapon.baseAtk.points.find((p) => p.level === 90)?.value;
    expect(own).toBe(412);
    expect(wpn).toBe(587.5);
    expect(own! + wpn!).toBe(999.5);
    // The 1119 guard targets the M2 baseline panel misread; wiki-layer values may
    // coincidentally contain 1119 (e.g. a 1.1119 motion value), so scope to baseline files.
    const baselineFiles = new Set([
      'characters/hsin.json', 'characters/jinhsi.json', 'characters/shorekeeper.json',
      'weapons/ages-of-harvest.json', 'weapons/blooming-jadehaven.json', 'weapons/stellar-symphony.json',
      'echo-sets/fuxing-qu-an.json', 'echo-sets/xianmeng-zhaoshi.json', 'echo-sets/yinshi-huiguang.json',
    ]);
    for (const { rel, text } of dataFiles().filter((f) => baselineFiles.has(f.rel))) {
      const nums = numbers(JSON.parse(text) as unknown);
      for (const bad of [1119, 1119 - 587, 1119 - 587.5]) expect(nums, rel).not.toContain(bad);
      expect(text, rel).not.toMatch(/\b1119\b/);
    }
  });

  it('modelling choices and inferences are never marked primary', () => {
    const byId = new Map(allModifiers(data).map((m) => [m.id, m]));
    const inferred = [
      'char.jinhsi.s1', // zone of S1 is inferred
      'char.jinhsi.s5.mul',
      'char.jinhsi.s5.add', // F04 add vs mul undecided
      'char.jinhsi.s6.mv',
      'char.jinhsi.s6.shaoguang', // double ×1.45 is a modelling choice
      'char.jinhsi.panel-spectro', // split of the panel 34% is in conflict (P44 / P54)
      'char.jinhsi.inherent.muguang',
      'char.jinhsi.inherent.ningshen.mul',
      'char.jinhsi.inherent.ningshen.add', // 凝神 add vs mul unverified
      'char.shorekeeper.node.healing',
      'char.hsin.unison',
      'char.hsin.unison-amplify', // unison zone is inferred
      'char.hsin.node.crit',
      'char.hsin.node.atk',
      'char.shorekeeper.node.hp',
      'char.shorekeeper.realm-final',
      'echoset.yinshi-huiguang.5pc',
      'echoset.fuxing-qu-an.5pc', // +30% / 15 s are public (E19); piece count lives on the set record
    ];
    for (const id of inferred) expect(byId.get(id)?.provenance.confidence, id).toBe('secondary');
    for (const id of ['char.jinhsi.node.atk', 'char.jinhsi.node.crit', 'char.jinhsi.shaoguang']) {
      expect(byId.get(id)?.provenance.confidence, id).toBe('primary');
    }
  });

  it('every toggle and stack id used by the presets exists in the data', () => {
    const mods = allModifiers(data);
    const toggles = new Set(mods.map((m) => m.toggle).filter(Boolean));
    for (const t of Object.values(TOGGLES)) expect(toggles.has(t), t).toBe(true);
    const byId = new Map(mods.map((m) => [m.id, m]));
    for (const id of Object.values(STACK_IDS)) expect(byId.get(id)?.stacks, id).toBeDefined();
  });

  it('modifier ids are unique', () => {
    const ids = allModifiers(data).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('unison: 3 %/stack, max 3, own group in the independent "other" zone; amplify variant is separate', () => {
    const byId = new Map(allModifiers(data).map((m) => [m.id, m]));
    const u = byId.get('char.hsin.unison')!;
    expect([u.target, u.value, u.group, u.stacks]).toEqual(['zone.other.unison', 0.03, 'unison', { max: 3, default: 3 }]);
    expect(byId.get('char.hsin.unison-amplify')?.target).toBe('zone.amplify');
  });

  it('set-count claims: 今汐 浮星祛暗 may be t119 screenshot + primary; the other two stay verbal + secondary', () => {
    const claim = /已激活|全激活|套装件数|\(5\/5\)|激活了\s*5\s*件/;
    const mentionsScreenshot = (text: string) =>
      /截图|screenshot/i.test(text.replace(/非截图|不是(?:游戏内)?截图|未见截图|并非截图/g, ''));
    const walk = (value: unknown, path: string, setId: string) => {
      if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`, setId));
      else if (value && typeof value === 'object') {
        const rec = value as Record<string, unknown>;
        if ('sources' in rec && 'confidence' in rec) {
          const sources = rec.sources as { kind?: string; locator?: string; note?: string }[];
          const texts = sources.map((s) => `${s.locator ?? ''} ${s.note ?? ''}`);
          if (texts.some((x) => claim.test(x))) {
            expect(sources.some((s) => s.kind === 'forum-crosscheck'), path).toBe(false);
            const isFuxingSet = setId === 'echoset.fuxing-qu-an' && path === 'echoset.fuxing-qu-an.provenance';
            const isFuxing = setId === 'echoset.fuxing-qu-an';
            if (isFuxingSet) {
              expect(rec.confidence, path).toBe('primary');
              const shot = sources.find((s) => mentionsScreenshot(`${s.locator ?? ''} ${s.note ?? ''}`));
              expect(shot?.kind, path).toBe('ingame');
              expect(shot?.locator, path).toMatch(/t119/);
            } else {
              expect(rec.confidence, path).toBe('secondary');
              for (const s of sources) {
                const text = `${s.locator ?? ''} ${s.note ?? ''}`;
                if (!claim.test(text) && !mentionsScreenshot(text)) continue;
                if (mentionsScreenshot(text)) {
                  // only the 今汐 浮星祛暗 2-piece / 5-piece active state may cite t119
                  expect(isFuxing, path).toBe(true);
                  expect(s.locator, path).toMatch(/t119/);
                } else if (claim.test(text)) {
                  expect(mentionsScreenshot(text), path).toBe(false);
                }
              }
            }
          }
        }
        for (const [k, v] of Object.entries(rec)) walk(v, `${path}.${k}`, setId);
      }
    };
    for (const set of Object.values(data.echoSets)) walk(set, set.id, set.id);
  });

  it('浮星祛暗 2-piece: +10% / not-on-panel is verbal t110u/t111u; (2/2) active may cite t119; confidence stays secondary', () => {
    const mod = data.echoSets['echoset.fuxing-qu-an']!.pieces[2]![0]!;
    expect(mod.provenance.confidence).toBe('secondary');
    const locators = mod.provenance.sources.map((s) => s.locator ?? '');
    expect(locators.some((x) => /t110u|t111u/.test(x) && /非截图/.test(x))).toBe(true);
    expect(locators.some((x) => /t119/.test(x))).toBe(true);
    const verbal = mod.provenance.sources.find((s) => /t110u|t111u/.test(s.locator ?? ''));
    expect(verbal?.note).toMatch(/10%/);
    expect(`${verbal?.locator ?? ''} ${verbal?.note ?? ''}`).toMatch(/非截图/);
  });

  it('forum-crosscheck appears only on unbound effect records', () => {
    for (const { rel, text } of dataFiles()) {
      if (rel.startsWith('effects/')) {
        expect(text, rel).toMatch(/forum-crosscheck/);
        expect(text, rel).not.toMatch(/wiki-crosscheck/);
      } else {
        expect(text, rel).not.toMatch(/forum-crosscheck/);
      }
    }
  });

  it('manifest lists exactly the data files with matching SHA-256', () => {
    const listed = new Map(data.manifest.files.map((f) => [f.path, f.sha256]));
    const onDisk: string[] = [];
    for (const dir of DIRS) {
      const folder = join(dataDir, dir);
      if (!readdirSync(dataDir).includes(dir)) continue;
      for (const name of readdirSync(folder).filter((n) => n.endsWith('.json'))) {
        const rel = `${dir}/${name}`;
        onDisk.push(rel);
        const bytes = readFileSync(join(dataDir, rel));
        const hash = createHash('sha256').update(Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')).digest('hex');
        expect(listed.get(rel), rel).toBe(hash);
      }
    }
    for (const name of readdirSync(dataDir).filter((n) => n.endsWith('.json') && n !== 'manifest.json')) {
      onDisk.push(name);
      const bytes = readFileSync(join(dataDir, name));
      const hash = createHash('sha256').update(Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')).digest('hex');
      expect(listed.get(name), name).toBe(hash);
    }
    expect([...listed.keys()].sort()).toEqual(onDisk.sort());
    expect(data.manifest.dataVersion).toBe('3.8-m2-draft.5');
  });

  it('the sample input (step 4, default conditions) evaluates without errors', () => {
    const result = evaluate(wuwaPlugin, data, wuwaPlugin.sampleInput!(data));
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(result.totalCrit).toBeGreaterThan(0);
    expect(result.steps).toHaveLength(2);
  });

  it('every skill hit has a sparse table with distinct levels; baseline is level 10 only, wiki layer Lv1-10', () => {
    for (const c of Object.values(data.characters)) {
      const baseline = c.provenance.sources.some((s) => s.kind === 'ingame');
      for (const s of c.skills) {
        expect(s.tags, s.id).toContain(`char:${c.id.slice('char.'.length)}`);
        for (const h of s.hits) {
          const levels = h.mv.points.map((p) => p.level);
          expect(new Set(levels).size).toBe(levels.length);
          if (baseline) expect(levels).toEqual([10]);
          else expect(levels).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        }
      }
    }
  });
});
