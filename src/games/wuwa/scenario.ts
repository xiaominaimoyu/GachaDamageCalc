// Ready-made calculation inputs for the first-batch team (今汐 main, 心 and 守岸人 as
// teammates). The echo builds are the owner's own in-game build (3.8); they are user
// input, not data-layer records. Every unknown condition is a parameter with a default
// taken from the M2 estimate draft; none of these defaults is an in-game measurement.

import type { CalcInput, EchoInstance, Modifier, PartyMember, Provenance, RotationStep } from '../../schema/types';

type Stat = { stat: string; value: number };
const s = (stat: string, value: number): Stat => ({ stat, value });
function echo(setId: string, cost: 1 | 3 | 4, echoName: string, mainStats: Stat[], subStats: Stat[]): EchoInstance {
  return { setId, cost, echoName, mainStats, subStats };
}

const FUXING = 'echoset.fuxing-qu-an';
const YINSHI = 'echoset.yinshi-huiguang';
const XIANMENG = 'echoset.xianmeng-zhaoshi';

/**
 * 今汐 echoes (COST 11/12). 用户口述 t115u（非截图）：浮星祛暗显示激活了 5 件，故五枚
 * 声骸都录入该套。公开名单把赫卡忒列在另一套，冲突记在套装记录里。t105/t106 卡片未显示件数。
 */
export const JINHSI_ECHOES: EchoInstance[] = [
  echo(FUXING, 4, '角', [s('critDmg', 0.44), s('atkFlat', 150)],
    [s('bonus:skill', 0.094), s('hpFlat', 390), s('critRate', 0.075), s('critDmg', 0.174), s('atkPct', 0.086)]),
  echo(FUXING, 4, '赫卡忒', [s('critRate', 0.22), s('atkFlat', 150)],
    [s('hpFlat', 540), s('atkPct', 0.109), s('critDmg', 0.21), s('bonus:liberation', 0.079), s('critRate', 0.075)]),
  echo(FUXING, 1, '寒霜陆龟', [s('atkPct', 0.18), s('hpFlat', 2280)],
    [s('atkPct', 0.079), s('critDmg', 0.186), s('bonus:heavy', 0.064), s('critRate', 0.081), s('defFlat', 40)]),
  echo(FUXING, 1, '咕咕河豚', [s('atkPct', 0.18), s('hpFlat', 2280)],
    [s('bonus:skill', 0.086), s('critDmg', 0.174), s('bonus:liberation', 0.064), s('critRate', 0.081), s('hpFlat', 510)]),
  echo(FUXING, 1, '叮咚咚', [s('atkPct', 0.18), s('hpFlat', 2280)],
    [s('critDmg', 0.174), s('defPct', 0.147), s('bonus:skill', 0.116), s('bonus:liberation', 0.064), s('critRate', 0.069)]),
];

/** 守岸人 echoes (COST 12/12), all five names in 隐世回光. */
export const SHOREKEEPER_ECHOES: EchoInstance[] = [
  echo(YINSHI, 4, '无归的谬误', [s('hpPct', 0.33), s('atkFlat', 150)],
    [s('bonus:basic', 0.094), s('hpPct', 0.086), s('bonus:liberation', 0.086), s('hpFlat', 430), s('energyRegen', 0.092)]),
  echo(YINSHI, 3, '冥渊守卫', [s('hpPct', 0.3), s('atkFlat', 100)],
    [s('energyRegen', 0.108), s('defPct', 0.081), s('hpPct', 0.079), s('hpFlat', 320), s('atkPct', 0.079)]),
  echo(YINSHI, 3, '戏猿', [s('energyRegen', 0.32), s('atkFlat', 100)],
    [s('hpPct', 0.094), s('bonus:basic', 0.086), s('critDmg', 0.138), s('energyRegen', 0.108), s('hpFlat', 510)]),
  echo(YINSHI, 1, '呼咻咻', [s('hpPct', 0.228), s('hpFlat', 2280)],
    [s('critRate', 0.069), s('critDmg', 0.162), s('bonus:basic', 0.109), s('energyRegen', 0.108), s('hpPct', 0.086)]),
  echo(YINSHI, 1, '游弋蝶', [s('hpPct', 0.228), s('hpFlat', 2280)],
    [s('atkFlat', 40), s('defFlat', 60), s('hpFlat', 580), s('critDmg', 0.186), s('energyRegen', 0.108)]),
];

