// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, ESTIMATE_NOTICE, PLACEHOLDER_NOTICE } from '../../src/ui/App';
import { exportBuild, importBuild } from '../../src/schema/safeImport';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ready = () => screen.findByRole('table', { name: '乘区明细' });
const modeRadio = (name: string) => within(document.querySelector<HTMLElement>('.topbar')!).getByRole('radio', { name });
const toastUndo = () => within(document.querySelector<HTMLElement>('.toast-host')!).getByRole('button', { name: /撤销/ });
const critTotal = () => within(screen.getByRole('group', { name: '暴击总计' })).getByText(/[\d,]+/);

describe('shell and data', () => {
  it('feeds the game selector from the registry and shows no placeholder notice for real data', async () => {
    render(<App />);
    await ready();
    const select = screen.getByRole('combobox', { name: '游戏' });
    const options = within(select).getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('当前游戏');
    expect(screen.queryByText(PLACEHOLDER_NOTICE)).toBeNull();
    expect(PLACEHOLDER_NOTICE).toBe('示例数据，非游戏数值');
  });

  it('keeps the site name, hides displayName, and mentions the game once next to the footer disclaimer', async () => {
    render(<App />);
    await ready();
    expect(document.querySelector('.brand-name')).toHaveTextContent('GachaDamageCalc');
    const select = screen.getByRole('combobox', { name: '游戏' });
    expect(within(select).getByRole('option')).toHaveTextContent('当前游戏');
    expect(select).not.toHaveTextContent('鸣潮');
    const gold = document.querySelector('.hero-tags .chip[data-tone="gold"]');
    expect(gold).toHaveTextContent('当前游戏');
    expect(gold).not.toHaveTextContent('鸣潮');
    const bodyMentions = document.body.textContent?.match(/鸣潮/g) ?? [];
    expect(bodyMentions).toEqual(['鸣潮']);
    const footer = document.querySelector('footer.footer');
    expect(footer).not.toBeNull();
    const note = [...footer!.querySelectorAll('span')].find((el) => el.textContent === '首发针对《鸣潮》。');
    expect(note).toBeDefined();
    const disclaimer = note?.nextElementSibling;
    expect(disclaimer?.textContent).toMatch(/非官方粉丝工具/);
    expect(disclaimer?.textContent).toMatch(/与游戏发行方无关/);
    expect(footer!.textContent ?? '').toContain('GachaDamageCalc');
  });

  it('keeps the site name, page title and HTML metadata free of game names', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    render(<App />);
    await ready();
    const html = readFileSync(join(__dirname, '..', '..', 'index.html'), 'utf8');
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(page.title).toBe('GachaDamageCalc');
    const metadata = [...page.querySelectorAll('meta')];
    expect(metadata.length).toBeGreaterThan(0);
    const publicNames = [
      document.querySelector('.brand-name')?.textContent ?? '',
      document.title,
      page.title,
      ...metadata.map((m) => m.outerHTML),
      ...[...document.querySelectorAll('meta')].map((m) => m.outerHTML),
    ].join('\n');
    expect(publicNames).not.toMatch(/鸣潮|wuthering|wuwa|原神|genshin|崩坏|honkai|绝区零|zenless/i);
  });

  it('lists the first-batch characters with their status and weapon type', async () => {
    render(<App />);
    const table = await screen.findByRole('table', { name: '角色列表' });
    for (const name of ['今汐', '心', '守岸人']) expect(within(table).getByText(name)).toBeInTheDocument();
    expect(within(table).getAllByText('draft')).toHaveLength(66);
    expect(within(table).getAllByText('长刃').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('迅刀').length).toBeGreaterThan(0);
  });

  it('renders every zone of the pipeline, the totals and the estimate notice', async () => {
    render(<App />);
    const zones = await ready();
    for (const label of ['基础数值', '倍率', '加深区', '加成区', '暴击区', '其他乘区', '防御区', '抗性区']) {
      expect(within(zones).getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/整轮总计/)).toBeInTheDocument();
    expect(screen.getAllByText(ESTIMATE_NOTICE).length).toBeGreaterThan(0);
    expect(ESTIMATE_NOTICE).toBe('估算，未经实测对照');
  });

  it('never emits an inline style attribute (CSP is style-src self)', async () => {
    const { container } = render(<App />);
    await ready();
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('renders the D21 option-A footer disclaimer verbatim', async () => {
    render(<App />);
    await ready();
    const footer = document.querySelector<HTMLElement>('footer.footer');
    expect(footer).not.toBeNull();
    expect(
      within(footer!).getByText(
        '本站为非官方粉丝工具，与游戏发行方无关。计算结果只是估计。v0.1 范围：最多 50 人，不推广、不收费。',
      ),
    ).toBeInTheDocument();
  });
});

describe('live control deck', () => {
  it('recalculates when a stack slider moves', async () => {
    render(<App />);
    await ready();
    const before = critTotal().textContent;
    const slider = screen.getByRole('slider', { name: /^韶光/ });
    fireEvent.change(slider, { target: { value: '10' } });
    await waitFor(() => expect(critTotal().textContent).not.toBe(before));
    expect(screen.getByRole('slider', { name: /^韶光/ })).toHaveValue('10');
  });

  it('recalculates when a buff toggle flips', async () => {
    render(<App />);
    await ready();
    const before = critTotal().textContent;
    const toggle = screen.getByRole('switch', { name: /5 件：使用变奏技能后/ });
    const was = toggle.getAttribute('aria-checked');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
    await waitFor(() => expect(critTotal().textContent).not.toBe(before));
  });

  it('switches the damage mode and keeps the readout in sync', async () => {
    render(<App />);
    await ready();
    fireEvent.click(modeRadio('未暴击'));
    expect(modeRadio('未暴击')).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(screen.getByText(/整轮总计 · 未暴击/)).toBeInTheDocument());
    const noCrit = within(screen.getByRole('group', { name: '未暴击总计' })).getByText(/[\d,]+/).textContent;
    const crit = within(screen.getByRole('group', { name: '暴击总计' })).getByText(/[\d,]+/).textContent;
    expect(noCrit).not.toBe(crit);
  });

  it('changes the enemy level and resistance', async () => {
    render(<App />);
    await ready();
    const before = critTotal().textContent;
    fireEvent.click(screen.getByRole('button', { name: '增加敌人等级' }));
    await waitFor(() => expect(critTotal().textContent).not.toBe(before));
    const res = screen.getByRole('slider', { name: /衍射 抗性/ });
    fireEvent.change(res, { target: { value: '0.4' } });
    expect(res).toHaveValue('0.4');
  });
});

