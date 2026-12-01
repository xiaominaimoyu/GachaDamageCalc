# 角色导入台账（wiki 数值层 · 第 1–2 批，2026-12-01）

来源：库街区 WIKI 共鸣者目录（catalogueId 1105，67 条）。已导入 16 个（第 1 批 6 + 第 2 批 10），均为攻击倍率角色；倍率基准按技能文本探测（无 HP/DEF 基准表述时按 ATK）。基础数值取角色统计 8 突破点（1/20/40/50/60/70/80/90），其间等级由引擎线性插值**估计**；技能倍率取 Lv1–10 表（兼容 Lv.1 表头），复合表达式按行合计；共鸣链只建模无歧义子句，倍率提升映射到表级技能 id。

| 角色 | id | 属性 | 武器 | 突破点 | 技能 | 链 | 被动 |
|---|---|---|---|---|---|---|---|
| 安可 | char.an-ke | fusion | rectifier | 8 | 4 | 6 | 1 |
| 长离 | char.chang-li | fusion | swiftblade | 8 | 4 | 6 | 4 |
| 炽霞 | char.chi-xia | fusion | pistols | 8 | 4 | 6 | 1 |
| 椿 | char.chun | havoc | swiftblade | 8 | 4 | 6 | 1 |
| 菲比 | char.fei-bi | spectro | rectifier | 8 | 4 | 6 | 1 |
| 弗洛洛 | char.fu-luo-luo | havoc | rectifier | 8 | 4 | 6 | 4 |
| 忌炎 | char.ji-yan | aero | broadblade | 8 | 4 | 6 | 4 |
| 卡卡罗 | char.ka-ka-luo | electro | broadblade | 8 | 4 | 6 | 1 |
| 坎特蕾拉 | char.kan-te-lei-la | havoc | rectifier | 8 | 4 | 6 | 4 |
| 珂莱塔 | char.ke-lai-ta | glacio | pistols | 8 | 4 | 6 | 4 |
| 露帕 | char.lu-pa | fusion | broadblade | 8 | 4 | 6 | 4 |
| 洛可可 | char.luo-ke-ke | havoc | gauntlets | 8 | 4 | 6 | 1 |
| 相里要 | char.xiang-li-yao | electro | gauntlets | 8 | 4 | 6 | 1 |
| 吟霖 | char.yin-lin | electro | rectifier | 8 | 4 | 6 | 4 |
| 赞妮 | char.zan-ni | spectro | gauntlets | 8 | 4 | 6 | 2 |
| 折枝 | char.zhe-zhi | glacio | rectifier | 8 | 4 | 6 | 4 |

## 未建模（待补）

- 延奏技能无 Lv1–10 伤害表（多为增益而非伤害段），未建技能记录。
- 共鸣回路 / 行级招式（如重击「焚身以火」、回路「一日花」）的倍率提升无法映射到表级技能 id，未建 mvChanges。
- 含状态机 / 转化比例 / 标记条件 / 免疫打断的子句未建模。

共 139 条 defer，明细见 `.wiki-cache/characters-deferred.json`（gitignore）。

剩余 48 个角色按每批 8–12 个后续扩充；HP/DEF 倍率角色（守岸人/渊武/桃祈等）需逐个核实 scalesWith，不能默认 atk。复跑 `node tools/wiki-fetch.mjs --catalogue 1105` 后编辑 `tools/wiki-import-characters.mjs` 的 BATCH 表再 `--write`，最后 `npm run data:manifest`。
