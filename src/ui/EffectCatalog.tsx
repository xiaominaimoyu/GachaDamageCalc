// Effect catalog: unbound anomaly-effect base values, their recorded levels and
// stacks, data status and neutral source names. Links and raw notes are not shown.

import { useState } from 'react';
import type { GamePlugin } from '../engine';
import type { EffectRecord, GameData } from '../schema/types';
import { Icon, Notice, Select } from './controls';
import {
  EFFECT_STATUS_HELP,
  SOURCE_NOTES,
  effectList,
  gameVersionLabel,
  oneStackBase,
  rawNumber,
  recordedLevelsLabel,
  recordedStacksLabel,
  sourceDisplayName,
  stackNotes,
  statusBadge,
} from './effectCatalog';

export interface EffectCatalogActions {
  useForCurrent: (effectId: string) => void;
  addAsStep: (effectId: string) => void;
}

function Badge({ tone, children, title }: { tone?: 'warn' | 'info'; children: string; title?: string }) {
  return (
    <span className="badge" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

function EffectDetail({
  effect,
  plugin,
  actions,
  onClose,
}: {
  effect: EffectRecord;
  plugin: GamePlugin;
  actions: EffectCatalogActions;
  onClose: () => void;
}) {
  const label = (tag: string) => plugin.tagLabels[tag] ?? tag;
  const base = oneStackBase(effect);
  const points = [...effect.stackBase.points].sort((a, b) => a.stacks - b.stacks);
  const titleId = `effect-detail-${effect.id}`;
  return (
    <section className="effect-detail" aria-labelledby={titleId}>
      <header className="row row-wrap">
        <h3 id={titleId}>{effect.name} · 效应详情</h3>
        <Badge tone="warn" title={EFFECT_STATUS_HELP}>{statusBadge(effect)}</Badge>
        <Badge tone="info">{recordedLevelsLabel(effect).replace(/（Lv\d+）/, '')}</Badge>
        <Badge tone="info" title="只表示本站收录了哪些层数的数值，不代表游戏中的层数上限。">
          {recordedStacksLabel(effect)}
        </Badge>
      </header>

      <h4>基本信息</h4>
      <dl className="effect-dl">
        <dt>效应名称</dt><dd>{effect.name}</dd>
        <dt>属性</dt><dd>{label(effect.element)}</dd>
        <dt>结算类型</dt><dd>异常效应</dd>
      </dl>
      <details>
        <summary>数据记录</summary>
        <dl className="effect-dl">
          <dt>效应编号</dt><dd className="num">{effect.id}</dd>
        </dl>
      </details>

      <h4>基础值</h4>
      <dl className="effect-dl">
        <dt>已录等级</dt><dd>主力角色 {recordedLevelsLabel(effect).replace(/^仅收录 /, '')}</dd>
        <dt>90 级 1 层基础值（未核实）</dt><dd className="num">{base === undefined ? '—' : rawNumber(base)}</dd>
      </dl>

      <h4>90 级各层基础值（未核实）</h4>
      <div className="table-wrap">
        <table aria-label={`${effect.name} 90 级各层基础值`}>
          <thead>
            <tr><th className="num">层数</th><th className="num">基础值（减伤前）</th></tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.stacks}>
                <td className="num">{p.stacks}</td>
                <td className="num">{rawNumber(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tiny muted">以上为基础值，不是最终伤害。最终估算还会计入效应加深、防御、抗性和最终伤害等项目。</p>
      {stackNotes(effect).map((n) => (
        <p key={n} className="tiny">{n}</p>
      ))}
      {effect.id === 'effect.aero-erosion' && (
        <Notice tone="info">较高层数需要角色技能提高风蚀层数上限后才可能出现。请按实际情况选择层数。</Notice>
      )}

      <h4>数据状态</h4>
      <dl className="effect-dl">
        <dt>来源等级</dt><dd>{effect.provenance.confidence === 'secondary' ? '二手来源' : '一手来源'}</dd>
        <dt>记录状态</dt><dd>{effect.provenance.status === 'draft' ? '草稿' : effect.provenance.status === 'reviewed' ? '已核对' : '有争议'}</dd>
        <dt>核实情况</dt><dd>未核实</dd>
        <dt>适用版本</dt><dd>{gameVersionLabel(effect.provenance.gameVersion)}</dd>
        <dt>录入日期</dt><dd className="num">{effect.provenance.enteredAt}</dd>
      </dl>

      <h4>来源</h4>
      <ul className="effect-sources" aria-label={`${effect.name} 来源`}>
        {effect.provenance.sources.map((s, i) => (
          <li key={i}>
            <span>{sourceDisplayName(s)}</span>
            <span className="tiny muted"> · {s.kind === 'forum-crosscheck' ? '社区资料' : '公开资料'} · 访问于 {s.accessedAt}</span>
          </li>
        ))}
      </ul>
      {(SOURCE_NOTES[effect.id] ?? []).map((n) => (
        <p key={n} className="tiny">{n}</p>
      ))}

      <div className="row row-wrap">
        <button type="button" className="btn btn-sm" onClick={() => actions.useForCurrent(effect.id)}>
          用于当前步骤
        </button>
        <button type="button" className="btn btn-sm" onClick={() => actions.addAsStep(effect.id)}>
          新增为效应步骤
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          关闭详情
        </button>
      </div>
    </section>
  );
}

export function EffectCatalog({
  data,
  plugin,
  actions,
}: {
  data: GameData;
  plugin: GamePlugin;
  actions: EffectCatalogActions;
}) {
  const [query, setQuery] = useState('');
  const [element, setElement] = useState('all');
  const [detailId, setDetailId] = useState<string | null>(null);
  const label = (tag: string) => plugin.tagLabels[tag] ?? tag;
  const effects = effectList(data);
  const elements = [...new Set(effects.map((e) => e.element))];
  const q = query.trim().toLowerCase();
  const visible = effects.filter(
    (e) => (element === 'all' || e.element === element) && (q === '' || e.name.toLowerCase().includes(q)),
  );
  const detail = detailId === null ? undefined : effects.find((e) => e.id === detailId);
  const stacksSummary = effects.map((e) => `${e.name}${recordedStacksLabel(e)}`).join('，');

  return (
    <section className="panel reveal reveal-6" id="effect-catalog" aria-labelledby="effect-catalog-title">
      <header className="panel-head">
        <span className="panel-index">06</span>
        <h2 className="panel-title" id="effect-catalog-title">效应目录</h2>
        <span className="spacer" />
        <span className="eyebrow">已收录 {effects.length} 项效应</span>
      </header>
      <p className="tiny muted">这里列出不绑定角色的异常效应基础值。当前数值来自社区资料，尚未核实，仅供估算。</p>
      {effects.length > 0 && (
        <Notice tone="warn">当前仅收录主力角色 90 级（Lv90）的基础值。{stacksSummary}。</Notice>
      )}

      {effects.length === 0 ? (
        <p className="empty">暂未收录效应数据。</p>
      ) : (
        <>
          <div className="toolbar">
            <span className="search">
              <Icon name="search" className="search-icon" />
              <input
                className="input"
                type="search"
                name="effect-search"
                value={query}
                placeholder="搜索效应名称…"
                aria-label="搜索效应名称"
                onChange={(e) => setQuery(e.target.value)}
              />
            </span>
            <label className="row tiny">
              属性
              <Select
                label="按属性筛选效应"
                value={element}
                options={[{ value: 'all', label: '全部属性' }, ...elements.map((el) => ({ value: el, label: label(el) }))]}
                onChange={setElement}
              />
            </label>
          </div>

          {visible.length === 0 ? (
            <p className="empty">
              没有匹配的效应。换个关键词或清除筛选。{' '}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setQuery('');
                  setElement('all');
                }}
              >
                清除筛选
              </button>
            </p>
          ) : (
            <div className="table-wrap">
              <table aria-label="效应目录列表">
                <thead>
                  <tr>
                    <th>效应名称</th>
                    <th>属性</th>
                    <th>类型</th>
                    <th>已录等级</th>
                    <th>已录层数</th>
                    <th className="num">90 级 1 层基础值（未核实）</th>
                    <th>数据状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((e) => {
                    const base = oneStackBase(e);
                    return (
                      <tr key={e.id} data-effect={e.id}>
                        <td>{e.name}</td>
                        <td>{label(e.element)}</td>
                        <td>异常效应</td>
                        <td>{recordedLevelsLabel(e)}</td>
                        <td title="只表示本站收录了哪些层数的数值，不代表游戏中的层数上限。">{recordedStacksLabel(e)}</td>
                        <td className="num">{base === undefined ? '—' : rawNumber(base)}</td>
                        <td>
                          <Badge tone="warn" title={EFFECT_STATUS_HELP}>{statusBadge(e)}</Badge>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-expanded={detailId === e.id}
                            aria-label={`查看详情：${e.name}`}
                            onClick={() => setDetailId(detailId === e.id ? null : e.id)}
                          >
                            查看详情
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`用于当前步骤：${e.name}`}
                            onClick={() => actions.useForCurrent(e.id)}
                          >
                            用于当前步骤
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="tiny muted">「已录层数」只表示本站收录了哪些层数的数值，不代表游戏中的层数上限。</p>
        </>
      )}

      {detail && (
        <EffectDetail effect={detail} plugin={plugin} actions={actions} onClose={() => setDetailId(null)} />
      )}
    </section>
  );
}
