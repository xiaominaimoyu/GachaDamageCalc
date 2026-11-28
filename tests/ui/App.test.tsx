// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App, PLACEHOLDER_NOTICE } from '../../src/ui/App';

afterEach(cleanup);

describe('App', () => {
  it('shows the game selector fed by the registry, and the placeholder notice', async () => {
    render(<App />);
    expect(await screen.findByRole('note')).toHaveTextContent('示例数据，非游戏数值');
    expect(PLACEHOLDER_NOTICE).toBe('示例数据，非游戏数值');
    const select = screen.getByRole('combobox');
    expect(within(select).getAllByRole('option')).toHaveLength(1);
  });

  it('lists the first-batch characters with an example-data badge each', async () => {
    render(<App />);
    const table = await screen.findByRole('table', { name: '角色列表' });
    for (const name of ['今汐', '心', '守岸人']) expect(within(table).getByText(name)).toBeInTheDocument();
    expect(within(table).getAllByText('示例数据，非游戏数值')).toHaveLength(3);
    expect(within(table).getByText('长刃')).toBeInTheDocument();
    expect(within(table).queryByText('迅刀')).toBeNull();
  });

  it('renders the zone breakdown of the example calculation and its totals', async () => {
    render(<App />);
    const zones = await screen.findByRole('table', { name: '乘区明细' });
    for (const label of ['基础数值', '倍率', '加深区', '加成区', '暴击区', '其他乘区', '防御区', '抗性区']) {
      expect(within(zones).getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/整轮总计/)).toBeInTheDocument();
  });
});
