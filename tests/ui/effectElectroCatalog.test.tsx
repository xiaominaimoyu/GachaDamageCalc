// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { exportBuild, importBuild } from '../../src/schema/safeImport';
import type { Action, CalcInput, GameData } from '../../src/schema/types';
import { App } from '../../src/ui/App';
import { sourceDisplayName } from '../../src/ui/effectCatalog';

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

describe('电磁 in the effect catalog', () => {
  it('lists 电磁 with Lv90, stacks 1–10, status badge and neutral source names only', async () => {
    await open();
    const c = catalog();
    const rows = within(within(c).getByRole('table', { name: '效应目录列表' })).getAllByRole('row').slice(1);
    const row = rows[2]!;
    expect(row.querySelector('td')!.textContent).toBe('电磁');
    expect(row).toHaveTextContent('导电');
    expect(row).toHaveTextContent('仅收录 90 级（Lv90）');
    expect(row).toHaveTextContent('已录 1–10 层');
    expect(row).toHaveTextContent('1837');
    expect(row).toHaveTextContent('二手草稿 · 未核实');

    fireEvent.click(within(c).getByRole('button', { name: '查看详情：电磁' }));
    const detail = within(c).getByRole('region', { name: '电磁 · 效应详情' });
    expect(within(detail).getAllByRole('row')).toHaveLength(11);
    for (const v of ['3330.481', '7810.924', '10797.886', '15278.329']) expect(detail).toHaveTextContent(v);
    expect(detail).toHaveTextContent('社区 2026-12-27 口径；4.0 未核实');
    expect(detail).toHaveTextContent('电磁 11–16 层、电磁爆发以及其他角色等级的数值暂未收录。');
    const sources = within(detail).getByRole('list', { name: '电磁 来源' });
    expect(sources).toHaveTextContent('社区计算器源码（固定提交 b81e369）');
    expect(sources).toHaveTextContent('wikiwiki 粉丝 wiki 电磁效应页');
    expect(sources).toHaveTextContent('wikiwiki 粉丝 wiki 伤害计算式页（电磁系数不采用）');
    expect(detail).toHaveTextContent('最大相对差为 0.0484%');
    expect(detail).toHaveTextContent('上游是否相互独立，尚未完全核实');
    expect(detail).toHaveTextContent('本站不采用该系数');

    const text = c.textContent ?? '';
    expect(c.querySelectorAll('a')).toHaveLength(0);
    expect(text).not.toMatch(/https?:|github|wuthering|鸣潮/i);
  });

  it('maps every 电磁 source to a neutral display name', () => {
    const rec = data.effects!['effect.electro-flare']!;
    expect(rec.provenance.sources.map((s) => sourceDisplayName(s))).toEqual([
      '社区计算器源码（固定提交 b81e369）',
      'wikiwiki 粉丝 wiki 电磁效应页',
      'wikiwiki 粉丝 wiki 伤害计算式页（电磁系数不采用）',
    ]);
  });

  it('offers recorded stacks 1–10 for a 电磁 step and computes with the unverified marker', async () => {
    store([{ effectId: 'effect.electro-flare' }]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: '编辑第 1 步' }));
    const stacks = screen.getByRole('combobox', { name: '第 1 步效应层数' });
    expect(within(stacks).getAllByRole('option')).toHaveLength(12);
    fireEvent.change(stacks, { target: { value: '10' } });
    await settle();
    expect(readDoc().rotation.steps[0]!.action).toMatchObject({ effectId: 'effect.electro-flare', stacks: 10 });
    expect(screen.getByText(/将使用 90 级「电磁」10 层的基础值 15278.329（未核实）。/)).toBeInTheDocument();
    const result = document.getElementById('result')!;
    expect(result).toHaveTextContent('（未核实）');
    expect(within(result).getByRole('list', { name: '计算警告' })).toHaveTextContent('F30');
  });

  it('reports base.stacks-missing for 电磁 stack 11 without interpolation', async () => {
    store([{ effectId: 'effect.electro-flare', stacks: 11 }]);
    await open();
    expect(screen.getByRole('list', { name: '警告' })).toHaveTextContent('base.stacks-missing');
    fireEvent.click(screen.getByRole('button', { name: '编辑第 1 步' }));
    expect(
      screen.getByText(/第 1 步：「电磁」未收录 11 层的基础值，系统不会插值推算。请改选已录层数（1–10 层）。/),
    ).toBeInTheDocument();
    expect(document.querySelector('.readout')).toHaveTextContent('—');
  });

  it('reports base.level-missing for 电磁 when the main character is not level 90', async () => {
    store([{ effectId: 'effect.electro-flare', stacks: 3 }], 80);
    await open();
    expect(screen.getByRole('list', { name: '警告' })).toHaveTextContent('base.level-missing');
    fireEvent.click(screen.getByRole('button', { name: '编辑第 1 步' }));
    expect(screen.getByText(/第 1 步：「电磁」未收录主力角色 80 级的基础值/)).toBeInTheDocument();
    expect(document.querySelector('.readout')).toHaveTextContent('—');
  });
});
