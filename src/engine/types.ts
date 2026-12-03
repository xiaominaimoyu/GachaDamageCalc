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
  /** Damage mechanism id from the skill or effect; absent = direct. */
  mechanism?: string;
  /** Unbound effect id, when the step points at an effect rather than a skill. */
  effectId?: Id;
  /** Exact stack count used to look up an effect's stack base. */
  stacks?: number;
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
  /** Warning codes already emitted for this step; readable after combine. */
  warned?: ReadonlySet<string>;
}

export type ZoneCombine =
  | { kind: 'onePlusSum' } // 1 + sum of 'add' values, then 'mul' values, 'set' replaces the sum
  | { kind: 'product' } // modifiers grouped by `group`; inside a group 1 + sum, groups multiply
  | { kind: 'custom'; fn: (ctx: ZoneCtx) => number };

/** A labelled piece of a zone value, so the UI can show what the number is made of. */
export interface ZonePart {
  label: string;
  value: number;
}

export interface ZoneDef {
  key: string;
  label: string;
  order: number;
  /** Targets to collect; a trailing `*` matches any suffix. */
  collect: string[];
  combine: ZoneCombine;
  /** Formula ids (F01...) in the plan section 5 this zone implements. */
  sourceRefs: string[];
  /** Optional decomposition of the zone value; read from `ctx.stats` and `ctx.mods`. */
  parts?: (ctx: ZoneCtx) => ZonePart[];
  /** How the UI should print the value: an absolute number or a multiplier. Default multiplier. */
  format?: 'number' | 'multiplier';
  /** Readable, re-computable expression for this zone; falls back to defaultZoneExpr. */
  expr?: (ctx: ZoneCtx, value: number) => string;
}

/** An enum-valued policy the UI can render as a select. The plugin interprets the key. */
export interface PolicyChoice {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface GamePlugin {
  readonly id: Id;
  readonly displayName: string;
  readonly schemaVersion: number;
  /** Known tags (elements, skill types ...). */
  readonly tags: string[];
  /** Display text for tags; UI falls back to the raw tag. */
  readonly tagLabels: Record<string, string>;
  /** Display text for skill hit labels; UI falls back to the raw label. */
  readonly hitLabels?: Record<string, string>;
  readonly zones: ZoneDef[];
  /**
   * Per-action zone chain, for games whose damage mechanisms settle differently
   * (a mechanism that neither crits nor scales with the panel needs other zones).
   * Returning undefined falls back to `zones`.
   */
  zonesFor?(action: ResolvedAction, input: CalcInput): ZoneDef[] | undefined;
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
  /** Optional named starting points the UI can offer as saved views. */
  presets?(data: GameData): { id: string; label: string; input: CalcInput }[];
  /** Optional extra scalars for `ZoneCtx.stats`, e.g. the components of the base value. */
  resolveStatParts?(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): Record<string, number>;
  /** Panel snapshot for condition evaluation; keys are stat keys, values decimals. */
  panelSnapshot?(input: CalcInput, data: GameData, mods: Modifier[], step: RotationStep): Record<string, number>;
  /** Optional enum policies exposed to the UI. */
  readonly policyChoices?: PolicyChoice[];
  /** Optional stat keys a user may type on an echo, with display text. */
  readonly statOptions?: { value: string; label: string }[];
  /** Display text for mechanism ids; UI falls back to the raw id. */
  readonly mechanismLabels?: Record<string, string>;
  /** Zone key implementing crit, so the UI can tell a non-crit chain apart. */
  readonly critZoneKey?: string;
}

export interface ZoneResult {
  key: string;
  label: string;
  value: number;
  /** Position in the chain, so the UI can order columns across steps. */
  order: number;
  contributions: { modifierId: Id; delta: number }[];
  parts?: ZonePart[];
  /** Readable expression whose evaluation reproduces `value`. */
  expr?: string;
  /** Formula ids behind the zone, so the UI need not re-resolve the chain. */
  sourceRefs?: string[];
  /** How the UI should print the value; copied from the zone definition. */
  format?: 'number' | 'multiplier';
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
  /** Zone values of the mode selected by `EvaluateOptions.contributionMode` (default expected). */
  zones: ZoneResult[];
  /** Zone values for every mode; contributions are only filled for the selected mode. */
  zonesByMode: Record<CalcMode, ZoneResult[]>;
  warnings: string[];
  /** Modifiers dropped by an unmet `condition`, with the reason, for the UI. */
  inactive: { modifierId: Id; reason: string }[];
  /** Damage mechanism of the step's skill; absent = direct. */
  mechanism?: string;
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
  /** Which mode gets per-modifier contributions and `StepResult.zones`. Default 'expected'. */
  contributionMode?: CalcMode;
}
