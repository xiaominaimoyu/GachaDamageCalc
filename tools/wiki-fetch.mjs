// Fetch public wiki catalogue entries into .wiki-cache/ (gitignored).
// Raw responses carry UGC text and must never be committed; tools/wiki-import.mjs
// extracts only numeric facts from them.
// Usage: node tools/wiki-fetch.mjs --catalogue 1219 [--force] [--limit N]
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, '.wiki-cache');
const API = 'https://api.kurobbs.com';
const CATALOGUES = { characters: 1105, weapons: 1106, sets: 1219 };

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};

const devcode = randomUUID().replace(/-/g, '');

async function post(path, params) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      source: 'h5',
      wiki_type: '9',
      devcode,
      Referer: 'https://wiki.kurobbs.com/',
      Origin: 'https://wiki.kurobbs.com',
    },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  // entryId exceeds float64 precision; keep it as a string before parsing.
  return JSON.parse(text.replace(/"entryId":(\d{15,})/g, '"entryId":"$1"'));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function fetchCatalogue(key, id) {
  const dir = join(cacheDir, key);
  const listPath = join(dir, 'list.json');
  let list;
  if (!flag('--force') && existsSync(listPath)) {
    list = JSON.parse(readFileSync(listPath, 'utf8'));
  } else {
    const j = await post('/wiki/core/catalogue/item/getPage', { catalogueId: id, pageNum: 1, pageSize: 500 });
    if (j.code !== 200) throw new Error(`list ${key}: code ${j.code} ${j.msg}`);
    list = j.data.results.records.map((r) => {
      // content.linkUrl is the canonical page link; entryId can be stale or null.
      const linked = /\/mc\/item\/(\d+)/.exec(r.content?.linkUrl ?? '');
      const entryId = linked ? linked[1] : r.entryId;
      return { id: r.id, entryId: entryId === null || entryId === undefined ? null : String(entryId), name: r.name };
    });
    writeJson(listPath, list);
  }
  const limit = Number(opt('--limit', String(list.length)));
  let done = 0;
  for (const rec of list.slice(0, limit)) {
    if (rec.entryId === null) {
      console.error(`skip ${rec.name}: no entry id in list or linkUrl`);
      continue;
    }
    const path = join(dir, `${rec.entryId}.json`);
    if (!flag('--force') && existsSync(path)) continue;
    const j = await post('/wiki/core/catalogue/item/getEntryDetail', { id: rec.entryId });
    if (j.code !== 200) {
      console.error(`skip ${rec.name} (${rec.entryId}): code ${j.code} ${j.msg}`);
      continue;
    }
    writeJson(path, { name: rec.name, entryId: rec.entryId, detail: j.data });
    done += 1;
    await sleep(150);
  }
  console.log(`${key}: ${list.length} entries, fetched ${done} new`);
}

const wanted = opt('--catalogue', null);
const keys = wanted
  ? [Object.keys(CATALOGUES).find((k) => String(CATALOGUES[k]) === String(wanted)) ?? wanted]
  : Object.keys(CATALOGUES);
for (const key of keys) {
  const id = CATALOGUES[key];
  if (id === undefined) {
    console.error(`unknown catalogue ${key}; known: ${Object.entries(CATALOGUES).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    process.exit(1);
  }
  await fetchCatalogue(key, id);
}