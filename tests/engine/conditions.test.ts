import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import type { GamePlugin } from '../../src/engine';
import { mod } from '../helpers/builders';
import { toyData, toyPlugin } from '../toy/toyPlugin';
import type { CalcInput } from '../../src/schema/types';

const baseInput = (): CalcInput => ({
  gameId: 'toy',
  dataVersion: 'toy-0',
  main: { characterId: 'toy.knight', level: 1, chain: 0, weaponId: 'none', weaponLevel: 1, refine: 1, echoes: [] },
  teammates: [],
  enemy: { level: 1, res: {} },
  rotation: { name: 't', steps: [{ action: { id: 'a', skillId: 'toy.knight.slash', hitLabel: 'h', skillLevel: 1 }, count: 1, toggles: [] }] },
  customModifiers: [],
});

const gated: GamePlugin = { ...toyPlugin, panelSnapshot: () => ({ power: 100 }) };
const upValue = (input: CalcInput) => evaluate(gated, toyData(), input).steps[0]!.zones.find((z) => z.key === 'up')!.value;

describe('modifier conditions', () => {
  it('absent condition keeps the old behaviour and reports nothing inactive', () => {
    const input = baseInput();
    input.customModifiers = [mod('toy.up', 0.5)];
    const r = evaluate(gated, toyData(), input);
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1.5, 12);
    expect(r.steps[0]!.inactive).toEqual([]);
  });

  it('statAtLeast gates on the panel snapshot', () => {
    const input = baseInput();
    const m = mod('toy.up', 0.5);
    m.condition = { kind: 'statAtLeast', stat: 'power', value: 50 };
    input.customModifiers = [m];
    expect(upValue(input)).toBeCloseTo(1.5, 12);
    m.condition = { kind: 'statAtLeast', stat: 'power', value: 200 };
    const r = evaluate(gated, toyData(), input);
    expect(r.steps[0]!.zones.find((z) => z.key === 'up')!.value).toBeCloseTo(1, 12);
    expect(r.steps[0]!.inactive).toEqual([{ modifierId: m.id, reason: expect.stringContaining('power') }]);
  });

  it('partyAttributeAtLeast counts party elements', () => {
    const input = baseInput();
    const m = mod('toy.up', 0.5);
    m.condition = { kind: 'partyAttributeAtLeast', attribute: 'fire', count: 2 };
    input.customModifiers = [m];
    expect(evaluate(gated, toyData(), input).steps[0]!.inactive).toHaveLength(1);
    m.condition = { kind: 'partyAttributeAtLeast', attribute: 'fire', count: 1 };
    expect(evaluate(gated, toyData(), input).steps[0]!.inactive).toEqual([]);
  });

  it('partyHas and mode gate on composition and form', () => {
    const input = baseInput();
    const m = mod('toy.up', 0.5);
    m.condition = [{ kind: 'partyHas', characterId: 'toy.knight' }, { kind: 'mode', mode: 'a' }];
    input.customModifiers = [m];
    expect(evaluate(gated, toyData(), input).steps[0]!.inactive).toHaveLength(1); // mode absent
    input.main.mode = 'a';
    expect(evaluate(gated, toyData(), input).steps[0]!.inactive).toEqual([]);
    m.condition = [{ kind: 'partyHas', characterId: 'toy.nobody' }];
    expect(evaluate(gated, toyData(), input).steps[0]!.inactive[0]!.reason).toContain('toy.nobody');
  });
});