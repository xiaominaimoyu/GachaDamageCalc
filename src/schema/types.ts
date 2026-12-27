// Data-layer types shared by the engine, game plugins and data files.
// Shapes follow plan v1.2 section 2.3. Deviations from the plan sketch are
// marked "DEVIATION" and listed in docs/decisions.md.

import type { TimelineSpec } from './timeline';

export type Id = string;

export interface SourceRef {
  // DEVIATION: 'placeholder' added so example numbers are never labelled as
  // in-game readings.
  kind: 'ingame' | 'wiki-crosscheck' | 'measured' | 'forum-crosscheck' | 'official-disclosure' | 'placeholder';
  url?: string;
  accessedAt: string; // ISO date, UTC+8
  locator?: string;
  note?: string;
}

export interface Provenance {
  sources: SourceRef[]; // at least 1
  gameVersion: string;
  schemaVersion: number;
  enteredAt: string;
  reviewedAt?: string;
  status: 'draft' | 'reviewed' | 'disputed';
  confidence: 'primary' | 'secondary';
  // DEVIATION: explicit flag. true = invented example number, not a game value.
  placeholder?: boolean;
}

export type TagExpr =
  | { any: string[] }
  | { all: string[] }
  | { not: TagExpr }
  | 'always';

/** Optional extra gate on a modifier; absent means unconditional. Array = AND. */
export type Condition =
  | { kind: 'statAtLeast'; stat: string; value: number }
  | { kind: 'partyAttributeAtLeast'; attribute: string; count: number }
  | { kind: 'partyHas'; characterId: Id }
  | { kind: 'mode'; mode: string }
  | { kind: 'stacksAtLeast'; modifierId: Id; count: number };

export interface Modifier {
  id: Id;
  label: string;
  target: string; // stat key or zone key, e.g. "stat.atkPct", "zone.bonus"
  op: 'add' | 'mul' | 'set' | 'convert';
  value: number; // decimal, 0.2 = 20%. Ignored when op is `convert`.
  /**
   * For `convert`: each whole `per` of panel[`stat`] adds `gain` to `target`,
   * capped at `cap`. `stat` is a panel-snapshot key, not a modifier target.
   */
  convert?: { stat: string; per: number; gain: number; cap: number };
  appliesTo: TagExpr;
  toggle?: Id;
  stacks?: { max: number; default: number };
  group?: string;
  condition?: Condition | Condition[];
  provenance: Provenance;
}

export interface SparseTable {
  points: { level: number; value: number }[];
}

/** Discrete enemy-tier rows. `tier` is not a character level. */
export interface TierTable {
  points: { tier: number; value: number }[];
}

export interface MvChange {
  skillId: Id;
  hitLabel?: string;
  kind: 'additive' | 'multiplicative';
  value: number;
}

export interface ChainNode {
  index: 1 | 2 | 3 | 4 | 5 | 6;
  effects: Modifier[];
  mvChanges: MvChange[];
  provenance: Provenance;
}

export interface SkillRecord {
  id: Id;
  name: string;
  nameType: string; // UI name type; not matched by default (F19)
  dmgType: string; // settlement type; matched by default (F19)
  tags: string[];
  scalesWith: 'atk' | 'hp' | 'def';
  /** Damage mechanism id; absent = direct. The plugin maps it to a zone chain. */
  mechanism?: string;
  /** Level-keyed fixed base for mechanisms that do not scale with the panel. */
  fixedBase?: SparseTable;
  /**
   * Enemy-tier fixed base. Looked up by exact `EnemyInput.tier`, with no
   * interpolation. Absent on every shipped skill; fixture-only until a
   * sourced table exists.
   */
  tierBase?: TierTable;
  hits: { label: string; mv: SparseTable }[];
  // F05: kept in data, default 0, never enters a zone in this version.
  flatDamage: number;
  provenance: Provenance;
}

/** Discrete stack rows. `stacks` is not a character level and is not a cap. */
export interface StackTable {
  points: { stacks: number; value: number }[];
}

/**
 * Game-scoped effect base values, not attached to any character.
 * `fixedBase` is character level → 1-stack pre-mitigation base (no extrapolation).
 * `stackBase` is an exact stack-count match: no interpolation, no extrapolation,
 * and no maximum-stack field. A missing stack is an error, not a cap.
 */
