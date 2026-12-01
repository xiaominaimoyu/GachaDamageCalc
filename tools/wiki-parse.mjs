// Shared numeric-fact parser for wiki effect tables (echo sets and weapon passives).
// Only numbers and unambiguous conditions are modelled; anything else is deferred.

// Longest / most specific phrases first so 暴击伤害 wins over 暴击.
export const PHRASES = [
  ['共鸣解放伤害', 'bonus:liberation'],
  ['共鸣技能伤害', 'bonus:skill'],
  ['延奏技能伤害', 'bonus:outro'],
  ['变奏技能伤害', 'bonus:intro'],
  ['声骸技能伤害', 'bonus:echo'],
  ['普攻伤害', 'bonus:basic'],
  ['重击伤害', 'bonus:heavy'],
  ['全属性伤害', 'bonus:all'],
  ['冷凝伤害', 'bonus:element:glacio'],
  ['衍射伤害', 'bonus:element:spectro'],
  ['气动伤害', 'bonus:element:aero'],
  ['湮灭伤害', 'bonus:element:havoc'],
  ['导电伤害', 'bonus:element:electro'],
  ['热熔伤害', 'bonus:element:fusion'],
  ['暴击伤害', 'stat.critDmg'],
  ['暴击率', 'stat.critRate'],
  ['暴击', 'stat.critRate'],
  ['共鸣效率', 'stat.energyRegen'],
  ['治疗效果', 'stat.healingBonus'],
  ['攻击力', 'stat.atkPct'],
  ['攻击', 'stat.atkPct'],
  ['生命', 'stat.hpPct'],
  ['防御', 'stat.defPct'],
];

const CN_NUM = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

export const strip = (h) =>
  h
    .replace(/<[^>]+>/g, '')
    .replace(/&middot;/g, '·')
    .replace(/&nbsp;/g, ' ')
    .replace(/&iacute;/g, 'í')
    .replace(/&agrave;/g, 'à')
    .replace(/\s+/g, ' ')
    .trim();

export function prov(entryId, locator, note) {
  return {
    sources: [
      {
        kind: 'wiki-crosscheck',
        url: `https://wiki.kurobbs.com/mc/item/${entryId}`,
        accessedAt: '2026-12-01',
        locator,
        note,
      },
    ],
    gameVersion: 'wiki 未标注',
    schemaVersion: 1,
    enteredAt: '2026-12-01',
    status: 'draft',
    confidence: 'secondary',
  };
}

/** Reasons a clause cannot be modelled faithfully; any hit defers the whole clause. */
export function deferReason(clause) {
  if (/每\s*1\s*%|每点|上限/.test(clause)) return 'conversion ratio / cap';
  if (/下一个/.test(clause)) return 'buff to the next character, not the wearer';
  if (/造成\s*[\d.]+%\s*的/.test(clause)) return 'extra damage instance, not a modifier';
  if (/谐度破坏|协同攻击/.test(clause)) return 'stat or damage kind outside the model';
  if (/叠至|满层|拥有【|清除【|延长|刷新|同时拥有/.test(clause)) return 'state-machine / stack-threshold branch';
  return null;
}

function stacksOf(clause) {
  const m = /可叠加\s*(\d+|[一两二三四五六])\s*层|最多叠加\s*(\d+|[一两二三四五六])\s*层/.exec(clause);
  if (!m) return undefined;
  const raw = m[1] ?? m[2];
  const max = /^\d+$/.test(raw) ? Number(raw) : CN_NUM[raw];
  return max === undefined ? undefined : { max, default: 0 };
}

const PHRASE_ALT = PHRASES.map(([p]) => p).join('|');
const GRANT_RE = new RegExp(`(${PHRASE_ALT})(?:加成)?(?:额外)?提升\\s*([\\d.]+)\\s*%`, 'g');
const RESTRICTED_RE = /(普攻|重击|共鸣技能|共鸣解放|声骸技能|延奏技能)伤害的暴击提升\s*[\d.]+%/g;

/** "A加成和B加成提升X%" grants X to both; expand so neither is dropped. */
function expandCompound(text) {
  const re = new RegExp(`(${PHRASE_ALT})(?:加成)?和(${PHRASE_ALT})(?:加成)?提升\\s*([\\d.]+)\\s*%`, 'g');
  return text.replace(re, (_m, a, b, v) => `${a}提升${v}%，${b}提升${v}%`);
}

/**
 * Parse one effect clause into modifiers. `idBase` / `toggleBase` prefix the generated
 * ids; `slot` distinguishes piece counts or refine ranks in labels.
 */
export function parseClause(idBase, toggleBase, slot, idx, clause, entryId, locator) {
  const reason = deferReason(clause);
  if (reason) return { mods: [], deferred: [{ clause, reason }] };
  const restricted = [...clause.matchAll(RESTRICTED_RE)];
  const cleaned = expandCompound(clause.replace(RESTRICTED_RE, ''));
  const mods = [];
  let condition = null;
  let lastMods = [];
  let n = 0;
  for (const frag of cleaned.split(/[，,]/).map((s) => s.trim()).filter(Boolean)) {
    const stacks = stacksOf(frag);
    if (stacks) {
      for (const m of lastMods) {
        m.stacks = stacks;
        m.label += `，${stacks.max} 层`;
      }
      continue;
    }
    const grants = [...frag.matchAll(GRANT_RE)];
    if (grants.length === 0) {
      if (/(时|后)$/.test(frag)) condition = frag;
      continue;
    }
    lastMods = [];
    grants.forEach((g) => {
      const phrase = g[1];
      const mapped = PHRASES.find(([p]) => p === phrase)?.[1];
      const isBonus = mapped.startsWith('bonus:');
      const target = isBonus ? 'zone.bonus' : mapped;
      const value = Number(g[2]) / 100;
      const scope = /全队|队伍中/.test(frag) ? '全队' : '自身';
      const suffix = `${idx}-${n++}`;
      const mod = {
        id: `${idBase}.${suffix}`,
        label: `${slot}：${scope}${phrase} +${g[2]}%${condition ? `（${condition}）` : ''}`,
        target,
        op: 'add',
        value,
        appliesTo: isBonus && mapped !== 'bonus:all' ? { any: [mapped.slice('bonus:'.length)] } : 'always',
        provenance: prov(entryId, locator, `数值取自 wiki 效果表；条件与层数按表内文字建模：${clause}`),
      };
      if (condition) mod.toggle = `${toggleBase}.${suffix}`;
      mods.push(mod);
      lastMods.push(mod);
    });
  }
  if (mods.length === 0) {
    return { mods: [], deferred: [{ clause, reason: restricted.length ? 'crit restricted to one damage type' : 'no recognised stat grant' }] };
  }
  return {
    mods,
    deferred: restricted.map((r) => ({ clause: r[0], reason: 'crit restricted to one damage type' })),
  };
}

/** Split an effect cell into clauses on sentence / semicolon boundaries. */
export const clausesOf = (text) => text.split(/[；;。]/).map((s) => s.trim()).filter(Boolean);