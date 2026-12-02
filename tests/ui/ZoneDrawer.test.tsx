// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ZoneDrawer } from '../../src/ui/ZoneDrawer';
import type { Modifier } from '../../src/schema/types';
import { input, mod } from '../helpers/builders';
import { calc } from '../helpers/calc';

afterEach(cleanup);

describe('ZoneDrawer inactive modifiers', () => {
  it('lists unmet conditions with their reason and the modifier label', () => {
    const m = mod('zone.bonus', 0.5);
    m.label = '条件增益示例';
    m.condition = { kind: 'statAtLeast', stat: 'critRate', value: 0.7 };
    const r = calc(input({ customModifiers: [m] }));
    const zone = r.steps[0]!.zones.find((z) => z.key === 'bonus')!;
    const modifiers = new Map<string, Modifier>([[m.id, m]]);
    render(
      <ZoneDrawer
        zone={zone}
        slot={3}
        stepIndex={0}
        modifiers={modifiers}
        inactive={r.steps[0]!.inactive}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText(/未生效增益 · 1 项/)).toBeInTheDocument();
    expect(screen.getByText('条件增益示例')).toBeInTheDocument();
    expect(screen.getByText(/条件未满足：面板 critRate/)).toBeInTheDocument();
  });

  it('renders no inactive section when everything applies', () => {
    const r = calc();
    const zone = r.steps[0]!.zones.find((z) => z.key === 'bonus')!;
    render(
      <ZoneDrawer zone={zone} slot={3} stepIndex={0} modifiers={new Map()} inactive={[]} onClose={() => {}} />,
    );
    expect(screen.queryByText(/未生效增益/)).toBeNull();
  });
});