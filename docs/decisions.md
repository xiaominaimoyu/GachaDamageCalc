# 决定记录

记录日期：2026-11-28（UTC+8）。本文只转录方案中已记录的用户答复，不新增决定。

依据的方案版本：

- 现行：**方案 v1.3**（`方案.md` sha256 `74c0cf2cf12298ffd85418ede38f90b62a4c72a15d334176fc28587feb064ad7`）。Q1–Q5 的答复在 v1.2 与 v1.3 之间没有变化；README 与本文的措辞已按 v1.3 同步（见 Q5）。
- M0、M1 最初按 v1.2 终稿（sha256 前缀 `9b20644455a48f6d`）实现。v1.3 只改文档与校验脚本，不改 M0、M1 的验收条款。

用户答复的两种来源（沿用方案的标注）：

- **手打**：用户亲手打出的句子，经转达。
- **选择卡亲选**：用户在选择卡上勾选；选项措辞不是用户手打的原句。

## Q1 第一批角色、武器、套装

- 角色（手打）：「主力角色和两名队友测试的话就用鸣潮里的“今汐”主C、队友“心”、“守岸人”」
- 角色（手打）：「队友是 3.7 版本的 5 星导电角色「心」」
- 结果：第一批 3 名角色：今汐（主 C）、心（队友）、守岸人（队友）。
- 武器与套装：按推荐默认（这三人当前在用的，武器 ≤ 3、套装 ≤ 3），到 M2 再向用户确认。
- 当前状态（M2）：武器与套装已按使用者在用的配置录入（时和岁稔、星序协响、玉阙玄华；浮星祛暗、隐世回光、衔梦照世之心），见 `docs/wuwa-m2-data.md`。

## Q2 对照用例与容差

- 选择卡亲选：「对照用例由我记，按 10/20 条和 1%/3% 容差」
- 截图只留在用户本机，不进仓库。

## Q3 部署与站名

- 选择卡亲选：「部署用 Workers 静态资源，站名不含鸣潮」
- 具体站名仍待用户自定。`wrangler.jsonc` 里的 `gacha-dmg-calc` 只是占位。

## Q4 第二个游戏

- 选择卡亲选：按推荐默认，M5 之后再定；届时在原神与星铁中选一个，不选绝区零。

## Q5 许可与署名

- 选择卡亲选：「代码用 MIT，数据许可暂不定，署名 MingYao Song」
- 代码：MIT，版权人 MingYao Song（`LICENSE`）。
- 数据：许可暂不定。README 使用方案 v1.3 推荐的说明："数据由个人整理，部分用 wiki 核对，来源见各记录的 `sources`，仅供参考"。v1.2 的旧说法"整理自游戏内观察"已不用：只有纯游戏内读取、未参考 wiki 的条目，才可在该条 `sources` 里写"游戏内观察"，参考过 wiki 的条目必须如实标注。
- 方案不另拟署名或页脚措辞，仓库中没有页脚。

## 其他已亲选事项

- 「档位切换指切换不同游戏」「首发做鸣潮」「先不问厂商，只用自己整理的数据」。
- 上线前提与人数上限（最多 50 人）属于 M4，本阶段不实现。

## 实现与方案接口草图的差异（M1）

方案 2.3 写明字段名可调整。M1 实现时有以下增补，均为向后兼容的新增字段：

