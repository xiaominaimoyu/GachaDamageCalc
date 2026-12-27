// Party build: character parameters, weapon, resonance chain and the echo build.
// All names and labels come from the data layer.

import { useState } from 'react';
import { getCatalogued } from '../catalog';
import type { GamePlugin } from '../engine';
import type { CalcInput, EchoInstance, GameData, PartyMember } from '../schema/types';
import { Field, Icon, Select, Slider } from './controls';
import { characterLevels, characterLevelHint, fmtInt, fmtPct, fmtStat, maxChain, refineRanks, setCounts, statUnit, substatRolls, weaponLevels, weaponLevelHint } from './lib';
import { UNPUBLISHED_ROW_NOTE, UNPUBLISHED_STATUS, UnpublishedBadge } from './unpublished';

const COSTS = [1, 3, 4] as const;

function levelOptions(levels: number[], current: number) {
  const all = levels.includes(current) ? levels : [...levels, current].sort((a, b) => a - b);
  return all.map((l) => ({ value: String(l), label: `${l} 级` }));
}

/** Substats with a published ladder pick from legal rolls; everything else is typed. */
function StatValueInput({
  data,
  kind,
  index,
  i,
  stat,
  value,
  onPatch,
}: {
  data: GameData;
  kind: 'mainStats' | 'subStats';
  index: number;
  i: number;
  stat: string;
  value: number;
  onPatch: (patch: { value: number }, tag: string) => void;
}) {
  const label = `${kind === 'mainStats' ? '主' : '副'}词条 ${i + 1} 数值`;
  const tag = `echo${index}.${kind}${i}.value`;
  const rolls = kind === 'subStats' ? substatRolls(data, stat) : [];

  if (rolls.length === 0) {
    return (
      <input
        className="input num"
        name={`echo-${index}-${kind}-${i}`}
        type="number"
        step="0.001"
        value={value}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onPatch({ value: n }, tag);
        }}
      />
    );
  }

  const flat = statUnit(data, stat) === 'flat';
  const fmt = (v: number) => (flat ? fmtInt(v) : fmtPct(v));
  const options = rolls.map((r) => ({ value: String(r.value), label: `${fmt(r.value)} · ${fmtPct(r.p, 2)}` }));
  if (!rolls.some((r) => r.value === value)) {
    options.unshift({ value: String(value), label: `${fmt(value)}（自定义）` });
  }
  return (
    <Select
      label={label}
      value={String(value)}
      options={options}
      onChange={(v) => onPatch({ value: Number(v) }, tag)}
    />
  );
}

