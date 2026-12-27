// Runtime validation (zod) for data records and user-imported builds.
// All objects are strict: unknown fields are rejected, not stripped.

import './jitless'; // must stay first: see jitless.ts
import { z } from 'zod';
import type {
  CalcInput,
  CharacterRecord,
  EchoSetRecord,
  EffectRecord,
  GameData,
  Modifier,
  SubstatTable,
  TagExpr,
  WeaponRecord,
} from './types';
import { CONVERT_PER_FLOOR, isConvertPerAllowed } from './limits';

const str = z.string().min(1).max(200);
const text = z.string().max(500);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.+Z-]+)?$/, 'ISO date expected');
const num = z.number().finite();
const level = z.number().int().min(1).max(200);

/** Source links must be absolute http(s) URLs; javascript:, data:, vbscript: and the like are rejected. */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const sourceUrl = z.string().max(500).refine(isHttpUrl, 'only http: and https: URLs are allowed');

const sourceRef = z.strictObject({
  kind: z.enum(['ingame', 'wiki-crosscheck', 'measured', 'forum-crosscheck', 'official-disclosure', 'placeholder']),
  url: sourceUrl.optional(),
  accessedAt: isoDate,
  locator: text.optional(),
  note: text.optional(),
});

export const provenanceSchema = z.strictObject({
  sources: z.array(sourceRef).min(1).max(20),
  gameVersion: str,
  schemaVersion: z.number().int().min(1),
  enteredAt: isoDate,
  reviewedAt: isoDate.optional(),
  status: z.enum(['draft', 'reviewed', 'disputed']),
  confidence: z.enum(['primary', 'secondary']),
  placeholder: z.boolean().optional(),
});

export const tagExprSchema: z.ZodType<TagExpr> = z.lazy(() =>
  z.union([
    z.literal('always'),
    z.strictObject({ any: z.array(str).max(64) }),
    z.strictObject({ all: z.array(str).max(64) }),
    z.strictObject({ not: tagExprSchema }),
  ]),
);

const conditionSchema = z.union([
  z.strictObject({ kind: z.literal('statAtLeast'), stat: str, value: num }),
  z.strictObject({ kind: z.literal('partyAttributeAtLeast'), attribute: str, count: z.number().int().min(0).max(9) }),
  z.strictObject({ kind: z.literal('partyHas'), characterId: str }),
  z.strictObject({ kind: z.literal('mode'), mode: str }),
  z.strictObject({
    kind: z.literal('stacksAtLeast'),
    modifierId: str,
    count: z.number().int().min(0).max(99),
  }),
]);

/** The `convert` block. `floor` is a parameter only so tests can exercise the mechanism with other values. */
export function convertBlockSchema(floor: number = CONVERT_PER_FLOOR) {
  return z.strictObject({
    stat: str,
    per: z.number().refine((per) => isConvertPerAllowed(per, floor), {
      message: `convert.per 须为有限数且不小于下限 ${floor}（必须大于 0）`,
    }),
    gain: num,
    cap: z.number().min(0),
  });
}

export const modifierSchema: z.ZodType<Modifier> = z.strictObject({
  id: str,
  label: text,
  target: str,
  op: z.enum(['add', 'mul', 'set', 'convert']),
  value: num,
  convert: convertBlockSchema().optional(),
  appliesTo: tagExprSchema,
  toggle: str.optional(),
  stacks: z.strictObject({ max: z.number().int().min(0).max(99), default: z.number().int().min(0).max(99) }).optional(),
  group: str.optional(),
  condition: z.union([conditionSchema, z.array(conditionSchema).max(8)]).optional(),
  provenance: provenanceSchema,
}).superRefine((m, ctx) => {
  if (m.op === 'convert' && m.convert === undefined) {
    ctx.addIssue({ code: 'custom', message: 'convert 运算需要 convert 块', path: ['convert'] });
  }
  if (m.op !== 'convert' && m.convert !== undefined) {
    ctx.addIssue({ code: 'custom', message: 'convert 块只属于 convert 运算', path: ['convert'] });
  }
  if (m.op === 'convert' && m.stacks !== undefined) {
    ctx.addIssue({ code: 'custom', message: 'convert 不能带层数', path: ['stacks'] });
  }
});

