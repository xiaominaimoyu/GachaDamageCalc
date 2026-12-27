# 恒谐伤害链

本文说明 `mechanism: 'hengxie'` 的计算链与策略开关。只做算法：`data/` 不写入任何恒谐技能或基数，测试只用合成夹具。

## 1. 官方已公布、固定实现的两项

| 项目 | 行为 |
|---|---|
| 恒谐伤害无视敌人 100% 防御 | 恒谐链始终不含防御区 `def`，相当于防御乘区恒为 1。不采用注入「无视防御 = 1」的修饰器实现：在加算防御策略下，若同时存在负的减防，这种写法会让防御系数大于 0，防御乘区小于 1。敌人等级、无视防御、减防的变化都不改变恒谐伤害，恒谐步骤也不产生防御相关警告。此项不设开关，也不分配未核实编号。 |
| 同一敌人只能有一种偏移 | 纯函数 `applyOffset(current, incoming)`：附加一种偏移后，敌人身上的偏移就是新附加的那种；若原来有另一种偏移，原偏移被移除；重复附加同一种偏移不移除任何偏移。函数不保存状态，不引入时间轴。同一轮转同时含恒谐技能与 `resonance` 或 `hack` 技能时，给出警告 `hengxie.offset-exclusive`，只提醒，不改数值。只有恒谐技能时不提示。 |

## 2. 未核实的策略开关

开关由 `CalcInput.policies` 传入字符串值，控制台不增加开关控件。缺省取默认值；非字符串或不在可选值中的取值回退默认值，并在本轮含恒谐技能时给出 `hengxie.policy-invalid` 警告。本轮不含恒谐技能时，恒谐开关的任何取值都不产生提示，也不改变结果。

| 编号 | 键名 | 可选值 | 默认 | 行为 |
|---|---|---|---|---|
| F41 | `hengxieCanCrit` | `off` / `on` | `off` | `on` 时加入暴击区 |
| F42 | `hengxieBase` | `unresolved` / `atk` / `hp` / `def` / `fixed` | `unresolved` | `atk` / `hp` / `def` 取对应面板值，忽略技能自身的 `scalesWith`、`fixedBase`、`tierBase`；`fixed` 只读技能的 `fixedBase`，缺失时报错 `hengxie.fixed-base-missing`；`unresolved` 不计算，每个恒谐步骤报错 `hengxie.base-unresolved` |
| F43 | `hengxieMvModifiers` | `off` / `on` | `off` | `off` 只用原始倍率；`on` 使用现有倍率区（沿用当前倍率结构，默认结构 A） |
| F44 | `hengxieEatsBonus` | `off` / `on` | `off` | `on` 时加入加成区 |
| F45 | `hengxieEatsAmplify` | `off` / `on` | `off` | `on` 时加入加深区 |
| F46 | `hengxieEatsVulnerable` | `off` / `on` | `off` | `on` 时加入易伤区 |
| F47 | `hengxieEatsRes` | `on` / `off` | `on` | 默认计入抗性区，保留通常情况下的抗性减伤；负抗性会提高伤害，此时同样显示未核实提示 |
| F48 | `hengxieEatsFinal` | `off` / `on` | `off` | `on` 时加入最终伤害区 |
| F49 | `hengxieIndependentBonus` | `off` / `separateZone` / `sameZone` | `off` | `separateZone` 新增 `hengxieBonus` 区（order 41），收集 `zone.hengxieBonus`；`sameZone` 在计入加成区时把 `zone.hengxieBonus` 并入恒谐链专用的加成区副本，不计入加成区时不应用并发出 `hengxie.independent-bonus-skipped` 警告 |
| F50 | `hengxieInterferenceStacking` | `off` / `add` / `multiply` | `off` | `add` / `multiply` 分别以加算 / 乘算方式应用 `zone.hengxieInterference` 修饰器（order 42）；不自动生成层数，不设上限 |
| F51 | `hengxieInterferenceRelation` | `warn` / `coexist` / `dropHengxie` | `warn` | 混合轮转（恒谐技能与 `resonance` 或 `hack` 技能同时出现）时：`warn` 给出 `hengxie.interference-relation` 警告，不改数值；`coexist` 不额外警告；`dropHengxie` 借助 `zone.hengxieInterferenceVoid`（order 96）把恒谐步骤的伤害按 0 计，不影响其他机制的步骤 |

以上默认值都是尽量少做假设的估算口径，不代表实际游戏规则。

## 3. 默认链

选定基数后，默认链为：恒谐专用基础区（order 10）× 原始倍率（order 20）× 抗性区（order 80）。其余区按开关加入。恒谐链不加入谐度增幅区、其他乘区、效应加深区以及骇破专属区。

恒谐专用基础区给出 F42 警告，不复用非直伤机制的 F30 警告。

## 4. 提示

- 计算成功且结果中含恒谐步骤时，结果区显示一行：「本轮含恒谐伤害。除无视敌人防御外，恒谐相关规则未经核实（未经官方确认）。计算结果只是估计。」多个恒谐步骤也只显示一行。
- 默认基数未选定时计算失败，错误信息本身写明：「恒谐伤害的倍率基数未核实（UNVERIFIED），未给出计算结果。恒谐相关规则未经核实。」
- 角色有恒谐技能但本轮没有使用、只设置了恒谐开关、或只计算其他机制时，不显示恒谐提示。
