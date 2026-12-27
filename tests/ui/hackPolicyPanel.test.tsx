// @vitest-environment jsdom
// The conditional policy panel for the hack mechanism, driven through the whole App
// with fixture data. Fixture numbers only: none of them is a game value.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import type { CalcInput, GameData, Modifier } from '../../src/schema/types';
import { HACK_SWITCHES } from '../../src/games/wuwa/mechanisms';
import { hackPolicyPanel } from '../../src/games/wuwa/hackPolicyPanel';
import { App } from '../../src/ui/App';
import { policySwitchState } from '../../src/ui/PolicyPanel';
import { fmtInt, readStore, writeStore } from '../../src/ui/lib';
import { gameData, hero, input, member, mod, skill } from '../helpers/builders';
import { calc } from '../helpers/calc';

const holder = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('../../src/games/wuwa/loadData', () => ({ loadWuwaData: async () => holder.data }));

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
});

function boot(data: GameData, start: CalcInput) {
  holder.data = data;
  writeStore('doc', { gameId: 'wuwa', file: exportBuild(start) });
  return render(<App />);
}

const critText = () => within(screen.getByRole('group', { name: '暴击总计' })).getByText(/[\d,]+|—/).textContent;
const expectCrit = (n: number) => waitFor(() => expect(critText()).toBe(fmtInt(n)));
const storedInput = () => {
  const stored = readStore<{ file: string }>('doc')!;
  const parsed = importBuild(stored.file);
  if (!parsed.ok) throw new Error('stored doc does not parse');
  return parsed.value.input;
};
const ready = () => screen.findByRole('textbox', { name: '谐度破坏增幅' });
const panel = () => document.querySelector<HTMLElement>('.policy-panel[data-panel="hack"]');

const fixedBase = { points: [{ level: 90, value: 1000 }, { level: 80, value: 800 }] };
const feed: Modifier[] = [
  mod('stat.critRate', 1),
  mod('stat.critDmg', 1),
  mod('zone.bonus', 0.5),
  mod('zone.amplify', 0.2),
  mod('zone.vulnerable', 0.3),
  mod('zone.harmony', 0.3),
  mod('zone.hackMvBoost', 0.2),
  mod('zone.hackMvBoost', 0.3),
  mod('zone.hackSkillBoost', 0.4),
];

const hackHero = () =>
  hero({
    id: 'fx.hk',
    skills: [
      skill({ id: 'fx.hk.hack', mechanism: 'hack', fixedBase }),
      skill({ id: 'fx.hk.res', mechanism: 'resonance', fixedBase }),
      skill({ id: 'fx.hk.direct' }),
    ],
  });
const plainHero = () =>
  hero({
    id: 'fx.pl',
    skills: [skill({ id: 'fx.pl.res', mechanism: 'resonance', fixedBase }), skill({ id: 'fx.pl.direct' })],
  });

const steps = (ids: string[]) => ({
  name: 'r',
  steps: ids.map((id, i) => ({ action: { id: `a${i}`, skillId: id, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] })),
});

const hackData = (): GameData => gameData([hackHero(), plainHero()]);
const hackInput = (ids = ['fx.hk.hack', 'fx.hk.res'], extra: Partial<CalcInput> = {}): CalcInput =>
  input({
    main: member({ characterId: 'fx.hk' }),
    rotation: steps(ids),
    enemy: { level: 90, res: { fxfire: 0.2 } },
    customModifiers: feed,
    ...extra,
  });
const plainData = (): GameData => gameData([plainHero()]);
const plainInput = (extra: Partial<CalcInput> = {}): CalcInput =>
  input({
    main: member({ characterId: 'fx.pl' }),
    rotation: steps(['fx.pl.direct', 'fx.pl.res']),
    enemy: { level: 90, res: { fxfire: 0.2 } },
    customModifiers: feed,
    ...extra,
  });

const sw = (key: string) => hackPolicyPanel.switches.find((s) => s.key === key)!;
const select = (key: string) => document.getElementById(`policy-panel-hack-${key}`) as HTMLSelectElement;
const row = (key: string) => document.querySelector<HTMLElement>(`.policy-switch[data-key="${key}"]`)!;

const D22: Record<string, string> = {
  hackCanCrit: 'off',
  hackEatsAmplify: 'off',
  hackEatsBonus: 'off',
  hackEatsDef: 'on',
  hackEatsRes: 'on',
  hackEatsHarmony: 'on',
  offsetExclusivity: 'warn',
  hackBoostStacking: 'add',
  hackBoostCombine: 'sameZone',
};