| 位置 | 增补 | 原因 |
|---|---|---|
| `SourceRef.kind` | 新增 `'placeholder'` | 示例数据不能标成"游戏内读到" |
| `Provenance.placeholder` | 新增可选布尔值 | 机器可读的示例数据标记，界面据此显示"示例数据，非游戏数值" |
| `PartyMember.weaponLevel` | 新增 | 武器基础攻击是稀疏表，需要武器等级才能查表 |
| `CalcInput.policies` | 新增可选字典 | 来源冲突公式的策略开关（F04 结构 A/B、F11 乘算/加算），由插件解释 |
| `GamePlugin.tagLabels`、`sampleInput` | 新增 | 界面不含游戏专有字符串，显示文字由插件提供；示例输入供界面演示 |
| `ZoneCtx` | 新增 `action`、`policies`、`warn` | 抗性区需要动作的属性；警告需要传回界面 |
| `CalcResult` | 新增 `ok`、`issues`；`StepResult` 新增 `count`、`single` | 校验失败时不给出数字；单次伤害与整步伤害分开 |
| `SkillRecord.flatDamage` | 必填，默认 0 | F05：数据里保留，不进乘区 |
| `evaluate(..., options)` | 第 4 个可选参数 `matchNameType` | F19 开关，默认关闭 |
| `GamePlugin.zonesFor` | 新增可选方法（2026-12-01） | 按动作选择乘区链，为多伤害机制（震谐/集谐/效应/骇破/恒谐）预留；返回 undefined 或缺省时回退 `zones`，旧行为不变 |
| `wuwaZones` 新增 `vulnerable`、`final` | 新增 F26 / F27 两个乘区（2026-12-01） | 易伤（目标所受伤害提升）与最终伤害提升此前无对应乘区，属结算覆盖缺口而非展示顺序差异。两区均标 `UNVERIFIED`，区内叠加暂按加算；当前无数据喂入时恒为 1，不改变任何现有伤害数值。`tests/repo/rules.test.ts` 的 UNVERIFIED 白名单同步登记 F26 / F27 |

## 开发工具链（用户选择卡亲选，2026-11-28）

- 选择：「升级到 Vite 8 + plugin-react」。工具链为 Vite 8、`@vitejs/plugin-react` 6、Vitest 5、ESLint 10、`eslint-plugin-react-hooks` 7。
- 随 Vite 8 升级引入两个非 MIT 许可证的依赖，只在构建与开发时使用：`lightningcss`（MPL-2.0，Vite 8 的依赖，用作 CSS 处理）和 `caniuse-lite`（CC-BY-4.0 数据，`eslint-plugin-react-hooks` → `@babel/core` → `browserslist` 的依赖）。两者都不进入构建产物，也没有被修改。用户选择的是升级本身，没有对这两个许可证单独表态。
- 运行时依赖（进入构建产物）仍只有 `react`、`react-dom`、`scheduler`、`zod`，全部 MIT。许可证检查结果见 `docs/CODE_ORIGINS.md`。

## 实现说明

- **F04 结构 B**：只实现为一个特例，即方案里"增加的提升"一项取 0：`基础×(1+提升) + 增加`。数据里没有"增加的提升"字段，所以方案公式 `基础×(1+提升) + 增加×(1+增加的提升)` 的一般形式没有实现。结构 B 只是策略开关（`policies.mvStructure = 'B'`），默认仍是结构 A；A / B 的取舍待用户的游戏内用例 CC-10 定案。
- **来源链接**：`SourceRef.url` 只允许绝对的 `http:` 与 `https:` 地址，`javascript:`、`data:`、`vbscript:`、`file:` 和相对地址都会被 schema 拒绝（数据文件与导入的构筑都一样）。
- **zod 无代码生成**：`src/schema/jitless.ts` 在应用入口（`src/main.tsx` 的第一条 import）与 `src/schema/validate.ts` 最先加载，把 zod 设为 `jitless`。否则 zod 在构造 schema 时会试探 `new Function`，在 `_headers` 里的 CSP（无 `unsafe-eval`）下，控制台会报违规。
- **界面标签**：武器类型 `broadblade` 显示为"长刃"。今汐 = 衍射 + 长刃，守岸人 = 衍射 + 音感仪，心 = 导电 + 音感仪，三者属性与武器类型均已核实。

## 待办（后续里程碑）

- **M4 之前**：输出第三方许可清单。压缩后的页面代码不带 React、zod 的版权与许可声明（MIT 要求随副本保留），公网部署前要把运行时依赖的许可声明随站点一起发布。选用的方法不得引入非宽松许可证的构建插件。
- **M3 之前**：来源链接若在界面里显示，只能渲染为纯文本或带 `rel="noopener noreferrer"` 的 http(s) 链接（schema 已限制协议）。

## 里程碑 M0 验收条款

