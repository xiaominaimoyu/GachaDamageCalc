// Neutral, fictional fixtures for tests. No real game values or names.
import type {
  CalcInput,
  CharacterRecord,
  EffectRecord,
  GameData,
  Modifier,
  PartyMember,
  Provenance,
  SkillRecord,
  TagExpr,
  WeaponRecord,
} from '../../src/schema/types';

export const prov: Provenance = {
  sources: [{ kind: 'placeholder', accessedAt: '2026-11-28', locator: 'test fixture' }],
  gameVersion: 'test',
  schemaVersion: 1,
  enteredAt: '2026-11-28',
  status: 'draft',
  confidence: 'secondary',
  placeholder: true,
};

let counter = 0;
export function mod(
  target: string,
  value: number,
  extra: Partial<Pick<Modifier, 'appliesTo' | 'toggle' | 'group' | 'stacks' | 'op'>> = {},
): Modifier {
  counter += 1;
  return {
    id: `m${counter}`,
    label: `mod ${counter}`,
    target,
    op: extra.op ?? 'add',
    value,
    appliesTo: extra.appliesTo ?? 'always',
    toggle: extra.toggle,
    group: extra.group,
    stacks: extra.stacks,
    provenance: prov,
  };
}

export const any = (...tags: string[]): TagExpr => ({ any: tags });

const table = (...points: [number, number][]) => ({ points: points.map(([level, value]) => ({ level, value })) });

export function skill(partial: Partial<SkillRecord> & { id: string }): SkillRecord {
  return {
    name: partial.id,
    nameType: 'liberation',
    dmgType: 'liberation',
    tags: [],
    scalesWith: 'atk',
    hits: [{ label: 'h1', mv: table([10, 2], [5, 1]) }],
    flatDamage: 0,
    provenance: prov,
    ...partial,
  };
}

export function hero(extra: Partial<CharacterRecord> = {}): CharacterRecord {
  return {
    id: 'fx.hero',
    name: 'Fixture Hero',
    element: 'fxfire',
    weaponType: 'fxblade',
    baseStats: {
      hp: table([90, 10000], [80, 9000]),
      atk: table([90, 2000], [80, 1500]),
      def: table([90, 1000], [80, 900]),
    },
    skills: [skill({ id: 'fx.hero.s1' })],
    chain: [],
    passives: [],
    provenance: prov,
    ...extra,
  };
}

export function weapon(extra: Partial<WeaponRecord> = {}): WeaponRecord {
  return {
    id: 'fx.weapon',
    name: 'Fixture Weapon',
    type: 'fxblade',
    baseAtk: table([90, 600], [80, 500]),
    subStat: { stat: 'atkPct', value: table([90, 0]) },
    passive: [],
    provenance: prov,
    ...extra,
  };
}

export function effectRecord(partial: Partial<EffectRecord> & { id: string }): EffectRecord {
  return {
    name: partial.id,
    element: 'fxfire',
    mechanism: 'effect',
    fixedBase: table([90, 100]),
    stackBase: { points: [{ stacks: 1, value: 100 }, { stacks: 2, value: 180 }, { stacks: 6, value: 400 }] },
    provenance: prov,
    ...partial,
  };
}

export function gameData(
  characters: CharacterRecord[] = [hero()],
  weapons: WeaponRecord[] = [weapon()],
  effects: EffectRecord[] = [],
): GameData {
  return {
    characters: Object.fromEntries(characters.map((c) => [c.id, c])),
    weapons: Object.fromEntries(weapons.map((w) => [w.id, w])),
    echoSets: {},
    ...(effects.length > 0 ? { effects: Object.fromEntries(effects.map((e) => [e.id, e])) } : {}),
    manifest: { gameId: 'wuwa', dataVersion: 'test', schemaVersion: 1, files: [] },
  };
}

export function member(extra: Partial<PartyMember> = {}): PartyMember {
  return { characterId: 'fx.hero', level: 90, chain: 0, weaponId: 'fx.weapon', weaponLevel: 90, refine: 1, echoes: [], ...extra };
}

export function input(extra: Partial<CalcInput> = {}, step: Partial<CalcInput['rotation']['steps'][number]> = {}): CalcInput {
  return {
    gameId: 'wuwa',
    dataVersion: 'test',
    main: member(),
    teammates: [],
    enemy: { level: 90, res: { fxfire: 0 } },
    rotation: {
      name: 'test',
      steps: [
        {
          action: { id: 'a', skillId: 'fx.hero.s1', skillLevel: 10 },
          count: 1,
          toggles: [],
          ...step,
        },
      ],
    },
    customModifiers: [],
    ...extra,
  };
}
