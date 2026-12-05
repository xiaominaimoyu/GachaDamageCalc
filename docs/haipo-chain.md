# 骇破伤害链：开关表与口径分支公式（默认值按 D22 沿用，全部未核实）

登记日期：2026-12-03（UTC+8）；D22 裁定日期：2026-12-05（UTC+8；21:40 修订）。只含算法与开关，不含任何骇破基础值（D3）。证据等级沿用 `docs/wuwa-damage-mechanisms.md` §0。
本文每个口径都是「未核实」，默认值只表示「不改变现有任何数值」，不表示结论。D22（2026-12-05 21:40）将 `offsetExclusivity` 默认值改为 `warn`，其余八个开关沿用既有默认，全部标「未核实」：证据多为未见或类比推测，均未经官方确认。结果区在本轮含骇破步骤时显示一行静态提示；不加开关控件。

## 1. 开关表

开关通过 `input.policies`（字符串）设置；缺省或取值无效时用默认值（无效值会给出 `hack.policy-invalid` 警告）。
下表「当前默认」一列按 D22（2026-12-05 21:40）：`offsetExclusivity` 为 `warn`，其余八项沿用既有默认，**全部未核实**（证据多为未见或类比推测，均未经官方确认）。

| 开关 | 可选值 | 当前默认 | UNVERIFIED | 证据等级 | 各选项对结果的影响 |
|---|---|---|---|---|---|
| `hackCanCrit` | `off` / `on` | `off` | F33 | 未见（只有「与震谐同构」的类比，类比对象的「不吃暴击」也是单源） | `on`：链上加暴击区，暴击模式与期望模式的伤害高于不暴击；`off`：三种模式同值 |
| `hackEatsAmplify` | `off` / `on` | `off` | F34 | 未见；有反向线索：骇破至少有专属增伤通道 | `on`：链上加通用加深区与易伤区，`zone.amplify`、`zone.vulnerable` 开始生效 |
| `hackEatsBonus` | `off` / `on` | `off` | F35 | 未见 | `on`：链上加加成区，`zone.bonus` 开始生效 |
| `hackEatsDef` | `on` / `off` | `on` | F36 | 推测（类比震谐，无实测） | `off`：去掉防御区，伤害按防御系数的倒数放大 |
| `hackEatsRes` | `on` / `off` | `on` | F37 | 推测（类比震谐，无实测；响应伤害带属性） | `off`：去掉抗性区 |
| `hackEatsHarmony` | `on` / `off` | `on` | F38 | 推测（倍率文本写成「基础倍率 + 偏谐系数」，是否吃增幅未写） | `off`：去掉谐度增幅区，`zone.harmony` 不再生效 |
| `offsetExclusivity` | `coexist` / `warn` / `keepHack` / `keepResonance` | `warn` | F39 | 单源（一篇社区帖的观察，称两种偏移互相覆盖；官方文本未写） | `coexist`：不处理；`warn`：只在轮转同时含骇破与震谐伤害时给 `hack.offset-mixed` 警告，数值不变；`keepHack`：该轮转里震谐步骤伤害记 0；`keepResonance`：骇破步骤伤害记 0（整轮转粗略口径，无时间轴） |
| `hackBoostStacking` | `add` / `multiply` | `add` | F40 | 未见 | `add`：区值 = 1 + 各项之和；`multiply`：每项各自 (1 + 项) 再相乘（同一 `group` 内仍相加）。例：0.07 + 0.07 + 0.03 → 1.17 对 1.07 × 1.07 × 1.03 = 1.179247 |
| `hackBoostCombine` | `sameZone` / `separateZone` | `sameZone` | F40 | 未见 | `sameZone`：通用倍率提升 `zone.hackMvBoost` 与技能专属 `zone.hackSkillBoost` 在同一区里合并；`separateZone`：两个区相乘。例：0.07 与 0.41 → 1.48 对 1.07 × 1.41 = 1.5087 |

另有两个不是开关的新区（没有来源喂入时两者恒为 1）：

