# GachaDamageCalc
热门二游伤害计算器（首发鸣潮）

纯前端静态站：引擎、游戏插件、数据三层分离。目前处于本地开发阶段（里程碑 M0、M1）。

## 示例数据声明

仓库里所有角色、武器、声骸套装的数值都是**示例数据，非游戏数值**（数据文件中标记为 `placeholder: true`，来源类型为 `placeholder`，状态为 `draft`）。真实数值在里程碑 M2 由使用者在游戏内观察后录入。

## 结构

| 目录 | 作用 |
|---|---|
| `src/engine/` | 公式引擎：纯 TypeScript，不含游戏名、不 import 游戏插件或数据 |
| `src/schema/` | 数据类型、运行时校验（zod）、导入 JSON 的安全处理 |
| `src/games/<id>/` | 游戏插件（乘区声明、修饰器收集、基础数值解算）。目前只有 `wuwa/` |
| `data/<id>/` | 数据 JSON 与 `manifest.json`（SHA-256） |
| `src/ui/` | 界面，只通过插件与数据访问游戏 |
| `tests/` | 单测，含一个结构与鸣潮不同的玩具游戏插件 |
| `docs/` | 决定记录、代码来源台账 |

## 开发

```sh
npm ci
npm test          # Vitest
npm run typecheck # tsc --noEmit
npm run lint      # ESLint
npm run build     # tsc + vite build -> dist/
npm run dev       # 本地开发服务器
npm run data:manifest   # 重新生成 data/<id>/manifest.json
npm run data:check      # 校验 manifest 与数据文件一致
```

## 公式状态

公式取自项目方案的整理，**没有经过游戏内实测**。代码中凡取默认值或来源未核实之处，都有 `// UNVERIFIED:<编号>` 注释，当前为 F03、F04、F09、F11、F13（仅低等级段）、F16、F19。

## 部署

Cloudflare Workers 静态资源，配置见 `wrangler.jsonc`（无 Worker 脚本，只有 `assets`）。其中的站名是占位值，由站点所有者之后自定。仓库中不放令牌或账号信息。

## 许可

代码使用 MIT 许可，见 `LICENSE`。数据文件的许可暂不确定。数据由个人整理，部分用 wiki 核对，来源见各记录的 `sources`，仅供参考。