/** 心 echoes (COST 12/12), all five names in 衔梦照世之心. */
export const HSIN_ECHOES: EchoInstance[] = [
  echo(XIANMENG, 4, '共鸣回响·天演溯心', [s('critDmg', 0.44), s('atkFlat', 150)],
    [s('bonus:liberation', 0.086), s('bonus:skill', 0.086), s('critDmg', 0.15), s('critRate', 0.087), s('bonus:basic', 0.086)]),
  echo(XIANMENG, 3, '绝息魄', [s('atkPct', 0.3), s('atkFlat', 100)],
    [s('bonus:liberation', 0.101), s('bonus:heavy', 0.101), s('critRate', 0.093), s('critDmg', 0.174), s('hpFlat', 470)]),
  echo(XIANMENG, 3, '解形煞', [s('bonus:element:electro', 0.3), s('atkFlat', 100)],
    [s('atkFlat', 40), s('hpPct', 0.086), s('energyRegen', 0.084), s('critDmg', 0.21), s('bonus:liberation', 0.079)]),
  echo(XIANMENG, 1, '玉冥蛇', [s('atkPct', 0.18), s('hpFlat', 2280)],
    [s('critDmg', 0.174), s('defPct', 0.109), s('critRate', 0.063), s('energyRegen', 0.084), s('bonus:liberation', 0.101)]),
  echo(XIANMENG, 1, '奇绽傀', [s('atkPct', 0.18), s('hpFlat', 2280)],
    [s('atkPct', 0.086), s('critRate', 0.093), s('bonus:skill', 0.094), s('hpFlat', 540), s('critDmg', 0.15)]),
];

export function jinhsiMember(): PartyMember {
  return { characterId: 'char.jinhsi', level: 90, chain: 6, weaponId: 'weapon.ages-of-harvest', weaponLevel: 90, refine: 5, echoes: JINHSI_ECHOES };
}
export function shorekeeperMember(): PartyMember {
  return { characterId: 'char.shorekeeper', level: 90, chain: 2, weaponId: 'weapon.stellar-symphony', weaponLevel: 90, refine: 1, echoes: SHOREKEEPER_ECHOES };
}
export function hsinMember(): PartyMember {
  return { characterId: 'char.hsin', level: 90, chain: 0, weaponId: 'weapon.blooming-jadehaven', weaponLevel: 90, refine: 1, echoes: HSIN_ECHOES };
}

/** Toggle ids used by the data files (kept in one place so presets and tests agree). */
export const TOGGLES = {
  jinhsiS4: 'toggle.jinhsi.s4',
  jinhsiS5Mul: 'toggle.jinhsi.s5-mul',
  jinhsiS5Add: 'toggle.jinhsi.s5-add',
  suiyun: 'toggle.ages-of-harvest.suiyun',
  fuze: 'toggle.ages-of-harvest.fuze',
  fuxing2pc: 'toggle.set.fuxing-qu-an.2pc-combat',
  fuxing5pc: 'toggle.set.fuxing-qu-an.5pc',
  muguangOffPanel: 'toggle.jinhsi.muguang-offpanel',
  ningshenMul: 'toggle.jinhsi.ningshen-mul',
  ningshenAdd: 'toggle.jinhsi.ningshen-add',
  stellarTeamAtk: 'toggle.stellar-symphony.team-atk',
  shorekeeperS2: 'toggle.shorekeeper.s2',
  realmInner: 'toggle.shorekeeper.realm-inner',
  realmFinal: 'toggle.shorekeeper.realm-final',
  shorekeeperOutro: 'toggle.shorekeeper.outro',
  yinshi5pc: 'toggle.set.yinshi-huiguang.5pc',
  hsinUnison: 'toggle.hsin.unison',
  hsinUnisonAmplify: 'toggle.hsin.unison-amplify',
  hsinOutro: 'toggle.hsin.outro',
  hsinXunliu: 'toggle.hsin.xunliu',
  jadehavenSkill: 'toggle.blooming-jadehaven.skill',
  xianmeng5pc: 'toggle.set.xianmeng-zhaoshi.5pc',
} as const;

/**
 * Effects of the echo in the first slot. They belong to the owner's echo build, not to a
 * data record, so they are passed as custom modifiers. Values are 5-star max-level
 * numbers from public cross-checks (the owner's echo levels are unknown); all off by default.
 */
export const ECHO_TOGGLES = {
  jueSkill: 'toggle.echo.jue.skill',
  tianyanFirst: 'toggle.echo.tianyan.first-slot',
  tianyanConditional: 'toggle.echo.tianyan.conditional',
} as const;

