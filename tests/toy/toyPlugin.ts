// A toy game whose structure is deliberately different from the real plugin:
//   * 5 zones instead of 8, in another order, with another meaning;
//   * an additive base zone (panel + flat) instead of a multiplicative panel zone;
//   * no amplify zone, no crit zone, no resistance zone (so crit modes are equal);
//   * armor as a custom zone with its own formula 100 / (100 + armor).
// It lives in tests/ and imports only the engine contract: proof that the engine
// needs no change to support a differently structured game (plan 2.5, check 1).
import type { GamePlugin, Issue, ZoneCtx, ZoneDef } from '../../src/engine';
import { sumAdd } from '../../src/engine';
import type { CalcInput, GameData, Provenance } from '../../src/schema/types';
import { lookupSparse } from '../../src/schema/sparse';

const prov: Provenance = {
  sources: [{ kind: 'placeholder', accessedAt: '2026-11-28', locator: 'toy game' }],
  gameVersion: 'toy',
  schemaVersion: 1,
  enteredAt: '2026-11-28',
  status: 'draft',
  confidence: 'secondary',
  placeholder: true,
};

const sumOf = (ctx: ZoneCtx, target: string) => sumAdd(ctx.mods.filter((m) => m.target === target));

export const toyZones: ZoneDef[] = [
  {
    key: 'power',
    label: 'Power (panel + flat)',
    order: 1,
    collect: ['toy.flat'],
    combine: { kind: 'custom', fn: (ctx) => (ctx.stats.base ?? Number.NaN) + sumOf(ctx, 'toy.flat') },
    sourceRefs: [],
  },
  {
    key: 'rate',
    label: 'Skill rate',
    order: 2,
    collect: [],
    combine: { kind: 'custom', fn: (ctx) => ctx.stats.mv ?? Number.NaN },
    sourceRefs: [],
  },
  { key: 'up', label: 'Up', order: 3, collect: ['toy.up'], combine: { kind: 'onePlusSum' }, sourceRefs: [] },
  { key: 'final', label: 'Final', order: 4, collect: ['toy.final'], combine: { kind: 'product' }, sourceRefs: [] },
  {
    key: 'armor',
    label: 'Armor',
    order: 5,
    collect: ['toy.armor'],
    combine: { kind: 'custom', fn: (ctx) => 100 / (100 + sumOf(ctx, 'toy.armor')) },
    sourceRefs: [],
  },
];

export function toyData(): GameData {
  return {
    characters: {
      'toy.knight': {
        id: 'toy.knight',
        name: 'Toy Knight',
        element: 'fire',
        weaponType: 'none',
        baseStats: {
          hp: { points: [{ level: 1, value: 1 }] },
          atk: { points: [{ level: 1, value: 100 }] },
          def: { points: [{ level: 1, value: 1 }] },
        },
        skills: [
          {
            id: 'toy.knight.slash',
            name: 'Slash',
            nameType: 'melee',
            dmgType: 'melee',
            tags: [],
            scalesWith: 'atk',
            hits: [{ label: 'h', mv: { points: [{ level: 1, value: 1.5 }] } }],
            flatDamage: 0,
            provenance: prov,
          },
        ],
        chain: [],
        passives: [],
        provenance: prov,
      },
    },
    weapons: {},
    echoSets: {},
    manifest: { gameId: 'toy', dataVersion: 'toy-0', schemaVersion: 1, files: [] },
  };
}

export const toyPlugin: GamePlugin = {
  id: 'toy',
  displayName: 'Toy',
  schemaVersion: 1,
  tags: ['melee', 'fire'],
  tagLabels: {},
  zones: toyZones,
  loadData: async () => toyData(),
  collectModifiers: () => [],
  resolveBaseStat: (input: CalcInput, data: GameData) => {
    const c = data.characters[input.main.characterId];
    return c ? (lookupSparse(c.baseStats.atk, input.main.level) ?? Number.NaN) : Number.NaN;
  },
  resolveMotionValue: (input, data, _mods, step) => {
    const hit = data.characters[input.main.characterId]?.skills
      .find((s) => s.id === step.action.skillId)
      ?.hits.find((h) => h.label === step.action.hitLabel);
    return hit ? (lookupSparse(hit.mv, step.action.skillLevel) ?? Number.NaN) : Number.NaN;
  },
  validate: (): Issue[] => [],
};
