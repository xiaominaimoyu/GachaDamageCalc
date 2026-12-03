// Generate (--write) or verify data/<game>/manifest.json (plan 2.4: SHA-256 per data file).
// Usage: node tools/data-manifest.mjs [--write]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const write = process.argv.includes('--write');
const SUBDIRS = ['characters', 'weapons', 'echo-sets', 'effects'];

// A Windows checkout with core.autocrlf rewrites LF as CRLF. Digests and the manifest
// text are compared on LF-normalised content so the check is platform-independent.
const lf = (buf) => Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');

let failed = false;
for (const game of readdirSync(dataDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const gameDir = join(dataDir, game.name);
  const manifestPath = join(gameDir, 'manifest.json');
  const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const files = [];
  for (const name of readdirSync(gameDir).filter((n) => n.endsWith('.json') && n !== 'manifest.json').sort()) {
    const path = join(gameDir, name);
    const sha256 = createHash('sha256').update(lf(readFileSync(path))).digest('hex');
    files.push({ path: name, sha256 });
  }
  for (const sub of SUBDIRS) {
    const dir = join(gameDir, sub);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const path = join(dir, name);
      const sha256 = createHash('sha256').update(lf(readFileSync(path))).digest('hex');
      files.push({ path: relative(gameDir, path).split('\\').join('/'), sha256 });
    }
  }
  const manifest = {
    gameId: previous.gameId ?? game.name,
    dataVersion: previous.dataVersion ?? 'placeholder-0',
    schemaVersion: previous.schemaVersion ?? 1,
    files,
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  if (write) {
    writeFileSync(manifestPath, text);
    console.log(`wrote ${relative(root, manifestPath)} (${files.length} files)`);
  } else if (!existsSync(manifestPath) || lf(readFileSync(manifestPath)).toString('utf8') !== text) {
    console.error(`MISMATCH: ${relative(root, manifestPath)} is missing or out of date; run npm run data:manifest`);
    failed = true;
  } else {
    console.log(`ok ${relative(root, manifestPath)} (${files.length} files)`);
  }
}
process.exit(failed ? 1 : 0);
