// @vitest-environment jsdom
// 骇破开关出现在控制台，并带上 inputCopy 里的「未核实」标记。默认值与 HACK_SWITCHES 一致。
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HACK_SWITCHES } from '../../src/games/wuwa/mechanisms';
import { wuwaInputs } from '../../src/games/wuwa/inputCopy';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { ControlDeck } from '../../src/ui/ControlDeck';
import { gameData, input } from '../helpers/builders';

afterEach(() => {
  cleanup();
});

const noop = {
  onPolicy: () => {},
  onPolicyNumber: () => {},
  onStack: () => {},
  onToggle: () => {},
  onEnemyLevel: () => {},
  onEnemyTier: () => {},
  onEnemyRes: () => {},
  onOpenConvert: () => {},
  onMatchNameType: () => {},
  onClearStep: () => {},
  onApplyAll: () => {},
  onRandomize: () => {},
  onLoadPreset: () => {},
  onLoadView: () => {},
  onSaveView: () => {},
  onDeleteView: () => {},
};

function renderDeck(policies?: Record<string, string>) {
  return render(
    <ControlDeck
      plugin={wuwaPlugin}
      data={gameData()}
      input={policies ? input({ policies }) : input()}
      focus={0}
      matchNameType={false}
      views={[]}
      {...noop}
    />,
  );
}

const copy = wuwaInputs.unverifiedSwitches!;

describe('unverified 骇破 switches in the control deck', () => {
  it('renders all nine switches with the unverified badge and keeps every default', () => {
    expect(copy.items).toHaveLength(9);
    expect(copy.items.map((i) => i.key)).toEqual(HACK_SWITCHES.map((s) => s.key));
    expect(copy.items.map((i) => i.defaultValue)).toEqual(HACK_SWITCHES.map((s) => s.default));

    const { container } = renderDeck();
    const group = container.querySelector('[data-group="unverified-switches"]');
    expect(group).not.toBeNull();
    const scope = within(group as HTMLElement);

    expect(scope.getByText(copy.groupTitle)).toBeInTheDocument();
    expect(scope.getByText(copy.groupNote)).toBeInTheDocument();
    expect(copy.groupNote).toMatch(/社区推断/);
    expect(copy.groupNote).toMatch(/未经官方确认/);

    const badges = scope.getAllByText(copy.badge);
    expect(badges).toHaveLength(9);
    for (const badge of badges) {
      expect(badge).toHaveAttribute('aria-label', copy.badgeAria);
    }
    expect(copy.badgeAria).toMatch(/社区推断/);
    expect(copy.badgeAria).toMatch(/未经官方确认/);

    for (const item of copy.items) {
      const select = scope.getByRole('combobox', { name: item.label }) as HTMLSelectElement;
      expect(select.value).toBe(item.defaultValue);
      const sw = HACK_SWITCHES.find((s) => s.key === item.key)!;
      expect(select.value).toBe(sw.default);
    }
  });

  it('does not show raw switch ids or formula numbers in the group', () => {
    const { container } = renderDeck();
    const group = container.querySelector('[data-group="unverified-switches"]')!;
    const text = group.textContent ?? '';
    for (const sw of HACK_SWITCHES) {
      expect(text).not.toContain(sw.key);
      expect(text).not.toContain(sw.ref);
    }
    expect(text).not.toMatch(/F3[1-9]|F40/);
    expect(group.querySelectorAll('select[id^="field-unverified-switch-"]')).toHaveLength(9);
  });

  it('an explicit policy value is shown, and a missing policy still uses the default', () => {
    const flipped = HACK_SWITCHES[0]!;
    const other = flipped.options.find((v) => v !== flipped.default)!;
    const { container } = renderDeck({ [flipped.key]: other });
    const group = within(container.querySelector('[data-group="unverified-switches"]') as HTMLElement);
    const first = copy.items[0]!;
    const select = group.getByRole('combobox', { name: first.label }) as HTMLSelectElement;
    expect(select.value).toBe(other);
    for (const item of copy.items.slice(1)) {
      const el = group.getByRole('combobox', { name: item.label }) as HTMLSelectElement;
      expect(el.value).toBe(item.defaultValue);
    }
  });
});
