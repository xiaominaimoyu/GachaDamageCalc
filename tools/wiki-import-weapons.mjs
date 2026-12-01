// Convert cached wiki weapon pages into WeaponRecord JSON (numeric facts only).
// The wiki publishes weapon base ATK / substat at level 90 only (no per-level table),
// so baseAtk and subStat carry a single level-90 point; refine ranks 1-5 come from the
// (1/2/3/4/5) value lists in the passive description.
// Usage: node tools/wiki-import-weapons.mjs [--write]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clausesOf, parseClause, PHRASES, prov, strip } from './wiki-parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, '.wiki-cache', 'weapons');
const outDir = join(root, 'data', 'wuwa', 'weapons');
const write = process.argv.includes('--write');
const LOCATOR = '库街区 WIKI 武器详细面板与谐振描述';

const TYPES = { 长刃: 'broadblade', 迅刀: 'swiftblade', 佩枪: 'pistols', 臂铠: 'gauntlets', 音感仪: 'rectifier' };
const EXISTING = new Set(['weapon.ages-of-harvest', 'weapon.blooming-jadehaven', 'weapon.stellar-symphony']);

const paragraphs = (html) =>
  html
    .replace(/<\/p>/g, '\n')
    .split('\n')
    .map((p) => strip(p))
    .filter(Boolean);

/** Replace each (a/b/c/d/e) or （a/b/c/d/e） value list with its rank-th entry. */
function atRank(text, rank) {
  return text.replace(/[（(]([\d.]+%?(?:\/[\d.]+%?){4})[）)]/g, (_m, list) => list.split('/')[rank - 1]);
}

const deferred = [];
const records = [];
for (const file of readdirSync(cacheDir).filter((f) => f !== 'list.json')) {
  const { name, entryId, detail } = JSON.parse(readFileSync(join(cacheDir, file), 'utf8'));
  const id = `weapon.w${entryId}`;
  const comps = (detail.content.modules ?? []).flatMap((m) => m.components ?? []);
  const panel = comps.find((c) => c.title === '详细面板');
  const info = comps.find((c) => c.title === '基础信息');
  const desc = comps.find((c) => c.title === '武器描述');
  if (!panel || !info || !desc) {
    deferred.push({ weapon: name, reason: 'missing panel / info / description' });
    continue;
  }

  const panelLines = paragraphs(panel.content).filter((l) => /[：:]/.test(l));
  const atkLine =
    panelLines.find((l) => /^攻击力（突破后）[：:]/.test(l)) ??
    panelLines.find((l) => /^攻击力[：:]\s*[\d.]+$/.test(l));
  const atk = atkLine ? /([\d.]+)$/.exec(atkLine) : null;
  const typeCell = /武器类型\s*([^\s|]+)/.exec(strip(info.content).replace(/\s+/g, ' '));
  const type = TYPES[typeCell?.[1]];
  if (!atk || !type) {
    deferred.push({ weapon: name, reason: 'no level-90 ATK or unknown weapon type' });
    continue;
  }

  // Substat: the panel line that is not the ATK line(s).
  const subLine = panelLines.find((l) => l !== atkLine && !/^攻击力（突破[前后]）[：:]/.test(l));
  const subMatch = subLine ? /^(.+?)[：:]\s*([\d.]+)\s*%?$/.exec(subLine) : null;
  const subPhrase = subMatch?.[1];
  const subMapped =
    subPhrase === '防御力' ? 'stat.defPct'
    : subPhrase === '生命值' ? 'stat.hpPct'
    : subPhrase ? PHRASES.find(([p]) => p === subPhrase)?.[1]
    : undefined;
  if (!subMatch || !subMapped || !subMapped.startsWith('stat.')) {
    deferred.push({ weapon: name, reason: `unrecognised substat line: ${subLine}` });
    continue;
  }
  const subStat = { stat: subMapped.slice('stat.'.length), value: { points: [{ level: 90, value: Number(subMatch[2]) / 100 }] } };

  // Passive: paragraphs after the 谐振(1/2/3/4/5)阶 line, up to the flavour text.
  const paras = paragraphs(desc.content);
  const start = paras.findIndex((p) => /1\/2\/3\/4\/5/.test(p));
  const effect = [];
  for (const p of paras.slice(start + 1)) {
    if (!/%|提升|伤害/.test(p)) break;
    effect.push(p);
  }
  if (start < 0) {
    deferred.push({ weapon: name, reason: 'no refine rank line' });
    continue;
  }
  if (effect.length === 0) {
    deferred.push({ weapon: name, reason: 'passive is non-damage (energy / healing); imported with empty effects' });
  }

  const passive = [];
  for (let rank = 1; rank <= 5; rank++) {
    const mods = [];
    clausesOf(atRank(effect.join('。'), rank)).forEach((clause, idx) => {
      const r = parseClause(`${id}.r${rank}`, `toggle.${id}.r${rank}`, `${rank} 精炼`, idx, clause, entryId, LOCATOR);
      for (const d of r.deferred) deferred.push({ weapon: name, rank, ...d });
      mods.push(...r.mods);
    });
    passive.push({ rank, effects: mods });
  }

  records.push({
    id,
    name,
    type,
    baseAtk: { points: [{ level: 90, value: Number(atk[1]) }] },
    subStat,
    passive,
    provenance: prov(entryId, LOCATOR, '只提取数值事实；wiki 武器面板仅公布 90 级，效果说明为自撰短语'),
  });
}

mkdirSync(join(root, '.wiki-cache'), { recursive: true });
writeFileSync(join(root, '.wiki-cache', 'weapons-deferred.json'), `${JSON.stringify(deferred, null, 2)}\n`);

let written = 0;
for (const rec of records) {
  if (EXISTING.has(rec.id)) continue;
  const path = join(outDir, `${rec.id.replace('weapon.', '')}.json`);
  if (write) {
    writeFileSync(path, `${JSON.stringify(rec, null, 2)}\n`);
    written += 1;
  }
}
console.log(`${records.length} weapons parsed, ${written} written, ${deferred.length} deferred clauses`);
const empty = records.filter((r) => r.passive.every((p) => p.effects.length === 0));
console.log('weapons with no modelled passive:', empty.map((r) => r.name).join(', ') || 'none');
if (!write) console.log('dry run; pass --write to emit data files');