describe('rotation workflow', () => {
  it('adds a step, then deletes it and offers undo', async () => {
    render(<App />);
    await ready();
    const list = screen.getByRole('list', { name: '轮次步骤' });
    const initial = list.children.length;
    fireEvent.click(screen.getByRole('button', { name: /新增步骤/ }));
    await waitFor(() => expect(list.children.length).toBe(initial + 1));
    const deleteButtons = screen.getAllByRole('button', { name: /删除第 \d+ 步/ });
    fireEvent.click(deleteButtons[deleteButtons.length - 1]!);
    await waitFor(() => expect(list.children.length).toBe(initial));
    fireEvent.click(toastUndo());
    await waitFor(() => expect(list.children.length).toBe(initial + 1));
  });

  it('searches, sorts and bulk-selects steps', async () => {
    render(<App />);
    await ready();
    const search = screen.getByRole('searchbox', { name: '搜索轮次步骤' });
    fireEvent.change(search, { target: { value: '炳星' } });
    const list = screen.getByRole('list', { name: '轮次步骤' });
    expect(list.children.length).toBe(1);
    fireEvent.change(search, { target: { value: '' } });
    expect(list.children.length).toBe(2);

    fireEvent.change(screen.getByRole('combobox', { name: '排序方式' }), { target: { value: 'damage' } });
    expect(list.children.length).toBe(2);
    fireEvent.change(screen.getByRole('combobox', { name: '排序方式' }), { target: { value: 'order' } });

    fireEvent.click(screen.getByRole('checkbox', { name: '全选当前可见步骤' }));
    expect(screen.getByRole('region', { name: '批量操作' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('region', { name: '批量操作' })).getByRole('button', { name: '复制' }));
    await waitFor(() => expect(list.children.length).toBe(4));
  });

  it('reorders steps with the keyboard buttons', async () => {
    render(<App />);
    await ready();
    const list = screen.getByRole('list', { name: '轮次步骤' });
    const firstName = list.children[0]!.textContent;
    fireEvent.click(screen.getByRole('button', { name: '下移第 1 步' }));
    await waitFor(() => expect(list.children[0]!.textContent).not.toBe(firstName));
    fireEvent.click(screen.getByRole('button', { name: '上移第 2 步' }));
    await waitFor(() => expect(list.children[0]!.textContent).toBe(firstName));
  });

  it('edits a step count through the inline editor', async () => {
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: '编辑第 1 步' }));
    const count = await screen.findByRole('spinbutton', { name: '第 1 步次数' });
    fireEvent.change(count, { target: { value: '3' } });
    expect(count).toHaveValue(3);
  });
});

