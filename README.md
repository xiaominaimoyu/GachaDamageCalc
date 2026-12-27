# GachaDamageCalc
热门二游伤害计算器（首发针对《鸣潮》）。本站为非官方粉丝工具，与游戏发行方无关。计算结果只是估计。v0.1 范围：最多 50 人，不推广、不收费。

纯前端静态站：引擎、游戏插件、数据三层分离。M3 界面与表达层功能已实现（待所有者验收）；
M4 代码侧就绪（构建/许可声明/页脚/无障碍/性能），实际部署待所有者完成 Cloudflare 认证与站名选定；
M5 校准待所有者游戏内实测。任何里程碑不宣称验收通过。

## 功能

- 乘区拆解：每个伤害段按乘区链列出明细、贡献与**可复算算式**（`expr` 协议）
- 结果对照：会话内快照 before/after diff（仅内存，刷新即清空）
- BUFF 条件：面板阈值 / 队伍构成 / 指定角色 / 模态；未生效增益带原因显示
- 伤害机制：注册表驱动乘区链（直伤 / 异常效应 / 偏谐）；非直伤不吃暴击与面板，
  界面有机制徽章与「不含暴击区」提示。**光噪 / 风蚀 Lv90 已按社区来源以 draft/secondary 录入，计算结果只是估计；骇破及其余非直伤基础值仍未入库**
- 数据台账：来源 / 置信度 / 状态 / 版本逐条可见；示例占位数据显式标记

## 数据状态

当前游戏插件已入库 66 个角色，状态 `draft`：3.8 的 65/67 个角色，以及 4.0 第一批的安娜基础档案。
4.0 第一批还收录了魇欲、旧齿，以及血棘权欲之路、心怀明日之誓的 2 件套；数据版本钉仍为 3.8。
安娜技能倍率基数尚未公布，两个套装的 5 件套暂未录入；尚未公布的角色
只做文档占位，不入库。今汐 / 守岸人 / 心为游戏内面板录入的校准基线。
尚未完成 C01–C10 实测对照，计算结果只是估计。来源与面板自检见 `docs/wuwa-m2-data.md`；
机制清单与数据缺口见 `docs/wuwa-damage-mechanisms.md`。

## 结构

| 目录 | 作用 |
|---|---|
| `src/engine/` | 公式引擎：纯 TypeScript，不含游戏名、不 import 游戏插件或数据 |
| `src/schema/` | 数据类型、运行时校验（zod）、导入 JSON 的安全处理 |
| `src/games/<id>/` | 游戏插件（乘区声明、机制注册表、修饰器收集、基础数值解算）。目前只有 `wuwa/` |
| `data/<id>/` | 数据 JSON 与 `manifest.json`（SHA-256） |
| `src/ui/` | 界面，只通过插件与数据访问游戏 |
| `tests/` | 单测，含一个结构与首发游戏插件不同的玩具游戏插件，以及仓库规则测试 |
| `docs/` | 决定记录、代码来源台账、机制清单、M2 数据与校准、M4 runbook |

## 开发

```sh
npm ci
npm test          # Vitest
npm run typecheck # tsc --noEmit
npm run lint      # ESLint
npm run build     # tsc + vite build -> dist/（含第三方许可声明）
npm run dev       # 本地开发服务器
npm run preview   # 预览构建产物
npm run data:manifest   # 重新生成 data/<id>/manifest.json
npm run data:check      # 校验 manifest 与数据文件一致
npm run gate      # 本地门禁：一条命令跑完检查并写可存档日志
```

### 本地门禁

`.github/workflows/ci.yml` 里的六项是 `npm ci`、`typecheck`、`lint`、`test`、`data:check`、`build`。
CI 因账号账单锁定暂不启动，本地用下面这条命令代替，并多跑一步构建产物的核对：

```sh
npm run gate
```

脚本是 `tools/gate.mjs`，按顺序执行：`npm ci`、`typecheck`、`lint`、`test`、`data:check`、`build`、`preview`。
某一步失败也会继续跑完其余步骤，最终以非零退出码结束。若 `build` 失败，`preview` 会标为 skipped，不会对旧的 `dist/` 做探测。

支持在 Linux、macOS 和 WSL 上运行；Windows 原生环境未验证。HTTP 探测使用 Node 自带的 `fetch`，不依赖 curl。

日志写到 `logs/gate-<时间戳>-<短 hash>.log`（`logs/` 已加入 `.gitignore`）。内容包括 commit hash、工作区是否有未提交改动、Node / npm 版本、每步命令、耗时、退出码、`test` 的通过与跳过数，以及汇总「检查结果」。日志会写入本机绝对路径，工作区 dirty 时也会列出未提交的文件名，外发前请先查看。

`preview` 步骤会启动 `vite preview`（绑定 `127.0.0.1`），解析进程输出里的实际地址和端口，只用这个地址发请求。`/` 与 `/index.html` 必须返回 2xx，且正文与 `dist/index.html` 一致；index 引用的每个 `/assets/*` 必须返回 2xx，并且与 `dist` 里对应文件的 SHA-256 一致。超时未打出地址、地址或端口与本次 preview 不符、或内容不一致，都视为失败。这只是构建产物的 HTTP 与内容核对，不能替代 `docs/m4-deploy-runbook.md` 里的浏览器核对。

## 公式状态

公式取自项目方案的整理，**没有经过游戏内实测**。代码中凡取默认值或来源未核实之处，
都有 `// UNVERIFIED:<编号>` 注释，当前为 F03、F04、F09、F11、F13（仅低等级段）、F16、F19、
F26–F30（易伤/最终伤害/效应加深/谐度增幅/机制固定基数）、F31–F40（骇破倍率提升/骇破增伤/骇破链开关；其中 F33–F40 对应九个开关的默认值未核实，见 D22；F39 的当前默认是 `warn`）。受审清单由 `tests/repo/rules.test.ts` 守护。

## 部署

Cloudflare Workers 静态资源，配置见 `wrangler.jsonc`（无 Worker 脚本，只有 `assets`）。
站名是占位值，由站点所有者自定（不得含游戏名）。仓库中不放令牌或账号信息。
认证后的执行步骤与上线前检查单见 `docs/m4-deploy-runbook.md`。
站点保持 `noindex` 与 `robots.txt Disallow: /`（v0.1 最多 50 人、不推广、不收费）。

## 分支

工作分支 `feat/m3-ui`；
公开子集 `pub/m3-engine`；
机制清单脱敏公开版 `docs/wuwa-mechanisms`。合并回 `main` 由所有者判定。

## 许可

代码使用 MIT 许可，见 `LICENSE`。数据文件的许可暂不确定。数据由个人整理，部分用 wiki 核对，
来源见各记录的 `sources`，仅供参考。运行时依赖许可随站点发布：`public/third-party-notices.txt`。