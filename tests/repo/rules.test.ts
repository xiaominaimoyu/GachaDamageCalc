// Repository rules from plan v1.2: architecture (2.1), M1 clauses (4) and (5),
// import safety (2.6), deployment (3.2, Q3), licence (Q5), forbidden content (4.3).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const SKIP = new Set(['node_modules', 'dist', 'coverage', '.git', '.wrangler']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(root, p).split('\\').join('/');
const read = (p: string) => readFileSync(p, 'utf8');
const files = (sub: string) => walk(join(root, sub)).filter((f) => /\.(ts|tsx|css|json|mjs|jsonc)$/.test(f));
const lines = (text: string) => text.split('\n');

describe('architecture rules (plan 2.1)', () => {
  it('M1(4): no line under src/engine mentions "games/" or "data/"', () => {
    const hits: string[] = [];
    for (const f of walk(join(root, 'src', 'engine'))) {
      lines(read(f)).forEach((l, i) => {
        if (/games\//.test(l) || /data\//.test(l)) hits.push(`${rel(f)}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('the engine contains no concrete game or character names', () => {
    for (const f of walk(join(root, 'src', 'engine'))) {
      expect(read(f), rel(f)).not.toMatch(/鸣潮|wuwa|wuthering|今汐|jinhsi/i);
    }
  });

  it('the UI contains no game-specific strings and never injects HTML', () => {
    const allowedNote = '首发针对《鸣潮》。';
    for (const f of walk(join(root, 'src', 'ui'))) {
      let text = read(f);
      if (rel(f) === 'src/ui/App.tsx') {
        expect(text.split(allowedNote).length - 1).toBe(1);
        text = text.replace(allowedNote, '');
      }
      expect(text, rel(f)).not.toMatch(/鸣潮|wuwa|wuthering|今汐|守岸人|jinhsi/i);
    }
    for (const f of files('src')) expect(read(f), rel(f)).not.toMatch(/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/);
  });

  it('the UI source never reads plugin.displayName', () => {
    for (const f of walk(join(root, 'src', 'ui'))) {
      expect(read(f), rel(f)).not.toMatch(/displayName/);
    }
  });

  it('no deep-merge helper exists in the source', () => {
    for (const f of files('src')) expect(read(f), rel(f)).not.toMatch(/deepmerge|mergeDeep|deepMerge|lodash|\.merge\(/i);
  });
});

describe('M1(5): UNVERIFIED markers', () => {
  it('the set of "// UNVERIFIED:Fnn" comments is exactly F03, F04, F09, F11, F13, F16, F19, F26, F27, F28, F29, F30, F31–F56', () => {
    const found = new Set<string>();
    for (const f of files('src')) {
      for (const l of lines(read(f))) {
        const m = /\/\/\s*UNVERIFIED:(F\d\d)\b/.exec(l);
        if (m) found.add(m[1]!);
      }
    }
    expect([...found].sort()).toEqual(['F03', 'F04', 'F09', 'F11', 'F13', 'F16', 'F19', 'F26', 'F27', 'F28', 'F29', 'F30', 'F31', 'F32', 'F33', 'F34', 'F35', 'F36', 'F37', 'F38', 'F39', 'F40', 'F41', 'F42', 'F43', 'F44', 'F45', 'F46', 'F47', 'F48', 'F49', 'F50', 'F51', 'F52', 'F53', 'F54', 'F55', 'F56']);
  });

  it('no other UNVERIFIED spelling exists outside the fixed list', () => {
    for (const f of files('src')) {
      for (const m of read(f).matchAll(/UNVERIFIED:?\s*(F\d\d)/g)) {
        expect(['F03', 'F04', 'F09', 'F11', 'F13', 'F16', 'F19', 'F26', 'F27', 'F28', 'F29', 'F30', 'F31', 'F32', 'F33', 'F34', 'F35', 'F36', 'F37', 'F38', 'F39', 'F40', 'F41', 'F42', 'F43', 'F44', 'F45', 'F46', 'F47', 'F48', 'F49', 'F50', 'F51', 'F52', 'F53', 'F54', 'F55', 'F56']).toContain(m[1]);
      }
    }
  });
});

describe('M1(1): formula coverage and the F12 constant rule', () => {
  const testText = read(join(root, 'tests', 'wuwa', 'formulas.test.ts'));
  const ids = [
    ...['F01', 'F02', 'F03', 'F04', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11', 'F13', 'F14', 'F15', 'F16', 'F17'],
    'F05',
    'F12',
  ];
  it.each(ids)('%s has at least one test', (id) => {
    const re = new RegExp(`\\b(it|describe)\\(\\s*'${id}\\b`);
    expect(re.test(testText)).toBe(true);
  });

  it('F12: no 200% constant for the defence zone in the plugin source', () => {
    for (const f of files('src/games')) {
      expect(read(f), rel(f)).not.toMatch(/\b200\b|\b2\.0+\b|\b2e2\b|200\s*%/);
    }
  });
});

describe('forbidden content (plan 4.3)', () => {
  it('no images, audio or video files are tracked in the repository tree', () => {
    const bad = walk(root).filter((f) => /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|mp3|wav|ogg|flac|mp4|webm|woff2?|ttf|otf)$/i.test(f));
    expect(bad.map(rel)).toEqual([]);
  });

  it('source, data, tools and public contain no names of banned data sources', () => {
    const banned = /Dimbreath|Arikatsu|StarRailRes|TurnBasedGameData|datamine|unpack/i;
    for (const sub of ['src', 'data', 'tools', 'public']) {
      if (!existsSync(join(root, sub))) continue;
      for (const f of walk(join(root, sub))) expect(read(f), rel(f)).not.toMatch(banned);
    }
  });

  it('no secrets or tokens in tracked text files', () => {
    const pattern = /(CLOUDFLARE_API_TOKEN|api[_-]?token|secret[_-]?key|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20,})/i;
    for (const f of walk(root).filter((p) => !p.endsWith('package-lock.json') && /\.(ts|tsx|json|jsonc|md|mjs|js|html|css|toml)$|_headers$/.test(p))) {
      if (rel(f) === 'tests/repo/rules.test.ts') continue;
      expect(read(f), rel(f)).not.toMatch(pattern);
    }
    expect(existsSync(join(root, '.env'))).toBe(false);
  });
});

describe('deployment config (plan 3.2, Q3)', () => {
  const wrangler = JSON.parse(read(join(root, 'wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;

  it('static assets only: no Worker script, SPA fallback, dist directory', () => {
    expect(wrangler.main).toBeUndefined();
    expect(wrangler.assets).toEqual({ directory: './dist', not_found_handling: 'single-page-application' });
    expect(typeof wrangler.compatibility_date).toBe('string');
  });

  it('the site name is neutral: valid Worker name, no game name or trademark', () => {
    expect(wrangler.name).toMatch(/^[a-z0-9-]{1,63}$/);
    expect(String(wrangler.name)).not.toMatch(/wuwa|wuthering|waves/i);
    const raw = read(join(root, 'wrangler.jsonc'));
    expect(raw).not.toMatch(/鸣潮|wuthering/i);
    expect(raw).toMatch(/deployment project name|部署项目名/i);
    expect(wrangler.account_id).toBeUndefined();
  });

  it('page title and meta stay neutral and the page is not indexable', () => {
    const html = read(join(root, 'index.html'));
    expect(html).not.toMatch(/鸣潮|wuthering|wuwa/i);
    expect(html).toContain('<title>GachaDamageCalc</title>');
    expect(html).toMatch(/<meta\s+name="description"/);
    expect(html).toContain('<meta name="robots" content="noindex,nofollow" />');
    const gameName = /鸣潮|Wuthering\s+Waves|\bWuWa\b/;
    for (const attr of html.matchAll(/<(?:meta|title)\b[^>]*>[^<]*(?:<\/title>)?/gi)) {
      expect(attr[0], attr[0]).not.toMatch(gameName);
    }
    if (existsSync(join(root, 'public'))) {
      for (const f of walk(join(root, 'public'))) {
        if (f.endsWith('third-party-notices.txt')) continue;
        expect(read(f), rel(f)).not.toMatch(gameName);
      }
    }
  });

  it('README mentions the game once and includes an unofficial disclaimer', () => {
    const text = read(join(root, 'README.md'));
    const mentions = text.match(/鸣潮|Wuthering\s+Waves|\bWuWa\b/g) ?? [];
    expect(mentions).toEqual(['鸣潮']);
    expect(text).toMatch(/非官方粉丝工具/);
    expect(text).toMatch(/与游戏发行方无关/);
  });

  it('_headers sets a CSP without unsafe-inline/eval and without external origins', () => {
    const headers = read(join(root, 'public', '_headers'));
    expect(headers).toMatch(/Content-Security-Policy:/);
    expect(headers).not.toMatch(/unsafe-inline|unsafe-eval|https?:\/\//);
    expect(headers).toMatch(/default-src 'self'/);
  });
});

describe('neutral repository text', () => {
  // patterns are built from pieces so that this file does not match itself;
  // word boundaries keep ordinary words such as "forget" or "forgery" from matching
  const toolingNames = () =>
    new RegExp(
      '\\b(' +
        [
          'atl' + 'as',
          'for' + 'ge',
          'senti' + 'nel',
          'rad' + 'ar',
          'blue' + 'print',
          'met' + 'ric',
          'agemorph' + '3d',
          'mu' + 'se',
          'run' + 'ner',
          'gro' + 'k',
        ].join('|') +
        ')\\b',
      'i',
    );
  // Internal task/review ids (letter-pair prefix + optional separator + digits). Built from pieces.
  // Does not match formula codes like F30 or user decision labels like D6.
  const taskIds = () =>
    new RegExp(
      '\\b(?:' +
        ['F' + 'G', 'M' + 'S', 'S' + 'N', 'M' + 'T', 'R' + 'N', 'B' + 'P', 'R' + 'D'].join('|') +
        ')[-_]?\\d{1,2}[a-z]?\\b',
      'i',
    );

  it('no tracked text file names the development tooling, internal task ids, or a private email', () => {
    const names = toolingNames();
    const ids = taskIds();
    const privateMail = new RegExp(['qq' + '\\.com', '2441' + '377859'].join('|'), 'i');
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);
    expect(tracked.length).toBeGreaterThan(30);
    for (const f of tracked) {
      if (!/\.(ts|tsx|json|jsonc|md|mjs|js|html|css)$|_headers$|LICENSE$|\.gitignore$/.test(f)) continue;
      if (f === 'package-lock.json') continue;
      const text = read(join(root, f));
      expect(text, f).not.toMatch(names);
      expect(text, f).not.toMatch(ids);
      expect(text, f).not.toMatch(privateMail);
    }
  });
  it('the name pattern ignores ordinary words and still catches the names', () => {
    const names = toolingNames();
    expect('forget forged forgery').not.toMatch(names);
    expect('built by For' + 'ge.').toMatch(names);
    expect('At' + 'las said').toMatch(names);
    expect('copy by Mu' + 'se').toMatch(names);
    expect('Run' + 'ner records').toMatch(names);
    expect('Gro' + 'k Bot').toMatch(names);
  });
  it('the task-id pattern catches FG/MS/SN style codes and ignores formula or decision labels', () => {
    const ids = taskIds();
    expect('F' + 'G-01').toMatch(ids);
    expect('ms' + '-03').toMatch(ids);
    expect('alerts-f' + 'g01.md').toMatch(ids);
    expect('plan F' + 'G-08').toMatch(ids);
    expect('S' + 'N-04').toMatch(ids);
    expect('F30').not.toMatch(ids);
    expect('F31–F40').not.toMatch(ids);
    expect('D6').not.toMatch(ids);
    expect('D22').not.toMatch(ids);
  });
});

describe('licence (plan Q5)', () => {
  it('LICENSE is MIT with the copyright holder MingYao Song', () => {
    const text = read(join(root, 'LICENSE'));
    expect(text).toMatch(/^MIT License/);
    expect(text).toMatch(/Copyright \(c\) 2026 MingYao Song/);
    const pkg = JSON.parse(read(join(root, 'package.json'))) as { license: string; author: string };
    expect(pkg.license).toBe('MIT');
    expect(pkg.author).toBe('MingYao Song');
  });
});
