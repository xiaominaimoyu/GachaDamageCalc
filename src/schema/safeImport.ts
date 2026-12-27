// Safe import/export of user build files (plan 2.6).
//  1. size cap (256 KiB);
//  2. JSON parse, then a scan that rejects the keys __proto__ / constructor /
//     prototype at any depth (own properties only; no recursion beyond MAX_DEPTH);
//  3. schema validation (zod, strict objects) before anything is returned;
//  4. no deep merge anywhere: the validated value is returned as a new object
//     and never merged into existing state;
//  5. nothing here renders HTML; the UI shows imported text as plain text nodes.

import { calcInputSchema } from './validate';
import type { CalcInput } from './types';

export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_DEPTH = 32;
export const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];
export const BUILD_FILE_KIND = 'gacha-damage-calc.build';
export const BUILD_FILE_SCHEMA_VERSION = 1;

export type ImportErrorCode =
  | 'too-large'
  | 'invalid-json'
  | 'forbidden-key'
  | 'too-deep'
  | 'schema'
  | 'wrong-kind';

export type ImportResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ImportErrorCode; message: string; actionError?: true };

export interface BuildFile {
  kind: typeof BUILD_FILE_KIND;
  schemaVersion: typeof BUILD_FILE_SCHEMA_VERSION;
  input: CalcInput;
}

function fail(code: ImportErrorCode, message: string): { ok: false; code: ImportErrorCode; message: string } {
  return { ok: false, code, message };
}

/** Cheap pre-check usable on `File.size` before the file is even read. */
export function isWithinSizeLimit(bytes: number): boolean {
  return bytes <= MAX_IMPORT_BYTES;
}

/** Walk the parsed value (own properties only) and reject forbidden keys / excessive depth. */
export function scanForbidden(root: unknown): ImportResult<true> {
  const stack: { value: unknown; depth: number }[] = [{ value: root, depth: 0 }];
  while (stack.length > 0) {
    const { value, depth } = stack.pop()!;
    if (value === null || typeof value !== 'object') continue;
    if (depth > MAX_DEPTH) return fail('too-deep', `nesting deeper than ${MAX_DEPTH} levels`);
    if (Array.isArray(value)) {
      for (const item of value) stack.push({ value: item, depth: depth + 1 });
      continue;
    }
    for (const key of Object.getOwnPropertyNames(value)) {
      if (FORBIDDEN_KEYS.includes(key)) return fail('forbidden-key', `forbidden key "${key}"`);
      stack.push({ value: (value as Record<string, unknown>)[key], depth: depth + 1 });
    }
  }
  return { ok: true, value: true };
}

/** Size check + JSON.parse + forbidden-key scan. Returns untrusted-but-safe-shaped data. */
export function parseSafeJson(text: string): ImportResult<unknown> {
  // UTF-8 needs at least one byte per UTF-16 unit, so this quick check never rejects valid input.
  if (text.length > MAX_IMPORT_BYTES) return fail('too-large', 'file exceeds 256 KiB');
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return fail('too-large', 'file exceeds 256 KiB');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('invalid-json', 'not valid JSON');
  }
  const scan = scanForbidden(parsed);
  if (!scan.ok) return scan;
  return { ok: true, value: parsed };
}

/** Parse + validate an imported build file. Never mutates or merges into existing state. */
export function importBuild(text: string): ImportResult<BuildFile> {
  const parsed = parseSafeJson(text);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (
    raw === null ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    (raw as Record<string, unknown>).kind !== BUILD_FILE_KIND ||
    (raw as Record<string, unknown>).schemaVersion !== BUILD_FILE_SCHEMA_VERSION
  ) {
    return fail('wrong-kind', 'not a build file of this version');
  }
  const keys = Object.keys(raw);
  if (keys.some((k) => !['kind', 'schemaVersion', 'input'].includes(k))) {
    return fail('schema', 'unknown top-level field');
  }
  const input = calcInputSchema.safeParse((raw as Record<string, unknown>).input);
  if (!input.success) {
    const actionIssue = input.error.issues.find(
      (issue) => issue.code === 'custom' && issue.params?.actionConflict === true,
    );
    if (actionIssue) {
      const step = actionIssue.path[2];
      const prefix = typeof step === 'number' ? `第 ${step + 1} 步动作无效：` : '';
      return {
        ok: false,
        code: 'schema',
        actionError: true,
        message: `${prefix}${actionIssue.path.join('.')}: ${actionIssue.message}`,
      };
    }
    const first = input.error.issues[0];
    return fail('schema', `${first?.path.join('.') ?? ''}: ${first?.message ?? 'invalid'}`);
  }
  return {
    ok: true,
    value: { kind: BUILD_FILE_KIND, schemaVersion: BUILD_FILE_SCHEMA_VERSION, input: input.data },
  };
}

export function exportBuild(input: CalcInput): string {
  const file: BuildFile = { kind: BUILD_FILE_KIND, schemaVersion: BUILD_FILE_SCHEMA_VERSION, input };
  return JSON.stringify(file, null, 2);
}
