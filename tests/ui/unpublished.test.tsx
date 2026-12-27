// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as engine from '../../src/engine';
import { evaluate } from '../../src/engine';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { App } from '../../src/ui/App';
import { RotationEditor, type RotationActions } from '../../src/ui/RotationEditor';
import { BuildPanel } from '../../src/ui/BuildPanel';
import { DataLedger } from '../../src/ui/DataLedger';
import { ResultStage } from '../../src/ui/ResultStage';
import {
  CALC_ERROR_NOTICE,
  UNPUBLISHED_EMPTY,
  UNPUBLISHED_LEDGER_NOTE,
  UNPUBLISHED_ROW_NOTE,
  UNPUBLISHED_STATUS,
  UNPUBLISHED_TOAST,
  UnpublishedBadge,
  UnpublishedEmpty,
  inputHasUnpublished,
  isCataloguedCharacter,
  partyHasUnpublished,
} from '../../src/ui/unpublished';
import { effectRecord, gameData, hero, input, member, weapon } from '../helpers/builders';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.localStorage.clear();
});

const missingId = 'fx.missing';
const missingMateId = 'fx.missing-mate';

type StoredBuildInput = {
  main: {
    characterId: string;
    weaponId: string;
    echoes: { setId: string; cost: 1 | 3 | 4; echoName: string; mainStats: unknown[]; subStats: unknown[] }[];
    [key: string]: unknown;
  };
  teammates: Record<string, unknown>[];
  rotation: { steps: { action: { skillId?: string; [key: string]: unknown }; [key: string]: unknown }[] };
  [key: string]: unknown;
};

async function reopenWithPatchedBuild(patch: (file: { input: StoredBuildInput }) => void) {
  render(<App />);
  await screen.findByRole('table', { name: '乘区明细' });
  await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBeNull());
  const stored = JSON.parse(window.localStorage.getItem('gdc.v1.doc')!) as { gameId: string; file: string };
  const file = JSON.parse(stored.file) as { input: StoredBuildInput };
  patch(file);
  cleanup();
  window.localStorage.setItem('gdc.v1.doc', JSON.stringify({ gameId: stored.gameId, file: JSON.stringify(file) }));
  render(<App />);
}

async function expectUnpublishedEmptyWithout(id: string) {
  await screen.findByText(UNPUBLISHED_EMPTY);
  expect(await screen.findByText(UNPUBLISHED_TOAST)).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
  expect(screen.getByRole('table', { name: '角色列表' })).toBeInTheDocument();
  expect(document.body.textContent ?? '').not.toContain(id);
  expect(screen.queryByText(/未知角色|未知武器|未知声骸|未知技能|not found/)).toBeNull();
}


function patchFirstStepAsEffect(file: { input: StoredBuildInput }, effectId: string, stacks = 5) {
  const step = file.input.rotation.steps[0];
  if (!step) throw new Error('expected a rotation step in the stored build');
  file.input.rotation.steps = [
    { ...step, action: { id: step.action.id, effectId, skillLevel: 10, stacks } },
  ];
}

describe('unpublished copy and helpers', () => {
  it('uses 未公布 as the only public status word and keeps example-placeholder copy separate', () => {
    expect(UNPUBLISHED_STATUS).toBe('未公布');
    expect(UNPUBLISHED_ROW_NOTE).toBe('官方数值尚未公布');
    expect(UNPUBLISHED_TOAST).toBe('官方数值尚未公布，无法加入计算。');
    expect(UNPUBLISHED_EMPTY).toBe('官方数值尚未公布，这里没有可展示的数字。');
    expect(CALC_ERROR_NOTICE).toBe('计算失败，没有可展示的结果。请查看控制台日志。');
  });

  it('treats only loaded catalog ids as usable', () => {
    const data = gameData();
    expect(isCataloguedCharacter(data, 'fx.hero')).toBe(true);
    expect(isCataloguedCharacter(data, missingId)).toBe(false);
    expect(isCataloguedCharacter(data, '')).toBe(false);
    expect(partyHasUnpublished(data, ['fx.hero'])).toBe(false);
    expect(partyHasUnpublished(data, ['fx.hero', missingId])).toBe(true);
    expect(inputHasUnpublished(data, input())).toBe(false);
    expect(inputHasUnpublished(data, input({ main: member({ weaponId: 'fx.missing-weapon' }) }))).toBe(true);
    expect(inputHasUnpublished(data, input({ main: member({ echoes: [{ setId: 'fx.missing-set', cost: 1, echoName: 'Fixture Echo', mainStats: [], subStats: [] }] }) }))).toBe(true);
    expect(
      inputHasUnpublished(
        data,
        input({
          rotation: { name: 'r', steps: [{ action: { id: 'a', skillId: 'fx.missing-skill', skillLevel: 10 }, count: 1, toggles: [] }] },
        }),
      ),
    ).toBe(true);
  });
});

