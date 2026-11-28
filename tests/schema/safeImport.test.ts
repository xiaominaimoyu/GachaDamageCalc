import { describe, expect, it } from 'vitest';
import {
  BUILD_FILE_KIND,
  MAX_IMPORT_BYTES,
  exportBuild,
  importBuild,
  isWithinSizeLimit,
  parseSafeJson,
} from '../../src/schema/safeImport';
import { input } from '../helpers/builders';

const validText = () => exportBuild(input());

describe('import safety (plan 2.6)', () => {
  it('round-trips a valid build file', () => {
    const original = input();
    const r = importBuild(exportBuild(original));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.input).toEqual(JSON.parse(JSON.stringify(original)));
  });

  it('size cap is 256 KiB in bytes (boundary and multi-byte text)', () => {
    expect(MAX_IMPORT_BYTES).toBe(262144);
    expect(isWithinSizeLimit(MAX_IMPORT_BYTES)).toBe(true);
    expect(isWithinSizeLimit(MAX_IMPORT_BYTES + 1)).toBe(false);
    const atCap = `"${'a'.repeat(MAX_IMPORT_BYTES - 2)}"`;
    expect(parseSafeJson(atCap).ok).toBe(true);
    const overCap = `"${'a'.repeat(MAX_IMPORT_BYTES - 1)}"`;
    const over = parseSafeJson(overCap);
    expect(!over.ok && over.code).toBe('too-large');
    // 90000 CJK characters are fewer than the cap in UTF-16 units but 270000 bytes in UTF-8.
    const cjk = parseSafeJson(`"${'汉'.repeat(90000)}"`);
    expect(!cjk.ok && cjk.code).toBe('too-large');
  });

  it.each(['__proto__', 'constructor', 'prototype'])('rejects the key %s at any depth', (key) => {
    const top = parseSafeJson(`{"${key}": {"polluted": true}}`);
    expect(!top.ok && top.code).toBe('forbidden-key');
    const nested = parseSafeJson(`{"a": [{"b": {"${key}": 1}}]}`);
    expect(!nested.ok && nested.code).toBe('forbidden-key');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects a forbidden key inside an otherwise valid build file and leaves prototypes untouched', () => {
    const text = validText().replace('"res": {', '"res": {"__proto__": 0.5, ');
    const r = importBuild(text);
    expect(!r.ok && r.code).toBe('forbidden-key');
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  });

  it('rejects excessively nested input', () => {
    const r = parseSafeJson('['.repeat(60) + ']'.repeat(60));
    expect(!r.ok && r.code).toBe('too-deep');
  });

  it('rejects malformed JSON', () => {
    const r = importBuild('{not json');
    expect(!r.ok && r.code).toBe('invalid-json');
  });

  it('rejects missing fields, wrong types, unknown fields and wrong kind', () => {
    const base = JSON.parse(validText()) as Record<string, unknown>;
    const inputOf = () => JSON.parse(JSON.stringify(base.input)) as Record<string, unknown>;

    const missing = inputOf();
    delete missing.enemy;
    expect(importBuild(JSON.stringify({ ...base, input: missing }))).toMatchObject({ ok: false, code: 'schema' });

    const wrongType = inputOf();
    wrongType.rotation = 'oops';
    expect(importBuild(JSON.stringify({ ...base, input: wrongType }))).toMatchObject({ ok: false, code: 'schema' });

    const extra = inputOf();
    extra.surprise = 1;
    expect(importBuild(JSON.stringify({ ...base, input: extra }))).toMatchObject({ ok: false, code: 'schema' });

    expect(importBuild(JSON.stringify({ ...base, extraTop: 1 }))).toMatchObject({ ok: false, code: 'schema' });
    expect(importBuild(JSON.stringify({ ...base, kind: 'other' }))).toMatchObject({ ok: false, code: 'wrong-kind' });
    expect(importBuild('[]')).toMatchObject({ ok: false, code: 'wrong-kind' });
  });

  it('rejects non-finite or out-of-range numbers and oversized arrays', () => {
    const base = JSON.parse(validText()) as { input: Record<string, unknown> };
    const bad = JSON.parse(JSON.stringify(base)) as { input: { main: { level: number } } };
    bad.input.main.level = 0;
    expect(importBuild(JSON.stringify(bad))).toMatchObject({ ok: false, code: 'schema' });
    const many = JSON.parse(JSON.stringify(base)) as { input: { teammates: unknown[] } };
    many.input.teammates = [many.input.teammates, 1, 2];
    expect(importBuild(JSON.stringify(many))).toMatchObject({ ok: false, code: 'schema' });
  });

  it('a rejected import returns no value, so existing state cannot change', () => {
    const state = { current: input() };
    const snapshot = JSON.stringify(state);
    const r = importBuild('{"kind":"' + BUILD_FILE_KIND + '","schemaVersion":1,"input":{"__proto__":{}}}');
    expect(r.ok).toBe(false);
    expect('value' in r).toBe(false);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('the imported value is a fresh object (never merged into existing state)', () => {
    const text = validText();
    const a = importBuild(text);
    const b = importBuild(text);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.value.input).not.toBe(b.value.input);
  });
});
