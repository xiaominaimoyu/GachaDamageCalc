// Convert cached wiki echo-set tables into EchoSetRecord JSON (numeric facts only).
// Conservative by design: a clause is modelled only when its stat, value and condition
// are unambiguous; everything else goes to .wiki-cache/sets-deferred.json for hand review.
// Usage: node tools/wiki-import-sets.mjs [--write]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clausesOf, parseClause, prov, strip } from './wiki-parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, '.wiki-cache', 'sets');
const outDir = join(root, 'data', 'wuwa', 'echo-sets');
const write = process.argv.includes('--write');
const LOCATOR = '库街区 WIKI 合鸣效果表';

const SLUGS = {
  凝夜白霜: 'ning-ye-bai-shuang',
  熔山裂谷: 'rong-shan-lie-gu',
  浮星祛暗: 'fuxing-qu-an',
  沉日劫明: 'chen-ri-jie-ming',
  啸谷长风: 'xiao-gu-chang-feng',
  彻空冥雷: 'che-kong-ming-lei',
  不绝余音: 'bu-jue-yu-yin',
  轻云出月: 'qing-yun-chu-yue',
  凌冽决断之心: 'ling-lie-jue-duan-zhi-xin',
  此间永驻之光: 'ci-jian-yong-zhu-zhi-guang',
  幽夜隐匿之帷: 'you-ye-yin-ni-zhi-wei',
  高天共奏之曲: 'gao-tian-gong-zou-zhi-qu',
  无惧浪涛之勇: 'wu-ju-lang-tao-zhi-yong',
  流云逝尽之空: 'liu-yun-shi-jin-zhi-kong',
  愿戴荣光之旅: 'yuan-dai-rong-guang-zhi-lv',
  奔狼燎原之焰: 'ben-lang-liao-yuan-zhi-yan',
  失序彼岸之梦: 'shi-xu-bi-an-zhi-meng',
  荣斗铸锋之冠: 'rong-dou-zhu-feng-zhi-guan',
  息界同调之律: 'xi-jie-tong-diao-zhi-lv',
  焚羽猎魔之影: 'fen-yu-lie-mo-zhi-ying',
  星构寻辉之环: 'xing-gou-xun-hui-zhi-huan',
  逆光跃彩之约: 'ni-guang-yue-cai-zhi-yue',
  流金溯真之式: 'liu-jin-su-zhen-zhi-shi',
  长路启航之星: 'chang-lu-qi-hang-zhi-xing',
  斑驳粉饰之沫: 'ban-bo-fen-shi-zhi-mo',
  听唤语义之愿: 'ting-huan-yu-yi-zhi-yuan',
  雪落无声之愿: 'xue-luo-wu-sheng-zhi-yuan',
  剪心辑梦之影: 'jian-xin-ji-meng-zhi-ying',
  碎梦亡鬼之魇: 'sui-meng-wang-gui-zhi-yan',
  羽落空尘之歌: 'yu-luo-kong-chen-zhi-ge',
  清邪荡煞之心: 'qing-xie-dang-sha-zhi-xin',
  冥途夜行之灯: 'ming-tu-ye-xing-zhi-deng',
  茜染怀想之花: 'qian-ran-huai-xiang-zhi-hua',
  镜影流电之瞬: 'jing-ying-liu-dian-zhi-shun',
  命理崩毁之弦: 'ming-li-beng-hui-zhi-xian',
  衔梦照世之心: 'xianmeng-zhaoshi',
  隐世回光: 'yinshi-huiguang',
};

const deferred = [];
const records = [];
for (const file of readdirSync(cacheDir).filter((f) => f !== 'list.json')) {
  const { name, entryId, detail } = JSON.parse(readFileSync(join(cacheDir, file), 'utf8'));
  const slug = SLUGS[name];
  if (!slug) {
    deferred.push({ set: name, reason: 'no slug mapping' });
    continue;
  }
  const comp = (detail.content.modules ?? []).flatMap((m) => m.components ?? []).find((c) => c.title === '合鸣效果');
  if (!comp) {
    deferred.push({ set: name, reason: 'no effect table' });
    continue;
  }
  const pieces = {};
  const rows = [...comp.content.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]);
  for (const row of rows) {
    const cells = [...row.matchAll(/<td[\s\S]*?<\/td>/g)].map((m) => strip(m[0]));
    if (cells.length < 2) continue;
    const pc = /(\d+)\s*件套/.exec(cells[0]);
    if (!pc) continue;
    const piece = Number(pc[1]);
    const mods = [];
    clausesOf(cells[1]).forEach((clause, idx) => {
      const r = parseClause(
        `echoset.${slug}.${piece}pc`,
        `toggle.set.${slug}.${piece}pc`,
        `${piece} 件`,
        idx,
        clause,
        entryId,
        LOCATOR,
      );
      for (const d of r.deferred) deferred.push({ set: name, piece, ...d });
      mods.push(...r.mods);
    });
    if (mods.length > 0) pieces[String(piece)] = [...(pieces[String(piece)] ?? []), ...mods];
  }
  records.push({
    id: `echoset.${slug}`,
    name,
    pieces,
    provenance: prov(entryId, LOCATOR, '只提取数值事实；效果说明为自撰短语，未复制 wiki 原文'),
  });
}

mkdirSync(join(root, '.wiki-cache'), { recursive: true });
writeFileSync(join(root, '.wiki-cache', 'sets-deferred.json'), `${JSON.stringify(deferred, null, 2)}\n`);

const EXISTING = new Set(['echoset.fuxing-qu-an', 'echoset.xianmeng-zhaoshi', 'echoset.yinshi-huiguang']);
let written = 0;
for (const rec of records) {
  if (EXISTING.has(rec.id)) {
    console.log(`keep existing ${rec.id} (primary in-game data)`);
    continue;
  }
  const path = join(outDir, `${rec.id.replace('echoset.', '')}.json`);
  if (write) {
    writeFileSync(path, `${JSON.stringify(rec, null, 2)}\n`);
    written += 1;
  }
  console.log(`${rec.id}: pieces ${Object.keys(rec.pieces).join(',')} mods ${Object.values(rec.pieces).flat().length}`);
}
console.log(`\n${records.length} sets, ${written} written, ${deferred.length} deferred clauses`);
if (!write) console.log('dry run; pass --write to emit data files');