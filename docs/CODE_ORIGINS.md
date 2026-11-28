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

2026-11-28（UTC+8）用 `npx license-checker-rseidelsohn --excludePrivatePackages --summary` 检查 `package-lock.json` 对应的依赖树（含开发依赖，共 223 个包，不含根包）：

| 许可证 | 个数 |
|---|---|
| MIT | 177 |
| Apache-2.0 | 18 |
| ISC | 11 |
| BSD-2-Clause | 8 |
| BSD-3-Clause | 3 |
| BlueOak-1.0.0 | 3 |
| MPL-2.0 | 2 |
| CC-BY-4.0 | 1 |

进入构建产物的运行时依赖只有 `react`、`react-dom`、`scheduler`、`zod`，均为 MIT（`--production` 结果：MIT 4）。

不在"MIT / ISC / BSD / Apache-2.0"字面清单里的，全部只在开发或构建时使用，不进入构建产物，也没有被修改：

- BlueOak-1.0.0（宽松许可证）：`minimatch`、`lru-cache`、`@isaacs/nonrecursive-glob-match`（ESLint、jsdom 的依赖）。
- MPL-2.0：`lightningcss` 及其平台二进制包（Vite 8 的依赖）。
- CC-BY-4.0（数据）：`caniuse-lite`（经 `eslint-plugin-react-hooks` 7 → `@babel/core` → `browserslist`）。

MPL-2.0 与 CC-BY-4.0 两项随 Vite 8 升级引入，仅开发与构建时使用，不进入构建产物；用户选择的是升级本身，没有对这两个许可证单独表态（见 `docs/decisions.md`）。
