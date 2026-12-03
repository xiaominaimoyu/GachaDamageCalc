// Pure formula helpers of the Wuthering Waves plugin. Every function cites the
// plan section 5 row it implements (F01...). Formulas are written from the plan's
// own description; numbers in tests are fictional.

export type DefStrategy = 'multiplicative' | 'additive';
export type MvStructure = 'A' | 'B';

// F10 / F13 constants (plan 5.2). The defence zone is C / (C + E * k).
export const ATTACKER_DEF_BASE = 800;
export const DEF_PER_LEVEL = 8;
export const ENEMY_DEF_BASE = 792;
// F13: the plan says the high-level formula 792 + 8L is cross-checked only for
// high levels; a second-hand table deviates at low levels. Below this level the
// result carries a warning. The table itself is NOT used as a default constant.
// UNVERIFIED:F13 (low-level segment only)
export const LOW_LEVEL_DEF_BELOW = 30;

// F08: base crit values (plan 5.2; crit rate only from a single source).
export const BASE_CRIT_RATE = 0.05;
export const BASE_CRIT_DMG = 1.5;

// F16: boundary of the "high resistance" segment.
export const HIGH_RES_FROM = 0.8;

/** F02: panel value = white value x (1 + sum of percent) + sum of flat. */
export function panelStat(white: number, pctSum: number, flatSum: number): number {
  return white * (1 + pctSum) + flatSum;
}

/**
 * F04: motion value from the raw skill value, additive increases and
 * multiplicative boosts. Structure A (default) = (raw + add) x (1 + mul).
 * Structure B = raw x (1 + mul) + add, i.e. the boost does not act on the additive
 * part (the plan's "boost of the increase" term is 0 because the data has no such field).
 */
// UNVERIFIED:F04 -- A/B structure is undecided; default A, configurable.
export function motionValue(raw: number, addSum: number, mulSum: number, structure: MvStructure): number {
  if (structure === 'B') return raw * (1 + mulSum) + addSum;
  return (raw + addSum) * (1 + mulSum);
}

/** F08: effective crit rate (clamped to [0, 1]) and crit damage multiplier. */
export function critStats(rateSum: number, dmgSum: number): { rate: number; dmg: number; rateClamped: boolean } {
  const raw = BASE_CRIT_RATE + rateSum;
  const rate = Math.min(Math.max(raw, 0), 1);
  return { rate, dmg: BASE_CRIT_DMG + dmgSum, rateClamped: rate !== raw };
}

/** F08: crit zone per mode. A crit does not add 1 to the crit damage. */
export function critZone(mode: 'noCrit' | 'crit' | 'expected', rate: number, dmg: number): number {
  if (mode === 'noCrit') return 1;
  if (mode === 'crit') return dmg;
  return 1 + rate * (dmg - 1);
}

/**
 * F11: combine ignore-defence and defence-reduction into the coefficient k.
 * F12: k is clamped to >= 0; the single-source claim of a defence-zone ceiling above
 * 100% is not adopted (it contradicts F10).
 */
// UNVERIFIED:F11 -- sources conflict when both are non-zero; default multiplicative.
export function defenseCoefficient(
  ignore: number,
  reduce: number,
  strategy: DefStrategy,
): { k: number; clamped: boolean; conflict: boolean } {
  const raw = strategy === 'additive' ? 1 - ignore - reduce : (1 - ignore) * (1 - reduce);
  const k = Math.max(raw, 0);
  return { k, clamped: k !== raw, conflict: ignore !== 0 && reduce !== 0 };
}

/** F13: enemy defence value for a level (high-level formula). */
export function enemyDefense(enemyLevel: number): number {
  return ENEMY_DEF_BASE + DEF_PER_LEVEL * enemyLevel;
}

/** F10 / F17: defence zone. `attackerLevel` is the character level, not the skill level. */
export function defenseZone(attackerLevel: number, enemyLevel: number, k: number): number {
  const c = ATTACKER_DEF_BASE + DEF_PER_LEVEL * attackerLevel;
  const e = enemyDefense(enemyLevel);
  return c / (c + e * k);
}

/**
 * F15 / F16: resistance zone for an effective resistance `res`.
 * res < 0: 1 - res/2; 0 <= res < 0.8: 1 - res; res >= 0.8: 1 / (1 + 5 res)
 * (single source, continuous at 0.8).
 */
// UNVERIFIED:F16 -- the high-resistance segment is single-source.
export function resistanceZone(res: number): number {
  if (res < 0) return 1 - res / 2;
  if (res < HIGH_RES_FROM) return 1 - res;
  return 1 / (1 + 5 * res);
}

/**
 * 集谐终伤加算：每点谐度破坏增幅、每一层 +0.12% 最终伤害。
 * 层数 = 1 + 响应角色数（负层数按 0，小数层数向下取整）。
 * 增幅为负时夹到 0，不做成负的最终伤害。
 * 这是最终伤害区的加算项，不进入谐度增幅区。
 */
export function concertoFinalBonus(amp: number, responders: number): number {
  const stacks = 1 + Math.max(0, Math.floor(responders));
  return (0.12 / 100) * Math.max(0, amp) * stacks;
}
