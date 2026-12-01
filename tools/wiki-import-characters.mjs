// Convert cached wiki character pages into CharacterRecord JSON (numeric facts only).
// Batch 1: six ATK-scaling damage dealers. Base stats come from the 角色统计 level tabs
// (1/20/40/50/60/70/80/90); skill motion values from the Lv1-10 tables (composite cells
// summed per row); chain nodes modelled only where unambiguous.
// Usage: node tools/wiki-import-characters.mjs [--write]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clausesOf, parseClause, prov, strip } from './wiki-parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, '.wiki-cache', 'characters');
const outDir = join(root, 'data', 'wuwa', 'characters');
const write = process.argv.includes('--write');
const LOCATOR = '库街区 WIKI 角色统计 / 技能介绍 / 共鸣链';

const BATCH = {
  长离: 'chang-li',
  忌炎: 'ji-yan',
  吟霖: 'yin-lin',
  卡卡罗: 'ka-ka-luo',
  安可: 'an-ke',
  炽霞: 'chi-xia',
  椿: 'chun',
  洛可可: 'luo-ke-ke',
  菲比: 'fei-bi',
  赞妮: 'zan-ni',
  坎特蕾拉: 'kan-te-lei-la',
  珂莱塔: 'ke-lai-ta',
  相里要: 'xiang-li-yao',
  折枝: 'zhe-zhi',
  弗洛洛: 'fu-luo-luo',
  露帕: 'lu-pa',
  丹瑾: 'dan-jin',
  渊武: 'yuan-wu',
  桃祈: 'tao-qi',
  白芷: 'bai-zhi',
  秋水: 'qiu-shui',
  秧秧: 'yang-yang',
  散华: 'san-hua',
  莫特斐: 'mo-te-fei',
  鉴心: 'jian-xin',
  维里奈: 'wei-li-nai',
  凌阳: 'ling-yang',
  // 千咲 / 莉莉 / 卡提希娅 excluded: wiki states no scaling suffix and their basis is
  // known to be non-ATK; needs in-game verification before import.
  '漂泊者-男-衍射': 'rover-m-spectro',
  '漂泊者-女-衍射': 'rover-f-spectro',
  '漂泊者-男-气动': 'rover-m-aero',
  '漂泊者-女-气动': 'rover-f-aero',
  '漂泊者-男-导电': 'rover-m-electro',
  '漂泊者-女-导电': 'rover-f-electro',
  '漂泊者-男-湮灭': 'rover-m-havoc',
  '漂泊者-女-湮灭': 'rover-f-havoc',
  釉瑚: 'you-hu',
  布兰特: 'bu-lan-te',
  灯灯: 'deng-deng',
  夏空: 'xia-kong',
  莫宁: 'mo-ning',
  丽贝卡: 'li-bei-ka',
  穗穗: 'sui-sui',
  '陆·赫斯': 'lu-he-si',
  '秧秧·玄翎': 'yang-yang-xuan-ling',
  卜灵: 'bu-ling',
  琳奈: 'lin-nai',
  爱弥斯: 'ai-mi-si',
  西格莉卡: 'xi-ge-li-ka',
  达妮娅: 'da-ni-ya',
  奥古斯塔: 'ao-gu-si-ta',
  尤诺: 'you-nuo',
  嘉贝莉娜: 'jia-bei-li-na',
  仇远: 'qiu-yuan',
  绯雪: 'fei-xue',
  露西: 'lu-xi',
  洛瑟菈: 'luo-se-la',
  景燃: 'jing-ran',
  清宵: 'qing-xiao',
  锁暝: 'suo-ming',
  露希尔: 'lu-xi-er',
  安娜: 'an-na',
  千咲: 'qian-xiao',
  莉莉: 'li-li',
  卡提希娅: 'ka-ti-xi-ya',
};
const ELEMENTS = { 衍射: 'spectro', 导电: 'electro', 冷凝: 'glacio', 热熔: 'fusion', 气动: 'aero', 湮灭: 'havoc' };
// Basis confirmed by user-supplied in-game skill screenshots (2026-12-01); wiki omits the suffix.
const BASIS_OVERRIDE = { 千咲: 'atk', 莉莉: 'hp', 卡提希娅: 'hp' };
const TYPES = { 长刃: 'broadblade', 迅刀: 'swiftblade', 佩枪: 'pistols', 臂铠: 'gauntlets', 音感仪: 'rectifier' };
const SKILL_TABS = {
  常态攻击: ['basic', 'basic'],
  共鸣技能: ['skill', 'skill'],
  共鸣解放: ['liberation', 'liberation'],
  变奏技能: ['intro', 'intro'],
  延奏技能: ['outro', 'outro'],
};

