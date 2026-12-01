# 角色导入台账（wiki 数值层 · 首批，2026-12-01）

来源：库街区 WIKI 共鸣者目录（catalogueId 1105，67 条）。首批 6 个攻击倍率角色：长离 / 忌炎 / 吟霖 / 卡卡罗 / 安可 / 炽霞。基础数值取角色统计的 8 个突破点（1/20/40/50/60/70/80/90），其间等级由引擎线性插值**估计**（界面与校验均标注）；技能倍率取 Lv1–10 表，复合表达式按行合计；共鸣链只建模无歧义子句。

| 角色 | id | 属性 | 武器 | 突破点 | 技能 | 链 | 被动 |
|---|---|---|---|---|---|---|---|
| 安可 | char.an-ke | fusion | rectifier | 8 | 4 | 6 | 1 |
| 长离 | char.chang-li | fusion | swiftblade | 8 | 4 | 6 | 4 |
| 炽霞 | char.chi-xia | fusion | pistols | 8 | 4 | 6 | 1 |
| 忌炎 | char.ji-yan | aero | broadblade | 8 | 4 | 6 | 4 |
| 卡卡罗 | char.ka-ka-luo | electro | broadblade | 8 | 4 | 6 | 1 |
| 吟霖 | char.yin-lin | electro | rectifier | 8 | 4 | 6 | 4 |

## 未建模（待补）

- 延奏技能无 Lv1–10 伤害表（多为增益而非伤害段），未建技能记录。
- 行级招式（如重击「焚身以火」）的倍率提升无法映射到表级技能 id，未建 mvChanges；对应子句已 defer。
- 含状态机 / 转化比例 / 标记条件的子句未建模。

共 28 条 defer，明细见 `.wiki-cache/characters-deferred.json`（gitignore）。

剩余 61 个角色按每批 8–12 个后续扩充；复跑 `node tools/wiki-fetch.mjs --catalogue 1105` 后编辑 `tools/wiki-import-characters.mjs` 的 BATCH 表再 `--write`，最后 `npm run data:manifest`。
