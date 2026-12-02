// Mechanism registry: a mechanism id maps to a zone chain. Adding a mechanism
// (e.g. 恒谐 once published) is a new entry here, not an engine branch.
// Chains reuse the direct zones where the mechanism genuinely eats them.

import type { ZoneDef } from '../../engine/types';
import { wuwaZones } from './zones';

const pick = (keys: string[]): ZoneDef[] => keys.map((k) => wuwaZones.find((z) => z.key === k)!);

// UNVERIFIED:F28 -- effect damage deepens through its own zone, not generic amplify.
const effectAmplify: ZoneDef = {
  key: 'effectAmplify',
  label: '效应加深区',
  order: 35,
  collect: ['zone.effectAmplify'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F28'],
};

// UNVERIFIED:F29 -- 偏谐 damage increase driven by 谐度破坏增幅.
const harmony: ZoneDef = {
  key: 'harmony',
  label: '谐度增幅区',
  order: 36,
  collect: ['zone.harmony'],
  combine: { kind: 'onePlusSum' },
  sourceRefs: ['F29'],
};

export const mechanismChains: Record<string, ZoneDef[]> = {
  direct: wuwaZones,
  // 效应: no crit, no panel scaling, no generic bonus/amplify.
  effect: [...pick(['base', 'mv']), effectAmplify, ...pick(['def', 'res', 'final'])],
  // 偏谐 (震谐/骇破): no crit, no generic bonus/amplify; still eats defence.
  resonance: [...pick(['base', 'mv']), harmony, ...pick(['def', 'res', 'final'])],
};

export function chainFor(mechanism: string | undefined): ZoneDef[] {
  return mechanismChains[mechanism ?? 'direct'] ?? wuwaZones;
}