const rowsOf = (html) =>
  [...html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => [...m[0].matchAll(/<td[\s\S]*?<\/td>/g)].map((c) => strip(c[0])));

/** "25.50% + 14.88%*4" -> 0.8502 ; "14.84%*2" -> 0.2968 */
function mvSum(cell) {
  let total = 0;
  for (const term of cell.split('+')) {
    const m = /([\d.]+)\s*%\s*(?:\*\s*(\d+))?/.exec(term.trim());
    if (!m) return undefined;
    total += (Number(m[1]) / 100) * (m[2] ? Number(m[2]) : 1);
  }
  return total;
}

const deferred = [];
const records = [];
for (const file of readdirSync(cacheDir).filter((f) => f !== 'list.json')) {
  const { name, entryId, detail } = JSON.parse(readFileSync(join(cacheDir, file), 'utf8'));
  const slug = BATCH[name];
  if (!slug) continue;
  const id = `char.${slug}`;
  const comps = (detail.content.modules ?? []).flatMap((m) => m.components ?? []);
  const role = comps.find((c) => c.type === 'role-component');
  const info = Object.fromEntries((role?.role?.info ?? []).map((x) => {
    const m = /^(.+?)[：:](.*)$/.exec(x.text);
    return m ? [m[1], m[2]] : [x.text, ''];
  }));
  const element = ELEMENTS[info['属性']];
  const weaponType = TYPES[info['武器']];
  const statsComp = comps.find((c) => c.title === '角色统计');
  const skillsComp = comps.find((c) => c.title === '技能介绍');
  const chainComp = comps.find((c) => c.title === '共鸣链');
  if (!element || !weaponType || !statsComp || !skillsComp) {
    deferred.push({ character: name, reason: 'missing element / weapon / stats / skills' });
    continue;
  }

  // Base stats: one point per level tab.
  const baseStats = { hp: { points: [] }, atk: { points: [] }, def: { points: [] } };
  for (const tab of statsComp.tabs ?? []) {
    const level = Number(tab.title);
    if (!Number.isInteger(level)) continue;
    const rows = rowsOf(tab.content);
    // Ascended tabs carry 突破前 / 突破后 columns; the post-ascension value is the base.
    const post = (rows[0] ?? []).indexOf('突破后');
    const valueIdx = post >= 0 ? post : 1;
    const want = { 基础生命: 'hp', 基础攻击: 'atk', 基础防御: 'def' };
    for (const cells of rows) {
      const key = want[cells[0]];
      const raw = (cells[valueIdx] ?? '').replace(/,/g, '');
      if (key && /^[\d.]+$/.test(raw)) baseStats[key].points.push({ level, value: Number(raw) });
    }
  }
  for (const k of ['hp', 'atk', 'def']) baseStats[k].points.sort((a, b) => a.level - b.level);
  if (baseStats.atk.points.length < 2) {
    deferred.push({ character: name, reason: 'fewer than two base-stat breakpoints' });
    continue;
  }

  // Ascension bonuses shown as "0%（12%）" / "5%（13%）"; locate by label, not column stride.
  const passives = [];
  const ASC = { 攻击提升: 'atkPct', 暴击率: 'critRate', 生命提升: 'hpPct', 防御提升: 'defPct', 治疗效果加成: 'healingBonus' };
  const top = (statsComp.tabs ?? []).find((t) => t.title === '90') ?? (statsComp.tabs ?? []).at(-1);
  if (top) {
    for (const cells of rowsOf(top.content)) {
      for (let i = 0; i + 1 < cells.length; i++) {
        const stat = ASC[cells[i]];
        if (!stat) continue;
        const m = /^([\d.]+)%（([\d.]+)%）$/.exec(cells[i + 1]);
        if (!m) continue;
        const gain = (Number(m[2]) - Number(m[1])) / 100;
        if (gain <= 0) continue;
        passives.push({ stat, value: gain, label: `突破加成：${cells[i]}` });
      }
    }
  }

  // Skills: one record per damage tab, hits = table rows, MV summed per level.
  // Scaling basis comes only from the motion-cell suffix (防御 / 生命); description
  // wording is unreliable because HP costs also mention 生命上限.
  const dmgTabs = (skillsComp.tabs ?? []).filter((t) => SKILL_TABS[t.title] || t.title === '共鸣回路');
  const rawSkill = dmgTabs.map((t) => t.content).join(' ');
  // A scaling suffix sits at a motion-cell boundary ("12.00%防御"); prose such as
  // "忽视目标15%防御" or "基于莉莉10%生命上限" must not trigger it.
  const cellSuffix = (stat) => new RegExp(`(?:^|[>+\\s|])[\\d.]+%\\s*${stat}`).test(rawSkill);
  const override = BASIS_OVERRIDE[name];
  const suffixEvidence = cellSuffix('防御') || cellSuffix('生命');
  const scalesWith = override ?? (cellSuffix('防御') ? 'def' : cellSuffix('生命') ? 'hp' : 'atk');
  const basisNote = override
    ? '由使用者游戏内截图确证'
    : suffixEvidence
      ? '按倍率单元格后缀'
      : 'wiki 未标后缀，按 ATK 假设（推断）';
  const skills = [];
  const skillNames = {};
  const CIRCUIT_DMG = { 共鸣解放: 'liberation', 共鸣技能: 'skill', 普攻: 'basic', 重击: 'heavy', 变奏技能: 'intro', 延奏技能: 'outro' };
  for (const tab of skillsComp.tabs ?? []) {
    const kind = SKILL_TABS[tab.title];
    const isCircuit = tab.title === '共鸣回路';
    if (!kind && !isCircuit) continue;
    const tables = [...tab.content.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
    const mvTable = tables.find((t) => /lv\.?\s*1/i.test(t));
    if (!mvTable) {
      deferred.push({ character: name, skill: tab.title, reason: 'no Lv1-10 motion table' });
      continue;
    }
    const rows = rowsOf(mvTable);
    const header = rows.findIndex((r) => /lv\.?\s*1/i.test(r[0] ?? '') || r.some((c) => /lv\.?\s*1/i.test(c)));
    const hits = [];
    for (const cells of rows.slice(header + 1)) {
      if (!cells[0] || !/伤害|倍率/.test(cells[0])) continue;
      const points = [];
      for (let lv = 1; lv <= 10; lv++) {
        const v = mvSum(cells[lv] ?? '');
        if (v === undefined) break;
        points.push({ level: lv, value: Number(v.toFixed(6)) });
      }
      if (points.length === 10) hits.push({ label: `h${hits.length + 1}`, mv: { points } });
    }
    if (hits.length === 0) {
      deferred.push({ character: name, skill: tab.title, reason: 'no parseable motion rows' });
      continue;
    }
    const headText = strip(tab.content.split(/<table/)[0]);
    const named = /^(?:常态攻击|共鸣技能|共鸣回路|共鸣解放|变奏技能|延奏技能|谐度破坏)[：:]\s*([^\s：:]+)/.exec(headText);
    const skillName = named ? named[1] : headText.split(/\s+/)[0] || tab.title;
    const suffix = isCircuit ? 'circuit' : kind[0];
    const wording = isCircuit ? /伤害为(共鸣解放|共鸣技能|普攻|重击|变奏技能|延奏技能)伤害/.exec(strip(tab.content)) : null;
    const nameType = isCircuit ? 'circuit' : kind[0];
    const dmgType = isCircuit ? (wording ? CIRCUIT_DMG[wording[1]] : 'skill') : kind[1];
    skillNames[skillName] = `${id}.${suffix}`;
    const skillProv = prov(
      entryId,
      LOCATOR,
      `倍率为表内复合表达式按行合计；倍率基准 ${scalesWith}（${basisNote}）；${
        isCircuit
          ? wording
            ? `回路结算类型按表述「伤害为${wording[1]}伤害」`
            : '回路结算类型未标明，按共鸣技能计（推断）'
          : '只提取数值，技能说明为自撰'
      }`,
    );
    if (override) {
      skillProv.sources.push({
        kind: 'ingame',
        accessedAt: '2026-12-01',
        locator: '使用者提供游戏内技能详情截图（本机留存，不进仓库）',
        note: `倍率基准 ${override} 由截图确证（wiki 未标后缀）${name === '千咲' ? '；治疗/护盾亦基于攻击' : ''}`,
      });
    }
    skills.push({
      id: `${id}.${suffix}`,
      name: skillName,
      nameType,
      dmgType,
      tags: [`char:${slug}`],
      scalesWith,
      hits,
      flatDamage: 0,
      provenance: skillProv,
    });
  }

  // Inherent stat bonuses ("分支强化：属性加成") across the skill tabs.
  const inherent = [...strip(skillsComp.content).matchAll(/(暴击|攻击|生命|防御)提升([\d.]+)%/g)];
  for (const g of inherent) {
    const stat = { 暴击: 'critRate', 攻击: 'atkPct', 生命: 'hpPct', 防御: 'defPct' }[g[1]];
    passives.push({ stat, value: Number(g[2]) / 100, label: `固有强化：${g[1]}` });
  }

  // Chain: model damage / multiplier / stat / def-ignore grants; defer the rest.
  const chain = [];
  const chainRows = chainComp
    ? rowsOf(chainComp.content).filter((r) => r.length >= 2 && r[0] && r[1] && r[0] !== '名称' && r[1] !== '效果')
    : [];
  chainRows.forEach((cells, i) => {
    const index = i + 1;
    if (index > 6) return;
    let text = cells[1];
    const DMG_KIND = { 共鸣解放: '共鸣解放伤害', 共鸣技能: '共鸣技能伤害', 变奏技能: '变奏技能伤害', 延奏技能: '延奏技能伤害', 重击: '重击伤害', 普攻: '普攻伤害' };
    text = text.replace(/(共鸣解放|共鸣技能|变奏技能|延奏技能|重击|普攻)[^，,。]*[，,]?造成的伤害提升/g, (m, k) => `${DMG_KIND[k]}提升`);
    const effects = [];
    const mvChanges = [];
    // multiplier grants target the named skill
    for (const m of [...text.matchAll(/([\u4e00-\u9fa5A-Za-z·]+)倍率提升([\d.]+)%/g)]) {
      const move = m[1].replace(/^(共鸣解放|共鸣技能|变奏技能|延奏技能|共鸣回路|重击|普攻)/, '').replace(/伤害$/, '');
      const target = skillNames[move];
      if (target) mvChanges.push({ skillId: target, kind: 'multiplicative', value: Number(m[2]) / 100 });
      else deferred.push({ character: name, chain: index, reason: `multiplier target unknown: ${move}` });
    }
    text = text.replace(/([\u4e00-\u9fa5A-Za-z·]+)倍率提升([\d.]+)%/g, '');
    // def ignore applies to the named skills
    const defM = /忽视目标([\d.]+)%防御/.exec(text);
    if (defM) {
      const named = Object.keys(skillNames).filter((n) => text.includes(n));
      effects.push({
        id: `${id}.chain${index}.def`,
        label: `共鸣链 ${index}：忽视防御 +${defM[1]}%`,
        target: 'enemy.def.ignore',
        op: 'add',
        value: Number(defM[1]) / 100,
        appliesTo: named.length ? { any: named.map((n) => `skill:${skillNames[n]}`) } : 'always',
        provenance: prov(entryId, LOCATOR, `按表内文字建模：${cells[1]}`),
      });
      text = text.replace(/忽视目标([\d.]+)%防御/g, '');
    }
    text = text
      .replace(/造成的伤害提升/g, '全属性伤害提升')
      .replace(/([，,。])伤害提升/g, '$1全属性伤害提升');
    clausesOf(text).forEach((clause, idx) => {
      const r = parseClause(`${id}.chain${index}`, `toggle.${id}.chain${index}`, `共鸣链 ${index}`, idx, clause, entryId, LOCATOR);
      for (const d of r.deferred) deferred.push({ character: name, chain: index, ...d });
      effects.push(...r.mods);
    });
    chain.push({ index, effects, mvChanges, provenance: prov(entryId, LOCATOR, '只提取数值事实；机制说明为自撰短语') });
  });

  records.push({
    id,
    name,
    element,
    weaponType,
    baseStats,
    skills,
    chain,
    passives: passives.map((p, k) => ({
      id: `${id}.passive${k}`,
      label: `${p.label} +${(p.value * 100).toFixed(2)}%`,
      target: `stat.${p.stat}`,
      op: 'add',
      value: Number(p.value.toFixed(6)),
      appliesTo: 'always',
      provenance: prov(entryId, LOCATOR, '突破 / 固有强化数值取自 wiki 角色统计与技能介绍'),
    })),
    provenance: prov(entryId, LOCATOR, '只提取数值事实；wiki 角色统计公布 8 个突破点，其间等级由引擎线性插值估计'),
  });
}

mkdirSync(join(root, '.wiki-cache'), { recursive: true });
writeFileSync(join(root, '.wiki-cache', 'characters-deferred.json'), `${JSON.stringify(deferred, null, 2)}\n`);

let written = 0;
for (const rec of records) {
  const path = join(outDir, `${rec.id.replace('char.', '')}.json`);
  if (write) {
    writeFileSync(path, `${JSON.stringify(rec, null, 2)}\n`);
    written += 1;
  }
  console.log(`${rec.id}: breakpoints ${rec.baseStats.atk.points.length}, skills ${rec.skills.length}, chain ${rec.chain.length}, passives ${rec.passives.length}`);
}
console.log(`\n${records.length} characters, ${written} written, ${deferred.length} deferred`);
if (!write) console.log('dry run; pass --write to emit data files');