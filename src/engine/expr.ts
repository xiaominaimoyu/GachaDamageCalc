// Readable, re-computable expression text for a zone. Protocol: leaves are
// `value:label`, adds sit inside parentheses, and a step joins its zones with
// " * " at parenthesis depth 0. The text is machine-parseable: splitFactors +
// factorParts + evalArithmetic reproduce the zone value from the text alone.

import type { Modifier } from '../schema/types';
import { addValue, mulFactor } from './modifiers';
import type { ZoneCtx, ZoneDef } from './types';

/** 12 significant digits keep re-multiplication inside a 1e-9 relative error. */
export function exprNumber(n: number): string {
  return String(Number(n.toPrecision(12)));
}

/** Leaf labels must carry no operator or separator, or the text stops parsing. */
export function exprLabel(text: string): string {
  return text.split(/[：:（(+\-*/]/)[0]!.trim() || '项';
}

function leaf(value: number, label: string): string {
  return `${exprNumber(value)}:${exprLabel(label)}`;
}

function sumBody(mods: readonly Modifier[]): string {
  const sets = mods.filter((m) => m.op === 'set');
  const adds = mods.filter((m) => m.op === 'add');
  const muls = mods.filter((m) => m.op === 'mul');
  const last = sets[sets.length - 1];
  const addPart = last
    ? leaf(last.value, last.label)
    : ['1', ...adds.map((m) => leaf(addValue(m), m.label))].join(' + ');
  // The add sum is one operand of every mul factor, so it needs its own parens.
  let inner = muls.length > 0 ? `(${addPart})` : addPart;
  for (const m of muls) inner += ` * ${leaf(mulFactor(m), m.label)}`;
  return inner;
}

function productBody(mods: readonly Modifier[]): string {
  const groups = new Map<string, Modifier[]>();
  for (const m of mods) {
    const key = m.group ?? `#${m.id}`;
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  return [...groups.values()].map((g) => `(${sumBody(g)})`).join(' * ');
}

// Only the zone that owns the warning gets the suffix; F08 / F12 are truncation
// notices, not uncertainty, so they never add one.
const UNCERTAIN: Record<string, string[]> = {
  base: ['F30'],
  mv: ['F04'],
  def: ['F11', 'F13'],
  res: ['F16'],
};

function withUncertainty(text: string, ctx: ZoneCtx, zone: ZoneDef): string {
  const codes = UNCERTAIN[zone.key];
  const hit = codes?.some((c) => ctx.warned?.has(c)) ?? false;
  return hit ? `${text}（未核实）` : text;
}

/** Fallback expression for any zone: parts, else its combine shape, else the value. */
export function defaultZoneExpr(ctx: ZoneCtx, value: number, zone: ZoneDef): string {
  const parts = zone.parts?.(ctx);
  let body: string;
  if (parts && parts.length > 0) body = parts.map((p) => leaf(p.value, p.label)).join(' + ');
  else if (zone.combine.kind === 'onePlusSum') body = sumBody(ctx.mods);
  else if (zone.combine.kind === 'product') body = productBody(ctx.mods);
  else return withUncertainty(`${exprNumber(value)}:${zone.label}`, ctx, zone);
  if (body === '1') return withUncertainty(`1:${zone.label}`, ctx, zone);
  return withUncertainty(`(${body}):${zone.label}`, ctx, zone);
}

/** Split a step expression on " * " only at parenthesis depth 0. */
export function splitFactors(expr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]!;
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && expr.startsWith(' * ', i)) {
      out.push(cur);
      cur = '';
      i += 2;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

/** A factor is `arithmetic:label`; the label is the last depth-0 colon's right side. */
export function factorParts(factor: string): { expr: string; label: string } {
  let depth = 0;
  let idx = -1;
  for (let i = 0; i < factor.length; i++) {
    const ch = factor[i]!;
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ':' && depth === 0) idx = i;
  }
  if (idx < 0) return { expr: factor, label: '' };
  return { expr: factor.slice(0, idx), label: factor.slice(idx + 1) };
}

/** Evaluate `+ - * /` and parentheses after dropping every `:label` leaf tag. */
export function evalArithmetic(input: string): number {
  const s = input.replace(/:[^+\-*/()]+/g, '');
  let i = 0;
  const ws = () => {
    while (i < s.length && s[i] === ' ') i++;
  };
  const factor = (): number => {
    ws();
    if (s[i] === '(') {
      i++;
      const v = expr();
      ws();
      if (s[i] === ')') i++;
      return v;
    }
    if (s[i] === '-') {
      i++;
      return -factor();
    }
    const m = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw new Error(`expr: unexpected token at ${i} in "${s}"`);
    i += m[0].length;
    return Number(m[0]);
  };
  const term = (): number => {
    let v = factor();
    ws();
    while (s[i] === '*' || s[i] === '/') {
      const op = s[i++];
      const r = factor();
      v = op === '*' ? v * r : v / r;
      ws();
    }
    return v;
  };
  const expr = (): number => {
    let v = term();
    ws();
    while (s[i] === '+' || s[i] === '-') {
      const op = s[i++];
      const r = term();
      v = op === '+' ? v + r : v - r;
      ws();
    }
    return v;
  };
  const v = expr();
  ws();
  if (i !== s.length) throw new Error(`expr: trailing input "${s.slice(i)}"`);
  return v;
}