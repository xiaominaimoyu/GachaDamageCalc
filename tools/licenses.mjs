// Collect the licence texts of the runtime dependencies into a file served with the
// site (plan R-4: MIT requires the copyright notice to travel with every copy).
// Only permissive licences are allowed here; a copyleft runtime dep fails the build.
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const RUNTIME = ['react', 'react-dom', 'scheduler', 'zod'];
const PERMISSIVE = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|Unlicense|CC0-1\.0)$/i;
const OUT = join(root, 'public', 'third-party-notices.txt');

const chunks = [
  'GachaDamageCalc — third-party notices',
  'The bundled application includes the following runtime dependencies.',
  'Their licence texts are reproduced verbatim below.',
  '',
];

for (const name of RUNTIME) {
  const pkgPath = require.resolve(`${name}/package.json`);
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const licence = String(pkg.license ?? 'UNKNOWN');
  if (!PERMISSIVE.test(licence)) {
    console.error(`non-permissive runtime licence: ${name} ${licence}`);
    process.exit(1);
  }
  const dir = dirname(pkgPath);
  const candidate = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md']
    .map((f) => join(dir, f))
    .find((f) => existsSync(f));
  const text = candidate ? readFileSync(candidate, 'utf8') : `(${licence} licence; no LICENCE file shipped by the package)`;
  chunks.push('='.repeat(72), `${name}@${pkg.version} — ${licence}`, '='.repeat(72), text.trim(), '');
}

writeFileSync(OUT, chunks.join('\n'));
console.log(`wrote public/third-party-notices.txt (${RUNTIME.length} runtime dependencies)`);