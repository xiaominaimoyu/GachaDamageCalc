// Data ledger: what is actually recorded, at what status, from what kind of source.

import type { GamePlugin } from '../engine';
import type { GameData } from '../schema/types';
import { Icon } from './controls';

export const PLACEHOLDER_NOTICE = '示例数据，非游戏数值';

const KIND_LABEL: Record<string, string> = {
  ingame: '游戏内',
  'wiki-crosscheck': '公开核对',
  measured: '实测',
  'forum-crosscheck': '论坛核对',
  'official-disclosure': '官方公示',
  placeholder: '占位',
};

function sourceSummary(kinds: string[]): string {
  const set = new Set(kinds.map((k) => KIND_LABEL[k] ?? k));
  return [...set].join(' · ');
}

export function DataLedger({ data, plugin }: { data: GameData; plugin: GamePlugin }) {
  const label = (tag: string) => plugin.tagLabels[tag] ?? tag;
  // Only records already loaded in GameData appear here. Entries without
  // official values are not added, named, or given invented numbers.
  const characters = Object.values(data.characters);
  const weapons = Object.values(data.weapons);
  const sets = Object.values(data.echoSets);
  const coverage = plugin.inputs?.coverage?.(data);
  const hasPlaceholder = [...characters, ...weapons, ...sets].some((r) => r.provenance.placeholder === true);

  return (
    <section className="panel reveal reveal-6" id="ledger" aria-labelledby="ledger-title">
      <header className="panel-head">
        <span className="panel-index">05</span>
        <h2 className="panel-title" id="ledger-title">数据台账</h2>
        <span className="spacer" />
        <span className="eyebrow">{data.manifest.dataVersion}</span>
      </header>

      {hasPlaceholder && (
        <p className="notice" role="note">
          <Icon name="info" />
          <span>{PLACEHOLDER_NOTICE}</span>
        </p>
      )}

      <div className="table-wrap">
        <table aria-label="角色列表">
          <thead>
            <tr>
              <th>角色</th>
              <th>属性</th>
              <th>武器类型</th>
              <th>共鸣链</th>
              <th>技能</th>
              <th>来源</th>
              <th>数据状态</th>
            </tr>
          </thead>
          <tbody>
            {characters.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>{label(c.element)}</td>
                <td>{label(c.weaponType)}</td>
                <td className="num">{c.chain.length}</td>
                <td className="num">{c.skills.length}</td>
                <td className="tiny">{sourceSummary(c.provenance.sources.map((s) => s.kind))}</td>
                <td>
                  {c.provenance.placeholder ? (
                    <span className="badge">{PLACEHOLDER_NOTICE}</span>
                  ) : (
                    <span className="status-dot" data-status={c.provenance.status}>{c.provenance.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid-2 ledger-grid">
        <div className="table-wrap">
          <table aria-label="武器列表">
            <thead>
              <tr><th>武器</th><th>类型</th><th>精炼档</th><th>状态</th></tr>
            </thead>
            <tbody>
              {weapons.map((w) => (
                <tr key={w.id}>
                  <td>{w.name}</td>
                  <td>{label(w.type)}</td>
                  <td className="num">{w.passive.map((p) => p.rank).join(' / ')}</td>
                  <td><span className="status-dot" data-status={w.provenance.status}>{w.provenance.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table aria-label="声骸套装列表">
            <thead>
              <tr><th>套装</th><th>件数档</th><th>状态</th></tr>
            </thead>
            <tbody>
              {sets.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className="num">{Object.keys(s.pieces).join(' / ')}</td>
                  <td><span className="status-dot" data-status={s.provenance.status}>{s.provenance.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {coverage && (coverage.records.length > 0 || coverage.general.length > 0) && (
        <div className="tiny muted ledger-coverage" role="note" aria-label="待补内容说明">
          <ul>
            {coverage.records.map((n) => (
              <li key={n.kind + ':' + n.id}>{n.text}</li>
            ))}
            {coverage.general.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="tiny muted ledger-foot">
        manifest 共 <span className="num">{data.manifest.files.length}</span> 个数据文件，逐个 SHA-256 校验。
        数据由个人整理，部分用公开资料核对，仅供参考；不含解包数据与游戏美术。
        公式中未核实之处以代码里的 <span className="num">UNVERIFIED</span> 注释为准。
      </p>
    </section>
  );
}