const modifiers = z.array(modifierSchema).max(200);

const sparseTable = z.strictObject({
  points: z.array(z.strictObject({ level: z.number().int().min(0).max(200), value: num })).min(1).max(100),
});

const skillRecord = z.strictObject({
  id: str,
  name: text,
  nameType: str,
  dmgType: str,
  tags: z.array(str).max(32),
  scalesWith: z.enum(['atk', 'hp', 'def']),
  mechanism: str.optional(),
  fixedBase: sparseTable.optional(),
  tierBase: z.strictObject({
    points: z.array(z.strictObject({
      tier: z.number().int().min(1).max(99),
      value: num,
    })).min(1).max(20),
  }).optional(),
  hits: z.array(z.strictObject({ label: str, mv: sparseTable })).min(1).max(64),
  flatDamage: num.default(0),
  provenance: provenanceSchema,
}).superRefine((skill, ctx) => {
  if (skill.tierBase && skill.fixedBase) {
    ctx.addIssue({ code: 'custom', message: 'tierBase 与 fixedBase 互斥', path: ['tierBase'] });
  }
  const seen = new Set<number>();
  for (const [i, point] of skill.tierBase?.points.entries() ?? []) {
    if (seen.has(point.tier)) {
      ctx.addIssue({ code: 'custom', message: `档位 ${point.tier} 重复`, path: ['tierBase', 'points', i, 'tier'] });
    }
    seen.add(point.tier);
  }
});

const mvChange = z.strictObject({
  skillId: str,
  hitLabel: str.optional(),
  kind: z.enum(['additive', 'multiplicative']),
  value: num,
});

const chainNode = z.strictObject({
  index: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
  effects: modifiers,
  mvChanges: z.array(mvChange).max(50),
  provenance: provenanceSchema,
});

export const characterRecordSchema = z.strictObject({
  id: str,
  name: text,
  element: str,
  weaponType: str,
  baseStats: z.strictObject({ hp: sparseTable, atk: sparseTable, def: sparseTable }),
  skills: z.array(skillRecord).max(64),
  chain: z.array(chainNode).max(6),
  passives: modifiers,
  provenance: provenanceSchema,
});

const rank = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

export const weaponRecordSchema = z.strictObject({
  id: str,
  name: text,
  type: str,
  baseAtk: sparseTable,
  subStat: z.strictObject({ stat: str, value: sparseTable }),
  passive: z.array(z.strictObject({ rank, effects: modifiers })).max(5),
  provenance: provenanceSchema,
});

export const echoSetRecordSchema = z.strictObject({
  id: str,
  name: text,
  pieces: z.record(z.string().regex(/^\d{1,2}$/), modifiers),
  provenance: provenanceSchema,
});

const stackTable = z.strictObject({
  points: z.array(z.strictObject({
    stacks: z.number().int().min(1).max(99),
    value: num,
  })).min(1).max(99),
});

/** Unbound effect record. `mechanism` is fixed to `effect`; no tierBase / maxStacks. */
export const effectRecordSchema = z.strictObject({
  id: str,
  name: text,
  element: str,
  mechanism: z.literal('effect'),
  fixedBase: sparseTable,
  stackBase: stackTable,
  provenance: provenanceSchema,
}).superRefine((rec, ctx) => {
  const seen = new Set<number>();
  for (const [i, point] of rec.stackBase.points.entries()) {
    if (seen.has(point.stacks)) {
      ctx.addIssue({ code: 'custom', message: `层数 ${point.stacks} 重复`, path: ['stackBase', 'points', i, 'stacks'] });
    }
    seen.add(point.stacks);
  }
  if (rec.provenance.placeholder === true) {
    const real = rec.provenance.sources.filter((s) => s.kind !== 'placeholder');
    if (real.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'placeholder:true 不能与真实来源或区间数据组合',
        path: ['provenance', 'placeholder'],
      });
    }
  }
});

export const manifestSchema = z.strictObject({
  gameId: str,
  dataVersion: str,
  schemaVersion: z.number().int().min(1),
  files: z.array(z.strictObject({ path: str, sha256: z.string().regex(/^[0-9a-f]{64}$/) })).max(500),
});

const statPair = z.strictObject({ stat: str, value: num });

