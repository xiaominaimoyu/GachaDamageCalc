import type { CalcInput, GameData, PartyMember } from '../../schema/types';
import { jinhsiStep4Rotation } from './scenario';

/** Ready-made example input for the UI: step 4 of the first-batch rotation with default conditions. */
export function wuwaSampleInput(data: GameData): CalcInput {
  // Transitional: the example data set has no real weapon records yet.
  if (!('weapon.ages-of-harvest' in data.weapons)) return legacyExampleInput(data);
  return jinhsiStep4Rotation(data.manifest.dataVersion);
}

function legacyExampleInput(data: GameData): CalcInput {
  const member = (characterId: string, weaponId: string): PartyMember => ({
    characterId,
    level: 90,
    chain: 0,
    weaponId,
    weaponLevel: 90,
    refine: 1,
    echoes: [],
  });
  const main = member('char.jinhsi', 'weapon.example.a');
  main.chain = 3;
  main.echoes = [
    { setId: 'echoset.example.a', cost: 4, echoName: '示例声骸 1', mainStats: [{ stat: 'critRate', value: 0.2 }], subStats: [{ stat: 'atkPct', value: 0.1 }] },
    { setId: 'echoset.example.a', cost: 3, echoName: '示例声骸 2', mainStats: [{ stat: 'bonus:element:spectro', value: 0.3 }], subStats: [{ stat: 'critDmg', value: 0.2 }] },
  ];
  const mates = ['char.hsin', 'char.shorekeeper'].filter((id) => id in data.characters);
  return {
    gameId: data.manifest.gameId,
    dataVersion: data.manifest.dataVersion,
    main,
    teammates: mates.map((id) => member(id, 'weapon.example.b')),
    enemy: { level: 90, res: { spectro: 0.1, electro: 0.1 } },
    rotation: {
      name: '示例轮次',
      steps: [
        { action: { id: 'a1', skillId: 'char.jinhsi.skill', skillLevel: 10 }, count: 1, toggles: [] },
        {
          action: { id: 'a2', skillId: 'char.jinhsi.liberation', skillLevel: 10 },
          count: 1,
          toggles: ['toggle.hsin.outro', 'toggle.shorekeeper.intro'],
        },
      ],
    },
    customModifiers: [],
  };
}
