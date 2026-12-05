// Pure derivation for the new-algorithm input controls: enemy tier options and state,
// the harmony pair, stack gates, and capped-convert status. No React, no game text:
// every sentence is a template that the plugin supplies.

import { cappedConvert } from '../engine/modifiers';
import type { CalcResult, GamePlugin, HarmonyInputSpec, StackGateCopy } from '../engine';
import type { CalcInput, Condition, GameData, Modifier, PolicyValue } from '../schema/types';
import { INPUT_CONFIG } from './inputConfig';
import type { InputConfig } from './inputConfig';
import { ownRecord, zoneForTarget } from './lib';

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (Object.hasOwn(vars, key) ? String(vars[key]) : whole));
}

/** 0-based step indices as the 1-based list shown to people: "1、3". */
export function stepList(indices: readonly number[]): string {
  return indices.map((i) => i + 1).join('、');
}

/* ---------- enemy tier ---------- */

export interface TierModel {
  /** Steps whose skill carries a tier table, with the tiers that table has. */
  steps: { index: number; tiers: number[] }[];
  /** Union of every table's tiers, ascending. */
  options: number[];
  /** First row's base per tier, for the optional "show base" label. */
  bases: Map<number, number>;
}

export function tierModel(data: GameData, input: CalcInput): TierModel | undefined {
  const character = ownRecord(data.characters, input.main.characterId);
  const steps: TierModel['steps'] = [];
  const bases = new Map<number, number>();
  for (const [index, step] of input.rotation.steps.entries()) {
    const table = character?.skills.find((s) => s.id === step.action.skillId)?.tierBase;
    if (!table) continue;
    steps.push({ index, tiers: table.points.map((p) => p.tier) });
    for (const p of table.points) if (!bases.has(p.tier)) bases.set(p.tier, p.value);
  }
  if (steps.length === 0) return undefined;
  const options = [...new Set(steps.flatMap((s) => s.tiers))].sort((a, b) => a - b);
  return { steps, options, bases };
}

export interface TierState {
  status: 'empty' | 'ok' | 'error';
  /** 0-based indices of the steps whose table lacks the chosen tier. */
  failing: number[];
  /** A stored tier that no table has; shown as an extra option, never remapped. */
  extraOption?: number;
}

export function tierState(model: TierModel, tier: number | undefined): TierState {
  if (tier === undefined) return { status: 'empty', failing: [] };
  const failing = model.steps.filter((s) => !s.tiers.includes(tier)).map((s) => s.index);
  const extraOption = model.options.includes(tier) ? undefined : tier;
  return { status: failing.length === 0 ? 'ok' : 'error', failing, ...(extraOption === undefined ? {} : { extraOption }) };
}

/* ---------- harmony pair ---------- */

export interface HarmonyState {
  amp?: number;
  responders?: number;
  kind: 'empty' | 'partial' | 'ok';
  missing?: 'amp' | 'responders';
  preview?: { bonus: number; ampUsed: number; layers: number };
  ampWarn?: string;
  respondersWarn?: string;
}

const finiteNumber = (v: PolicyValue | undefined): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** Mirrors the engine: only two finite numbers produce the modifier. */
export function harmonyState(
  spec: HarmonyInputSpec,
  policies: CalcInput['policies'],
  config: InputConfig = INPUT_CONFIG,
): HarmonyState {
  const amp = finiteNumber(policies?.[spec.ampKey]);
  const responders = finiteNumber(policies?.[spec.respondersKey]);
  const c = spec.copy;
  const warn = config.unusualWarning;
  let ampWarn: string | undefined;
  let respondersWarn: string | undefined;
  if (amp !== undefined) {
    if (amp < 0) ampWarn = c.warnNegativeAmp;
    else if (warn.enabled && warn.ampAbove !== undefined && amp > warn.ampAbove) ampWarn = c.warnAmpUnusual;
  }
  if (responders !== undefined) {
    if (!Number.isInteger(responders) && responders >= 0) {
      respondersWarn = fill(c.warnNonIntegerResponders, { floored: Math.floor(responders) });
    } else if (warn.enabled && warn.respondersAbove !== undefined && responders > warn.respondersAbove) {
      respondersWarn = c.warnRespondersUnusual;
    }
  }
  const base = { ...(amp === undefined ? {} : { amp }), ...(responders === undefined ? {} : { responders }), ampWarn, respondersWarn };
  if (amp === undefined && responders === undefined) return { ...base, kind: 'empty' };
  if (amp === undefined || responders === undefined) {
    return { ...base, kind: 'partial', missing: amp === undefined ? 'amp' : 'responders' };
  }
  return { ...base, kind: 'ok', preview: spec.preview(amp, responders) };
}

