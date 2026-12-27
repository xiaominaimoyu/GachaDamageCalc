// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import type { Action, CalcInput, GameData } from '../../src/schema/types';
import { App } from '../../src/ui/App';

let data: GameData;
let base: CalcInput;

beforeAll(async () => {
  data = await wuwaPlugin.loadData!();
  base = wuwaPlugin.sampleInput!(data);
});
beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 450));
const open = async () => {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await screen.findByRole('combobox', { name: '游戏' });
};

function store(steps: Record<string, unknown>[], level = 90) {
  const i = structuredClone(base);
  i.main.level = level;
  i.rotation.steps = steps.map((fields, n) => ({
    action: { id: `s${n + 1}`, skillLevel: 10, ...fields } as Action,
    count: 1,
    toggles: [],
  }));
  window.localStorage.setItem('gdc.v1.doc', JSON.stringify({ gameId: i.gameId, file: exportBuild(i) }));
}

function readDoc(): CalcInput {
  const stored = JSON.parse(window.localStorage.getItem('gdc.v1.doc')!) as { file: string };
  const parsed = importBuild(stored.file);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value.input;
}

const catalog = () => document.getElementById('effect-catalog')!;
const stepList = () => screen.getByRole('list', { name: '轮次步骤' });

async function editStep(n: number) {
  fireEvent.click(screen.getByRole('button', { name: `编辑第 ${n} 步` }));
  return screen.getByRole('combobox', { name: `第 ${n} 步动作类型` });
}

describe('effect catalog', () => {
  it('lists 光噪 and 风蚀 with status, Lv90 limit, recorded stacks and source names only', async () => {
    await open();
    const c = catalog();
    expect(within(c).getByRole('heading', { name: '效应目录' })).toBeInTheDocument();
    const rows = within(within(c).getByRole('table', { name: '效应目录列表' })).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('td')!.textContent)).toEqual(['光噪', '风蚀', '电磁']);
    expect(rows[0]).toHaveTextContent('衍射');
    expect(rows[0]).toHaveTextContent('仅收录 90 级（Lv90）');
    expect(rows[0]).toHaveTextContent('已录 1–10 层');
    expect(rows[0]).toHaveTextContent('1103.754');
    expect(rows[1]).toHaveTextContent('气动');
    expect(rows[1]).toHaveTextContent('已录 1–6 层');
    expect(rows[1]).toHaveTextContent('1655.63');
    for (const r of rows) expect(r).toHaveTextContent('二手草稿 · 未核实');
    expect(c).toHaveTextContent('当前仅收录主力角色 90 级（Lv90）的基础值。光噪已录 1–10 层，风蚀已录 1–6 层，电磁已录 1–10 层。');
    expect(c).toHaveTextContent('已收录 3 项效应');

    fireEvent.click(within(c).getByRole('button', { name: '查看详情：光噪' }));
    const light = within(c).getByRole('region', { name: '光噪 · 效应详情' });
    const lightSources = within(light).getByRole('list', { name: '光噪 来源' });
    expect(lightSources).toHaveTextContent('巴哈姆特社区帖 10860（页面日期 2025-07-28）');
    expect(lightSources).toHaveTextContent('wikiwiki 粉丝 wiki（页面更新 2026-11-18）');
    expect(lightSources).toHaveTextContent('Game8 攻略页（更新 2025-10-14）');
    expect(lightSources).toHaveTextContent('访问于 2026-12-03');
    expect(within(light).getAllByRole('row')).toHaveLength(11);
    expect(light).toHaveTextContent('9171.091986');
    expect(light).toHaveTextContent('社区 2.x 口径；3.8 未核实');

    fireEvent.click(within(c).getByRole('button', { name: '查看详情：风蚀' }));
    const aero = within(c).getByRole('region', { name: '风蚀 · 效应详情' });
    expect(within(aero).getByRole('list', { name: '风蚀 来源' })).not.toHaveTextContent('Game8');
    // Only the six recorded rows; nothing suggests a base cap of 6 or 9.
    expect(within(aero).getAllByRole('row')).toHaveLength(7);
    expect(aero).toHaveTextContent('20695.3875');
    expect(aero).toHaveTextContent('收录范围不代表风蚀的基础上限。风蚀的基础上限尚未确认。');
    expect(aero).toHaveTextContent('不包含 1653');

    const text = c.textContent ?? '';
    expect(c.querySelectorAll('a')).toHaveLength(0);
    expect(text).not.toMatch(/https?:|game8\.co|wuthering|鸣潮/i);
    expect(text).not.toMatch(/最大层数|满层|上限 6|上限 9|1 \/ 6|基础上限为|上限为 3/);
    expect(text).not.toMatch(/示例数据|未公布/);
  });

  it('filters by name and element and can clear the filter', async () => {
    await open();
    const c = catalog();
    fireEvent.change(within(c).getByRole('searchbox', { name: '搜索效应名称' }), { target: { value: '风' } });
    expect(within(c).getByRole('table', { name: '效应目录列表' })).toHaveTextContent('风蚀');
    expect(within(c).getByRole('table', { name: '效应目录列表' })).not.toHaveTextContent('光噪');
    fireEvent.change(within(c).getByRole('combobox', { name: '按属性筛选效应' }), { target: { value: 'spectro' } });
    expect(c).toHaveTextContent('没有匹配的效应。');
    fireEvent.click(within(c).getByRole('button', { name: '清除筛选' }));
    expect(within(c).getByRole('table', { name: '效应目录列表' })).toHaveTextContent('光噪');
  });

  it('applies an effect to the current step and adds an effect step without stacks', async () => {
    await open();
    const c = catalog();
    fireEvent.click(within(c).getByRole('button', { name: '用于当前步骤：风蚀' }));
    await settle();
    let doc = readDoc();
    const focused = doc.rotation.steps[0]!.action;
    expect(focused.effectId).toBe('effect.aero-erosion');
    expect(focused).not.toHaveProperty('skillId');
    expect(focused).not.toHaveProperty('stacks');
    expect(screen.getByText('第 1 步已设为「风蚀」，请选择层数。')).toBeInTheDocument();

    fireEvent.click(within(c).getByRole('button', { name: '查看详情：光噪' }));
    fireEvent.click(within(c).getByRole('button', { name: '新增为效应步骤' }));
    await settle();
    doc = readDoc();
    expect(doc.rotation.steps).toHaveLength(base.rotation.steps.length + 1);
    const added = doc.rotation.steps[1]!.action;
    expect(added.effectId).toBe('effect.spectro-frazzle');
    expect(added).not.toHaveProperty('stacks');
    expect(added).not.toHaveProperty('skillId');
  });
});

