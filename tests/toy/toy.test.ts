import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine';
import type { CalcInput, Modifier } from '../../src/schema/types';
import { mod, prov } from '../helpers/builders';
import { toyData, toyPlugin } from './toyPlugin';

function toyInput(customModifiers: Modifier[], enemyExtra: Modifier[] = [], count = 1, toggles: string[] = []): CalcInput {
  return {
    gameId: 'toy',
    dataVersion: 'toy-0',
    main: { characterId: 'toy.knight', level: 1, chain: 0, weaponId: 'none', weaponLevel: 1, refine: 1, echoes: [] },
    teammates: [],
    enemy: { level: 1, res: {}, extra: enemyExtra },
    rotation: {
      name: 'toy',
      steps: [{ action: { id: 'a', skillId: 'toy.knight.slash', hitLabel: 'h', skillLevel: 1 }, count, toggles }],
    },
    customModifiers,
  };
}

describe('toy game plugin: a differently structured game on the unchanged engine', () => {
  const data = toyData();

  it('matches the hand-computed result: (100 + 20) x 1.5 x (1 + 0.25) x 1.1 x 100/150 = 165', () => {
    const r = evaluate(
      toyPlugin,
      data,
      toyInput([mod('toy.flat', 20), mod('toy.up', 0.25), mod('toy.final', 0.1, { group: 'x' })], [mod('toy.armor', 50)]),
    );
    expect(r.ok).toBe(true);
    expect(r.steps[0]!.single.expected).toBeCloseTo(165, 9);
  });

  it('has its own zone list (5 zones, other keys and order than the real plugin)', () => {
    const r = evaluate(toyPlugin, data, toyInput([]));
    expect(r.steps[0]!.zones.map((z) => z.key)).toEqual(['power', 'rate', 'up', 'final', 'armor']);
  });

  it('a game without a crit zone returns equal no-crit, crit and expected damage', () => {
    const r = evaluate(toyPlugin, data, toyInput([mod('toy.up', 0.5)], [mod('toy.armor', 100)]));
    const s = r.steps[0]!.single;
    expect(s.crit).toBe(s.noCrit);
    expect(s.expected).toBe(s.noCrit);
    expect(s.noCrit).toBeCloseTo(100 * 1.5 * 1.5 * 0.5, 9);
  });

  it('rotation counts, toggles and contributions work for the toy game too', () => {
    const toggled = mod('toy.up', 0.4, { toggle: 'rage' });
    const off = evaluate(toyPlugin, data, toyInput([toggled], [], 2));
    const on = evaluate(toyPlugin, data, toyInput([toggled], [], 2, ['rage']));
    expect(off.totalExpected).toBeCloseTo(2 * 150, 9);
    expect(on.totalExpected).toBeCloseTo(2 * 150 * 1.4, 9);
    const up = on.steps[0]!.zones.find((z) => z.key === 'up')!;
    expect(up.contributions).toEqual([{ modifierId: toggled.id, delta: expect.closeTo(0.4, 9) }]);
  });

  it('the toy plugin imports nothing from the real game plugins or the data layer', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(__dirname + '/toyPlugin.ts', 'utf8');
    expect(text).not.toMatch(/from '[^']*games\//);
    expect(text).not.toMatch(/from '[^']*\/data\//);
    expect(prov.placeholder).toBe(true);
  });
});