const ECHO_PROVENANCE: Provenance = {
  sources: [{ kind: 'wiki-crosscheck', accessedAt: '2026-11-28', locator: '公开攻略站交叉核对（数值照录，说明为自写）', note: '按 5 星满级声骸；使用者声骸等级未核实' }],
  gameVersion: '3.8',
  schemaVersion: 1,
  enteredAt: '2026-11-28',
  status: 'draft',
  confidence: 'secondary',
};

export const JINHSI_ECHO_MODIFIERS: Modifier[] = [
  {
    id: 'echo.jue.skill',
    label: '首位声骸「角」：施放声骸技能后 15 秒内，自身共鸣技能伤害加成 +16%',
    target: 'zone.bonus',
    op: 'add',
    value: 0.16,
    appliesTo: { all: ['char:jinhsi', 'skill'] },
    toggle: ECHO_TOGGLES.jueSkill,
    provenance: ECHO_PROVENANCE,
  },
];

export const HSIN_ECHO_MODIFIERS: Modifier[] = [
  {
    id: 'echo.tianyan.first-slot',
    label: '首位声骸「共鸣回响·天演溯心」：导电伤害 +10%（与面板导电 52% 的对账冲突，待复核）',
    target: 'zone.bonus',
    op: 'add',
    value: 0.1,
    appliesTo: { all: ['char:hsin', 'element:electro'] },
    toggle: ECHO_TOGGLES.tianyanFirst,
    provenance: ECHO_PROVENANCE,
  },
  {
    id: 'echo.tianyan.conditional',
    label: '首位声骸「共鸣回响·天演溯心」：附加电磁效应或获得/响应同奏后导电伤害再 +10%（30 秒）',
    target: 'zone.bonus',
    op: 'add',
    value: 0.1,
    appliesTo: { all: ['char:hsin', 'element:electro'] },
    toggle: ECHO_TOGGLES.tianyanConditional,
    provenance: ECHO_PROVENANCE,
  },
];

/** Stackable modifier ids whose counts the presets set through `stacks:<id>` policies. */
export const STACK_IDS = {
  jinhsiS1: 'char.jinhsi.s1',
  jinhsiS3: 'char.jinhsi.s3',
  shaoguang: 'char.jinhsi.shaoguang',
  s6Shaoguang: 'char.jinhsi.s6.shaoguang',
  unison: 'char.hsin.unison',
  unisonAmplify: 'char.hsin.unison-amplify',
} as const;

export type Realm = 'outer' | 'final';

export interface TeamConditions {
  enemyLevel: number;
  /** Enemy resistance of the attacker's element (常见 0.10; same-element enemies 0.40). */
  enemyRes: number;
  realm: Realm;
  shorekeeperS2: boolean;
  stellarTeamAtk: boolean;
  yinshi5pc: boolean;
  shorekeeperOutro: boolean;
  hsinOutro: boolean;
  /** Unison stacks from the icon; 0 = no unison buff. */
  unisonStacks: number;
  /** 'final' = independent final-damage multiplier (default, inferred); 'amplify' = inside the amplify zone. */
  unisonZone: 'final' | 'amplify';
  jinhsiS4: boolean;
  mvStructure: 'A' | 'B';
}

export interface JinhsiOptions extends TeamConditions {
  /** bingxing / yiri = 惊龙破空 segments; liberation1 / liberation2 = 移岁诛邪 segments. */
  hit: 'bingxing' | 'yiri' | 'liberation1' | 'liberation2';
  s1Stacks: number;
  s3Stacks: number;
  shaoguang: number;
  suiyun: boolean;
  fuze: boolean;
  /** S5 "倍率提升 120%": multiplicative (default) or additive (F04 undecided). */
  s5: 'mul' | 'add';
  /**
   * Combat spectro bonus. Panel reading 34.0% = weapon 24% + 10% non-weapon part.
   * P44 (default, owner's statement): 沐光 is inside the 34%, 浮星祛暗 2-piece +10% is added
   * in combat. P54 (source sum): the 10% is the 2-piece, 沐光 +20% is added in combat.
   * To be decided by case C01. The two toggles must not be on together (see validation).
   */
  spectroPreset: 'P44' | 'P54';
  /** First-slot echo 角: skill bonus +16% within 15 s after the echo skill. */
  jueSkill: boolean;
  /** 浮星祛暗 5-piece: spectro +30% after an intro skill, inside a window of `fuxing5pcWindow` seconds. */
  fuxing5pc: boolean;
  /** Window of the 5-piece bonus, in seconds (public source E19; default 15). Not simulated. */
  fuxing5pcWindow: number;
}

