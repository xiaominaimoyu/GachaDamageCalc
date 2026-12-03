import {
  characterRecordSchema,
  echoSetRecordSchema,
  effectRecordSchema,
  manifestSchema,
  substatTableSchema,
  weaponRecordSchema,
} from '../../schema/validate';
import type { GameData } from '../../schema/types';
import type { z } from 'zod';

// Data files live in the data layer, one directory per game. Lazy glob keeps them
// in separate chunks loaded on demand, out of the initial application bundle.
const characterFiles = import.meta.glob('../../../data/wuwa/characters/*.json', { import: 'default' });
const weaponFiles = import.meta.glob('../../../data/wuwa/weapons/*.json', { import: 'default' });
const echoSetFiles = import.meta.glob('../../../data/wuwa/echo-sets/*.json', { import: 'default' });
const effectFiles = import.meta.glob('../../../data/wuwa/effects/*.json', { import: 'default' });
const manifestFiles = import.meta.glob('../../../data/wuwa/manifest.json', { import: 'default' });
const substatFiles = import.meta.glob('../../../data/wuwa/substats.json', { import: 'default' });

async function loadAll(glob: Record<string, () => Promise<unknown>>): Promise<Record<string, unknown>> {
  const entries = await Promise.all(Object.entries(glob).map(async ([path, load]) => [path, await load()] as const));
  return Object.fromEntries(entries);
}

function parseAll<S extends z.ZodType<{ id: string }>>(
  files: Record<string, unknown>,
  schema: S,
): Record<string, z.infer<S>> {
  const out: Record<string, z.infer<S>> = {};
  for (const [path, raw] of Object.entries(files)) {
    // Bundled data is zod-validated in CI (tests call loadData) and SHA-checked by
    // data:check; re-validating every file at runtime dominates first paint.
    if (import.meta.env.DEV) {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(`invalid data file ${path}: ${parsed.error.issues[0]?.message ?? 'schema error'}`);
      }
      out[parsed.data.id] = parsed.data;
    } else {
      const rec = raw as z.infer<S>;
      if (typeof rec?.id !== 'string') throw new Error(`invalid data file ${path}: missing id`);
      out[rec.id] = rec;
    }
  }
  return out;
}

export async function loadWuwaData(): Promise<GameData> {
  const [manifestRaw, substatsRaw, characters, weapons, echoSets, effectRaw] = await Promise.all([
    Object.values(manifestFiles)[0]!(),
    Object.values(substatFiles)[0]?.(),
    loadAll(characterFiles),
    loadAll(weaponFiles),
    loadAll(echoSetFiles),
    loadAll(effectFiles),
  ]);
  const manifest = manifestSchema.parse(manifestRaw);
  const effects = parseAll(effectRaw, effectRecordSchema);
  return {
    characters: parseAll(characters, characterRecordSchema),
    weapons: parseAll(weapons, weaponRecordSchema),
    echoSets: parseAll(echoSets, echoSetRecordSchema),
    substats: substatsRaw === undefined ? undefined : substatTableSchema.parse(substatsRaw),
    // Omit the key when empty so loaded GameData matches the previous shape.
    ...(Object.keys(effects).length > 0 ? { effects } : {}),
    manifest,
  };
}
