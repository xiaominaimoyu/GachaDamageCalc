// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 450));
const open = async () => {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await screen.findByRole('combobox', { name: '游戏' });
};

function build(fields?: Record<string, unknown>): CalcInput {
  const i = structuredClone(base);
  i.rotation.name = 'legacy';
  if (fields) {
    i.rotation.steps = [{ action: { id: 'legacy-1', skillLevel: 10, ...fields } as Action, count: 1, toggles: [] }];
  }
  return i;
}

function storeDoc(i: CalcInput): string {
  const raw = JSON.stringify({ gameId: i.gameId, file: exportBuild(i) });
  window.localStorage.setItem('gdc.v1.doc', raw);
  return raw;
}

function readDoc(): CalcInput {
  const stored = JSON.parse(window.localStorage.getItem('gdc.v1.doc')!) as { file: string };
  const parsed = importBuild(stored.file);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value.input;
}

function upload(i: CalcInput) {
  const text = exportBuild(i);
  const file = new File([text], 'legacy.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [file] } });
}

const conflicts: [string, () => Record<string, unknown>, RegExp][] = [
  [
    'both identifiers',
    () => ({ skillId: base.rotation.steps[0]!.action.skillId, effectId: 'effect.aero-erosion' }),
    /不能同时指定 skillId 和 effectId/,
  ],
  ['neither identifier', () => ({}), /两者都缺少/],
  [
    'stacks with skill',
    () => ({ skillId: base.rotation.steps[0]!.action.skillId, stacks: 2 }),
    /stacks 只能与 effectId 一起使用/,
  ],
];

describe('legacy saved builds and imports', () => {
  it.each([
    ['skill', undefined],
    ['effect', { effectId: 'effect.aero-erosion', stacks: 1 }],
  ] as const)('restores a valid legacy %s build and saved view', async (_name, fields) => {
    const i = build(fields);
    storeDoc(i);
    window.localStorage.setItem('gdc.v1.views', JSON.stringify([{ id: 'v1', name: '旧视图', file: exportBuild(i) }]));
    await open();
    await settle();
    expect(readDoc()).toEqual(i);
    expect(screen.getByText('旧视图')).toBeInTheDocument();
    expect(screen.queryByText(/无法读取/)).toBeNull();
  });

  it.each(conflicts)('shows an error and preserves the saved build with %s', async (_name, fields, message) => {
    const raw = storeDoc(build(fields()));
    await open();
    const alert = await screen.findByText(/无法读取上次保存的构筑/);
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent('第 1 步动作无效');
    await settle();
    expect(window.localStorage.getItem('gdc.v1.doc')).toBe(raw);

    fireEvent.click(screen.getByRole('button', { name: /新增步骤/ }));
    await settle();
    expect(window.localStorage.getItem('gdc.v1.doc')).toBe(raw);

    fireEvent.click(screen.getByRole('button', { name: '用当前构筑替换原保存内容' }));
    await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBe(raw));
    expect(screen.queryByText(/无法读取上次保存的构筑/)).toBeNull();
    expect(readDoc().rotation.steps.length).toBe(base.rotation.steps.length + 1);
  });

  it.each(conflicts)('shows an error and preserves a saved view with %s', async (_name, fields, message) => {
    const bad = { id: 'bad', name: '冲突视图', file: exportBuild(build(fields())) };
    const good = { id: 'good', name: '正常视图', file: exportBuild(build()) };
    window.localStorage.setItem('gdc.v1.views', JSON.stringify([bad, good]));
    await open();
    const alert = await screen.findByText(/无法读取已保存视图/);
    expect(alert).toHaveTextContent('冲突视图');
    expect(alert).toHaveTextContent(message);
    expect(screen.getByText('正常视图')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /保存当前为新视图/ }));
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem('gdc.v1.views')!) as unknown[];
      expect(stored).toHaveLength(3);
      expect(stored).toContainEqual(bad);
    });

    fireEvent.click(screen.getByRole('button', { name: '删除此无效视图' }));
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem('gdc.v1.views')!) as { id: string }[];
      expect(stored.map((v) => v.id)).not.toContain('bad');
      expect(stored).toHaveLength(2);
    });
    expect(screen.queryByText(/无法读取已保存视图/)).toBeNull();
  });

  it.each(conflicts)('rejects a file import with %s and keeps the current build', async (_name, fields, message) => {
    const i = build();
    storeDoc(i);
    await open();
    upload(build(fields()));
    const toast = await screen.findByText(/导入失败/);
    expect(toast).toHaveTextContent(message);
    await settle();
    expect(readDoc()).toEqual(i);
  });

  it('imports a corrected file after a rejected one', async () => {
    storeDoc(build(conflicts[0]![1]()));
    await open();
    await screen.findByText(/无法读取上次保存的构筑/);
    const corrected = build({ effectId: 'effect.aero-erosion', stacks: 1 });
    upload(corrected);
    await screen.findByText(/构筑已导入/);
    fireEvent.click(screen.getByRole('button', { name: '用当前构筑替换原保存内容' }));
    await waitFor(() => expect(readDoc()).toEqual(corrected));
  });

  it('downloads the original conflicting build', async () => {
    const i = build(conflicts[0]![1]());
    storeDoc(i);
    let blob: Blob | undefined;
    const oldCreate = URL.createObjectURL;
    const oldRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blob = b as Blob;
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      await open();
      fireEvent.click(await screen.findByRole('button', { name: '下载原始构筑' }));
      expect(blob).toBeDefined();
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(blob!);
      });
      expect(text).toBe(exportBuild(i));
    } finally {
      URL.createObjectURL = oldCreate;
      URL.revokeObjectURL = oldRevoke;
    }
  });

  it('clears the effect and its stacks when an effect step is changed to a skill', async () => {
    storeDoc(build({ effectId: 'effect.aero-erosion', stacks: 1 }));
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '编辑第 1 步' }));
    const select = screen.getByRole('combobox', { name: '第 1 步技能' });
    const skill = data.characters[base.main.characterId]!.skills[0]!;
    fireEvent.change(select, { target: { value: skill.id } });
    await waitFor(() => expect(readDoc().rotation.steps[0]!.action.skillId).toBe(skill.id));
    const action = readDoc().rotation.steps[0]!.action;
    expect(action).not.toHaveProperty('effectId');
    expect(action).not.toHaveProperty('stacks');
    expect(within(document.querySelector<HTMLElement>('#rotation')!).queryByText(/无法读取/)).toBeNull();
  });
});