export interface EffectRecord {
  id: Id;
  name: string;
  element: string;
  mechanism: 'effect';
  fixedBase: SparseTable;
  stackBase: StackTable;
  provenance: Provenance;
}

export interface CharacterRecord {
  id: Id;
  name: string;
  element: string;
  weaponType: string;
  baseStats: Record<'hp' | 'atk' | 'def', SparseTable>;
  skills: SkillRecord[];
  chain: ChainNode[];
  passives: Modifier[];
  provenance: Provenance;
}

export interface WeaponRecord {
  id: Id;
  name: string;
  type: string;
  baseAtk: SparseTable;
  subStat: { stat: string; value: SparseTable };
  passive: { rank: 1 | 2 | 3 | 4 | 5; effects: Modifier[] }[];
  provenance: Provenance;
}

export interface EchoSetRecord {
  id: Id;
  name: string;
  pieces: Record<number, Modifier[]>; // key = piece count, not hard-coded
  provenance: Provenance;
}

/** One legal substat roll and its published probability (decimal, not percent). */
export interface SubstatRoll {
  value: number;
  p: number;
}

export interface SubstatType {
  stat: string;
  label: string;
  unit: 'flat' | 'pct';
  rolls: SubstatRoll[];
}

/**
 * Published substat ladders. `appearance` follows P = 1 / (typeCount - n), where n is
 * the number of already-activated (tuner) or locked (reconstructor) substats.
 */
export interface SubstatTable {
  id: Id;
  name: string;
  types: SubstatType[];
  appearance: {
    byActivated: { count: number; p: number }[];
    byLocked: { locked: number; rerolled: number; p: number }[];
  };
  provenance: Provenance;
}

// A user's own echo; never stored in the data layer.
export interface EchoInstance {
  setId: Id;
  cost: 1 | 3 | 4;
  echoName: string;
  mainStats: { stat: string; value: number }[];
  subStats: { stat: string; value: number }[];
}

export interface EnemyInput {
  level: number;
  res: Record<string, number>;
  /** Optional enemy tier for skills that carry `tierBase`. Ignored otherwise. */
  tier?: number;
  extra?: Modifier[];
}

export interface Action {
  id: Id;
  /** Exactly one of `skillId` and `effectId` must be set. */
  skillId?: Id;
  hitLabel?: string;
  skillLevel: number;
  extraTags?: string[];
  /** Unbound effect id (not a character skill id). */
  effectId?: Id;
  /** Exact stack count for `effectId` lookup against `stackBase`. Only allowed with `effectId`. */
  stacks?: number;
}

export interface RotationStep {
  action: Action;
  count: number;
  toggles: Id[];
  tempModifiers?: Modifier[];
}

export interface Rotation {
  name: string;
  steps: RotationStep[];
}

export interface PartyMember {
  characterId: Id;
  level: number;
  chain: number;
  weaponId: Id;
  // DEVIATION: weapon level is needed to look up the sparse base-ATK table.
  weaponLevel: number;
  refine: number;
  echoes: EchoInstance[];
  /** Character form / mode, for `mode` conditions; absent = default form. */
  mode?: string;
}

export type PolicyValue = string | number | boolean;

export interface CalcInput {
  gameId: Id;
  dataVersion: string;
  main: PartyMember;
  teammates: PartyMember[];
  enemy: EnemyInput;
  rotation: Rotation;
  customModifiers: Modifier[];
  // DEVIATION: per-calculation policy switches for conflicting formulas
  // (plan 2.2 "conflict policy configurable"); interpreted by the plugin.
  policies?: Record<string, PolicyValue>;
  timeline?: TimelineSpec;
}

export interface GameData {
  characters: Record<Id, CharacterRecord>;
  weapons: Record<Id, WeaponRecord>;
  echoSets: Record<Id, EchoSetRecord>;
  substats?: SubstatTable;
  /** Optional. Absent or empty keeps the previous evaluation path. */
  effects?: Record<Id, EffectRecord>;
  manifest: {
    gameId: Id;
    dataVersion: string;
    schemaVersion: number;
    files: { path: string; sha256: string }[];
  };
}

export interface CalibrationCase {
  id: Id;
  recordedAt: string;
  gameVersion: string;
  input: CalcInput;
  isCrit: boolean;
  observedDamage: number;
  evidence: 'local-screenshot'; // screenshots stay on the user's machine
}
