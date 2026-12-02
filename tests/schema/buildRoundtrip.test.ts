import { describe, expect, it } from 'vitest';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import type { Modifier } from '../../src/schema/types';
import { input, member, mod } from '../helpers/builders';

describe('build round-trip with condition / mode fields', () => {
  it('preserves conditions, mode, stacks and toggles exactly', () => {
    const m = mod('zone.bonus', 0.5, { toggle: 't1', stacks: { max: 3, default: 2 } });
    m.condition = [
      { kind: 'statAtLeast', stat: 'critRate', value: 0.7 },
      { kind: 'partyAttributeAtLeast', attribute: 'fxfire', count: 2 },
    ];
    const i = input({
      main: member({ mode: 'form-a' }),
      customModifiers: [m],
      rotation: {
        name: 'r',
        steps: [{ action: { id: 'a', skillId: 'fx.hero.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: ['t1'] }],
      },
    });
    const file = exportBuild(i);
    const back = importBuild(file);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.input).toEqual(i);
      // parse∘serialize is idempotent: a second round-trip changes nothing.
      const again = importBuild(exportBuild(back.value.input));
      expect(again.ok).toBe(true);
      if (again.ok) {
        expect(again.value.input).toEqual(i);
        expect(exportBuild(again.value.input)).toBe(exportBuild(back.value.input));
      }
    }
  });

  it('rejects an unknown condition kind', () => {
    const m = mod('zone.bonus', 0.5);
    const bad: Modifier = { ...m, condition: { kind: 'nope' } as unknown as Modifier['condition'] };
    const back = importBuild(exportBuild(input({ customModifiers: [bad] })));
    expect(back.ok).toBe(false);
  });

  it('rejects a non-string mode', () => {
    const i = input();
    const bad = { ...i, main: { ...i.main, mode: 3 as unknown as string } };
    expect(importBuild(exportBuild(bad)).ok).toBe(false);
  });
});