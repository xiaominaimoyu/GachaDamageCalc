# M3 验证记录（2026-12-03 更新数字）

本文登记端到端检查的命令输出与浏览器实测证据。**验证记录不是用户判定**：
里程碑是否成立，由所有者判定（HANDOFF 文首与第 10 节）。

环境分为两段：

- 2026-12-02 浏览器与 Lighthouse：Windows，Node 24，Vite 8 / Vitest 5；浏览器经 chrome-devtools 连接，生产产物由 `npm run preview`（localhost:4173）提供，隔离上下文避免污染本机存储。该段证据未在 12-03 重跑。
- 2026-12-03 14:18（UTC+8）门禁复跑：Linux，Node v24.22.1，干净克隆 `pub/m3-engine`@`e3af7ce`。preview 该次未跑。

## 1. 六项门禁

### 1.1 当前基线（`e3af7ce`，2026-12-03 14:18 UTC+8）

| 命令 | 检查结果 |
|---|---|
| `npm run typecheck` | exit 0，无输出 |
| `npm run lint` | exit 0，无输出 |
| `npm test` | 34 个文件 / **375 项成功** / 10 项跳过 |
| `npm run data:check` | ok `data/wuwa/manifest.json`（231 个文件） |
| `npm run build` | exit 0（该次复跑未另记产物体积；此前 `bc1180b` 为 index 145kB / vendor 309kB / data 1638kB，gzip 38.7/93.5/149，data 块超 500kB 警告依旧） |
| `npm run preview` + 浏览器 | 本次未跑；浏览器路径仍见第 2 节（2026-12-02 记录） |
| 干净克隆 `pub/m3-engine` @ `e3af7ce` + `npm ci` + 五项（preview 略） | 34 个文件 / 375 项成功 / 10 项跳过 / data:check 231 / typecheck、lint、build 均为 exit 0 |

10 项跳过来自 `tests/wuwa/referenceCases.test.ts`：C01–C10 的 `observed` 尚未填入，用例处于等待实测的跳过状态，不构成对照结论。

### 1.2 更早基线（保留备查）

| 时点 | 检查结果 |
|---|---|
| 2026-12-03，`pub/m3-engine` @ `bc1180b`（四项算法合入前） | 30 个文件 / 340 项成功 / 10 项跳过 / data:check 231 / typecheck、lint、build 为 exit 0；preview 该次未跑 |
| 2026-12-02 当时记录 | 工作区 26 个文件 / 325 项成功；干净克隆 29 个文件 / 337 项成功 |

公开分支自包含性另核（`bc1180b` 时已做，文档链接在 `e3af7ce` 上仍存在）：README/HANDOFF/docs 的全部本地链接均可解析；脱敏版机制文档已补入 `pub/m3-engine`（此前只在 `docs/wuwa-mechanisms` 分支，导致公开 README 悬空链接），公开版不含未公开来源链接。本稿合入后需再核一次本地链接。

## 2. 浏览器检查路径（生产产物，2026-12-02 记录，本次未重跑）

| 步骤 | 观察 |
|---|---|
| 首屏 | 10 乘区卡、65 角色台账、2 步明细；标题「拆成 10 个乘区」 |
| 打开加成区抽屉 | 算式块存在（`(1 + …):加成区`），贡献条目 85；Escape 正常关闭 |
| 敌人等级 Stepper | 字段值 91→92 即时变化；总计随之变化 |
| 增益 switch（内层星域） | 总计 1,343,397 → 1,339,901 |
| 衍射抗性 slider → 0.4 | 字段显示 40.0%，总计降至 890,897 量级 |
| 撤销 / 重做 | 状态层 91→92→91→92，正确回退与恢复 |
| 结果对照 | 存两条快照选前/后：`总计 ▼ −754 (−0.3%) / ▼ −2,344 (−0.3%) / ▼ −2,344 (−0.3%)`，方向与百分比正确 |
| 同输入两次快照 | 全 `＝ 0`；localStorage 仅 doc/views/calib，无快照键 |
| 控制台 | 全程零 error / warn |

**采样注意**：主总计数字走 420ms 动画（`useAnimatedNumber`），短等待下读到的文本可能滞后；判断状态是否变化应读非动画字段（如敌人等级字段值）或等待 ≥700ms。该轮曾因此误判「撤销未回退」，经状态层复测排除，非缺陷。

说明：上述路径记录于四项算法合入之前。合入后默认口径与已有直伤结果应保持不变，但新输入控件当时尚未露出，故本表不能当作新控件的检查记录。

## 3. Lighthouse（移动端，navigation，2026-12-02 记录，本次未重跑）

| 类别 | 分数 |
|---|---|
| Accessibility | **100**（修复前 87） |
| Best Practices | **100** |
| SEO | 63 —— `is-crawlable` 失败为**故意**（noindex，v0.1 不推广） |
| Agentic Browsing | 50 —— 不提供 `llms.txt` / `ai-catalog.json`，口径见 decisions.md |

## 4. 性能 trace（冷加载，1x CPU / 无网络节流，2026-12-02 记录，本次未重跑）

| 环境 | LCP | render delay | CLS |
|---|---|---|---|
| dev（5173） | 1006ms | 1000ms | 0 |
| 生产（4173） | **468ms** | 462ms | 0 |

瓶颈为运行时逐份 zod 校验 bundled 数据；已收敛到开发环境（CI 全量校验 + data:check SHA 核对），见 `8d9d912` 与 decisions.md「首屏性能口径」。后续拆分首屏数据块时，LCP 不得差于该 468ms 基线。

## 5. 仍未检查 / 所有者门槛

- **GitHub Actions 无法运行**：`.github/workflows/ci.yml` 已推送，但 run 46823411020 注解为「The job was not started because your account is locked due to a billing issue」。属账号账单门槛，非流水线缺陷；解锁后该流水线即执行六项门禁。在此之前以本地六项门禁（第 1 节）作为替代证据。
- 2026-12-03 未重跑 preview、浏览器路径、Lighthouse 与性能 trace
- C01–C10 游戏内实测对照（M5）；P44/P54、F04、S6、同奏放法、系统性高估定案
- 光噪 / 风蚀 Lv90 已按 D20 部分入库（仍 draft / secondary，待游戏内读数升格）。骇破真实基础值与震谐档位常数仍须游戏内读数或官方公示，仍未入库。4.0 尚未公布官方数值的内容（含恒谐）仍待补
- Cloudflare 认证与实际部署（`gacha-dmg-calc` 是Cloudflare/wrangler 部署项目名，与站点名 GachaDamageCalc 不同，暂不改名），步骤见 `docs/m4-deploy-runbook.md`
- 合并回 `main`