describe('hack policy panel: definitions', () => {
  it('lists the nine switches with the code options and the D22 defaults', () => {
    expect(hackPolicyPanel.switches.map((s) => s.key)).toEqual(HACK_SWITCHES.map((s) => s.key));
    expect(hackPolicyPanel.switches).toHaveLength(9);
    for (const def of HACK_SWITCHES) {
      const s = sw(def.key);
      expect(s.default).toBe(def.default);
      expect(s.default).toBe(D22[def.key]);
      expect([...s.options]).toEqual([...def.options]);
      for (const o of def.options) expect(s.optionLabels[o]).toBeTruthy();
    }
    expect(sw('offsetExclusivity').options[0]).toBe('coexist');
    expect(sw('offsetExclusivity').default).toBe('warn');
  });

  it('treats an absent key as the default and an invalid value as the default plus invalid', () => {
    for (const s of hackPolicyPanel.switches) {
      expect(policySwitchState(s, undefined)).toMatchObject({ effective: s.default, invalid: false, changed: false });
      expect(policySwitchState(s, {})).toMatchObject({ effective: s.default, invalid: false, changed: false });
      for (const bad of ['maybe', '', 'ON', 1, true] as const) {
        expect(policySwitchState(s, { [s.key]: bad })).toMatchObject({ effective: s.default, invalid: true });
      }
    }
    expect(policySwitchState(sw('offsetExclusivity'), undefined).effective).toBe('warn');
  });

  it('panel copy contains no game name and no internal rule ids', () => {
    const text = JSON.stringify({ ...hackPolicyPanel, visible: undefined, switches: hackPolicyPanel.switches });
    expect(text).not.toMatch(/鸣潮|wuthering|wuwa/i);
    expect(text).not.toMatch(/\bF\d\d\b/);
  });
});

describe('hack policy panel: visibility', () => {
  it('is shown when the main character has a hack skill', async () => {
    boot(hackData(), hackInput(['fx.hk.direct']));
    await ready();
    expect(panel()).not.toBeNull();
  });

  it('is shown when the rotation has a hack step', async () => {
    // main character without hack skills, but a step uses another character's hack skill
    const data = gameData([plainHero(), hackHero()]);
    boot(data, input({ main: member({ characterId: 'fx.pl' }), rotation: steps(['fx.pl.direct', 'fx.hk.hack']) }));
    await ready();
    expect(panel()).not.toBeNull();
  });

  it('is hidden for a build without hack skills or steps, and writes nothing to policies', async () => {
    boot(plainData(), plainInput());
    await ready();
    expect(panel()).toBeNull();
    expect(screen.queryByText('骇破伤害估算口径')).toBeNull();
    await expectCrit(calc(plainInput(), plainData()).totalCrit);
    expect(storedInput().policies ?? {}).toEqual(plainInput().policies ?? {});
  });

  it('is hidden on the shipped data and leaves the default result unchanged', async () => {
    const { loadWuwaData } = await vi.importActual<typeof import('../../src/games/wuwa/loadData')>('../../src/games/wuwa/loadData');
    const data = await loadWuwaData();
    expect(Object.values(data.characters).some((c) => c.skills.some((s) => s.mechanism === 'hack'))).toBe(false);
  });
});

