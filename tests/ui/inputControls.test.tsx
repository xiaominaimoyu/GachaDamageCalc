// @vitest-environment jsdom
// The new-algorithm input controls, driven through the whole App with fixture data:
// enemy tier, the harmony pair, stack gates and the read-only capped convert.
// Fixture numbers only: none of them is a game value.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import type { CalcInput, GameData, Modifier } from '../../src/schema/types';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { App } from '../../src/ui/App';
import { ControlDeck } from '../../src/ui/ControlDeck';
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

function withMod(base: Modifier, extra: Partial<Modifier>): Modifier {
  return { ...base, ...extra };
}

/* ---------------- enemy tier ---------------- */

describe('enemy tier', () => {
  const table = { points: [{ tier: 2, value: 120 }, { tier: 5, value: 480 }] };
  const tierHero = () => {
    const tiered = skill({ id: 'fx.t.s1', mechanism: 'resonance' });
    tiered.tierBase = table;
    return hero({ id: 'fx.t', skills: [tiered] });
  };
  const tierInput = (tier?: number): CalcInput => {
    const base = input({
      main: member({ characterId: 'fx.t' }),
      rotation: { name: 'r', steps: [{ action: { id: 'a', skillId: 'fx.t.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }] },
    });
    return tier === undefined ? base : { ...base, enemy: { ...base.enemy, tier } };
  };
  const selectEl = () => screen.getByLabelText('敌人档位') as HTMLSelectElement;

  it('is not rendered when no step uses a tier table', async () => {
    boot(gameData(), input());
    await ready();
    expect(screen.queryByLabelText('敌人档位')).toBeNull();
  });

  it('starts empty, withholds the number, and changes the total with each chosen tier', async () => {
    const data = gameData([tierHero()]);
    boot(data, tierInput());
    await screen.findByLabelText('敌人档位');
    expect(selectEl().value).toBe('');
    expect(screen.getByText(/尚未选择敌人档位/)).toBeInTheDocument();
    expect(critText()).toBe('—');
    expect(screen.getAllByText('输入未满足校验条件，因此不给出数字。', { exact: false }).length).toBeGreaterThan(0);

    fireEvent.change(selectEl(), { target: { value: '5' } });
    await expectCrit(calc(tierInput(5), data).totalCrit);
    expect(screen.getByText('第 1 步将按档位 5 取基数。')).toBeInTheDocument();
    const high = critText();

    fireEvent.change(selectEl(), { target: { value: '2' } });
    await expectCrit(calc(tierInput(2), data).totalCrit);
    expect(critText()).not.toBe(high);
  });

  it('lists the table tiers only, without base values by default', async () => {
    boot(gameData([tierHero()]), tierInput());
    await screen.findByLabelText('敌人档位');
    const labels = within(selectEl()).getAllByRole('option').map((o) => o.textContent);
    expect(labels).toEqual(['未选择', '档位 2', '档位 5']);
  });

  it('keeps a stored tier that no table has as an error option and never remaps it', async () => {
    boot(gameData([tierHero()]), tierInput(3));
    await screen.findByLabelText('敌人档位');
    expect(selectEl().value).toBe('3');
    expect(selectEl()).toHaveAttribute('aria-invalid', 'true');
    expect(within(selectEl()).getByRole('option', { name: '档位 3（不在当前技能表中）' })).toBeInTheDocument();
    expect(screen.getByText('档位 3 不在第 1 步技能的档位表中（不使用邻近档）。')).toBeInTheDocument();
    expect(critText()).toBe('—');
  });

  it('jumps to the control from the error in the result list', async () => {
    boot(gameData([tierHero()]), tierInput());
    await screen.findByLabelText('敌人档位');
    const list = screen.getByRole('list', { name: '警告' });
    fireEvent.click(within(list).getByRole('button', { name: /base\.tier-missing/ }));
    expect(document.activeElement).toBe(selectEl());
  });

  it('clears the tier by removing the key', async () => {
    const data = gameData([tierHero()]);
    boot(data, tierInput(5));
    await screen.findByLabelText('敌人档位');
    await expectCrit(calc(tierInput(5), data).totalCrit);
    fireEvent.click(screen.getByRole('button', { name: '清除档位' }));
    await waitFor(() => expect(critText()).toBe('—'));
    expect(selectEl().value).toBe('');
    await waitFor(() => expect(Object.hasOwn(storedInput().enemy, 'tier')).toBe(false));
  });
});

/* ---------------- harmony pair ---------------- */

describe('harmony pair', () => {
  const amp = () => screen.getByRole('textbox', { name: '谐度破坏增幅' });
  const resp = () => screen.getByRole('textbox', { name: '响应人数' });
  const plain = () => calc(input(), gameData());
  const withPolicies = (p: CalcInput['policies']) => calc(input({ policies: p }), gameData());

  it('is shown by default and leaves the default total untouched while empty', async () => {
    boot(gameData(), input());
    await ready();
    expect(amp()).toHaveValue('');
    expect(resp()).toHaveValue('');
    expect(screen.getByText(/未填写，不计入这条加算/)).toBeInTheDocument();
    await expectCrit(plain().totalCrit);
  });

  it('applies the bonus only when both values are filled, and says so when only one is', async () => {
    boot(gameData(), input());
    await ready();
    fireEvent.change(amp(), { target: { value: '100' } });
    await waitFor(() => expect(screen.getByText(/现在缺「响应人数」/)).toBeInTheDocument());
    await expectCrit(plain().totalCrit);

    fireEvent.change(resp(), { target: { value: '2' } });
    await expectCrit(withPolicies({ harmonyAmp: 100, harmonyResponders: 2 }).totalCrit);
    expect(critText()).not.toBe(fmtInt(plain().totalCrit));
    expect(screen.getByText(/预估最终伤害加算 36\.000%（0\.12% × 100 × 3）/)).toBeInTheDocument();
    expect(screen.getByText('含集谐终伤')).toBeInTheDocument();
  });

  it('keeps empty and zero apart: clearing removes the key, zero is a stored value', async () => {
    boot(gameData(), input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } }));
    await ready();
    expect(amp()).toHaveValue('100');
    fireEvent.click(screen.getByRole('button', { name: '清除增幅' }));
    await waitFor(() => expect(amp()).toHaveValue(''));
    await expectCrit(plain().totalCrit);
    await waitFor(() => expect(Object.hasOwn(storedInput().policies ?? {}, 'harmonyAmp')).toBe(false));

    fireEvent.change(amp(), { target: { value: '0' } });
    await waitFor(() => expect(storedInput().policies?.harmonyAmp).toBe(0));
    expect(screen.queryByText('含集谐终伤')).toBeNull();
  });

  it('warns on a negative amp, keeps the typed value, and adds nothing', async () => {
    boot(gameData(), input());
    await ready();
    fireEvent.change(amp(), { target: { value: '-20' } });
    fireEvent.change(resp(), { target: { value: '2' } });
    await waitFor(() => expect(screen.getByText(/增幅为负，公式按 0 点计入/)).toBeInTheDocument());
    expect(amp()).toHaveValue('-20');
    await expectCrit(plain().totalCrit);
  });

  it('floors a fractional responder count in the note but stores what was typed', async () => {
    boot(gameData(), input());
    await ready();
    fireEvent.change(amp(), { target: { value: '100' } });
    fireEvent.change(resp(), { target: { value: '1.5' } });
    await waitFor(() => expect(screen.getByText('计算时按整数 1 计入（向下取整）。')).toBeInTheDocument());
    await expectCrit(withPolicies({ harmonyAmp: 100, harmonyResponders: 1.5 }).totalCrit);
    await waitFor(() => expect(storedInput().policies?.harmonyResponders).toBe(1.5));
  });

  it('rejects text that is not a finite number without writing it', async () => {
    boot(gameData(), input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } }));
    await ready();
    fireEvent.change(amp(), { target: { value: 'abc' } });
    expect(amp()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('这里只接受有限数字，刚才的内容没有写入。')).toBeInTheDocument();
    await expectCrit(withPolicies({ harmonyAmp: 100, harmonyResponders: 2 }).totalCrit);
    fireEvent.change(amp(), { target: { value: '1e999' } });
    expect(amp()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(amp(), { target: { value: '50' } });
    expect(amp()).not.toHaveAttribute('aria-invalid');
    await expectCrit(withPolicies({ harmonyAmp: 50, harmonyResponders: 2 }).totalCrit);
  });

  it('rejects hexadecimal and binary input without writing it', async () => {
    boot(gameData(), input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } }));
    await ready();
    fireEvent.change(amp(), { target: { value: '0x10' } });
    expect(amp()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('这里只接受有限数字，刚才的内容没有写入。')).toBeInTheDocument();
    await expectCrit(withPolicies({ harmonyAmp: 100, harmonyResponders: 2 }).totalCrit);
    await waitFor(() => expect(storedInput().policies?.harmonyAmp).toBe(100));
    fireEvent.change(amp(), { target: { value: '0b11' } });
    expect(amp()).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(storedInput().policies?.harmonyAmp).toBe(100));
  });

  it('steps with the buttons, starts an empty box at 0, and never rewrites a value past the button range', async () => {
    boot(gameData(), input({ policies: { harmonyAmp: 999, harmonyResponders: 2 } }));
    await ready();
    expect(amp()).toHaveValue('999');
    expect(screen.getByRole('button', { name: '增加谐度破坏增幅' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '减少谐度破坏增幅' }));
    await waitFor(() => expect(amp()).toHaveValue('998'));
    fireEvent.click(screen.getByRole('button', { name: '清除响应人数' }));
    await waitFor(() => expect(resp()).toHaveValue(''));
    fireEvent.click(screen.getByRole('button', { name: '增加响应人数' }));
    await waitFor(() => expect(resp()).toHaveValue('0'));
  });

  it('labels both boxes and ties them to their hint and the preview', async () => {
    boot(gameData(), input());
    await ready();
    for (const box of [amp(), resp()]) {
      expect(box.getAttribute('aria-describedby')).toContain('harmony-preview');
      expect(box.id).toMatch(/^field-harmony-/);
    }
    expect(document.querySelector('label[for="field-harmony-amp"]')).not.toBeNull();
    const preview = document.getElementById('harmony-preview')!;
    expect(preview).toHaveAttribute('role', 'status');
    expect(preview).toHaveAttribute('aria-live', 'polite');
  });
});