/** Default window of 浮星祛暗 5-piece (public source E19). The engine does not simulate time. */
export const FUXING_5PC_WINDOW_S = 15;

function teamToggles(c: TeamConditions): string[] {
  const t: string[] = [];
  if (c.shorekeeperS2) t.push(TOGGLES.shorekeeperS2);
  if (c.realm === 'final') t.push(TOGGLES.realmInner, TOGGLES.realmFinal);
  if (c.stellarTeamAtk) t.push(TOGGLES.stellarTeamAtk);
  if (c.yinshi5pc) t.push(TOGGLES.yinshi5pc);
  if (c.shorekeeperOutro) t.push(TOGGLES.shorekeeperOutro);
  if (c.hsinOutro) t.push(TOGGLES.hsinOutro);
  if (c.unisonStacks > 0) t.push(c.unisonZone === 'amplify' ? TOGGLES.hsinUnisonAmplify : TOGGLES.hsinUnison);
  if (c.jinhsiS4) t.push(TOGGLES.jinhsiS4);
  return t;
}

/**
 * Step-4 defaults (今汐 back on field after 心's unison).
 * 用户口述 t115u/t117（非截图）：浮星祛暗 5 件已激活；第 4 步切回今汐是变奏入场；
 * 第 4 步前可放第二次「角」声骸技能；一次循环约 25 秒（故守岸人 30 秒延奏仍在）。
 * 因此本步默认 fuxing5pc 与 jueSkill 为开。t105/t106 卡片未显示套装件数，不是截图来源。
 * 隐世回光 5 件攻击 +15% 默认关：t115u 只确认了件数，治疗后触发在本步是否仍在未确认；
 * 浮星 5 件则因触发条件（变奏入场）已由 t117 确认而默认开。
 */
export function jinhsiStep4Defaults(): JinhsiOptions {
  return {
    hit: 'bingxing',
    enemyLevel: 90,
    enemyRes: 0.1,
    realm: 'final',
    shorekeeperS2: true,
    stellarTeamAtk: true,
    yinshi5pc: false,
    shorekeeperOutro: true,
    hsinOutro: true,
    unisonStacks: 3,
    unisonZone: 'final',
    jinhsiS4: true,
    mvStructure: 'A',
    s1Stacks: 4,
    s3Stacks: 0,
    shaoguang: 50,
    suiyun: true,
    fuze: true,
    s5: 'mul',
    spectroPreset: 'P44',
    jueSkill: true,
    fuxing5pc: true,
    fuxing5pcWindow: FUXING_5PC_WINDOW_S,
  };
}

/**
 * Step-2 defaults: no unison or 心 outro yet, outer realm, one S3 stack.
 * 浮星祛暗 5 件与「角」默认关（推断，待用户确认）：第 2 步没有任何用户陈述。开关仍可勾选。
 */
export function jinhsiStep2Defaults(): JinhsiOptions {
  return {
    ...jinhsiStep4Defaults(),
    realm: 'outer',
    hsinOutro: false,
    unisonStacks: 0,
    s3Stacks: 1,
    fuxing5pc: false,
    jueSkill: false,
  };
}

const JINHSI_HITS: Record<JinhsiOptions['hit'], { skillId: string; hitLabel: string }> = {
  bingxing: { skillId: 'char.jinhsi.jinglong', hitLabel: 'bingxing' },
  yiri: { skillId: 'char.jinhsi.jinglong', hitLabel: 'yiri' },
  liberation1: { skillId: 'char.jinhsi.liberation', hitLabel: 'h1' },
  liberation2: { skillId: 'char.jinhsi.liberation', hitLabel: 'h2' },
};

function stackPolicies(c: TeamConditions): Record<string, number> {
  return {
    [`stacks:${STACK_IDS.unison}`]: c.unisonStacks,
    [`stacks:${STACK_IDS.unisonAmplify}`]: c.unisonStacks,
  };
}

