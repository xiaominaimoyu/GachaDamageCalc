import {
  characterRecordSchema,
  echoSetRecordSchema,
  manifestSchema,
  substatTableSchema,
  weaponRecordSchema,
} from '../../schema/validate';
import type { GameData } from '../../schema/types';
import type { z } from 'zod';

// Data files live in the data layer, one directory per game. They are bundled at build time.
const characterFiles = import.meta.glob('../../../data/wuwa/characters/*.json', { eager: true, import: 'default' });
const weaponFiles = import.meta.glob('../../../data/wuwa/weapons/*.json', { eager: true, import: 'default' });
const echoSetFiles = import.meta.glob('../../../data/wuwa/echo-sets/*.json', { eager: true, import: 'default' });
const manifestFiles = import.meta.glob('../../../data/wuwa/manifest.json', { eager: true, import: 'default' });
const substatFiles = import.meta.glob('../../../data/wuwa/substats.json', { eager: true, import: 'default' });

function parseAll<S extends z.ZodType<{ id: string }>>(
  files: Record<string, unknown>,
  schema: S,
): Record<string, z.infer<S>> {
  const out: Record<string, z.infer<S>> = {};
  for (const [path, raw] of Object.entries(files)) {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`invalid data file ${path}: ${parsed.error.issues[0]?.message ?? 'schema error'}`);
    }
    out[parsed.data.id] = parsed.data;
  }
  return out;
}

export async function loadWuwaData(): Promise<GameData> {
  const manifestRaw = Object.values(manifestFiles)[0];
  const manifest = manifestSchema.parse(manifestRaw);
  const substatsRaw = Object.values(substatFiles)[0];
  return {
    characters: parseAll(characterFiles, characterRecordSchema),
    weapons: parseAll(weaponFiles, weaponRecordSchema),
    echoSets: parseAll(echoSetFiles, echoSetRecordSchema),
    substats: substatsRaw === undefined ? undefined : substatTableSchema.parse(substatsRaw),
    manifest,
  };
}
