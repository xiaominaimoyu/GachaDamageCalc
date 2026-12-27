// Formatting, generic control derivation and local persistence for the UI.
// Nothing here knows a game, a character or a skill: every label comes from the
// plugin or the data layer.

import { useEffect, useRef, useState } from 'react';
import { getCatalogued } from '../catalog';
import { matchTarget } from '../engine';
import type { GamePlugin, ZoneDef } from '../engine';
import type { CalcInput, GameData, Modifier, PartyMember } from '../schema/types';

export const STORAGE_PREFIX = 'gdc.v1.';

/** Read a catalogue entry only when the id is an own key. Prototype names therefore stay missing. */
export function ownRecord<T>(record: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}


/** Must match the number of `.zone[data-slot]` colour rules (--z0..) in styles.css. */
export const ZONE_COLOR_SLOTS = 10;

export function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('zh-CN');
}

export function fmtNum(n: number, digits = 4): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

export function fmtPct(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}

export function fmtSignedPct(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  const v = (n * 100).toFixed(digits);
  return `${n > 0 ? '+' : ''}${v}%`;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi);
}

/** Flat stats are absolute numbers; everything else is a decimal fraction. */
export function statUnit(data: GameData, stat: string): 'flat' | 'pct' {
  const known = data.substats?.types.find((t) => t.stat === stat);
  if (known) return known.unit;
  return stat.endsWith('Flat') ? 'flat' : 'pct';
}

export function fmtStat(data: GameData, stat: string, value: number): string {
  return statUnit(data, stat) === 'flat' ? fmtInt(value) : fmtPct(value);
}

/** Published legal rolls for a substat, empty when the game records no ladder. */
export function substatRolls(data: GameData, stat: string): { value: number; p: number }[] {
  return data.substats?.types.find((t) => t.stat === stat)?.rolls ?? [];
}

