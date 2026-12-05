// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import { wuwaInputs } from '../../src/games/wuwa/inputCopy';
import { wuwaPlugin } from '../../src/games/wuwa/plugin';
import { gameData, hero, input, member, skill } from '../helpers/builders';
import { ResultStage } from '../../src/ui/ResultStage';
import type { CalcInput, GameData } from '../../src/schema/types';

afterEach(cleanup);

const fixedBase = { points: [{ level: 90, value: 1000 }] };
const effectData = (): GameData =>
  gameData([hero({ id: 'fx.e', skills: [skill({ id: 'fx.e.s1', mechanism: 'effect', fixedBase })] })]);
const effectInput = (): CalcInput =>
  input({
    main: member({ characterId: 'fx.e' }),
    rotation: { name: 'r', steps: [{ action: { id: 'a', skillId: 'fx.e.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }] },
  });


const hackNote = wuwaInputs.resultMechanismNotes?.[0]?.text ?? '';
const hackData = (): GameData =>
  gameData([hero({ id: 'fx.h', skills: [skill({ id: 'fx.h.s1', mechanism: 'hack', fixedBase })] })]);
const hackInput = (): CalcInput =>
  input({
    main: member({ characterId: 'fx.h' }),
    rotation: { name: 'r', steps: [{ action: { id: 'a', skillId: 'fx.h.s1', hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] }] },
  });

const stage = (i: CalcInput, d: GameData) =>
  render(
    <ResultStage
      plugin={wuwaPlugin}
      input={i}
      result={evaluate(wuwaPlugin, d, i)}
      mode="crit"
      onMode={() => {}}
      focus={0}
      openZone={null}
      onOpenZone={() => {}}
    />,
  );

describe('ResultStage mechanism visibility', () => {
  it('labels a non-direct mechanism and explains the equal crit columns', () => {
    stage(effectInput(), effectData());
    expect(screen.getByText('异常效应')).toBeInTheDocument();
    expect(screen.getByText(/本步不含暴击区/)).toBeInTheDocument();
  });

  it('shows neither badge nor note for direct damage', () => {
    stage(input(), gameData());
    expect(screen.queryByText('异常效应')).toBeNull();
    expect(screen.queryByText(/本步不含暴击区/)).toBeNull();
  });

  it('discloses that teammate action damage is excluded when a party exists', () => {
    stage(input({ teammates: [member()] }), gameData());
    expect(screen.getByText(/总计仅含主角色动作伤害/)).toBeInTheDocument();
    cleanup();
    stage(input({ teammates: [] }), gameData());
    expect(screen.queryByText(/总计仅含主角色动作伤害/)).toBeNull();
  });

  it('shows the unverified-defaults notice when a hack step is present', () => {
    expect(hackNote.length).toBeGreaterThan(0);
    stage(hackInput(), hackData());
    expect(screen.getByRole('status')).toHaveTextContent(hackNote);
  });

  it('hides the unverified-defaults notice when there is no hack step', () => {
    stage(input(), gameData());
    expect(screen.queryByText(hackNote)).toBeNull();
    cleanup();
    stage(effectInput(), effectData());
    expect(screen.queryByText(hackNote)).toBeNull();
  });
});