describe('UnpublishedBadge and empty detail', () => {
  it('renders the status word with an info tone and a name-free accessible label by default', () => {
    render(<UnpublishedBadge />);
    const badge = screen.getByText(UNPUBLISHED_STATUS);
    expect(badge).toHaveAttribute('aria-label', '未公布，不参与计算');
    expect(badge).toHaveAttribute('data-tone', 'info');
    expect(badge).toHaveClass('badge-info');
  });

  it('includes an official name in the accessible label only when one is supplied', () => {
    render(<UnpublishedBadge name="Fixture Official" />);
    expect(screen.getByLabelText('Fixture Official，未公布，不参与计算')).toBeInTheDocument();
    expect(screen.getByText(UNPUBLISHED_STATUS)).toBeInTheDocument();
  });

  it('shows the empty-detail sentence and no digits', () => {
    render(<UnpublishedEmpty />);
    const box = screen.getByRole('status');
    expect(box).toHaveTextContent(UNPUBLISHED_EMPTY);
    expect(box).toHaveTextContent(UNPUBLISHED_STATUS);
    expect(box.textContent ?? '').not.toMatch(/\d/);
  });
});

describe('DataLedger default listing policy', () => {
  it('lists only catalogued records, without an unpublished group or ledger notice', () => {
    const data = gameData([hero(), hero({ id: 'fx.hero-b', name: 'Fixture Hero B' })]);
    render(<DataLedger data={data} plugin={wuwaPlugin} />);
    const table = screen.getByRole('table', { name: '角色列表' });
    expect(within(table).getByText('Fixture Hero')).toBeInTheDocument();
    expect(within(table).getByText('Fixture Hero B')).toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).queryByText(UNPUBLISHED_STATUS)).toBeNull();
    expect(screen.queryByText(UNPUBLISHED_LEDGER_NOTE)).toBeNull();
  });

  it('shows the empty detail when only a teammate is absent from the catalog, and does not print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      file.input.teammates = [{ ...file.input.main, characterId: missingMateId }];
    });
    await expectUnpublishedEmptyWithout(missingMateId);
  });

  it('shows the empty detail when the main id is __proto__, and does not white-screen', async () => {
    await reopenWithPatchedBuild((file) => {
      file.input.main.characterId = '__proto__';
    });
    await expectUnpublishedEmptyWithout('__proto__');
  });

  it('shows the empty detail when the main id is constructor, and does not white-screen', async () => {
    await reopenWithPatchedBuild((file) => {
      file.input.main.characterId = 'constructor';
    });
    await expectUnpublishedEmptyWithout('constructor');
  });
});

describe('BuildPanel and ResultStage when a record is absent from the catalog', () => {
  it('does not print the missing id, and the selector only offers catalogued names', () => {
    const data = gameData();
    render(
      <BuildPanel
        data={data}
        plugin={wuwaPlugin}
        input={input({ main: member({ characterId: missingId }) })}
        onMember={() => {}}
        onPromote={() => {}}
      />,
    );
    expect(screen.getByText(UNPUBLISHED_STATUS)).toBeInTheDocument();
    expect(screen.getByText(UNPUBLISHED_ROW_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(missingId)).toBeNull();
    const select = screen.getByRole('combobox', { name: '主输出 角色' });
    const labels = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(labels).toEqual(['选择已入库角色', 'Fixture Hero']);
    expect(labels.join(' ')).not.toContain(missingId);
  });

  it('replaces the result readout with the empty-detail copy and hides every figure', () => {
    const data = gameData();
    const i = input({ main: member({ characterId: missingId }) });
    render(
      <ResultStage
        plugin={wuwaPlugin}
        input={i}
        result={evaluate(wuwaPlugin, data, i)}
        mode="crit"
        onMode={() => {}}
        focus={0}
        openZone={null}
        onOpenZone={() => {}}
        unpublished
      />,
    );
    expect(screen.getByText(UNPUBLISHED_EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    expect(screen.queryByRole('group', { name: '暴击总计' })).toBeNull();
    expect(screen.queryByText(missingId)).toBeNull();
    expect(screen.queryByText(/未知角色/)).toBeNull();
  });
});

describe('App shell with a stored build that points at a missing record', () => {
  it('toasts, shows the empty detail, keeps the ledger catalog-only, and prints no missing id', async () => {
    render(<App />);
    await screen.findByRole('table', { name: '乘区明细' });
    await waitFor(() => expect(window.localStorage.getItem('gdc.v1.doc')).not.toBeNull());
    const stored = JSON.parse(window.localStorage.getItem('gdc.v1.doc')!) as { gameId: string; file: string };
    const file = JSON.parse(stored.file) as { input: { main: { characterId: string } } };
    file.input.main.characterId = missingId;
    cleanup();
    window.localStorage.setItem('gdc.v1.doc', JSON.stringify({ gameId: stored.gameId, file: JSON.stringify(file) }));

    render(<App />);
    await screen.findByText(UNPUBLISHED_EMPTY);
    expect(await screen.findByText(UNPUBLISHED_TOAST)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    expect(screen.queryByText(missingId)).toBeNull();
    expect(screen.queryByText(/未知角色/)).toBeNull();

    const table = screen.getByRole('table', { name: '角色列表' });
    expect(within(table).getAllByText('draft')).toHaveLength(66);
    expect(within(table).queryByText(UNPUBLISHED_STATUS)).toBeNull();
    expect(screen.queryByText(UNPUBLISHED_LEDGER_NOTE)).toBeNull();
  });

  it('shows the empty detail when the weapon id is absent from the catalog, and does not print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      file.input.main.weaponId = 'fx.missing-weapon';
    });
    await expectUnpublishedEmptyWithout('fx.missing-weapon');
  });

  it('shows the empty detail when an echo set id is absent from the catalog, and does not print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      const echoes = Array.isArray(file.input.main.echoes) ? file.input.main.echoes : [];
      const template = echoes[0] ?? { cost: 1, echoName: 'Fixture Echo', mainStats: [], subStats: [] };
      file.input.main.echoes = [{ ...template, setId: 'fx.missing-set', echoName: 'Fixture Echo' }];
    });
    await expectUnpublishedEmptyWithout('fx.missing-set');
  });

  it('shows the empty detail when a skill id is absent from the catalog, and does not print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      const step = file.input.rotation.steps[0];
      if (!step) throw new Error('expected a rotation step in the stored build');
      step.action.skillId = 'fx.missing-skill';
    });
    await expectUnpublishedEmptyWithout('fx.missing-skill');
  });

  it('shows a generic error when evaluate throws on a catalogued party, and logs to the console', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(engine, 'evaluateBuild').mockImplementation(() => {
      throw new Error('fixture evaluate failure');
    });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(CALC_ERROR_NOTICE);
    expect(screen.queryByText(UNPUBLISHED_EMPTY)).toBeNull();
    expect(screen.queryByText(UNPUBLISHED_TOAST)).toBeNull();
    expect(screen.queryByRole('table', { name: '乘区明细' })).toBeNull();
    expect(screen.getByRole('table', { name: '角色列表' })).toBeInTheDocument();
    expect(logged).toHaveBeenCalled();
  });
});