| 条款 | 状态 |
|---|---|
| (1) Q1–Q5 均有答复并记录在 `docs/decisions.md` | 本文件 |
| (2) 方案审核结论 CRITICAL = 0、MAJOR = 0 | 方案 v1.2 的复审结论为 PASS（CRITICAL 0 / MAJOR 0 / MINOR 10），复审报告在仓库之外 |
| (3) `python3 verify_plan.py` 退出码 = 0 | 校验脚本在仓库之外，已运行：对 v1.2 终稿 30 项通过，对现行 v1.3 31 项通过，均 0 项失败。该脚本不是公式符合游戏的证据 |

## 数据扩充三决定（用户选择卡亲选，2026-12-01）

背景：要把库街区 WIKI（`wiki.kurobbs.com`）的角色 / 武器 / 声骸数值与使用者提供的韩服副词条概率公示纳入数据层。侦察结论：该站为 Vite SPA，公开接口在 `api.kurobbs.com/wiki/core/...`（请求头 `wiki_type: 9`、`source: h5`、`devcode`，`content-type` 为 `application/x-www-form-urlencoded`）；目录规模为 67 角色、125 武器、205 声骸、37 合鸣套装；角色「角色统计」只公布 1/20/40/50/60/70/80/90 八个突破点，技能倍率 Lv1–10 齐全但为复合表达式（如 `19.61% + 9.81%*3`）。