function EchoEditor({
  data,
  plugin,
  echo,
  index,
  onChange,
  onRemove,
}: {
  data: GameData;
  plugin: GamePlugin;
  echo: EchoInstance;
  index: number;
  onChange: (next: EchoInstance, tag: string) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const cataloguedSets = Object.values(data.echoSets).map((s) => ({ value: s.id, label: s.name }));
  const setRecord = getCatalogued(data.echoSets, echo.setId);
  const sets = setRecord
    ? cataloguedSets
    : [{ value: '', label: '选择已入库套装' }, ...cataloguedSets];
  const stats = plugin.statOptions ?? [];

  const patchStat = (kind: 'mainStats' | 'subStats', i: number, patch: Partial<{ stat: string; value: number }>, tag: string) => {
    const list = echo[kind].map((s, j) => {
      if (j !== i) return s;
      const next = { ...s, ...patch };
      // Switching type must not leave a roll that the new type cannot produce.
      if (patch.stat !== undefined && kind === 'subStats') {
        const rolls = substatRolls(data, next.stat);
        if (rolls.length > 0 && !rolls.some((r) => r.value === next.value)) next.value = rolls[0]!.value;
      }
      return next;
    });
    onChange({ ...echo, [kind]: list }, tag);
  };

  return (
    <li className="echo-item">
      <div className="echo-row" data-slot={index % 8}>
        <button
          type="button"
          className="echo-toggle"
          aria-expanded={open}
          aria-label={`编辑声骸 ${echo.echoName}`}
          onClick={() => setOpen(!open)}
        >
          <Icon name="chevron" className={open ? 'echo-chevron echo-chevron-open' : 'echo-chevron'} />
        </button>
        <span className="echo-name">{echo.echoName}</span>
        <span className="echo-cost num">C{echo.cost}</span>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`移除声骸 ${echo.echoName}`} onClick={onRemove}>
          <Icon name="trash" />
        </button>
      </div>
      {open && (
        <div className="echo-editor">
          <div className="grid-2">
            <Field label="所属套装">
              <Select
                label={`声骸 ${index + 1} 所属套装`}
                value={setRecord ? echo.setId : ''}
                options={sets}
                onChange={(v) => {
                  if (v === '') return;
                  onChange({ ...echo, setId: v }, `echo${index}.set`);
                }}
              />
            </Field>
            <Field label="COST">
              <Select
                label={`声骸 ${index + 1} COST`}
                value={String(echo.cost)}
                options={COSTS.map((c) => ({ value: String(c), label: `COST ${c}` }))}
                onChange={(v) => onChange({ ...echo, cost: Number(v) as 1 | 3 | 4 }, `echo${index}.cost`)}
              />
            </Field>
          </div>
          <Field label="声骸名称">
            <input
              className="input"
              name={`echo-${index}-name`}
              value={echo.echoName}
              maxLength={200}
              aria-label={`声骸 ${index + 1} 名称`}
              onChange={(e) => onChange({ ...echo, echoName: e.target.value }, `echo${index}.name`)}
            />
          </Field>
          {(['mainStats', 'subStats'] as const).map((kind) => (
            <div className="echo-stats" key={kind}>
              <span className="eyebrow">{kind === 'mainStats' ? '主词条' : '副词条'}</span>
              {echo[kind].map((s, i) => (
                <div className="echo-stat" key={`${kind}-${i}`}>
                  <Select
                    label={`${kind === 'mainStats' ? '主' : '副'}词条 ${i + 1} 类型`}
                    value={s.stat}
                    options={stats.some((o) => o.value === s.stat) ? stats : [{ value: s.stat, label: s.stat }, ...stats]}
                    onChange={(v) => patchStat(kind, i, { stat: v }, `echo${index}.${kind}${i}.stat`)}
                  />
                  <StatValueInput
                    data={data}
                    kind={kind}
                    index={index}
                    i={i}
                    stat={s.stat}
                    value={s.value}
                    onPatch={(patch, tag) => patchStat(kind, i, patch, tag)}
                  />
                  <span className="echo-stat-read num">{fmtStat(data, s.stat, s.value)}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={`删除${kind === 'mainStats' ? '主' : '副'}词条 ${i + 1}`}
                    onClick={() => onChange({ ...echo, [kind]: echo[kind].filter((_, j) => j !== i) }, `echo${index}.${kind}.del`)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const stat = stats[0]?.value ?? 'atkPct';
                  const rolls = kind === 'subStats' ? substatRolls(data, stat) : [];
                  onChange(
                    { ...echo, [kind]: [...echo[kind], { stat, value: rolls[0]?.value ?? 0 }] },
                    `echo${index}.${kind}.add`,
                  );
                }}
              >
                <Icon name="plus" /> 添加词条
              </button>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

function MemberCard({
  data,
  plugin,
  input,
  which,
  member,
  onMember,
  onPromote,
}: {
  data: GameData;
  plugin: GamePlugin;
  input: CalcInput;
  which: 'main' | number;
  member: PartyMember;
  onMember: (which: 'main' | number, patch: Partial<PartyMember>, tag: string) => void;
  onPromote?: () => void;
}) {
  const character = getCatalogued(data.characters, member.characterId);
  const weapon = getCatalogued(data.weapons, member.weaponId);
  const isMain = which === 'main';
  const chainMax = maxChain(data, member);
  const counts = setCounts(data, member);
  const label = (tag: string) => plugin.tagLabels[tag] ?? tag;
  const who = isMain ? 'main' : `mate${which}`;

  const cataloguedCharacters = Object.values(data.characters).map((c) => ({ value: c.id, label: c.name }));
  const characters = character
    ? cataloguedCharacters
    : [{ value: '', label: '选择已入库角色' }, ...cataloguedCharacters];
  const weapons = Object.values(data.weapons)
    .filter((w) => !character || w.type === character.weaponType)
    .map((w) => ({ value: w.id, label: w.name }));
  const weaponOptions = weapons.length > 0 ? weapons : Object.values(data.weapons).map((w) => ({ value: w.id, label: w.name }));

  const setEchoes = (echoes: EchoInstance[], tag: string) => onMember(which, { echoes }, `${who}.${tag}`);

  return (
    <article className="member" data-main={isMain}>
      <header className="member-head">
        <span className="member-name">
          {character ? character.name : <UnpublishedBadge />}
        </span>
        <span className="member-role">{isMain ? '主输出' : '队友'}</span>
        {onPromote && (
          <button type="button" className="btn btn-ghost btn-sm member-swap" onClick={onPromote}>
            <Icon name="up" /> 设为主输出
          </button>
        )}
      </header>

      <div className="hero-tags">
        {character && <span className="chip" data-tone="gold">{label(character.element)}</span>}
        {character && <span className="chip">{label(character.weaponType)}</span>}
        {weapon && <span className="chip" data-tone="violet">{weapon.name}</span>}
        {(!character || !weapon || member.echoes.some((e) => !getCatalogued(data.echoSets, e.setId))) && (
          <span className="chip" data-tone="cyan">{UNPUBLISHED_ROW_NOTE}</span>
        )}
      </div>

      {(plugin.inputs?.coverage?.(data).records ?? [])
        .filter((n) =>
          n.kind === 'character'
            ? character?.id === n.id
            : member.echoes.some((e) => e.setId === n.id),
        )
        .map((n) => (
          <p className="tiny muted coverage-note" key={n.kind + ':' + n.id}>
            {n.text}
          </p>
        ))}

      <div className="grid-2">
        <Field label="角色">
          <Select
            label={`${isMain ? '主输出' : '队友'} 角色`}
            value={character ? member.characterId : ''}
            options={characters}
            onChange={(v) => {
              if (v === '') return;
              onMember(which, { characterId: v }, `${who}.character`);
            }}
          />
        </Field>
        <Field label="武器">
          <Select
            label={`${isMain ? '主输出' : '队友'} 武器`}
            value={weapon ? member.weaponId : ''}
            options={weapon
              ? weaponOptions
              : [{ value: '', label: '选择已入库武器' }, ...weaponOptions]}
            onChange={(v) => {
              if (v === '') return;
              onMember(which, { weaponId: v }, `${who}.weapon`);
            }}
          />
        </Field>
        <Field label="角色等级" hint={characterLevelHint(data, member)}>
          <Select
            label="角色等级"
            value={String(member.level)}
            options={levelOptions(characterLevels(data, member), member.level)}
            onChange={(v) => onMember(which, { level: Number(v) }, `${who}.level`)}
          />
        </Field>
        <Field label="武器等级" hint={weaponLevelHint(data, member)}>
          <Select
            label="武器等级"
            value={String(member.weaponLevel)}
            options={levelOptions(weaponLevels(data, member), member.weaponLevel)}
            onChange={(v) => onMember(which, { weaponLevel: Number(v) }, `${who}.weaponLevel`)}
          />
        </Field>
      </div>

      <Field label="共鸣链" value={`${member.chain} / ${chainMax}`} hint={chainMax === 0 ? '该角色未录入共鸣链' : undefined}>
        <Slider
          label="共鸣链"
          min={0}
          max={Math.max(chainMax, 0)}
          step={1}
          value={member.chain}
          disabled={chainMax === 0}
          accentSlot={1}
          onChange={(v) => onMember(which, { chain: v }, `${who}.chain`)}
        />
      </Field>

      <Field label="精炼" hint={refineRanks(data, member).length <= 1 ? '数据仅录入该精炼' : undefined}>
        <Select
          label="精炼"
          value={String(member.refine)}
          options={levelOptions(refineRanks(data, member), member.refine).map((o) => ({
            value: o.value,
            label: `${o.value} 精炼`,
          }))}
          onChange={(v) => onMember(which, { refine: Number(v) }, `${who}.refine`)}
        />
      </Field>

      <div className="deck-group">
        <span className="deck-group-title">
          <span className="deck-dot" /> 声骸 {member.echoes.length} / 5
        </span>
        <div className="stack">
          {counts.map((c) => (
            <div className="row" key={c.setId}>
              <span className="echo-set">{c.name || UNPUBLISHED_STATUS}</span>
              <span className="set-count" role="img" aria-label={`${c.name || UNPUBLISHED_STATUS} ${c.count} 件`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <span className="set-pip" key={n} data-on={n <= c.count} />
                ))}
              </span>
              <span className="num tiny muted">
                {c.thresholds.filter((t) => t <= c.count).join(' / ') || '未激活'}
              </span>
            </div>
          ))}
          <ul className="echo-list">
            {member.echoes.map((e, i) => (
              <EchoEditor
                key={`${e.echoName}-${i}`}
                data={data}
                plugin={plugin}
                echo={e}
                index={i}
                onChange={(next, tag) => setEchoes(member.echoes.map((x, j) => (j === i ? next : x)), tag)}
                onRemove={() => setEchoes(member.echoes.filter((_, j) => j !== i), `echo${i}.remove`)}
              />
            ))}
          </ul>
          {member.echoes.length < 5 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                setEchoes(
                  [
                    ...member.echoes,
                    {
                      setId: Object.keys(data.echoSets)[0] ?? '',
                      cost: 1,
                      echoName: `新声骸 ${member.echoes.length + 1}`,
                      mainStats: [{ stat: 'atkPct', value: 0.18 }],
                      subStats: [],
                    },
                  ],
                  'echo.add',
                )
              }
            >
              <Icon name="plus" /> 添加声骸
            </button>
          )}
        </div>
      </div>
      <span className="tiny muted">
        当前构筑共 {input.teammates.length + 1} 人 · 声骸总 COST{' '}
        <span className="num">{member.echoes.reduce((a, e) => a + e.cost, 0)}</span>
      </span>
    </article>
  );
}

export function BuildPanel({
  data,
  plugin,
  input,
  onMember,
  onPromote,
}: {
  data: GameData;
  plugin: GamePlugin;
  input: CalcInput;
  onMember: (which: 'main' | number, patch: Partial<PartyMember>, tag: string) => void;
  onPromote: (index: number) => void;
}) {
  return (
    <section className="panel reveal reveal-2" id="build" aria-labelledby="build-title">
      <header className="panel-head">
        <span className="panel-index">01</span>
        <h2 className="panel-title" id="build-title">构筑</h2>
        <span className="spacer" />
        <span className="eyebrow">BUILD</span>
      </header>
      <div className="stack">
        <MemberCard data={data} plugin={plugin} input={input} which="main" member={input.main} onMember={onMember} />
        {input.teammates.map((t, i) => (
          <MemberCard
            key={`${t.characterId}-${i}`}
            data={data}
            plugin={plugin}
            input={input}
            which={i}
            member={t}
            onMember={onMember}
            onPromote={() => onPromote(i)}
          />
        ))}
      </div>
    </section>
  );
}