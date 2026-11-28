import { useEffect, useMemo, useState } from 'react';
import { evaluate } from '../engine';
import type { CalcResult, GamePlugin } from '../engine';
import { findPlugin, gamePlugins } from '../games/registry';
import type { GameData } from '../schema/types';

// The UI knows no game names, elements or skill types: everything comes from the plugin and data.

export const PLACEHOLDER_NOTICE = '示例数据，非游戏数值';
export const ESTIMATE_NOTICE = '估算，未经实测对照';

function hasPlaceholder(data: GameData): boolean {
  const all = [...Object.values(data.characters), ...Object.values(data.weapons), ...Object.values(data.echoSets)];
  return all.some((r) => r.provenance.placeholder === true);
}

function fmt(n: number): string {
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

function CharacterTable({ plugin, data }: { plugin: GamePlugin; data: GameData }) {
  const label = (tag: string) => plugin.tagLabels[tag] ?? tag;
  return (
    <table aria-label="角色列表">
      <thead>
        <tr><th>角色</th><th>属性</th><th>武器类型</th><th>数据状态</th></tr>
      </thead>
      <tbody>
        {Object.values(data.characters).map((c) => (
          <tr key={c.id}>
            <td>{c.name}</td>
            <td>{label(c.element)}</td>
            <td>{label(c.weaponType)}</td>
            <td>{c.provenance.placeholder ? <span className="badge">{PLACEHOLDER_NOTICE}</span> : c.provenance.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ResultView({ result }: { result: CalcResult }) {
  if (!result.ok) {
    return <ul className="warn">{result.issues.map((i) => <li key={i.code + i.message}>{i.message}</li>)}</ul>;
  }
  return (
    <>
      <table aria-label="乘区明细">
        <thead>
          <tr><th>步骤</th><th>次数</th>{result.steps[0]?.zones.map((z) => <th key={z.key}>{z.label}</th>)}<th>期望伤害</th></tr>
        </thead>
        <tbody>
          {result.steps.map((s) => (
            <tr key={s.stepIndex}>
              <td>{s.stepIndex + 1}</td>
              <td className="num">{s.count}</td>
              {s.zones.map((z) => <td className="num" key={z.key}>{fmt(z.value)}</td>)}
              <td className="num">{fmt(s.expected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        整轮总计：未暴击 {fmt(result.totalNoCrit)} / 暴击 {fmt(result.totalCrit)} / 期望 {fmt(result.totalExpected)}
      </p>
      {result.warnings.length > 0 && (
        <ul className="warn" aria-label="警告">
          {result.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
    </>
  );
}

export function App() {
  const [gameId, setGameId] = useState(gamePlugins[0]?.id ?? '');
  const [loaded, setLoaded] = useState<{ gameId: string; data: GameData } | undefined>();
  const [error, setError] = useState<string | undefined>();
  const plugin = findPlugin(gameId);

  useEffect(() => {
    let cancelled = false;
    const p = findPlugin(gameId);
    if (!p) return;
    p.loadData().then(
      (data) => { if (!cancelled) { setError(undefined); setLoaded({ gameId, data }); } },
      (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); },
    );
    return () => { cancelled = true; };
  }, [gameId]);

  const data = loaded?.gameId === gameId ? loaded.data : undefined;
  const result = useMemo(() => {
    if (!plugin || !data || !plugin.sampleInput) return undefined;
    return evaluate(plugin, data, plugin.sampleInput(data));
  }, [plugin, data]);

  return (
    <main>
      <h1>GachaDamageCalc</h1>
      <label>
        游戏
        <select value={gameId} onChange={(e) => setGameId(e.target.value)}>
          {gamePlugins.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
        </select>
      </label>
      {error && <p className="warn" role="alert">数据加载失败：{error}</p>}
      {!data && !error && <p>加载中…</p>}
      {plugin && data && (
        <>
          {hasPlaceholder(data) && <p className="notice" role="note">{PLACEHOLDER_NOTICE}</p>}
          <p>数据版本：{data.manifest.dataVersion}</p>
          <h2>角色</h2>
          <CharacterTable plugin={plugin} data={data} />
          <h2>示例计算</h2>
          <p className="notice" role="status">{ESTIMATE_NOTICE}</p>
          {result && <ResultView result={result} />}
        </>
      )}
    </main>
  );
}
