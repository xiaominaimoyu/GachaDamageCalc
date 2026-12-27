// @vitest-environment jsdom
// Data chunk loading: the shell and hero paint before the data chunk is
// requested, the loading and failure states stay readable, a failed load can be
// retried, and the loaded data still goes through the normal loader.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { GameData } from '../../src/schema/types';

const ctl = vi.hoisted(() => ({
  mode: 'real' as 'real' | 'pending' | 'fail-once',
  calls: 0,
  release: undefined as undefined | (() => void),
}));

vi.mock('../../src/games/wuwa/loadData', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/games/wuwa/loadData')>();
  return {
    loadWuwaData: async (): Promise<GameData> => {
      ctl.calls += 1;
      if (ctl.mode === 'pending') {
        await new Promise<void>((resolve) => {
          ctl.release = resolve;
        });
      }
      if (ctl.mode === 'fail-once' && ctl.calls === 1) {
        throw new Error('invalid data file manifest.json: schema error');
      }
      return actual.loadWuwaData();
    },
  };
});

beforeEach(() => {
  window.localStorage.clear();
  ctl.mode = 'real';
  ctl.calls = 0;
  ctl.release = undefined;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ready = () => screen.findByRole('table', { name: '乘区明细' });
const nextFrames = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

describe('data chunk loading', () => {
  it('paints the shell and hero before requesting the data, without results or storage writes', async () => {
    ctl.mode = 'pending';
    render(<App />);
    // First render: shell and hero are visible, the data loader has not run yet.
    expect(document.querySelector('section.hero')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/把一段伤害，拆成 \d+ 个乘区。/);
    expect(document.querySelector('.brand-name')).toHaveTextContent('GachaDamageCalc');
    expect(screen.getByRole('status')).toHaveTextContent('正在载入数据与校验 manifest…');
    expect(ctl.calls).toBe(0);

    await nextFrames();
    await waitFor(() => expect(ctl.calls).toBe(1));
    // Still loading: hero stays, no calculation result, no ledger, nothing saved.
    expect(document.querySelector('section.hero')).not.toBeNull();
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    expect(screen.queryByRole('table', { name: '角色列表' })).toBeNull();
    expect(screen.queryByText(/未公布/)).toBeNull();
    expect(window.localStorage.getItem('gdc.v1.doc')).toBeNull();

    ctl.mode = 'real';
    await act(async () => {
      ctl.release?.();
    });
    await ready();
    expect(screen.queryByText('正在载入数据与校验 manifest…')).toBeNull();
  });

  it('shows a readable error with a retry button, and recovers after retry', async () => {
    ctl.mode = 'fail-once';
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('数据加载失败：invalid data file manifest.json: schema error');
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    expect(document.querySelector('section.hero')).not.toBeNull();
    const retry = screen.getByRole('button', { name: '重试加载' });
    fireEvent.click(retry);
    await ready();
    expect(ctl.calls).toBe(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: '重试加载' })).toBeNull();
  });

  it('keeps a saved build untouched while loading and restores it once data is loaded', async () => {
    const first = render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /新增步骤/ }));
    await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBeNull());
    await waitFor(() => {
      const saved = window.localStorage.getItem('gdc.v1.doc')!;
      expect(saved).toContain('steps');
    });
    await new Promise((r) => setTimeout(r, 450));
    const saved = window.localStorage.getItem('gdc.v1.doc');
    expect(saved).not.toBeNull();
    first.unmount();

    ctl.mode = 'pending';
    ctl.calls = 0;
    render(<App />);
    await nextFrames();
    await waitFor(() => expect(ctl.calls).toBe(1));
    expect(window.localStorage.getItem('gdc.v1.doc')).toBe(saved);

    ctl.mode = 'real';
    await act(async () => {
      ctl.release?.();
    });
    await ready();
    expect(screen.getByText('3 步轮次')).toBeInTheDocument();
    expect(window.localStorage.getItem('gdc.v1.doc')).toBe(saved);
  });

  it('loads through the plugin loader and renders the full data after loading', async () => {
    const spy = vi.spyOn(wuwaPlugin, 'loadData');
    render(<App />);
    await ready();
    expect(spy).toHaveBeenCalledTimes(1);
    const data = await spy.mock.results[0]!.value;
    const direct = await wuwaPlugin.loadData();
    expect(data).toEqual(direct);
    expect(Object.keys(data.characters).length).toBeGreaterThan(0);
    const table = await screen.findByRole('table', { name: '角色列表' });
    expect(table.querySelectorAll('tbody tr')).toHaveLength(Object.keys(data.characters).length);
  });
});