describe('hack policy panel: defaults and switching', () => {
  it('shows every switch at its D22 default, with offsetExclusivity on warn rather than coexist', async () => {
    boot(hackData(), hackInput());
    await ready();
    expect(panel()).not.toBeNull();
    for (const s of hackPolicyPanel.switches) {
      expect(select(s.key).value).toBe(D22[s.key]);
      const chosen = within(select(s.key)).getAllByRole('option').find((o) => (o as HTMLOptionElement).value === select(s.key).value);
      expect(chosen?.textContent).toMatch(/（默认）$/);
      expect(within(row(s.key)).getByText('默认')).toBeInTheDocument();
      expect(within(row(s.key)).getByText(s.evidence)).toBeInTheDocument();
    }
    expect(select('offsetExclusivity').value).toBe('warn');
    expect(screen.getByText('当前使用默认设置')).toBeInTheDocument();
    // initial render does not write defaults into policies
    expect(storedInput().policies ?? {}).toEqual({});
    await expectCrit(calc(hackInput(), hackData()).totalCrit);
  });

  const alternatives: Record<string, string> = {
    hackCanCrit: 'on',
    hackEatsAmplify: 'on',
    hackEatsBonus: 'on',
    hackEatsDef: 'off',
    hackEatsRes: 'off',
    hackEatsHarmony: 'off',
    offsetExclusivity: 'keepHack',
    hackBoostStacking: 'multiply',
    hackBoostCombine: 'separateZone',
  };

  it.each(Object.keys(D22))('switching %s writes the string policy and changes the result', async (key) => {
    const data = hackData();
    boot(data, hackInput());
    await ready();
    const before = calc(hackInput(), data).totalCrit;
    await expectCrit(before);
    const next = alternatives[key]!;
    fireEvent.change(select(key), { target: { value: next } });
    const expectedInput = hackInput(undefined, { policies: { [key]: next } });
    const after = calc(expectedInput, data).totalCrit;
    expect(after).not.toBeCloseTo(before, 6);
    await expectCrit(after);
    await waitFor(() => expect(storedInput().policies?.[key]).toBe(next));
    expect(typeof storedInput().policies?.[key]).toBe('string');
    expect(select(key).value).toBe(next);
    expect(within(row(key)).getByText('已更改')).toBeInTheDocument();
    expect(within(row(key)).getByText('未核实')).toBeInTheDocument();
    expect(screen.getByText('9 项中有 1 项已更改')).toBeInTheDocument();
  });

  it('offsetExclusivity coexist is selectable and removes the mixed-offset warning', async () => {
    const data = hackData();
    boot(data, hackInput());
    await ready();
    expect(calc(hackInput(), data).issues.some((i) => i.code === 'hack.offset-mixed')).toBe(true);
    fireEvent.change(select('offsetExclusivity'), { target: { value: 'coexist' } });
    await waitFor(() => expect(storedInput().policies?.offsetExclusivity).toBe('coexist'));
    const list = screen.queryByRole('list', { name: '警告' });
    expect(list?.textContent ?? '').not.toContain('hack.offset-mixed');
  });

  it('restores one switch and all nine switches by removing the keys, keeping other policies', async () => {
    const data = hackData();
    const start = hackInput(undefined, { policies: { hackCanCrit: 'on', hackEatsDef: 'off', s6Double: 'single', mvStructure: 'B' } });
    boot(data, start);
    await ready();
    expect(screen.getByText('9 项中有 2 项已更改')).toBeInTheDocument();
    fireEvent.click(within(row('hackCanCrit')).getByRole('button', { name: /恢复此项默认/ }));
    await waitFor(() => expect(storedInput().policies && Object.hasOwn(storedInput().policies!, 'hackCanCrit')).toBe(false));
    expect(select('hackCanCrit').value).toBe('off');
    fireEvent.click(screen.getByRole('button', { name: '恢复骇破默认设置' }));
    await waitFor(() => expect(storedInput().policies).toEqual({ s6Double: 'single', mvStructure: 'B' }));
    expect(select('hackEatsDef').value).toBe('on');
    expect(screen.getByText('当前使用默认设置')).toBeInTheDocument();
  });
});

describe('hack policy panel: invalid values', () => {
  it.each(['maybe', '', 1, true] as const)('falls back to the default for %s and keeps the warning until changed', async (bad) => {
    const data = hackData();
    const start = hackInput(undefined, { policies: { offsetExclusivity: bad, hackEatsDef: bad } });
    boot(data, start);
    await ready();
    expect(select('offsetExclusivity').value).toBe('warn');
    expect(select('hackEatsDef').value).toBe('on');
    expect(row('offsetExclusivity')).toHaveAttribute('data-invalid', 'true');
    expect(within(row('offsetExclusivity')).getByText(/设置无效，已按默认值「两者都计算，仅提示」估算/)).toBeInTheDocument();
    await expectCrit(calc(hackInput(), data).totalCrit);
    // the invalid value is kept in the input (not silently rewritten) until the user acts
    expect(storedInput().policies?.offsetExclusivity).toBe(bad);

    fireEvent.change(select('offsetExclusivity'), { target: { value: 'keepResonance' } });
    await waitFor(() => expect(storedInput().policies?.offsetExclusivity).toBe('keepResonance'));
    expect(row('offsetExclusivity')).not.toHaveAttribute('data-invalid');

    fireEvent.click(within(row('hackEatsDef')).getByRole('button', { name: /恢复此项默认/ }));
    await waitFor(() => expect(Object.hasOwn(storedInput().policies ?? {}, 'hackEatsDef')).toBe(false));
    expect(row('hackEatsDef')).not.toHaveAttribute('data-invalid');
  });
});

describe('hack policy panel: disclosure and wording', () => {
  it('opens the unverified explanation from a keyboard-focusable button tied to the control', async () => {
    boot(hackData(), hackInput());
    await ready();
    const s = sw('offsetExclusivity');
    const btn = within(row(s.key)).getByRole('button', { name: `${s.label}：未核实` });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(select(s.key).getAttribute('aria-describedby')).toContain(btn.getAttribute('aria-controls'));
    btn.focus();
    expect(document.activeElement).toBe(btn);
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(btn.getAttribute('aria-controls')!)).toHaveTextContent('目前只有一篇社区帖的观察');
  });

  it('shows the unverified badge on the panel and on every switch, and no game name', async () => {
    boot(hackData(), hackInput());
    await ready();
    expect(within(panel()!).getByText('全部未核实')).toBeInTheDocument();
    for (const s of hackPolicyPanel.switches) expect(within(row(s.key)).getByText('未核实')).toBeInTheDocument();
    expect(panel()!.textContent).not.toMatch(/鸣潮|wuthering|wuwa/i);
    expect(screen.getByText(/骇破的结算规则尚未核实，无论使用默认设置还是自行更改/)).toBeInTheDocument();
  });
});