| 区 | UNVERIFIED | 证据等级 |
|---|---|---|
| `hackMvBoost`（倍率提升区，紧接倍率之后） | F31 | 字段名绑定「骇破伤害」标签；「不作用于直伤 / 不作用于震谐」是不存在性推断 |
| `hackVuln`（骇破专属增伤区，用来表达「目标受到的骇破伤害提升」一类来源） | F32 | 已上线角色的骇破专属增伤字段是反向线索，不是证明 |

`易伤`（`zone.vulnerable`）跟 `hackEatsAmplify` 一起开关，没有单独的开关；`其他乘区`（`zone.other.*`）不在骇破链上，没有开关。

## 2. 修饰器怎么写（算法能表达的几类来源）

| 来源类型 | 目标 | 说明 |
|---|---|---|
| 骇破伤害倍率提升（通用，如叠层的通用倍率提升） | `zone.hackMvBoost` | 叠层用已有的 `stacks`；满层额外加成用 `stacksAtLeast` 条件 |
| 某个骇破技能专属的倍率提升 | `zone.hackSkillBoost` | `appliesTo` 用 `skill:<技能 id>` 标签 |
| 骇破伤害提升（目标受到的，如已上线角色的骇破专属增伤字段） | `zone.hackVuln` | 只对骇破机制生效 |
| 无视防御、减抗等 | `enemy.def.*`、`enemy.res.*` | 沿用现有目标，受 `hackEatsDef`、`hackEatsRes` 控制 |

这些都是角色数据，本次不录入；测试只用虚构夹具。

## 3. 仍未核实的问题（默认值已按 D22 落定）

默认值不再等待另一次拍板，但口径本身仍未核实，需要游戏内实测或官方说明后才能升格。`offsetExclusivity` 的当前默认是 `warn`（只提示、不改数值）。

1. 骇破伤害是否暴击（`hackCanCrit`）。需要游戏内实测或官方说明。
2. 通用加成、加深、易伤是否作用于骇破（`hackEatsAmplify`、`hackEatsBonus`）。
3. 防御、抗性、谐度增幅是否作用于骇破（`hackEatsDef`、`hackEatsRes`、`hackEatsHarmony`）。
4. 骇破与震谐偏移是否互斥，以及采用哪种粗略口径（`offsetExclusivity`）。真正的「后挂覆盖先挂」要等时间轴（v0.2）。
5. 倍率提升区内加算还是乘算，以及通用与专属倍率提升是否同区（`hackBoostStacking`、`hackBoostCombine`）。
6. 骇破倍率的基数是攻击力还是固定值（未见）：本次沿用技能记录里的 `fixedBase` / `tierBase` / 面板三种取法，由录入数据的人选；没有来源时不录。

## 4. 每个结论分支的落地写法

| 结论 | 改动 |
|---|---|
| 暴击：吃 | `hackCanCrit` 默认改 `on` |
| 暴击：不吃 | 保持 `off` |
| 加成 / 加深 / 易伤：吃 | `hackEatsBonus` / `hackEatsAmplify` 默认改 `on`；若只吃其中一个，需要把 `易伤` 从 `hackEatsAmplify` 拆成独立开关 |
| 防御 / 抗性 / 增幅：不吃 | 对应开关默认改 `off` |
| 与震谐互斥（已按 21:40 改为 `warn`） | 当前默认已是 `warn`（先提示）；要精确表达覆盖次序，等时间轴；若改回 `coexist` 或改成 `keep*`，需同步本表与 D22 |
| 倍率提升区内相乘 | `hackBoostStacking` 默认改 `multiply` |
| 通用与专属倍率提升分区 | `hackBoostCombine` 默认改 `separateZone` |
| 骇破伤害提升并入倍率提升区 | 把 `zone.hackVuln` 的来源改写成 `zone.hackMvBoost`，删除 `hackVuln` 区 |

每次改默认值都必须同步：本表、`docs/decisions.md` 的 D22 记录、`tests/wuwa/hackChain.test.ts` 里的默认值断言，并说明哪些既有数值会变。改默认值需用户另行裁定。