describe('zone drawer', () => {
  it('opens a zone, lists contributions and closes on Escape', async () => {
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /加成区/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('增益贡献 ·', { exact: false })).toBeInTheDocument();
    expect(within(dialog).getAllByText(/char\.jinhsi|weapon\.|echoset\./).length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the base value decomposition instead of empty contributions', async () => {
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /基础数值/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('角色白值')).toBeInTheDocument();
    expect(within(dialog).getByText('武器白值')).toBeInTheDocument();
    expect(within(dialog).getByText('百分比增量')).toBeInTheDocument();
  });
});

describe('calibration, views and build files', () => {
  it('seeds the documented readings and recomputes the error live', async () => {
    render(<App />);
    await ready();
    const panel = document.getElementById('calibration')!;
    expect(within(panel).getByRole('textbox', { name: '记录 M01 名称' })).toHaveValue('第 1 发 · 龙喷末段');
    const observed = within(panel).getByRole('spinbutton', { name: '记录 M01 实测数字' });
    expect(observed).toHaveValue(725445);
    const before = within(panel).getAllByText(/^[+-]\d+\.\d+%$/)[0]!.textContent;
    fireEvent.change(observed, { target: { value: '1000000' } });
    await waitFor(() => expect(within(panel).getAllByText(/^[+-]\d+\.\d+%$/)[0]!.textContent).not.toBe(before));
    expect(within(panel).getByText(/不构成验收判定/)).toBeInTheDocument();
  });

  it('shows the other S6 reading error beside the current one', async () => {
    render(<App />);
    await ready();
    const panel = document.getElementById('calibration')!;
    expect(within(panel).getAllByText(/另一 S6 口径误差/).length).toBeGreaterThan(0);
    const primary = within(panel).getAllByText(/^[+-]\d+\.\d+%$/)[0]!.textContent;
    const alt = panel.querySelector('.calib-alt .num')!.textContent;
    expect(alt).not.toBe(primary);
  });

  it('saves, loads and deletes a local view', async () => {
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /保存当前为新视图/ }));
    const load = await screen.findByRole('button', { name: /^视图 1 ·/ });
    expect(load).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '删除视图 视图 1 · 2 步' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^视图 1 ·/ })).toBeNull());
    fireEvent.click(toastUndo());
    await waitFor(() => expect(screen.getByRole('button', { name: /^视图 1 ·/ })).toBeInTheDocument());
  });

  it('loads a plugin preset', async () => {
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /第 2 步 · 首次变奏后/ }));
    await waitFor(() => expect(screen.getByRole('list', { name: '轮次步骤' }).children.length).toBe(1));
  });

  it('exports a build file that re-imports through the safe path', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(window.URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(window.URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    let captured = '';
    const originalClick = window.HTMLAnchorElement.prototype.click;
    window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      captured = this.download;
    };
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /导出/ }));
    expect(createObjectURL).toHaveBeenCalled();
    expect(captured).toMatch(/^build-wuwa-\d+steps\.json$/);
    window.HTMLAnchorElement.prototype.click = originalClick;
  });

  it('round-trips a build through exportBuild / importBuild', async () => {
    render(<App />);
    await ready();
    await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBeNull());
    const stored = window.localStorage.getItem('gdc.v1.doc');
    const parsed = JSON.parse(stored!) as { gameId: string; file: string };
    const back = importBuild(parsed.file);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.input.rotation.steps.length).toBe(2);
      expect(exportBuild(back.value.input)).toBe(parsed.file);
    }
  });

  it('rejects an imported file of the wrong kind', async () => {
    render(<App />);
    await ready();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['{"kind":"nope"}'], 'bad.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => '{"kind":"nope"}' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/导入失败/)).toBeInTheDocument());
  });
});

describe('result comparison snapshots', () => {
  it('captures two snapshots, diffs them to zero, and writes nothing to storage', async () => {
    render(<App />);
    await ready();
    const capture = screen.getByRole('button', { name: '存为对照' });
    fireEvent.click(capture);
    fireEvent.click(capture);
    fireEvent.click(screen.getByRole('button', { name: '设为前 对照 1' }));
    fireEvent.click(screen.getByRole('button', { name: '设为后 对照 2' }));
    const table = await screen.findByRole('table', { name: '对照差值' });
    expect(within(table).getAllByText('＝ 0').length).toBeGreaterThan(0);
    expect(Object.keys(window.localStorage).some((k) => k.includes('snap'))).toBe(false);
  });

  it('caps the snapshot list at ten', async () => {
    render(<App />);
    await ready();
    const capture = screen.getByRole('button', { name: '存为对照' });
    for (let i = 0; i < 12; i++) fireEvent.click(capture);
    const list = document.querySelector<HTMLElement>('.diff-list')!;
    expect(list.querySelectorAll('li')).toHaveLength(10);
    expect(within(list).queryByText('对照 1')).toBeNull();
    expect(within(list).getByText('对照 12')).toBeInTheDocument();
  });
});