describe('effect steps in the rotation editor', () => {
  it('switches a skill step to an effect, picks stacks, and switches back without conflicting keys', async () => {
    await open();
    const kind = await editStep(1);
    expect(kind).toHaveValue('skill');
    fireEvent.change(kind, { target: { value: 'effect' } });
    await settle();
    let a = readDoc().rotation.steps[0]!.action;
    expect(a.effectId).toBe('effect.spectro-frazzle');
    expect(a).not.toHaveProperty('skillId');
    expect(a).not.toHaveProperty('hitLabel');
    expect(a).not.toHaveProperty('stacks');
    expect(screen.queryByRole('combobox', { name: '第 1 步技能等级' })).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: '第 1 步异常效应' }), { target: { value: 'effect.aero-erosion' } });
    const stacks = screen.getByRole('combobox', { name: '第 1 步效应层数' });
    expect(within(stacks).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '选择已录层数',
      ...[1, 2, 3, 4, 5, 6].map((n) => expect.stringContaining(`${n} 层 · 基础值`) as unknown as string),
      '手动输入其他层数…',
    ]);
    fireEvent.change(stacks, { target: { value: '3' } });
    await settle();
    a = readDoc().rotation.steps[0]!.action;
    expect(a).toMatchObject({ effectId: 'effect.aero-erosion', stacks: 3 });
    expect(screen.getByText(/将使用 90 级「风蚀」3 层的基础值 8278.155（未核实）。/)).toBeInTheDocument();
    const item = within(stepList()).getAllByRole('listitem')[0]!;
    expect(item).toHaveTextContent('风蚀');
    expect(item).toHaveTextContent('3 层');
    expect(item).toHaveTextContent('二手草稿 · 未核实');
    expect(item).not.toHaveTextContent('全部段');
    expect(item).not.toHaveTextContent('Lv10');

    fireEvent.click(screen.getByRole('button', { name: '清除层数' }));
    await settle();
    expect(readDoc().rotation.steps[0]!.action).not.toHaveProperty('stacks');

    fireEvent.change(screen.getByRole('combobox', { name: '第 1 步动作类型' }), { target: { value: 'skill' } });
    await settle();
    a = readDoc().rotation.steps[0]!.action;
    expect(typeof a.skillId).toBe('string');
    expect(a).not.toHaveProperty('effectId');
    expect(a).not.toHaveProperty('stacks');
  });

  it('keeps stacks when switching effects and reports an unrecorded count', async () => {
    store([{ effectId: 'effect.spectro-frazzle', stacks: 8 }]);
    await open();
    await editStep(1);
    fireEvent.change(screen.getByRole('combobox', { name: '第 1 步异常效应' }), { target: { value: 'effect.aero-erosion' } });
    await settle();
    expect(readDoc().rotation.steps[0]!.action).toMatchObject({ effectId: 'effect.aero-erosion', stacks: 8 });
    expect(screen.getByRole('combobox', { name: '第 1 步效应层数' })).toHaveTextContent('8 层（未收录）');
  });

  it('adds and duplicates an effect step from the current effect step', async () => {
    store([{ effectId: 'effect.aero-erosion', stacks: 2 }]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: /新增步骤/ }));
    await settle();
    let steps = readDoc().rotation.steps;
    expect(steps).toHaveLength(2);
    expect(steps[1]!.action).toMatchObject({ effectId: 'effect.aero-erosion', stacks: 2 });
    expect(steps[1]!.action).not.toHaveProperty('skillId');

    fireEvent.click(screen.getByRole('button', { name: '复制第 1 步' }));
    await settle();
    steps = readDoc().rotation.steps;
    expect(steps).toHaveLength(3);
    expect(steps[1]!.action).toMatchObject({ effectId: 'effect.aero-erosion', stacks: 2 });
    expect(steps[1]!.action).not.toHaveProperty('skillId');
    expect(steps[1]!.action.id).not.toBe(steps[0]!.action.id);
  });

  it('reports base.stacks-missing for an unrecorded or empty stack count and gives no number', async () => {
    store([{ effectId: 'effect.aero-erosion', stacks: 7 }]);
    await open();
    const issues = screen.getByRole('list', { name: '警告' });
    expect(issues).toHaveTextContent('base.stacks-missing');
    await editStep(1);
    expect(
      screen.getByText(/第 1 步：「风蚀」未收录 7 层的基础值，系统不会插值推算。请改选已录层数（1–6 层）。/),
    ).toBeInTheDocument();
    expect(screen.getByText(/请修正第 1 步的效应层数或角色等级后重新计算。/)).toBeInTheDocument();
    expect(document.querySelector('.readout')).toHaveTextContent('—');
  });

  it('reports base.stacks-missing when no stack count is chosen', async () => {
    store([{ effectId: 'effect.spectro-frazzle' }]);
    await open();
    expect(screen.getByRole('list', { name: '警告' })).toHaveTextContent('base.stacks-missing');
    expect(within(stepList()).getAllByRole('listitem')[0]).toHaveTextContent('未选层数');
    await editStep(1);
    expect(screen.getByText(/第 1 步：尚未选择「光噪」的层数。/)).toBeInTheDocument();
  });

  it('rejects a manual stack count outside 1–99 without storing it', async () => {
    store([{ effectId: 'effect.spectro-frazzle', stacks: 2 }]);
    await open();
    await editStep(1);
    fireEvent.change(screen.getByRole('combobox', { name: '第 1 步效应层数' }), { target: { value: '__manual' } });
    const manual = screen.getByRole('textbox', { name: '第 1 步手动输入层数' });
    fireEvent.change(manual, { target: { value: '11' } });
    await settle();
    expect(readDoc().rotation.steps[0]!.action.stacks).toBe(11);
    expect(screen.getByRole('list', { name: '警告' })).toHaveTextContent('base.stacks-missing');
    fireEvent.change(manual, { target: { value: '2.5' } });
    await settle();
    expect(screen.getByText('层数须为 1–99 的整数。请改选已录层数（1–10 层）。')).toBeInTheDocument();
    expect(readDoc().rotation.steps[0]!.action).not.toHaveProperty('stacks');
    expect(document.querySelector('.readout')).toHaveTextContent('—');
  });

  it('reports base.level-missing when the main character is not level 90', async () => {
    store([{ effectId: 'effect.spectro-frazzle', stacks: 2 }], 80);
    await open();
    expect(screen.getByRole('list', { name: '警告' })).toHaveTextContent('base.level-missing');
    await editStep(1);
    expect(
      screen.getByText(/第 1 步：「光噪」未收录主力角色 80 级的基础值，系统不会插值推算。当前仅收录 90 级/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '前往主力角色等级' })).toBeInTheDocument();
    expect(document.querySelector('.readout')).toHaveTextContent('—');
  });

  it('keeps the unverified marker visible in the result area for a computed effect step', async () => {
    store([{ effectId: 'effect.spectro-frazzle', stacks: 2 }]);
    await open();
    const result = document.getElementById('result')!;
    expect(within(result).getByText(/整轮总计/)).toHaveTextContent('（未核实）');
    expect(result).toHaveTextContent('本步伤害（未核实）');
    expect(result).toHaveTextContent('本轮含未核实的二手效应数据（第 1 步）');
    expect(within(result).getByRole('list', { name: '计算警告' })).toHaveTextContent('F30');
    expect(document.querySelector('.readout')).not.toHaveTextContent('—');
  });
});