/* ---------------- stack gates ---------------- */

describe('stack gates', () => {
  const source = withMod(mod('zone.bonus', 0.1, { stacks: { max: 5, default: 2 } }), { id: 'fx.stacks', label: '层数来源示例' });
  const dependent = withMod(mod('zone.bonus', 0.5), {
    id: 'fx.dep',
    label: '依赖项示例',
    condition: { kind: 'stacksAtLeast', modifierId: 'fx.stacks', count: 3 },
  });
  const flag = withMod(mod('zone.bonus', 0), { id: 'fx.flag', label: '开关来源示例', toggle: 'toggle.flag' });
  const flagDep = withMod(mod('zone.bonus', 0.2), {
    id: 'fx.flagdep',
    label: '开关依赖示例',
    condition: { kind: 'stacksAtLeast', modifierId: 'fx.flag', count: 1 },
  });
  const data = () => gameData([hero({ passives: [source, dependent, flag, flagDep] })]);
  const slider = () => screen.getByRole('slider', { name: /^层数来源示例/ });

  it('marks the threshold, names the dependent and flips when the slider crosses it', async () => {
    boot(data(), input());
    await screen.findByRole('slider', { name: /^层数来源示例/ });
    expect(slider()).toHaveAttribute('aria-valuetext', '2 / 5，门槛 3');
    expect(document.querySelectorAll('.slider-gate')).toHaveLength(1);
    expect(screen.getByText('需要至少 3 层，当前 2 层。「依赖项示例」未生效。')).toBeInTheDocument();
    await expectCrit(calc(input(), data()).totalCrit);
    const before = critText();

    fireEvent.change(slider(), { target: { value: '4' } });
    await expectCrit(calc(input({ policies: { 'stacks:fx.stacks': 4 } }), data()).totalCrit);
    expect(critText()).not.toBe(before);
    expect(screen.getByText('已达到 3 层门槛，「依赖项示例」生效中。')).toBeInTheDocument();
    expect(slider()).toHaveAttribute('aria-describedby');
  });

  it('rewrites the unmet reason in the drawer with labels instead of ids', async () => {
    boot(data(), input());
    await screen.findByRole('slider', { name: /^层数来源示例/ });
    fireEvent.click(screen.getByRole('button', { name: /加成区/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('条件未满足：层数未达标：层数来源示例 当前 2，需要至少 3')).toBeInTheDocument();
    expect(dialog.querySelector('#inactive-fx\\.dep')).not.toBeNull();
    expect(within(dialog).queryByText(/层数 fx\.stacks/)).toBeNull();
  });

  it('explains a gate on a source that has no slider on its switch', async () => {
    boot(data(), input());
    const sw = await screen.findByRole('switch', { name: /开关来源示例/ });
    expect(sw.textContent).toContain('该来源按在场 1 层、不在场 0 层计算，没有层数滑杆。需要至少 1 层时，请打开对应开关。');
  });

  it('does not touch the stack controls of a build without gates', async () => {
    boot(gameData([hero({ passives: [source] })]), input());
    await screen.findByRole('slider', { name: /^层数来源示例/ });
    expect(slider()).not.toHaveAttribute('aria-describedby');
    expect(document.querySelectorAll('.slider-gate')).toHaveLength(0);
  });
});

/* ---------------- capped convert ---------------- */

describe('capped convert', () => {
  const regen = withMod(mod('stat.energyRegen', 0.01, { stacks: { max: 60, default: 2 } }), { id: 'fx.regen', label: '转化来源示例' });
  const conv = (stat: string): Modifier =>
    withMod(mod('stat.atkPct', 0), {
      id: 'fx.conv',
      label: '转化示例',
      op: 'convert',
      convert: { stat, per: 0.01, gain: 0.001, cap: 0.025 },
    });
  const data = (stat = 'energyRegen') => gameData([hero({ passives: [regen, conv(stat)] })]);
  const slider = () => screen.getByRole('slider', { name: /^转化来源示例/ });
  const group = () => document.getElementById('deck-convert')!;

  it('is absent for a build with no convert modifier', async () => {
    boot(gameData(), input());
    await ready();
    expect(document.getElementById('deck-convert')).toBeNull();
  });

  it('shows open, capped and zero states as the source panel changes, with text and a bar', async () => {
    boot(data(), input());
    await screen.findByRole('slider', { name: /^转化来源示例/ });
    expect(within(group()).getByText('转化示例')).toBeInTheDocument();
    expect(within(group()).getByText('未满额')).toBeInTheDocument();
    expect(within(group()).getByText(/当前 2 段 → 0\.2%/)).toBeInTheDocument();
    const open = critText();

    fireEvent.change(slider(), { target: { value: '30' } });
    await waitFor(() => expect(within(group()).getByText('已封顶')).toBeInTheDocument());
    expect(within(group()).getByText('已封顶')).toHaveAttribute('data-tone', 'info');
    expect(within(group()).getByText(/当前 30 段 → 2\.5%/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '转化示例：2.5% / 上限 2.5%' })).toBeInTheDocument();
    await expectCrit(calc(input({ policies: { 'stacks:fx.regen': 30 } }), data()).totalCrit);
    expect(critText()).not.toBe(open);

    fireEvent.change(slider(), { target: { value: '0' } });
    await waitFor(() => expect(within(group()).getByText('未产生转化')).toBeInTheDocument());
  });

  it('opens the drawer on the carrying zone with the capped reason and a labelled row', async () => {
    boot(data(), input({ policies: { 'stacks:fx.regen': 30 } }));
    await screen.findByRole('slider', { name: /^转化来源示例/ });
    fireEvent.click(within(group()).getByRole('button', { name: '转化示例' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('region', { name: '属性转化' })).toBeInTheDocument();
    expect(within(dialog).getByText('已封顶：按来源本可得到 3.0%，已按上限 2.5% 计入')).toBeInTheDocument();
    const row = within(dialog).getByRole('group', { name: '转化示例，已封顶，计入 2.5%，上限 2.5%' });
    expect(within(row).getByText('已封顶')).toHaveAttribute('data-tone', 'info');
    expect(dialog.querySelector('#contrib-fx\\.conv')).not.toBeNull();
    expect(within(dialog).getByText(/转化上限 2\.5% · 已封顶/)).toBeInTheDocument();
  });

  it('explains a zero conversion in the drawer as an active modifier, not an inactive one', async () => {
    boot(data(), input({ policies: { 'stacks:fx.regen': 0 } }));
    await screen.findByRole('slider', { name: /^转化来源示例/ });
    fireEvent.click(within(group()).getByRole('button', { name: '转化示例' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/未产生转化：来源 0\.0% 还不够一段（每 1\.0% 为一段）。/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/未生效增益/)).toBeNull();
  });

  it('says so when the source is not in the panel snapshot', async () => {
    boot(data('mystery'), input());
    await screen.findByRole('slider', { name: /^转化来源示例/ });
    expect(within(group()).getByText('来源不在面板快照中，按 0 计算')).toHaveAttribute('data-tone', 'warn');
    expect(screen.getAllByText(/转化来源 mystery 不在面板快照中，按 0 计算/).length).toBeGreaterThan(0);
  });

  it('marks a convert as inactive when its toggle is off', async () => {
    const gated = withMod(conv('energyRegen'), {
      toggle: 'toggle.fx-conv',
    });
    const dataOff = gameData([hero({ passives: [regen, gated] })]);
    boot(dataOff, input());
    await screen.findByRole('slider', { name: /^转化来源示例/ });
    expect(within(group()).getByText('本步未生效')).toHaveAttribute('data-tone', 'warn');
    expect(within(group()).queryByText('未满额')).toBeNull();
    expect(within(group()).queryByText('已封顶')).toBeNull();
    expect(within(group()).queryByText('未产生转化')).toBeNull();
  });

  it('withholds the cap judgment when two modifiers share an id', async () => {
    const first = withMod(mod('stat.critRate', 0.3), { id: 'fx.dup', label: '重复编号甲' });
    const second = withMod(mod('stat.critRate', 0.2), { id: 'fx.dup', label: '重复编号乙' });
    const convCrit = withMod(mod('stat.atkPct', 0), {
      id: 'fx.conv',
      label: '转化示例',
      op: 'convert',
      convert: { stat: 'critRate', per: 0.1, gain: 0.01, cap: 0.05 },
    });
    const dataDup = gameData([hero({ passives: [first, convCrit] })]);
    boot(dataDup, input({ customModifiers: [second] }));
    await screen.findByText('转化示例');
    expect(within(group()).getByText('编号重复')).toHaveAttribute('data-tone', 'info');
    expect(within(group()).getByText('有多条修饰器共用同一个编号，转化来源可能和计算结果不一致，因此不判断是否满额或封顶。')).toBeInTheDocument();
    expect(within(group()).queryByText('未满额')).toBeNull();
    expect(within(group()).queryByText('已封顶')).toBeNull();
  });
});

/* ---------------- shared guarantees ---------------- */

describe('shared guarantees', () => {
  it('never emits an inline style attribute with the new controls on screen', async () => {
    const { container } = boot(gameData(), input({ policies: { harmonyAmp: 100, harmonyResponders: 2 } }));
    await ready();
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('keeps a build without any new input exactly as before', async () => {
    boot(gameData(), input());
    await ready();
    await expectCrit(calc(input(), gameData()).totalCrit);
    expect(screen.queryByLabelText('敌人档位')).toBeNull();
    expect(document.getElementById('deck-convert')).toBeNull();
  });

  it('does not let the random-conditions action fill the tier or the harmony pair', async () => {
    boot(gameData(), input());
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /随机条件/ }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: '谐度破坏增幅' })).toHaveValue(''));
    expect(screen.getByRole('textbox', { name: '响应人数' })).toHaveValue('');
  });
});

describe('prototype character ids', () => {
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

  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'] as const)(
    'renders the control deck when the main character id is %s',
    (id) => {
      const plugin = { ...wuwaPlugin, collectModifiers: () => [] };
      const start = input({ main: member({ characterId: id }) });
      const { container } = render(
        <ControlDeck
          plugin={plugin}
          data={gameData()}
          input={start}
          focus={0}
          matchNameType={false}
          views={[]}
          {...noop}
        />,
      );
      expect(container.querySelector('#deck')).not.toBeNull();
      expect(container.innerHTML.length).toBeGreaterThan(0);
      expect(screen.getByRole('heading', { name: '控制台' })).toBeInTheDocument();
    },
  );
});
