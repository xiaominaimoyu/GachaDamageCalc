# M3 验证记录（2026-12-02）

本文登记本轮端到端验证的命令输出与浏览器实测证据。**验证不等于验收**：
里程碑是否通过由所有者判定（HANDOFF 文首与第 10 节）。

环境：Windows，Node 24，Vite 8 / Vitest 5；浏览器经 chrome-devtools 连接，
生产产物由 `npm run preview`（localhost:4173）提供，隔离上下文避免污染本机存储。

## 1. 六项门禁

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过（无输出） |
| `npm run lint` | 通过（无输出） |
| `npm test` | 30 文件 / **340 通过** / 10 skipped（`pub/m3-engine` @ `bc1180b`，2026-12-03 复跑） |
| `npm run data:check` | ok `data/wuwa/manifest.json`（231 文件） |
| `npm run build` | 通过；产物 index 145kB / vendor 309kB / data 1638kB（gzip 38.7/93.5/149）；2026-12-03 在 `bc1180b` 复跑仍通过（data 块超 500kB 警告依旧） |
| `npm run preview` + 浏览器 | 见第 2 节（2026-12-02 记录；2026-12-03 未复跑 preview） |
| 干净克隆 `pub/m3-engine` @ `bc1180b` + `npm ci` + 五项（preview 略） | 30 文件 / 340 通过 / 10 skipped / data:check 231 / typecheck、lint、build 通过（2026-12-03，exit 0） |

2026-12-02 当时记录（更早基线，测试随后有增加）：工作区 26 文件 / 325 通过；干净克隆 29 文件 / 337 通过。

公开分支自包含性另核：README/HANDOFF/docs 的全部本地链接均可解析；
脱敏版机制文档已补入 `pub/m3-engine`（此前只在 `docs/wuwa-mechanisms` 分支，
导致公开 README 悬空链接），公开版不含未公开来源链接。

## 2. 浏览器 golden path（生产产物）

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

**采样注意**：主总计数字走 420ms 动画（`useAnimatedNumber`），短等待下读到的文本可能滞后；
判定状态是否变化应读非动画字段（如敌人等级字段值）或等待 ≥700ms。本轮曾因此误判
「撤销未回退」，经状态层复测排除，非缺陷。

## 3. Lighthouse（移动端，navigation）

| 类别 | 分数 |
|---|---|
| Accessibility | **100**（修复前 87） |
| Best Practices | **100** |
| SEO | 63 —— `is-crawlable` 失败为**故意**（noindex，v0.1 不推广） |
| Agentic Browsing | 50 —— 不提供 `llms.txt` / `ai-catalog.json`，口径见 decisions.md |

## 4. 性能 trace（冷加载，1x CPU / 无网络节流）

| 环境 | LCP | render delay | CLS |
|---|---|---|---|
| dev（5173） | 1006ms | 1000ms | 0 |
| 生产（4173） | **468ms** | 462ms | 0 |

瓶颈为运行时逐份 zod 校验 bundled 数据；已收敛到 DEV（CI 全量校验 + data:check SHA 核对），
见 `8d9d912` 与 decisions.md「首屏性能口径」。

## 5. 仍未验证 / 所有者门槛

- **GitHub Actions 无法运行**：`.github/workflows/ci.yml` 已推送，但 run 46823411020 注解为
  「The job was not started because your account is locked due to a billing issue」。
  属账号账单门槛，非流水线缺陷；解锁后该流水线即执行六项门禁。
  在此之前以本地六项门禁全绿（第 1 节）作为替代证据。
- C01–C10 游戏内实测对照（M5）；P44/P54、F04、S6、同奏放法、系统性高估定案
- 非直伤机制真实基数（效应/震谐/骇破）；恒谐/露希尔/安娜 4.0 数据
- Cloudflare 认证与站名（M4 实际部署），步骤见 `docs/m4-deploy-runbook.md`
- 合并回 `main`