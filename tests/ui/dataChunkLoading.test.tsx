// @vitest-environment jsdom
// Data chunk loading: the shell and hero render on the first commit while the
// data chunk loads asynchronously, the loading and failure states stay
// readable, a failed load can be retried, saved builds are never overwritten
// while loading or after a failure, and the loaded data still goes through the
// normal loader.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import type { GameData } from '../../src/schema/types';

const ctl = vi.hoisted(() => ({
  mode: 'real' as 'real' | 'pending' | 'fail-once' | 'fail',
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
      if (ctl.mode === 'fail' || (ctl.mode === 'fail-once' && ctl.calls === 1)) {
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
  vi.unstubAllGlobals();
});

const ready = () => screen.findByRole('table', { name: '乘区明细' });

/** Saves a modified build (3 steps) and returns every stored key/value pair. */
async function seedSavedBuild(): Promise<Record<string, string>> {
  const first = render(<App />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: /新增步骤/ }));
  await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBeNull());
  await new Promise((r) => setTimeout(r, 450));
  first.unmount();
  window.localStorage.setItem('gdc.v1.views', '[]');
  window.localStorage.setItem('gdc.v1.calib', '[]');
  return snapshotStorage();
}

function snapshotStorage(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i)!;
    out[k] = window.localStorage.getItem(k)!;
  }
  return out;
}

describe('data chunk loading', () => {
  it('renders the shell and hero while the data is still loading, without results or storage writes', async () => {
    ctl.mode = 'pending';
    render(<App />);
    expect(document.querySelector('section.hero')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/把一段伤害，拆成 \d+ 个乘区。/);
    expect(document.querySelector('.brand-name')).toHaveTextContent('GachaDamageCalc');
    expect(screen.getByRole('status')).toHaveTextContent('正在载入数据与校验 manifest…');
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

  it('keeps the boot hero structurally identical to the loaded hero', async () => {
    ctl.mode = 'pending';
    render(<App />);
    const bootHero = document.querySelector('section.hero')!;
    const shape = (el: Element) =>
      [...el.querySelectorAll('*')].filter((n) => !n.classList.contains('hero-reserve') || n.classList.contains('chip')).map((n) => n.tagName + '.' + [...n.classList].filter((c) => c !== 'hero-reserve').sort().join('.')).join('|');
    const bootShape = shape(bootHero);
    const bootText = bootHero.textContent;
    // The loading status is outside the hero.
    expect(bootHero.textContent).not.toContain('正在载入数据与校验 manifest…');
    expect(bootHero.querySelectorAll('.hero-tags .chip')).toHaveLength(4);
    await waitFor(() => expect(ctl.calls).toBe(1));
    ctl.mode = 'real';
    await act(async () => {
      ctl.release?.();
    });
    await ready();
    const loadedHero = document.querySelector('section.hero')!;
    expect(shape(loadedHero)).toBe(bootShape);
    // Same text apart from the reserved version / step / team values.
    expect(loadedHero.textContent!.replace(/\s+/g, ' ')).toContain('DAMAGE PIPELINE · ');
    expect(bootText!.replace(/\s+/g, ' ')).toContain('DAMAGE PIPELINE · ');
  });

  it('starts loading even when animation frames never fire (hidden tab or no rAF)', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    render(<App />);
    await ready();
    expect(ctl.calls).toBe(1);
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

  it('does not overwrite or clear a saved build when loading fails, nor when a retry fails again', async () => {
    const saved = await seedSavedBuild();
    expect(saved['gdc.v1.doc']).toBeDefined();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
    const clear = vi.spyOn(Storage.prototype, 'clear');

    ctl.mode = 'fail';
    ctl.calls = 0;
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('数据加载失败：invalid data file manifest.json: schema error');
    const retry = screen.getByRole('button', { name: '重试加载' });
    expect(retry).toBeEnabled();
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    await new Promise((r) => setTimeout(r, 450));
    expect(snapshotStorage()).toEqual(saved);

    fireEvent.click(retry);
    await waitFor(() => expect(ctl.calls).toBe(2));
    await screen.findByRole('alert');
    await new Promise((r) => setTimeout(r, 450));
    expect(snapshotStorage()).toEqual(saved);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it('keeps a saved build untouched while loading and restores it once data is loaded', async () => {
    const saved = await seedSavedBuild();

    ctl.mode = 'pending';
    ctl.calls = 0;
    render(<App />);
    await waitFor(() => expect(ctl.calls).toBe(1));
    expect(snapshotStorage()).toEqual(saved);

    ctl.mode = 'real';
    await act(async () => {
      ctl.release?.();
    });
    await ready();
    expect(screen.getByText('3 步轮次')).toBeInTheDocument();
    expect(window.localStorage.getItem('gdc.v1.doc')).toBe(saved['gdc.v1.doc']);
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
