import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { GameData } from '../../src/schema/types';

const dataDir = join(__dirname, '..', '..', 'data', 'wuwa');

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

describe('first batch placeholder data', () => {
  let data: GameData;
  it('loads and passes schema validation', async () => {
    data = await wuwaPlugin.loadData();
    expect(Object.keys(data.characters).sort()).toEqual(['char.hsin', 'char.jinhsi', 'char.shorekeeper']);
    expect(Object.keys(data.weapons)).toHaveLength(3);
    expect(Object.keys(data.echoSets)).toHaveLength(3);
  });

  it('contains the first-batch characters of plan Q1', () => {
    expect(data.characters['char.jinhsi']?.name).toBe('今汐');
    expect(data.characters['char.hsin']?.name).toBe('心');
    expect(data.characters['char.shorekeeper']?.name).toBe('守岸人');
    expect(data.characters['char.hsin']?.element).toBe('electro'); // 3.7 five-star Electro resonator (plan Q1)
  });

  it('every provenance is marked placeholder, draft and placeholder-sourced (no number is claimed as in-game)', () => {
    let count = 0;
    for (const dir of ['characters', 'weapons', 'echo-sets']) {
      for (const name of readdirSync(join(dataDir, dir))) {
        const raw = JSON.parse(readFileSync(join(dataDir, dir, name), 'utf8')) as unknown;
        for (const p of provenances(raw)) {
          count += 1;
          expect(p.placeholder, `${dir}/${name}`).toBe(true);
          expect(p.status).toBe('draft');
          expect((p.sources as { kind: string }[]).every((s) => s.kind === 'placeholder')).toBe(true);
        }
      }
    }
    expect(count).toBeGreaterThan(30);
  });

  it('weapons, echo sets and skills carry the example marker in their names', () => {
    for (const w of Object.values(data.weapons)) expect(w.name).toContain('示例');
    for (const e of Object.values(data.echoSets)) expect(e.name).toContain('示例');
    for (const c of Object.values(data.characters)) for (const s of c.skills) expect(s.name).toContain('示例');
  });

  it('manifest lists exactly the data files with matching SHA-256', () => {
    const listed = new Map(data.manifest.files.map((f) => [f.path, f.sha256]));
    const onDisk: string[] = [];
    for (const dir of ['characters', 'weapons', 'echo-sets']) {
      for (const name of readdirSync(join(dataDir, dir))) {
        const rel = `${dir}/${name}`;
        onDisk.push(rel);
        const hash = createHash('sha256').update(readFileSync(join(dataDir, rel))).digest('hex');
        expect(listed.get(rel), rel).toBe(hash);
      }
    }
    expect([...listed.keys()].sort()).toEqual(onDisk.sort());
  });

  it('the sample input evaluates without errors', () => {
    const result = evaluate(wuwaPlugin, data, wuwaPlugin.sampleInput!(data));
    expect(result.ok).toBe(true);
    expect(result.totalExpected).toBeGreaterThan(0);
    expect(result.steps).toHaveLength(2);
  });

  it('every skill hit has a sparse table with distinct levels', () => {
    for (const c of Object.values(data.characters)) {
      for (const s of c.skills) {
        for (const h of s.hits) {
          const levels = h.mv.points.map((p) => p.level);
          expect(new Set(levels).size).toBe(levels.length);
        }
      }
    }
  });
});
