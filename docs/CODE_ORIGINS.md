# 代码来源台账

规则（方案 4.3）：任何借用都要登记仓库、提交和许可证；默认一行都不抄，只读结构。

## 借用的第三方代码

无。截至 2026-11-28（UTC+8）没有从任何项目复制代码、数据表或文字。

- 公式按方案对公式行（F01…）的描述，用自己的话和自己的代码实现。
- 测试数据是虚构的中性数字。
- 没有使用解包数据、游戏美术、图标、音频或官方文本。
- 没有复制 wiki 的文字或数值表。
- 没有使用 AGPL、GPL、非商业、仅供查看或无许可证的代码。

## 依赖（npm）

2026-11-28（UTC+8）用 `npx license-checker-rseidelsohn --summary` 检查 `package-lock.json` 对应的依赖树（含开发依赖，共 207 个包，不含根包）：

| 许可证 | 个数 |
|---|---|
| MIT | 166 |
| Apache-2.0 | 17 |
| ISC | 9 |
| BSD-2-Clause | 8 |
| BSD-3-Clause | 3 |
| BlueOak-1.0.0 | 3 |
| Python-2.0 | 1 |

进入构建产物的运行时依赖只有 `react`、`react-dom`、`scheduler`、`zod`，均为 MIT。

不在"MIT / ISC / BSD / Apache-2.0"字面清单里的只有两种，都是宽松许可证，且只在开发时使用，不进入构建产物：

- BlueOak-1.0.0：`minimatch`、`lru-cache`、`@isaacs/nonrecursive-glob-match`（ESLint、jsdom 的依赖）。
- Python-2.0：`argparse`（ESLint 的依赖）。

构建工具选用 Vite 7 + Vitest 4 + ESLint 9，不用更新的 Vite 8 / Vitest 5 / ESLint 10：Vite 8 依赖 `lightningcss`（MPL-2.0）；`eslint-plugin-react-hooks` 7 依赖 `@babel/core`，进而依赖 `caniuse-lite`（CC-BY-4.0 数据）。二者都不在宽松许可证清单里，所以退回到旧一代版本。Vite 7 下不使用 React 插件（JSX 由 esbuild 编译，按 `tsconfig.json` 的 `react-jsx` 设置），代价是开发服务器没有 React 热更新。
