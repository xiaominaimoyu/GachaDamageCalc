// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluate, evaluateBuild } from '../../src/engine';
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

describe('ResultStage timeline F30 unverified markers', () => {
  it('shows F30 unverified mark, banner, and warning for a fixed-stacks effect step in timeline mode', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const tlInput: CalcInput = {
      ...base,
      rotation: {
        name: 'tl-effect-fixed',
        steps: [{ action: { id: 'eff-fixed', effectId: 'effect.spectro-frazzle', stacks: 1, skillLevel: 10 }, count: 1, toggles: [] }],
      },
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 5000,
        actions: [
          {
            id: 'a1',
            type: 'damage',
            kind: 'effect',
            characterId: base.main.characterId,
            stepIndex: 0,
            stepActionId: 'eff-fixed',
            occurrence: 0,
            startMs: 0,
            endMs: 1000,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [],
      },
    };
    const evalOut = evaluateBuild(wuwaPlugin, data, tlInput);
    expect(evalOut.mode).toBe('timeline');
    if (evalOut.mode !== 'timeline') return;
    expect(evalOut.result.ok).toBe(true);
    const staticRes = evaluate(wuwaPlugin, data, { ...tlInput, timeline: undefined });

    render(
      <ResultStage
        plugin={wuwaPlugin}
        input={tlInput}
        result={staticRes}
        mode="crit"
        onMode={() => {}}
        focus={0}
        openZone={null}
        onOpenZone={() => {}}
        timelineActive={true}
        timelineResult={evalOut.result}
      />,
    );

    expect(document.getElementById('result-title')).toHaveTextContent('时间轴总伤 · 暴击（未核实）');
    expect(screen.getByRole('note')).toHaveTextContent(/本轮含未核实的二手效应数据（第 1 步）/);
    expect(screen.getByLabelText('计算警告')).toHaveTextContent(/F30/);
  });

  it('shows F30 unverified mark, banner, and warning for a dynamic-track effect step without leaking static stacks-missing error', async () => {
    const data = await wuwaPlugin.loadData();
    const base = wuwaPlugin.sampleInput!(data);
    const tlInput: CalcInput = {
      ...base,
      rotation: {
        name: 'tl-effect-dynamic',
        // Omit static stacks: driven dynamically by timeline effect stack track
        steps: [{ action: { id: 'eff-dyn', effectId: 'effect.spectro-frazzle', skillLevel: 10 }, count: 1, toggles: [] }],
      },
      timeline: {
        version: 1,
        enabled: true,
        durationMs: 5000,
        actions: [
          {
            id: 'a1',
            type: 'damage',
            kind: 'effect',
            characterId: base.main.characterId,
            stepIndex: 0,
            stepActionId: 'eff-dyn',
            effectStackTrackId: 'trk-1',
            occurrence: 0,
            startMs: 0,
            endMs: 1000,
            hits: [{ id: 'h1', hitAtMs: 500 }],
          },
        ],
        buffs: [
          {
            id: 'trk-1',
            label: '光噪层数轨',
            source: { kind: 'manual' },
            target: { kind: 'track' },
            trigger: { kind: 'window', startMs: 0, endMs: 2000 },
            refresh: 'refresh',
            stacking: { maxStacks: 10, increment: 1 },
            decay: { kind: 'all' },
          },
        ],
      },
    };
    const evalOut = evaluateBuild(wuwaPlugin, data, tlInput);
    expect(evalOut.mode).toBe('timeline');
    if (evalOut.mode !== 'timeline') return;
    expect(evalOut.result.ok).toBe(true);
    const staticRes = evaluate(wuwaPlugin, data, { ...tlInput, timeline: undefined });
    // Static snapshot fails because fixed stacks are omitted
    expect(staticRes.ok).toBe(false);
    expect(staticRes.issues.some((i) => i.code === 'base.stacks-missing')).toBe(true);

    render(
      <ResultStage
        plugin={wuwaPlugin}
        input={tlInput}
        result={staticRes}
        mode="crit"
        onMode={() => {}}
        focus={0}
        openZone={null}
        onOpenZone={() => {}}
        timelineActive={true}
        timelineResult={evalOut.result}
      />,
    );

    expect(document.getElementById('result-title')).toHaveTextContent('时间轴总伤 · 暴击（未核实）');
    expect(screen.getByRole('note')).toHaveTextContent(/本轮含未核实的二手效应数据（第 1 步）/);
    expect(screen.getByLabelText('计算警告')).toHaveTextContent(/F30/);
    expect(screen.queryByText(/base.stacks-missing/)).toBeNull();
  });
});
