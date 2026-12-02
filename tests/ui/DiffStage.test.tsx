// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiffStage } from '../../src/ui/DiffStage';
import type { Snapshot } from '../../src/ui/diff';
import { input } from '../helpers/builders';
import { calc } from '../helpers/calc';

afterEach(cleanup);

const snap = (id: string, label: string, result: ReturnType<typeof calc>): Snapshot => ({
  id,
  at: '2026-12-02T00:00:00+08:00',
  label,
  result,
});

const twoSteps = () => {
  const base = input();
  const step = base.rotation.steps[0]!;
  return calc(input({ rotation: { name: 'r', steps: [step, { ...step, count: 2 }] } }));
};

describe('DiffStage rotation change', () => {
  it('flags a changed rotation and marks added steps', () => {
    const a = snap('1', '对照 1', calc());
    const b = snap('2', '对照 2', twoSteps());
    render(<DiffStage snapshots={[a, b]} onCapture={() => {}} onDelete={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '设为前 对照 1' }));
    fireEvent.click(screen.getByRole('button', { name: '设为后 对照 2' }));
    expect(screen.getByText(/输出轴已变化/)).toBeInTheDocument();
    expect(screen.getByText(/第 2 步（新增）/)).toBeInTheDocument();
  });

  it('shows no rotation note when the step count matches', () => {
    const a = snap('1', '对照 1', calc());
    const b = snap('2', '对照 2', calc());
    render(<DiffStage snapshots={[a, b]} onCapture={() => {}} onDelete={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '设为前 对照 1' }));
    fireEvent.click(screen.getByRole('button', { name: '设为后 对照 2' }));
    expect(screen.queryByText(/输出轴已变化/)).toBeNull();
    expect(screen.getAllByText('＝ 0').length).toBeGreaterThan(0);
  });

  it('delete removes a snapshot from the list', () => {
    const a = snap('1', '对照 1', calc());
    const deleted: string[] = [];
    render(<DiffStage snapshots={[a]} onCapture={() => {}} onDelete={(id) => deleted.push(id)} />);
    fireEvent.click(screen.getByRole('button', { name: '删除 对照 1' }));
    expect(deleted).toEqual(['1']);
  });
});