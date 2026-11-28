import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Under a strict CSP (no unsafe-eval) zod's `new Function` probe is reported as a violation.
// zod probes when a schema is constructed, so each case imports a fresh copy of the modules
// after a counting wrapper around Function has been installed.
const RealFunction = globalThis.Function;
let constructed = 0;

beforeEach(() => {
  vi.resetModules();
  constructed = 0;
  globalThis.Function = new Proxy(RealFunction, {
    construct(target, args, newTarget) {
      constructed += 1;
      return Reflect.construct(target, args, newTarget);
    },
  }) as FunctionConstructor;
});

afterEach(() => {
  globalThis.Function = RealFunction;
});

describe('zod runs without code generation', () => {
  it('control: plain zod constructs a Function when a schema is built (what a strict CSP reports)', async () => {
    const { z } = await import('zod');
    z.strictObject({ a: z.number() }).parse({ a: 1 });
    expect(constructed).toBeGreaterThan(0);
  });

  it('importing the schema layer never constructs a Function, and imports still validate', async () => {
    const { exportBuild, importBuild } = await import('../../src/schema/safeImport');
    const { input } = await import('../helpers/builders');
    const result = importBuild(exportBuild(input()));
    expect(result.ok).toBe(true);
    expect(constructed).toBe(0);
  });

  it('data loading of the game plugin does not construct a Function either', async () => {
    const { wuwaPlugin } = await import('../../src/games/wuwa/plugin');
    await wuwaPlugin.loadData();
    expect(constructed).toBe(0);
  });

  it('the application entry point imports ./schema/jitless before anything else', () => {
    const main = readFileSync(join(__dirname, '..', '..', 'src', 'main.tsx'), 'utf8');
    const firstImport = main.split('\n').find((l) => l.startsWith('import '));
    expect(firstImport).toContain("import './schema/jitless'");
  });

  it('validate.ts imports ./jitless before zod', () => {
    const text = readFileSync(join(__dirname, '..', '..', 'src', 'schema', 'validate.ts'), 'utf8');
    expect(text.indexOf("import './jitless'")).toBeGreaterThan(-1);
    expect(text.indexOf("import './jitless'")).toBeLessThan(text.indexOf("from 'zod'"));
  });
});