/** One 今汐 hit under the given conditions, as a single-step calculation. */
export function jinhsiInput(dataVersion: string, o: JinhsiOptions): CalcInput {
  const toggles = teamToggles(o);
  if (o.suiyun) toggles.push(TOGGLES.suiyun);
  if (o.fuze) toggles.push(TOGGLES.fuze);
  toggles.push(o.spectroPreset === 'P54' ? TOGGLES.muguangOffPanel : TOGGLES.fuxing2pc);
  if (o.jueSkill) toggles.push(ECHO_TOGGLES.jueSkill);
  if (o.fuxing5pc) toggles.push(TOGGLES.fuxing5pc);
  toggles.push(o.s5 === 'add' ? TOGGLES.jinhsiS5Add : TOGGLES.jinhsiS5Mul);
  const hit = JINHSI_HITS[o.hit];
  const step: RotationStep = {
    action: { id: `jinhsi.${o.hit}`, skillId: hit.skillId, hitLabel: hit.hitLabel, skillLevel: 10 },
    count: 1,
    toggles,
  };
  return {
    gameId: 'wuwa',
    dataVersion,
    main: jinhsiMember(),
    teammates: [hsinMember(), shorekeeperMember()],
    enemy: { level: o.enemyLevel, res: { spectro: o.enemyRes } },
    rotation: { name: `今汐 ${o.hit}`, steps: [step] },
    customModifiers: JINHSI_ECHO_MODIFIERS,
    policies: {
      mvStructure: o.mvStructure,
      ...stackPolicies(o),
      [`stacks:${STACK_IDS.jinhsiS1}`]: o.s1Stacks,
      [`stacks:${STACK_IDS.jinhsiS3}`]: o.s3Stacks,
      [`stacks:${STACK_IDS.shaoguang}`]: o.shaoguang,
      [`stacks:${STACK_IDS.s6Shaoguang}`]: o.shaoguang,
      'window:echoset.fuxing-qu-an.5pc': o.fuxing5pcWindow,
    },
  };
}

export interface HsinOptions extends TeamConditions {
  /** h1–h6 = 万阙垂天 segments (h6 is the large final segment). */
  hit: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  jadehavenSkill: boolean;
  xianmeng5pc: boolean;
  /** 循流引兴替 self ATK +50% inside its 8 s window; whether 万阙垂天 lands inside it is unmeasured. */
  xunliu: boolean;
  tianyanFirst: boolean;
  tianyanConditional: boolean;
}

/**
 * Step-5 defaults for 心's 万阙垂天. 守岸人 outro is on (loop about 25 s, outro 30 s, owner's
 * statement); the 8 s 循流引兴替 window is unmeasured and off.
 */
export function hsinStep5Defaults(): HsinOptions {
  return {
    hit: 'h6',
    enemyLevel: 90,
    enemyRes: 0.1,
    realm: 'final',
    shorekeeperS2: true,
    stellarTeamAtk: true,
    yinshi5pc: false,
    shorekeeperOutro: true,
    hsinOutro: false,
    unisonStacks: 3,
    unisonZone: 'final',
    jinhsiS4: true,
    mvStructure: 'A',
    jadehavenSkill: true,
    xianmeng5pc: true,
    xunliu: false,
    tianyanFirst: false,
    tianyanConditional: false,
  };
}

/** One 心 hit under the given conditions. */
export function hsinInput(dataVersion: string, o: HsinOptions): CalcInput {
  const toggles = teamToggles(o);
  if (o.jadehavenSkill) toggles.push(TOGGLES.jadehavenSkill);
  if (o.xianmeng5pc) toggles.push(TOGGLES.xianmeng5pc);
  if (o.xunliu) toggles.push(TOGGLES.hsinXunliu);
  if (o.tianyanFirst) toggles.push(ECHO_TOGGLES.tianyanFirst);
  if (o.tianyanConditional) toggles.push(ECHO_TOGGLES.tianyanConditional);
  return {
    gameId: 'wuwa',
    dataVersion,
    main: hsinMember(),
    teammates: [jinhsiMember(), shorekeeperMember()],
    enemy: { level: o.enemyLevel, res: { electro: o.enemyRes } },
    rotation: {
      name: `心 ${o.hit}`,
      steps: [{ action: { id: `hsin.${o.hit}`, skillId: 'char.hsin.wanque', hitLabel: o.hit, skillLevel: 10 }, count: 1, toggles }],
    },
    customModifiers: HSIN_ECHO_MODIFIERS,
    policies: { mvStructure: o.mvStructure, ...stackPolicies(o) },
  };
}

/** Step 4 of the owner's rotation: 惊龙破空 (6 × 熠日 + 炳星) with the step-4 defaults. */
export function jinhsiStep4Rotation(dataVersion: string): CalcInput {
  const o = jinhsiStep4Defaults();
  const bing = jinhsiInput(dataVersion, { ...o, hit: 'bingxing' });
  const yiri = jinhsiInput(dataVersion, { ...o, hit: 'yiri' });
  const yiriStep = yiri.rotation.steps[0]!;
  return {
    ...bing,
    rotation: { name: '第 4 步 惊龙破空（默认条件）', steps: [{ ...yiriStep, count: 6 }, bing.rotation.steps[0]!] },
  };
}
