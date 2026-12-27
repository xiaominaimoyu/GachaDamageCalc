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

const hengxieNote = wuwaInputs.resultMechanismNotes?.find((n) => n.mechanism === 'hengxie')?.text ?? '';
const hengxieData = (): GameData =>
  gameData([
    hero({
      id: 'fx.x',
      skills: [skill({ id: 'fx.x.hx', mechanism: 'hengxie' }), skill({ id: 'fx.x.hx2', mechanism: 'hengxie' }), skill({ id: 'fx.x.direct' })],
    }),
  ]);
const hengxieInput = (ids: string[], policies?: CalcInput['policies']): CalcInput =>
  input({
    main: member({ characterId: 'fx.x' }),
    rotation: {
      name: 'r',
      steps: ids.map((id, i) => ({ action: { id: `a${i}`, skillId: id, hitLabel: 'h1', skillLevel: 10 }, count: 1, toggles: [] })),
    },
    ...(policies ? { policies } : {}),
  });

describe('ResultStage 恒谐 notice', () => {
  it('shows the notice once when the result contains hengxie steps', () => {
    expect(hengxieNote).toBe('本轮含恒谐伤害。除无视敌人防御外，恒谐相关规则未经核实（未经官方确认）。计算结果只是估计。');
    stage(hengxieInput(['fx.x.hx', 'fx.x.hx2'], { hengxieBase: 'atk' }), hengxieData());
    expect(screen.getAllByText(hengxieNote)).toHaveLength(1);
    expect(screen.getByText('恒谐')).toBeInTheDocument();
  });

  it('keeps showing the notice after a switch is changed away from its default', () => {
    stage(hengxieInput(['fx.x.hx'], { hengxieBase: 'atk', hengxieCanCrit: 'on' }), hengxieData());
    expect(screen.getByText(hengxieNote)).toBeInTheDocument();
  });

  it('does not show the notice for direct damage, even when hengxie policies are set', () => {
    stage(hengxieInput(['fx.x.direct'], { hengxieBase: 'atk', hengxieCanCrit: 'on' }), hengxieData());
    expect(screen.queryByText(hengxieNote)).toBeNull();
    cleanup();
    stage(input(), gameData());
    expect(screen.queryByText(hengxieNote)).toBeNull();
    cleanup();
    stage(hackInput(), hackData());
    expect(screen.queryByText(hengxieNote)).toBeNull();
  });

  it('with the default unresolved base the error itself carries the unverified note', () => {
    stage(hengxieInput(['fx.x.hx']), hengxieData());
    expect(screen.queryByText(hengxieNote)).toBeNull();
    expect(screen.getByText(/恒谐伤害的倍率基数未核实（UNVERIFIED），未给出计算结果。恒谐相关规则未经核实。/)).toBeInTheDocument();
  });
});