/** Tween a number for the headline readout; honours prefers-reduced-motion. */
export function useAnimatedNumber(target: number, ms = 420): number {
  const [shown, setShown] = useState(target);
  const currentRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = currentRef.current;
    if (reduce || from === target || !Number.isFinite(target)) {
      currentRef.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = clamp((now - start) / ms, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = from + (target - from) * eased;
      currentRef.current = value;
      setShown(value);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
      else {
        currentRef.current = target;
        setShown(target);
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [target, ms]);

  return shown;
}

/* ---------- generic control derivation ---------- */

export interface ToggleItem {
  id: string;
  label: string;
  target: string;
  value: number;
  shared: number;
}

export interface ToggleGroup {
  key: string;
  label: string;
  slot: number;
  items: ToggleItem[];
}

export function zoneForTarget(zones: readonly ZoneDef[], target: string): { zone: ZoneDef; slot: number } | undefined {
  const sorted = [...zones].sort((a, b) => a.order - b.order);
  for (const [slot, zone] of sorted.entries()) {
    if (zone.collect.some((p) => matchTarget(p, target))) return { zone, slot };
  }
  return undefined;
}

/** Every UI toggle the current build can offer, grouped by the zone it feeds. */
export function deriveToggleGroups(plugin: GamePlugin, data: GameData, input: CalcInput): ToggleGroup[] {
  const candidates: Modifier[] = [
    ...plugin.collectModifiers(input, data),
    ...input.customModifiers,
    ...(input.enemy.extra ?? []),
  ];
  const byToggle = new Map<string, ToggleItem>();
  for (const m of candidates) {
    if (m.toggle === undefined) continue;
    const seen = byToggle.get(m.toggle);
    if (seen) seen.shared += 1;
    else byToggle.set(m.toggle, { id: m.toggle, label: m.label, target: m.target, value: m.value, shared: 1 });
  }
  const groups = new Map<string, ToggleGroup>();
  for (const item of byToggle.values()) {
    const hit = zoneForTarget(plugin.zones, item.target);
    const key = hit?.zone.key ?? 'unzoned';
    const label = hit?.zone.label ?? '其他';
    const slot = hit?.slot ?? 7;
    const group = groups.get(key) ?? { key, label, slot, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.slot - b.slot);
}

export interface StackControl {
  id: string;
  label: string;
  max: number;
  value: number;
  target: string;
  slot: number;
}

/** Every stackable modifier, with its current count taken from the policies. */
export function deriveStacks(plugin: GamePlugin, data: GameData, input: CalcInput): StackControl[] {
  const seen = new Map<string, StackControl>();
  for (const m of plugin.collectModifiers(input, data)) {
    if (!m.stacks || seen.has(m.id)) continue;
    const hit = zoneForTarget(plugin.zones, m.target);
    seen.set(m.id, {
      id: m.id,
      label: m.label,
      max: m.stacks.max,
      value: clamp(Math.floor(m.stacks.default), 0, m.stacks.max),
      target: m.target,
      slot: hit?.slot ?? 7,
    });
  }
  return [...seen.values()].sort((a, b) => a.slot - b.slot);
}

export function uniqueLevels(tables: { points: { level: number }[] }[]): number[] {
  const set = new Set<number>();
  for (const t of tables) for (const p of t.points) set.add(p.level);
  return [...set].sort((a, b) => a - b);
}

/**
 * Every level the base-stat tables can resolve, including interpolated ones. The range
 * is the intersection of the tables' spans so no offered level fails on a sibling table.
 */
export function coveredLevels(tables: { points: { level: number }[] }[]): number[] {
  const spans = tables
    .filter((t) => t.points.length > 0)
    .map((t) => {
      const levels = t.points.map((p) => p.level);
      return { lo: Math.min(...levels), hi: Math.max(...levels) };
    });
  if (spans.length === 0) return [];
  const lo = Math.max(...spans.map((s) => s.lo));
  const hi = Math.min(...spans.map((s) => s.hi));
  if (lo > hi) return uniqueLevels(tables);
  const out: number[] = [];
  for (let l = lo; l <= hi; l++) out.push(l);
  return out;
}

export function characterLevels(data: GameData, member: PartyMember): number[] {
  const c = getCatalogued(data.characters, member.characterId);
  if (!c) return [];
  return coveredLevels([c.baseStats.hp, c.baseStats.atk, c.baseStats.def]);
}

export function weaponLevels(data: GameData, member: PartyMember): number[] {
  const w = getCatalogued(data.weapons, member.weaponId);
  if (!w) return [];
  return coveredLevels([w.baseAtk, w.subStat.value]);
}

function levelHint(tables: { points: { level: number }[] }[], current: number): string | undefined {
  const recorded = uniqueLevels(tables);
  if (recorded.length <= 1) return '数据仅录入该等级';
  return recorded.includes(current) ? undefined : '该等级为突破点间插值估计';
}

export function characterLevelHint(data: GameData, member: PartyMember): string | undefined {
  const c = getCatalogued(data.characters, member.characterId);
  return c ? levelHint([c.baseStats.hp, c.baseStats.atk, c.baseStats.def], member.level) : undefined;
}

export function weaponLevelHint(data: GameData, member: PartyMember): string | undefined {
  const w = getCatalogued(data.weapons, member.weaponId);
  return w ? levelHint([w.baseAtk, w.subStat.value], member.weaponLevel) : undefined;
}

export function refineRanks(data: GameData, member: PartyMember): number[] {
  const w = getCatalogued(data.weapons, member.weaponId);
  if (!w) return [];
  return w.passive.map((p) => p.rank).sort((a, b) => a - b);
}

export function maxChain(data: GameData, member: PartyMember): number {
  const c = getCatalogued(data.characters, member.characterId);
  if (!c || c.chain.length === 0) return 0;
  return Math.max(...c.chain.map((n) => n.index));
}

export function elementTags(plugin: GamePlugin): string[] {
  return plugin.tags.filter((t) => t.startsWith('element:'));
}

/** Set piece counts of a member, derived from distinct echo names per set. */
export function setCounts(data: GameData, member: PartyMember): { setId: string; name: string; count: number; thresholds: number[] }[] {
  const names = new Map<string, Set<string>>();
  for (const e of member.echoes) {
    const set = names.get(e.setId) ?? new Set<string>();
    set.add(e.echoName);
    names.set(e.setId, set);
  }
  const out: { setId: string; name: string; count: number; thresholds: number[] }[] = [];
  for (const [setId, set] of names) {
    const record = getCatalogued(data.echoSets, setId);
    out.push({
      setId,
      name: record?.name ?? '',
      count: set.size,
      thresholds: record ? Object.keys(record.pieces).map(Number).sort((a, b) => a - b) : [],
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/* ---------- persistence ---------- */

export function readStore<T>(key: string): T | undefined {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function writeStore(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    /* storage unavailable (private mode, quota): the app still works in memory */
    return false;
  }
}

export function removeStore(key: string): void {
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    /* ignore */
  }
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}