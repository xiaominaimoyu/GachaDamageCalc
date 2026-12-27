# 时间轴仿真引擎说明

本文档说明计算器的可选时间轴仿真子系统（`src/schema/timeline.ts`、`src/schema/timelineValidate.ts`、`src/engine/timeline.ts`、`src/engine/timelinePolicies.ts`、`src/engine/timelineProject.ts`、`src/engine/dispatch.ts`）。

## 1. 双模式分派与静态兼容

- `evaluate(plugin, data, input, options)` 保持原样，永远按静态快照计算，不读取 `input.timeline`。
- `evaluateBuild(plugin, data, input, options)` 为统一双模式入口：
  - 当 `input.timeline` 缺省、为 `undefined` 或 `enabled === false` 时，原样调用 `evaluate` 并返回 `{ mode: 'static', result }`，不增加任何新字段或警告，且忽略 `policies` 中的时间轴策略键。
  - 当 `input.timeline.enabled === true` 或 `input.timeline` 为非法值（含 `null`）时，进入 `evaluateTimeline`，遇错返回 `ok: false`，不回退到静态结果。

## 2. 时间模型与同刻事件顺序

- 全链路使用整数毫秒（`Ms`）与 `[start, end)` 左闭右开区间。
- 同一毫秒内严格按 8 个阶段执行：
  1. 自然到期、间隔衰减（按 `buffs` 数组顺序）
  2. `endOn.kind === 'at'` 定时终止
  3. 切人事件：更新在场角色 → 切人终止 → 匹配 `switch` 的终止与触发
  4. 显式窗口开始与 `at` 显式时刻触发
  5. 动作开始事件：先终止，再触发
  6. 延迟触发（`delayMs > 0`）到达
  7. 逐个命中：`beforeHit` 消耗 → 采样命中状态 → `afterHit` 消耗 → 匹配该命中的终止与触发
  8. 动作结束事件：先终止，再触发
- 周期末尾 `t = durationMs`：执行阶段 1、阶段 2 与阶段 8 的动作结束及对应终止；任何到达或超过 `durationMs` 的 Buff 触发（含零延迟与正延迟）均丢弃并发出 `timeline.event-beyond-end` 警告；阶段 8 后执行周期关闭，关闭仍生效的 Buff 分段（`endReason: 'cycleEnd'`），最终状态 `active` 为空。

## 3. 校验分层与确定性错误码

- **结构校验**（导入、保存、导出与计算时执行）：字段类型、范围、未知字段、内部 id 唯一性、时间先后关系、失效引用标记组合及工程上限。
- **引用校验**（仅启用时间轴计算时执行）：队伍成员、轮换步骤、动作、命中、修饰器、来源、效应层数轨道以及多段拆分命中覆盖。
- 动作互斥校验（`skillId` 与 `effectId` 互斥、`stacks` 仅与 `effectId` 同用）在导入和计算入口均具有最高优先级。
- 错误码：`timeline.schema`、`timeline.time-invalid`、`timeline.duration-invalid`、`timeline.stack-invalid`、`timeline.stack-config`、`timeline.duplicate-id`、`timeline.ref-invalid`、`timeline.ref-ambiguous`、`timeline.hit-invalid`、`timeline.unsupported-actor`、`timeline.unresolved`、`timeline.limit`、`action.conflict`。

## 4. 工程上限

- 周期与时间值 ≤ 3,600,000 ms；动作 ≤ 400；Buff ≤ 200；单动作命中 ≤ 64；总命中 ≤ 800；单次投影自定义修饰器 ≤ 400。
- 单次仿真事件计数上限 50,000；状态快照 ≤ 10,000；快照 Buff 条目总量 ≤ 100,000；轨迹与 Buff 分段各 ≤ 50,000；在场分段 ≤ 401；序列化 `TimelineResult` UTF-8 体积 ≤ 32 MiB。
- 任一超限立即返回 `timeline.limit`，清空结果数组，`total` 与 `dps` 置为 `null`。

## 5. 未核实时间策略开关（F52–F56）

- `F52`（`timelineHitTiming`）：`error`（默认）/ `actionStart`
- `F53`（`timelineRefresh`）：`error`（默认）/ `refresh` / `independent` / `ignore`
- `F54`（`timelineDecay`）：`error`（默认）/ `all` / `perStack`
- `F55`（`timelineSwitch`）：`keep`（默认）/ `removeOnAnySwitch`
- `F56`（`timelineConsume`）：`afterHit`（默认）/ `beforeHit`

用户显式填写的值始终优先于统一策略；显式值标记 `uncertain` 时按显式值计算并保留对应未核实提示，不因策略为 `error` 而中止。
