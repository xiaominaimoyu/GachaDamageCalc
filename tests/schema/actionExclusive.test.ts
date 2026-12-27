import { describe, expect, it } from 'vitest';
import { BUILD_FILE_KIND, exportBuild, importBuild } from '../../src/schema/safeImport';
import type { Action } from '../../src/schema/types';
import { calcInputSchema } from '../../src/schema/validate';
import { input, mod } from '../helpers/builders';

function withAction(fields: Record<string, unknown>, index = 0) {
  const i = input();
  const action = { id: 'a', skillLevel: 10, ...fields } as unknown as Action;
  const step = { action, count: 1, toggles: [] };
  const valid = i.rotation.steps[0]!;
  i.rotation.steps = [...Array.from({ length: index }, () => structuredClone(valid)), step];
  return i;
}

const validCases: [string, Record<string, unknown>][] = [
  ['skill only', { skillId: 'fx.hero.s1' }],
  ['skill with hit label', { skillId: 'fx.hero.s1', hitLabel: 'h1', extraTags: ['t'] }],
  ['effect only', { effectId: 'fx.effect' }],
  ['effect with stacks', { effectId: 'fx.effect', stacks: 2 }],
  ['effect with minimum stacks', { effectId: 'fx.effect', stacks: 1 }],
  ['effect with maximum stacks', { effectId: 'fx.effect', stacks: 99 }],
];

const invalidCases: [string, Record<string, unknown>, string, RegExp][] = [
  ['both identifiers', { skillId: 'fx.hero.s1', effectId: 'fx.effect' }, 'effectId', /不能同时指定 skillId 和 effectId/],
  ['both identifiers with stacks', { skillId: 'fx.hero.s1', effectId: 'fx.effect', stacks: 2 }, 'effectId', /不能同时指定/],
  ['neither identifier', {}, 'skillId', /两者都缺少/],
  ['neither identifier with stacks', { stacks: 2 }, 'skillId', /两者都缺少/],
  ['stacks with skill', { skillId: 'fx.hero.s1', stacks: 2 }, 'stacks', /stacks 只能与 effectId 一起使用，不能与 skillId 一起使用/],
  ['minimum stacks with skill', { skillId: 'fx.hero.s1', stacks: 1 }, 'stacks', /stacks 只能与 effectId/],
];

describe('action skillId / effectId exclusivity', () => {
  it.each(validCases)('accepts and preserves %s', (_name, fields) => {
    const i = withAction(fields);
    const before = structuredClone(i);
    const parsed = calcInputSchema.safeParse(i);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(before);
    expect(i).toEqual(before);
  });

  it.each(invalidCases)('rejects %s', (_name, fields, field, message) => {
    const i = withAction(fields, 1);
    const before = structuredClone(i);
    const parsed = calcInputSchema.safeParse(i);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: ['rotation', 'steps', 1, 'action', field], message: expect.stringMatching(message) }),
        ]),
      );
    }
    expect(i).toEqual(before);
  });

  it('reports both errors when neither identifier is present and stacks is set', () => {
    const parsed = calcInputSchema.safeParse(withAction({ stacks: 1 }));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((x) => x.path.join('.'))).toEqual([
        'rotation.steps.0.action.skillId',
        'rotation.steps.0.action.stacks',
      ]);
    }
  });

  it('treats in-memory undefined as an omitted optional field, as JSON serialization does', () => {
    expect(calcInputSchema.safeParse(withAction({ skillId: 'fx.hero.s1', effectId: undefined, stacks: undefined })).success).toBe(true);
    expect(calcInputSchema.safeParse(withAction({ skillId: undefined, effectId: undefined })).success).toBe(false);
  });

  it.each([
    { skillId: 'fx.hero.s1', effectId: null },
    { skillId: 'fx.hero.s1', effectId: '' },
    { skillId: null, effectId: 'fx.effect' },
    { skillId: '', effectId: 'fx.effect' },
    { skillId: 'fx.hero.s1', stacks: null },
    { skillId: 'fx.hero.s1', stacks: 0 },
    { effectId: 'fx.effect', stacks: 0 },
    { effectId: 'fx.effect', stacks: 100 },
    { effectId: 'fx.effect', stacks: 1.5 },
    { effectId: 'fx.effect', stacks: '2' },
    { effectId: 'fx.effect', stacks: null },
  ])('rejects invalid field values %j', (fields) => {
    const i = withAction(fields);
    expect(calcInputSchema.safeParse(i).success).toBe(false);
    const back = importBuild(exportBuild(i));
    expect(back.ok).toBe(false);
    if (!back.ok) expect(back.code).toBe('schema');
  });

  it('still allows modifier stacks and stack policies on a skill action', () => {
    const i = withAction({ skillId: 'fx.hero.s1' });
    i.customModifiers = [mod('zone.bonus', 0.1, { stacks: { max: 3, default: 1 } })];
    i.policies = { 'stacks:zone.bonus': 2 };
    expect(importBuild(exportBuild(i)).ok).toBe(true);
  });
});

describe('legacy build files', () => {
  const legacy = (fields: Record<string, unknown>, index = 0) =>
    JSON.stringify({ kind: BUILD_FILE_KIND, schemaVersion: 1, input: withAction(fields, index) });

  it.each(validCases)('reads a version 1 file with %s unchanged', (_name, fields) => {
    const back = importBuild(legacy(fields));
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.schemaVersion).toBe(1);
      expect(back.value.input).toEqual(withAction(fields));
    }
  });

  it.each(invalidCases)('returns a readable error for a version 1 file with %s', (_name, fields, field, message) => {
    const text = legacy(fields, 1);
    let back: ReturnType<typeof importBuild> | undefined;
    expect(() => {
      back = importBuild(text);
    }).not.toThrow();
    expect(back?.ok).toBe(false);
    if (back && !back.ok) {
      expect(back.code).toBe('schema');
      expect(back.message).toContain('第 2 步动作无效');
      expect(back.message).toContain(`rotation.steps.1.action.${field}`);
      expect(back.message).toMatch(message);
    }
  });

  it('reports the action conflict even when another input field is also invalid', () => {
    const i = withAction({ skillId: 'fx.hero.s1', effectId: 'fx.effect' });
    const bad = { kind: BUILD_FILE_KIND, schemaVersion: 1, input: { ...i, gameId: '' } };
    const back = importBuild(JSON.stringify(bad));
    expect(back.ok).toBe(false);
    if (!back.ok) expect(back.message).toContain('不能同时指定 skillId 和 effectId');
  });
});