const probability = z.number().min(0).max(1);

export const substatTableSchema = z.strictObject({
  id: str,
  name: text,
  types: z
    .array(
      z.strictObject({
        stat: str,
        label: text,
        unit: z.enum(['flat', 'pct']),
        rolls: z
          .array(z.strictObject({ value: num, p: probability }))
          .min(1)
          .max(32),
      }),
    )
    .min(1)
    .max(32),
  appearance: z.strictObject({
    byActivated: z
      .array(z.strictObject({ count: z.number().int().min(0).max(16), p: probability }))
      .max(17),
    byLocked: z
      .array(
        z.strictObject({
          locked: z.number().int().min(0).max(16),
          rerolled: z.number().int().min(0).max(16),
          p: probability,
        }),
      )
      .max(17),
  }),
  provenance: provenanceSchema,
});

const echoInstance = z.strictObject({
  setId: str,
  cost: z.union([z.literal(1), z.literal(3), z.literal(4)]),
  echoName: text,
  mainStats: z.array(statPair).max(8),
  subStats: z.array(statPair).max(16),
});

const partyMember = z.strictObject({
  characterId: str,
  level,
  chain: z.number().int().min(0).max(6),
  weaponId: str,
  weaponLevel: level,
  refine: z.number().int().min(1).max(5),
  echoes: z.array(echoInstance).max(5),
  mode: str.optional(),
});

const action = z.strictObject({
  id: str,
  skillId: str.optional(),
  hitLabel: str.optional(),
  skillLevel: z.number().int().min(1).max(99),
  extraTags: z.array(str).max(16).optional(),
  effectId: str.optional(),
  stacks: z.number().int().min(1).max(99).optional(),
}).superRefine((a, ctx) => {
  const reject = (path: 'skillId' | 'effectId' | 'stacks', message: string) => {
    ctx.addIssue({ code: 'custom', message, path: [path], params: { actionConflict: true } });
  };
  if (a.effectId === undefined && a.skillId === undefined) {
    reject('skillId', '动作必须指定 skillId 或 effectId 其中之一，当前两者都缺少');
  } else if (a.effectId !== undefined && a.skillId !== undefined) {
    reject('effectId', '同一动作不能同时指定 skillId 和 effectId，请只保留其中一个');
  }
  if (a.stacks !== undefined && a.effectId === undefined) {
    reject(
      'stacks',
      a.skillId !== undefined
        ? 'stacks 只能与 effectId 一起使用，不能与 skillId 一起使用；请删除 stacks 或改用 effectId'
        : 'stacks 只能与 effectId 一起使用，请指定 effectId 或删除 stacks',
    );
  }
});

const rotationStep = z.strictObject({
  action,
  count: z.number().int().min(0).max(100000),
  toggles: z.array(str).max(100),
  tempModifiers: modifiers.optional(),
});

export const calcInputSchema = z.strictObject({
  gameId: str,
  dataVersion: str,
  main: partyMember,
  teammates: z.array(partyMember).max(2),
  enemy: z.strictObject({
    level,
    res: z.record(str, num),
    tier: z.number().int().min(1).max(99).optional(),
    extra: modifiers.optional(),
  }),
  rotation: z.strictObject({
    name: text,
    steps: z.array(rotationStep).max(200),
  }),
  customModifiers: modifiers,
  policies: z.record(str, z.union([z.string().max(100), num, z.boolean()])).optional(),
});

// Compile-time guards: the schemas must stay assignable to the hand-written types.
type Assert<T, U extends T> = U;
export type _CheckCharacter = Assert<CharacterRecord, z.infer<typeof characterRecordSchema>>;
export type _CheckWeapon = Assert<WeaponRecord, z.infer<typeof weaponRecordSchema>>;
export type _CheckEchoSet = Assert<EchoSetRecord, z.infer<typeof echoSetRecordSchema>>;
export type _CheckSubstats = Assert<SubstatTable, z.infer<typeof substatTableSchema>>;
export type _CheckEffect = Assert<EffectRecord, z.infer<typeof effectRecordSchema>>;
export type _CheckManifest = Assert<GameData['manifest'], z.infer<typeof manifestSchema>>;
export type _CheckInput = Assert<CalcInput, z.infer<typeof calcInputSchema>>;