/** Decimal or scientific notation only. Hex, binary and octal prefixes are rejected. */
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** Parse what the person typed. '' is "nothing"; anything else must be a finite decimal number. */
export function parseTyped(text: string): { kind: 'empty' } | { kind: 'number'; value: number } | { kind: 'invalid' } {
  const t = text.trim();
  if (t === '') return { kind: 'empty' };
  if (!DECIMAL.test(t)) return { kind: 'invalid' };
  const n = Number(t);
  return Number.isFinite(n) ? { kind: 'number', value: n } : { kind: 'invalid' };
}

/* ---------- stack gates ---------- */

export interface GateEntry {
  /** Modifier whose stack count is read. */
  sourceId: string;
  /** Modifier that needs it. */
  depId: string;
  depLabel: string;
  count: number;
}

function gateConditions(m: Modifier): Extract<Condition, { kind: 'stacksAtLeast' }>[] {
  if (m.condition === undefined) return [];
  const list = Array.isArray(m.condition) ? m.condition : [m.condition];
  return list.filter((c): c is Extract<Condition, { kind: 'stacksAtLeast' }> => c.kind === 'stacksAtLeast');
}

export function collectGates(candidates: readonly Modifier[]): GateEntry[] {
  const seen = new Set<string>();
  const out: GateEntry[] = [];
  for (const m of candidates) {
    for (const c of gateConditions(m)) {
      const key = `${c.modifierId}|${m.id}|${c.count}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ sourceId: c.modifierId, depId: m.id, depLabel: m.label, count: c.count });
    }
  }
  return out;
}

export interface GateLine {
  tone: 'warn' | 'ok';
  text: string;
  /** The modifier the line is about, when it names exactly one. */
  depId?: string;
}

export function gateLines(entries: readonly GateEntry[], current: number, copy: StackGateCopy): GateLine[] {
  const unmet = entries.filter((e) => current < e.count);
  const met = entries.filter((e) => current >= e.count);
  const lines: GateLine[] = [];
  if (unmet.length > 1) {
    lines.push({ tone: 'warn', text: fill(copy.gateManyUnmet, { n: unmet.length }) });
  } else {
    for (const e of unmet) {
      lines.push({ tone: 'warn', text: fill(copy.gateUnmet, { count: e.count, current, depLabel: e.depLabel }), depId: e.depId });
    }
  }
  for (const e of met) {
    lines.push({ tone: 'ok', text: fill(copy.gateMet, { count: e.count, depLabel: e.depLabel }), depId: e.depId });
  }
  return lines;
}

const STACK_REASON = /^层数 (\S+) (\d+) < (\d+)$/;

/**
 * Rewrite the engine's stack-gate reason with the source modifier's label. Any other
 * reason is returned untouched. `activeIds` lets us tell "source is off" from "too few".
 */
export function rewriteInactiveReason(
  reason: string,
  modifiers: ReadonlyMap<string, Modifier>,
  activeIds: ReadonlySet<string> | undefined,
  copy: StackGateCopy | undefined,
): string {
  const hit = copy ? STACK_REASON.exec(reason) : null;
  if (!copy || !hit) return reason;
  const [, id = '', currentText = '0', countText = '0'] = hit;
  const source = modifiers.get(id);
  const srcLabel = source?.label ?? id;
  if (source !== undefined && activeIds !== undefined && !activeIds.has(id) && Number(currentText) === 0) {
    return fill(copy.drawerReasonSourceOff, { srcLabel, count: countText });
  }
  return fill(copy.drawerReasonUnmet, { srcLabel, current: currentText, count: countText });
}

/* ---------- capped convert ---------- */

export interface ConvertStatus {
  /** Source value read from the pre-convert panel (0 when the key is missing). */
  source: number;
  /** Whole steps, as the engine counts them. */
  steps: number;
  /** Steps x gain, before the cap. */
  raw: number;
  /** What the engine adds after the cap. */
  value: number;
  capped: boolean;
  unknownSource: boolean;
  kind: 'capped' | 'open' | 'zero' | 'unknown';
}

/**
 * Display status of one convert block, computed by calling `cappedConvert` itself (its 1e-8
 * alignment included) with the cap lifted, so no rounding rule is written twice.
 */
export function convertStatus(
  spec: NonNullable<Modifier['convert']>,
  panel: Readonly<Record<string, number>>,
): ConvertStatus {
  const unknownSource = !Object.hasOwn(panel, spec.stat);
  const source = unknownSource ? 0 : (panel[spec.stat] ?? 0);
  const lifted = Number.MAX_VALUE;
  const steps = cappedConvert(source, spec.per, 1, lifted);
  const raw = cappedConvert(source, spec.per, spec.gain, lifted);
  const value = cappedConvert(source, spec.per, spec.gain, spec.cap);
  const capped = steps > 0 && raw >= spec.cap;
  const kind = unknownSource ? 'unknown' : steps === 0 ? 'zero' : capped ? 'capped' : 'open';
  return { source, steps, raw, value, capped, unknownSource, kind };
}

export interface ConvertReport {
  modifierId: string;
  label: string;
  target: string;
  spec: NonNullable<Modifier['convert']>;
  /** Zone that carries (or would carry) the converted value. */
  zoneKey?: string;
  /** `inactive`: a condition or toggle dropped it. `unavailable`: no result for the step. */
  state: 'active' | 'inactive' | 'unavailable';
  status?: ConvertStatus;
  /**
   * More than one collected modifier shares an id. The deck rebuilds the pre-convert
   * panel from a Map that keeps the first record, so the source value can disagree
   * with the engine and the cap judgment is withheld.
   */
  ambiguousPanel: boolean;
}

function duplicateIds(mods: readonly Modifier[]): Set<string> {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const m of mods) {
    if (seen.has(m.id)) dups.add(m.id);
    else seen.add(m.id);
  }
  return dups;
}

/**
 * Convert modifiers of the focused step. The pre-convert panel is rebuilt from the
 * modifiers that appear in the step's zone contributions (every active one lands in a
 * zone). That set matches the engine when every id is unique. When two records share
 * an id, the engine still adds both, but this rebuild keeps only the first, so the
 * source value can come out low; the row is then marked `ambiguousPanel`.
 */
export function convertReports(
  plugin: GamePlugin,
  data: GameData,
  input: CalcInput,
  focus: number,
  result: CalcResult,
  modifiers: ReadonlyMap<string, Modifier>,
): ConvertReport[] {
  const converts = [...modifiers.values()].filter((m) => m.op === 'convert' && m.convert !== undefined);
  if (converts.length === 0) return [];
  const step = input.rotation.steps[focus];
  const stepResult = result.steps[focus];
  const collected = [
    ...plugin.collectModifiers(input, data),
    ...input.customModifiers,
    ...(input.enemy.extra ?? []),
    ...(step?.tempModifiers ?? []),
  ];
  const ambiguousPanel = duplicateIds(collected).size > 0;
  const lookup = new Map(modifiers);
  for (const t of step?.tempModifiers ?? []) if (!lookup.has(t.id)) lookup.set(t.id, t);
  const activeIds = new Set(stepResult?.zones.flatMap((z) => z.contributions.map((c) => c.modifierId)) ?? []);
  const sourceMods = [...activeIds]
    .map((id) => lookup.get(id))
    .filter((m): m is Modifier => m !== undefined && m.op !== 'convert');
  const panel = step && stepResult ? (plugin.panelSnapshot?.(input, data, sourceMods, step) ?? {}) : {};
  return converts.map((m): ConvertReport => {
    const spec = m.convert!;
    const carrying = stepResult?.zones.find((z) => z.contributions.some((c) => c.modifierId === m.id));
    const zoneKey = carrying?.key ?? zoneForTarget(plugin.zones, m.target)?.zone.key;
    const base = {
      modifierId: m.id,
      label: m.label,
      target: m.target,
      spec,
      ambiguousPanel,
      ...(zoneKey === undefined ? {} : { zoneKey }),
    };
    if (!stepResult) return { ...base, state: 'unavailable' };
    if (!activeIds.has(m.id)) return { ...base, state: 'inactive' };
    return { ...base, state: 'active', status: convertStatus(spec, panel) };
  });
}

/** Ids of every modifier that took part in the step, for the stack-gate wording. */
export function activeIdsOf(result: CalcResult, focus: number): Set<string> | undefined {
  const step = result.steps[focus];
  return step ? new Set(step.zones.flatMap((z) => z.contributions.map((c) => c.modifierId))) : undefined;
}