describe('App shell with an effect step', () => {
  it('shows zone details and the Chinese name for a catalogued effect, and does not toast unpublished copy', async () => {
    await reopenWithPatchedBuild((file) => {
      patchFirstStepAsEffect(file, 'effect.spectro-frazzle', 5);
    });
    await screen.findByRole('table', { name: '乘区明细' });
    expect(screen.queryByText(UNPUBLISHED_EMPTY)).toBeNull();
    expect(screen.queryByText(UNPUBLISHED_TOAST)).toBeNull();
    expect(screen.queryByText('官方数值尚未公布')).toBeNull();
    expect(document.querySelector('.step-name')).toHaveTextContent('光噪');
  });

  it('shows the empty detail when the effect id is absent from the catalog, and does not print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      patchFirstStepAsEffect(file, 'fx.secret-unreleased-effect');
    });
    await expectUnpublishedEmptyWithout('fx.secret-unreleased-effect');
    expect(document.querySelector('.step-name')).toHaveTextContent(UNPUBLISHED_STATUS);
  });

  it('shows the empty detail when the effect id is __proto__, and does not white-screen or print that id', async () => {
    await reopenWithPatchedBuild((file) => {
      patchFirstStepAsEffect(file, '__proto__');
    });
    await expectUnpublishedEmptyWithout('__proto__');
    expect(document.querySelector('.step-name')).toHaveTextContent(UNPUBLISHED_STATUS);
  });
});

describe('RotationEditor effect step names', () => {
  const noopActions: RotationActions = {
    focus: () => {},
    select: () => {},
    selectAll: () => {},
    clearSelection: () => {},
    add: () => {},
    duplicate: () => {},
    remove: () => {},
    move: () => {},
    patchStep: () => {},
    patchAction: () => {},
  };

  it('treats a catalogued id whose mechanism is not effect as unpublished, and does not print its name or id', () => {
    const hiddenName = '不该出现的效应名';
    const hiddenId = 'fx.wrong-mechanism';
    // Catalogued but mechanism !== 'effect': this shape would fail schema, which is the case effectOf must match unpublished.tsx on.
    const rec = effectRecord({ id: hiddenId, name: hiddenName });
    (rec as { mechanism: string }).mechanism = 'direct';
    const data = gameData([hero()], [weapon()], [rec]);
    const i = input({
      rotation: {
        name: 'test',
        steps: [
          {
            action: { id: 'a', effectId: hiddenId, skillLevel: 10, stacks: 1 },
            count: 1,
            toggles: [],
          },
        ],
      },
    });
    render(
      <RotationEditor
        data={data}
        plugin={wuwaPlugin}
        input={i}
        result={evaluate(wuwaPlugin, data, i)}
        mode="expected"
        focus={0}
        selected={new Set()}
        actions={noopActions}
      />,
    );
    expect(document.querySelector('.step-name')).toHaveTextContent(UNPUBLISHED_STATUS);
    expect(document.body.textContent ?? '').not.toContain(hiddenName);
    expect(document.body.textContent ?? '').not.toContain(hiddenId);
  });
});
