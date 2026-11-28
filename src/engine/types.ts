// Engine-facing types. The engine knows nothing about any concrete game: it
// only sees a GamePlugin (ordered zone list + modifier collection) and data.

import type {
  CalcInput,
  EnemyInput,
  GameData,
  Id,
  Modifier,
  PolicyValue,
  RotationStep,
} from '../schema/types';

export type CalcMode = 'noCrit' | 'crit' | 'expected';

export interface Issue {
  level: 'error' | 'warn';
  code: string;
  message: string;
}

/** The action as the engine resolved it: which skill/hit and which tags it carries. */
export interface ResolvedAction {
  skillId: Id;
  hitLabel?: string;
  element: string;
  dmgType: string;
  nameType: string;
  skillLevel: number;
  /** Tags used for modifier matching (see tags.ts). */
  tags: string[];
}

export interface ZoneCtx {
  /** Modifiers (already filtered by toggle and tags) whose target matches the zone's `collect`. */
  mods: Modifier[];
  /** Plugin-resolved scalar inputs: `base` (resolveBaseStat) and `mv` (resolveMotionValue). */
  stats: Record<string, number>;
  enemy: EnemyInput;
  attackerLevel: number;
  mode: CalcMode;
  action: ResolvedAction;
  policies: Record<string, PolicyValue>;
  /** Record a warning shown next to the result (de-duplicated by the engine). */
  warn: (code: string, message: string) => void;
}

export type ZoneCombine =
  | { kind: 'onePlusSum' } // 1 + sum of 'add' values, then 'mul' values, 'set' replaces the sum
  | { kind: 'product' } // modifiers grouped by `group`; inside a group 1 + sum, groups multiply
  | { kind: 'custom'; fn: (ctx: ZoneCtx) => number };

export interface ZoneDef {
  key: string;
  label: string;
  order: number;
  /** Targets to collect; a trailing `*` matches any suffix. */
  collect: string[];
  combine: ZoneCombine;
  /** Formula ids (F01...) in the plan section 5 this zone implements. */
  sourceRefs: string[];
}

export interface GamePlugin {
  readonly id: Id;
  readonly displayName: string;
  readonly schemaVersion: number;
  /** Known tags (elements, skill types ...). */
  readonly tags: string[];
  /** Display text for tags; UI falls back to the raw tag. */
  readonly tagLabels: Record<string, string>;
  readonly zones: ZoneDef[];
  loadData(): Promise<GameData>;
  /** All candidate modifiers coming from characters, weapons, echo sets, chain and teammates. */
  collectModifiers(input: CalcInput, data: GameData): Modifier[];
  /** Panel base value (white + modifiers) for the step's skill, e.g. total ATK. */
  resolveBaseStat(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): number;
  /** Raw (unmodified) skill motion value for the step. */
  resolveMotionValue(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): number;
  validate(input: CalcInput, data: GameData): Issue[];
  /** Optional ready-made example input for the UI. */
  sampleInput?(data: GameData): CalcInput;
}

export interface ZoneResult {
  key: string;
  label: string;
  value: number;
  contributions: { modifierId: Id; delta: number }[];
}

export interface DamageTriple {
  noCrit: number;
  crit: number;
  expected: number;
}

export interface StepResult extends DamageTriple {
  stepIndex: number;
  count: number;
  /** Damage of a single use (before multiplying by `count`). */
  single: DamageTriple;
  /** Zone values of the expected mode. */
  zones: ZoneResult[];
  warnings: string[];
}

export interface CalcResult {
  ok: boolean;
  steps: StepResult[];
  totalNoCrit: number;
  totalCrit: number;
  totalExpected: number;
  warnings: string[];
  issues: Issue[];
}

export interface EvaluateOptions {
  /**
   * F19: also match modifiers against the UI name type (`nameType`) of the skill.
   * Default false; decided by in-game case CC-11.
   */
  matchNameType?: boolean;
}