1. **授权口径：只取数值，描述自撰。** [库街区 WIKI 平台知识产权规则](https://wiki.kurobbs.com/p/intellectual.html) 要求转载用户内容须取得全体著作权人同意、显著署名、附原链，且**不得修改或改编**；改写说明本身即属改编。因此本项目不转载任何 wiki 描述文本：只提取倍率、基础值、百分比等**数值事实**（事实不受著作权保护），所有 `label` 与机制说明用自撰短语，逐条登记 wiki 原链与访问日期，`kind: wiki-crosscheck`、`confidence: secondary`、`status: draft`。原始接口响应含 UGC 文本与解包源图片引用，只落 gitignore 的临时目录，不入仓库。此口径取代 HANDOFF 第 8 节「wiki 只用于核对，说明用自己的话写」中隐含的 CC BY-SA 假设——该假设不适用于库街区。
2. **等级粒度：改引擎支持插值。** 新增 `lookupInterpolated`（`src/schema/sparse.ts`），仅用于角色 `baseStats` 与武器 `baseAtk` / `subStat`；技能倍率仍走 `lookupSparse` 精确语义（Lv1–10 全公布，无需插值）。**禁止外推**：超出已录突破点范围仍报「未录入」。插值值在 `validate` 中以 `base.interpolated` / `weapon.interpolated` 警告显式标注为估计。局限：突破点之间的真实成长曲线并非线性，线性插值只是估计，不得写成已确认数值。此项属 `src/schema/` 改动，按项目规则单独审查；审查要点为「不改动 `lookupSparse`、不新增 `// UNVERIFIED:Fnn` 标记、不外推」。
3. **首批范围：先通用层，再分批扩角色。** 第一批为副词条概率表 + 37 合鸣套装 + 125 武器；角色按每批 8–12 个后续扩充。现有今汐 / 守岸人 / 心及其武器、套装为校准基线（`kind: ingame`、`confidence: primary`），**不被 wiki 数据覆盖**。

随决定 1 新增来源种类 `official-disclosure`（官方概率公示），用于韩服副词条公示；该公示未标注游戏版本，故 `substats.json` 的 `gameVersion` 记为「公示未标注」，M2 的 3.8 版本钉只约束 `characters/`、`weapons/`、`echo-sets/` 三个目录。概率按公示的四位小数百分比原样折算，各表合计 99.9998%–100.0000%，单测以 1e-4 容差校验，不强行归一。

## BUFF 条件 DSL 的 schema 审查（2026-12-02，所有者授权自主推进）

背景：`Modifier.appliesTo` 只能回答「这一招是不是某类型」，回答不了「面板暴击够不够」「队伍里有几名某属性」。
逆向对照（`docs/reverse-wuwa-miniapp.gap.md` 差距二）确认这是鸣潮增益的主要形态。本次新增可选条件：

| 位置 | 增补 | 审查结论 |
|---|---|---|
| `Condition` 联合 | `statAtLeast` / `partyAttributeAtLeast` / `partyHas` / `mode` 四种 | 采用可选字段而非对方的 13 字段定长 schema，缺省即不限制，JSON 无噪音 |
| `Modifier.condition` | 可选，单条或数组（数组 = AND） | 缺省无条件，**现有 65 角色数据与全部旧数值不变**，有测试守护 |
| `PartyMember.mode` | 可选字符串 | 供 `mode` 条件读取角色形态；缺省 = 默认形态 |
| `GamePlugin.panelSnapshot` | 可选方法 | 条件只读面板快照，引擎不自行重算面板；鸣潮实现复用 `panelStat` 与 `critStats`（含截断） |
| `StepResult.inactive` | 新增数组 | 未满足条件的修饰器**不静默丢弃**，带原因上报，抽屉显示「未生效增益」 |

引擎语义变化（原「一遍过」失效）：条件与面板互相影响，改为「快照 →  gating → 快照」迭代，**最多三遍**；
三遍仍未收敛时按最后一遍面板计算并发 `engine.condition` 告警，不静默。审查要点沿用插值那次：
不改动 `lookupSparse`、不新增 `// UNVERIFIED:Fnn` 编号（条件求值是逻辑不是公式）、不外推。
条件判定本身不做数值估算，故不引入新的未核实公式。

## 抓取与索引口径（2026-12-02，Lighthouse 审计后）

v0.1「最多 50 人、不推广」要求站点不被索引：保留 `index.html` 的 `noindex,nofollow`，
并新增 `public/robots.txt`（`User-agent: * / Disallow: /`）使 SPA fallback 不再返回 HTML 充当 robots。
Lighthouse 的 `is-crawlable` 失败是**故意**的，不修。`llms.txt` 与 `ai-catalog.json`
（agentic-browsing 项）同样不提供：它们面向自主抓取/训练，与不推广口径冲突。
无障碍项已全部修复（见该次提交）：main landmark、switch/zone 按钮名称取自可见内容、
套装件数 pip 用 `role="img"`、toast 容器 `role="region"`、`--cool-dim` 提亮到 #7585b3（≥4.5:1）。

## 首屏性能口径（2026-12-02，performance trace 后）

冷加载 trace：dev LCP 1006ms（render delay 1000ms），生产 LCP 468ms、CLS 0。
瓶颈是运行时对 231 个 bundled 数据文件逐份 zod 校验。口径调整为：
**bundled 数据只在 DEV 做 zod 校验**；生产走轻量 invariant（id 为字符串）。
依据：CI 已全量校验（`tests/wuwa/data.test.ts`、`charactersImport.test.ts`、`schema/jitless.test.ts`
都经 `wuwaPlugin.loadData()` 跑 zod），且 `npm run data:check` 做 SHA 核对；
用户导入文件仍走 `safeImport` 的完整 zod（不受影响）。生产复测功能正常（10 乘区、65 角色、零报错）。

## 集谐终伤加算（2026-12-03）

动机：集谐是增益，不是独立伤害段。`docs/wuwa-damage-mechanisms.md` 第 48 行把公式记为已确证：最终伤害 +0.12% × 谐度破坏增幅 × 层数，层数基础 1，每名响应角色再 +1。最终伤害区此前只会把写好的修饰器相加，没有这条派生。不改 schema，用已有 `policies` 传入。

形状：`harmonyAmp` 是谐度破坏增幅的点数，`harmonyResponders` 是响应角色数。两个都是有限数才生成一条 `zone.final` 加算，数值为 `0.12% × max(0, 增幅) × (1 + max(0, floor(响应人数)))`。只缺其中一个时不生成修饰器。这条加算不进入谐度增幅区。负增幅夹到 0，避免一条负政策把最终伤害乘区拉低；文档里的公式没有负增幅这一支。

向后兼容：不改 `src/schema/`。缺省政策时不生成修饰器，直伤默认口径和现有计算结果不变。没有控制台开关。

未核实点：0.12% 与层数规则引用机制文档第 48 行的「确证」记载，不是本分支新做的实测。点数单位按该文档别处「点」来读。不把这条公式套到震谐的谐度增幅区，也不宣称里程碑通过。

## 层数阈值条件（2026-12-03）

动机：已公布的套装和武器里有「叠到 N 层才获得增益」。层数本身已经能经 `stacks` 与 `stacks:<id>` 政策设定，条件四种都读不到层数，这类子句只能整段缓写。

形状：`Condition` 增加 `{ kind: 'stacksAtLeast'; modifierId: string; count: number }`。`count` 为 0–99 的整数；100 与小数由 schema 拒绝，未知字段同样拒绝。判定用 `Object.hasOwn` 读层数表，表本身是 `Object.create(null)`，因此 `constructor` / `toString` 不会读到原型上的函数，缺 id 就是 0 层。`count` 为 0 时缺 id 也通过。有 `stacks` 时用 `stackCount`（政策写入 `default` 后再夹到 `max`）；没有 `stacks` 字段按 1 层，与 `addValue` 一致。未达到时修饰器进入 `inactive`，原因含该 id 与当前层数。

每一遍用上一遍已经通过条件的修饰器重算层数，最多三遍。来源自己的条件失败后，下一遍起不再贡献层数，依赖它的修饰器会跟着关掉。第一遍从本步标签和开关都通过的全部候选播种，所以修饰器可以拿自己的层数做门槛；互相引用且两边层数都够的循环会停在「都生效」。重复 id 时后出现的候选覆盖先出现的。开关关掉的来源不在候选里，层数为 0。

向后兼容：新种类是可选项。缺省条件的旧修饰器与 65 份角色数据形状不变，不带该条件的计算结果不变。引擎仍最多三遍迭代；层数门槛本身不读面板数值。

未核实点：这是门闩，不是新的伤害公式，不新增 `UNVERIFIED` 编号。层数仍由政策或数据给出，引擎不模拟叠层的时间过程。找不到 id 时层数是 0，不另报错。循环从「候选全计入」出发，不从空集出发。

## 敌人档位查表（2026-12-03）

动机：机制固定基数有的按角色等级，有的按敌人档位。现有 `fixedBase` 只按攻击者等级插值，`EnemyInput` 没有档位，档位表无法表达。已上线数据都不使用这条路径。

形状：`EnemyInput.tier` 为可选整数 1–99（0 与 100 拒绝）。`SkillRecord.tierBase` 为可选 `{ points: { tier, value }[] }`，至少 1 行、至多 20 行，同一 `tier` 不得重复。`tierBase` 与 `fixedBase` 互斥，避免缺档位时等级表被静默跳过。解析按档位精确匹配，不插值、不外推。档位缺省或不在表里时报 `base.tier-missing`，不回退到面板。没有 `tierBase` 的技能忽略 `tier`，仍走面板或原有 `fixedBase`。`enemy.tier` 随构筑导入导出保留。

向后兼容：两个字段都可选。旧敌人输入、旧技能和 `data/` 里的 231 个文件都不含它们，直伤与按等级的 `fixedBase` 结果不变。

未核实点：档位行属于机制固定基数，沿用既有 F30 警告（非直伤链上已有），不新增 `UNVERIFIED` 编号。真实档位数字不入库，测试只用夹具。单源实测的敌人档位常数仍待所有者的游戏内读数或官方公示。

## 带上限的属性转化（2026-12-03）

动机：已公布的套装和武器里有「每 1% 某属性使另一属性提升一段，并有上限」。修饰器只有 `add` / `mul` / `set`，表达不了按来源属性换算再封顶，导入清单因此整段缓写。本次只加运算，不把那些缓写子句写入 `data/`。

形状：`Modifier.op` 增加 `convert`。配套可选块 `{ stat, per, gain, cap }`：`stat` 是面板快照的键，不是 `stat.*` 目标名。鸣潮快照实际提供 `hp` / `atk` / `def` / `critRate` / `critDmg` / `energyRegen`。不把这六键写进共享 schema 的枚举，因为修饰器 schema 不绑定某一个游戏；快照里没有的键在求值时发 `convert.stat-unknown`，并按 0 计算。每满 `per` 一点来源（先除，再在距整数 1e-8 以内对齐，否则向下取整）给 `target` 加上 `gain`，结果不超过 `cap`。步数或结果不是有限数时按 0，避免极小的 `per` 溢出成 Infinity 后再被 `min` 收成上限。`per` 必须为正，`cap` 不小于 0。`convert` 时 `value` 不参与计算。`gain` 可以为负，负的增益会低于上限，调用方需要自己保证方向。`convert` 不能带 `stacks`：层数会把已经封顶的加算再乘一遍。schema 拒绝这种组合；写回加算时也丢掉 `stacks`，避免未经过 schema 的自定义修饰器绕过上限。其他运算带上 `convert` 块，或 `convert` 运算缺少该块，schema 都拒绝。求值先用转化前的面板算出加算值，再进入原有乘区；条件快照会把这笔加算算进攻击、生命、防御和双暴，所以面板阈值能看见转化后的数值。同一批转化互相看不见，包括读取自己刚写回的属性。

向后兼容：旧修饰器没有 `convert` 块，`op` 仍是 `add` / `mul` / `set`，65 份角色数据与既有 `add` / `mul` / `set` 结果不变。没有 `convert` 修饰器时不改求值路径。

未核实点：来源读的是同一次快照里转化前的面板，转化结果不会再喂给同一批转化的来源。快照以外的词条（谐度破坏增幅、偏谐值累积效率）读出来是 0。负的来源按 0。这不是新的伤害乘区公式，不新增 `UNVERIFIED` 编号。

## 骇破伤害链（2026-12-03）

动机：骇破（边缘行者联动分支）已上线，带有独立的「骇破伤害倍率提升」字段，但伤害链里没有它的位置，骇破还和震谐共用 `resonance` 链。本次只做算法，不入任何骇破基础值（D3：只做算法，不录入真实基础值）；`data/` 一个字节都不动。

形状：不改 `src/schema/`。`mechanism: 'hack'` 沿用技能记录里已有的自由字符串；开关走已有的 `policies`（字符串）；新乘区目标 `zone.hackMvBoost`、`zone.hackSkillBoost`、`zone.hackVuln`、`zone.offsetVoid` 是自由字符串，与 `zone.harmony` 同类。`chainFor(mechanism, policies)` 多一个可选参数，`plugin.zonesFor` 把 `input.policies` 传进去。链上有：基础、倍率、骇破倍率提升区（F31）、谐度增幅区、骇破增伤区（F32）、防御、抗性、最终伤害；暴击、加成、加深与易伤默认不在链上。九个开关见 `docs/haipo-chain.md`。F31、F32 是新区（倍率提升区、骇破增伤区），F33–F40 对应开关（其中 F40 对应两个开关）；这些编号已写进 `tests/repo/rules.test.ts` 白名单。

**默认值全部是「待用户拍板」的待定点。** 代码里必须有默认值，选的是不影响任何现有数值的一组：已上线数据里没有技能使用 `hack` 机制，所以任何默认值都不会改动现有数字；同时让骇破链在没有任何骇破修饰器时与 `resonance` 链算出同一个数（新增两个区恒为 1）。`resonance`、`effect`、`direct` 三条链与它们的默认行为不变。

向后兼容：`chainFor` 的第二个参数可选；没有开关政策时 `resonance` 链的区列表与数值不变（`offsetExclusivity` 为默认 `coexist` 时不加互斥区）；`stats.ts` 只在 `keepHack` / `keepResonance` 且轮转里两类偏移都出现时才多生成修饰器。现有 375 个通过的测试数字全部未变。

未核实点（逐条见 `docs/haipo-chain.md` 的开关表）：暴击、加成、加深、易伤、防御、抗性是否作用于骇破伤害，查证均为「未见」或类比；与震谐偏移互相覆盖仅有单一来源的观察，无官方文本；`offsetExclusivity` 的 `keep*` 是整轮转粗略口径，不含时间轴（时间轴放 v0.2），不能表达「后挂覆盖先挂」的先后；倍率提升区内加算还是乘算、通用倍率提升与技能专属倍率提升是否同区，均未见；骇破倍率的基数（攻击力或固定值）未见，骇破技能沿用已有 `fixedBase` / `tierBase` / 面板三种取法，非直伤链上的 F30 警告照常出现。已上线角色的骇破专属增伤字段是角色数据，本次不录入，只保证 `zone.hackVuln` 能表达这一类来源（测试夹具验证）。
