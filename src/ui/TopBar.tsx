// Fixed top bar: brand, section navigation, game switch, damage mode, undo/redo
// and the build file actions.

import type { CalcMode } from '../engine';
import type { GamePlugin } from '../engine';
import { Icon, Segmented, Select } from './controls';

const SECTIONS = [
  { id: 'result', label: '结果' },
  { id: 'build', label: '构筑' },
  { id: 'rotation', label: '轮次' },
  { id: 'timeline', label: '时间轴' },
  { id: 'deck', label: '控制台' },
  { id: 'calibration', label: '对照' },
  { id: 'ledger', label: '台账' },
];

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffd97a" />
          <stop offset="55%" stopColor="#f2c14e" />
          <stop offset="100%" stopColor="#a06bf5" />
        </linearGradient>
      </defs>
      <path d="M16 2l12 7v14l-12 7-12-7V9z" fill="none" stroke="url(#brand-g)" strokeWidth="1.6" />
      <path d="M16 8l6.5 3.8v7.6L16 23.2l-6.5-3.8v-7.6z" fill="rgba(242,193,78,0.14)" stroke="#f2c14e" strokeWidth="1.1" />
      <path d="M9 16h14M16 9v14" stroke="#35d6e8" strokeWidth="0.9" opacity="0.75" />
      <circle cx="16" cy="16" r="2.4" fill="#ffd97a" />
    </svg>
  );
}

export function TopBar({
  plugins,
  gameId,
  onGame,
  mode,
  onMode,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onImport,
  onExport,
  onReset,
  active,
}: {
  plugins: readonly GamePlugin[];
  gameId: string;
  onGame: (id: string) => void;
  mode: CalcMode;
  onMode: (m: CalcMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onImport: () => void;
  onExport: () => void;
  onReset: () => void;
  active: string;
}) {
  return (
    <header className="topbar">
      <span className="brand">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">GachaDamageCalc</span>
          <span className="brand-sub">乘区管线 · 估算台</span>
        </span>
      </span>

      <nav className="navlinks" aria-label="页面章节">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            className="navlink"
            href={`#${s.id}`}
            aria-current={active === s.id ? 'true' : undefined}
          >
            {s.label}
          </a>
        ))}
      </nav>

      <span className="topbar-spacer" />

      <span className="topbar-actions">
        <span className="topbar-mode">
          <Segmented
            label="伤害口径"
            value={mode}
            options={[
              { value: 'noCrit', label: '未暴击' },
              { value: 'crit', label: '暴击' },
              { value: 'expected', label: '期望' },
            ]}
            onChange={onMode}
          />
        </span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="撤销" disabled={!canUndo} onClick={onUndo}>
          <Icon name="undo" />
        </button>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="重做" disabled={!canRedo} onClick={onRedo}>
          <Icon name="redo" />
        </button>
        <button type="button" className="btn btn-ghost" aria-label="导入" onClick={onImport}>
          <Icon name="upload" /> <span className="btn-label">导入</span>
        </button>
        <button type="button" className="btn btn-ghost" aria-label="导出" onClick={onExport}>
          <Icon name="download" /> <span className="btn-label">导出</span>
        </button>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="重置为示例构筑" onClick={onReset}>
          <Icon name="reset" />
        </button>
        <Select
          label="游戏"
          value={gameId}
          options={plugins.map((p) => ({ value: p.id, label: '当前游戏' }))}
          onChange={onGame}
        />
      </span>
    </header>
  );
}