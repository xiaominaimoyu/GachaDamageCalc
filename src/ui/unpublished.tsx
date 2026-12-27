// Unpublished-status copy and controls.
// Default policy: entries without official values are absent from the ledger
// and from selectors, and the UI never invents numbers for them. The only
// public status word is「未公布」. Do not reuse PLACEHOLDER_NOTICE
// (「示例数据，非游戏数值」), which means invented example values.

import { getCatalogued } from '../catalog';
import type { CoverageNote, GamePlugin } from '../engine';
import type { CalcInput, GameData } from '../schema/types';

export const UNPUBLISHED_STATUS = '未公布';
export const UNPUBLISHED_ROW_NOTE = '官方数值尚未公布';
export const UNPUBLISHED_TOAST = '官方数值尚未公布，无法加入计算。';
export const UNPUBLISHED_EMPTY = '官方数值尚未公布，这里没有可展示的数字。';
/** Reserved for a later policy change; the current ledger does not show this. */
export const UNPUBLISHED_LEDGER_NOTE = '官方数值尚未公布的条目不参与计算，也不展示任何估计数字。';
/** Shown when calculation throws on a catalogued party. Not for missing catalog entries. */
export const CALC_ERROR_NOTICE = '计算失败，没有可展示的结果。请查看控制台日志。';

export function isCatalogued(table: Record<string, unknown> | undefined, id: string): boolean {
  return getCatalogued(table, id) !== undefined;
}

export function isCataloguedCharacter(data: GameData, id: string): boolean {
  return isCatalogued(data.characters, id);
}

export function partyHasUnpublished(data: GameData, ids: string[]): boolean {
  return ids.some((id) => !isCataloguedCharacter(data, id));
}

/** True when any referenced character, weapon, echo set, skill, or effect is absent from the loaded catalog. */
export function inputHasUnpublished(data: GameData, input: CalcInput): boolean {
  const members = [input.main, ...input.teammates];
  for (const m of members) {
    if (!isCatalogued(data.characters, m.characterId)) return true;
    if (!isCatalogued(data.weapons, m.weaponId)) return true;
    for (const echo of m.echoes) {
      if (!isCatalogued(data.echoSets, echo.setId)) return true;
    }
  }
  const main = getCatalogued(data.characters, input.main.characterId);
  if (main) {
    for (const step of input.rotation.steps) {
      const effectId = step.action.effectId;
      if (effectId !== undefined) {
        if (getCatalogued(data.effects, effectId)?.mechanism !== 'effect') return true;
        continue;
      }
      if (step.action.skillId !== '' && !main.skills.some((s) => s.id === step.action.skillId)) return true;
    }
  }
  return false;
}

/** Narrow the notice to missing skills only when every other referenced record is catalogued. */
export function pendingSkillNote(data: GameData, input: CalcInput, plugin: GamePlugin): CoverageNote | undefined {
  if (!inputHasUnpublished(data, input)) return undefined;
  const note = plugin.inputs?.coverage?.(data).records.find(
    (n) => n.kind === 'character' && n.id === input.main.characterId && n.skillEmpty !== undefined,
  );
  if (!note) return undefined;
  const main = getCatalogued(data.characters, input.main.characterId);
  if (!main) return undefined;
  const withoutMissingSkills: CalcInput = {
    ...input,
    rotation: {
      ...input.rotation,
      steps: input.rotation.steps.filter(
        (s) => s.action.effectId !== undefined || s.action.skillId === '' || main.skills.some((k) => k.id === s.action.skillId),
      ),
    },
  };
  return inputHasUnpublished(data, withoutMissingSkills) ? undefined : note;
}

export function UnpublishedBadge({ name }: { name?: string }) {
  const label = name ? `${name}，${UNPUBLISHED_STATUS}，不参与计算` : `${UNPUBLISHED_STATUS}，不参与计算`;
  return (
    <span className="badge badge-info" data-tone="info" aria-label={label}>
      {UNPUBLISHED_STATUS}
    </span>
  );
}

export function UnpublishedEmpty({ message }: { message?: string }) {
  return (
    <div className="unpublished-empty" role="status">
      <UnpublishedBadge />
      <p>{message ?? UNPUBLISHED_EMPTY}</p>
    </div>
  );
}
