# 角色导入台账（wiki 数值层 · 第 1–3 批，2026-12-01）

来源：库街区 WIKI 共鸣者目录（catalogueId 1105，67 条）。已导入 28 个（第 1 批 6 + 第 2 批 10 + 第 3 批 12）。倍率基准**只**按倍率单元格后缀判定（`%防御`→def、`%生命`→hp，否则 atk）；描述文本不可靠（HP 消耗代价也提「生命上限」，如丹瑾）。基础数值取角色统计 8 突破点，其间等级由引擎线性插值**估计**；技能倍率取 Lv1–10 表（兼容 Lv.1 表头），复合表达式按行合计；共鸣链只建模无歧义子句。

| 角色 | id | 属性 | 武器 | 基准 | 突破点 | 技能 | 链 | 被动 |
|---|---|---|---|---|---|---|---|---|
| 安可 | char.an-ke | fusion | rectifier | atk | 8 | 4 | 6 | 1 |
| 白芷 | char.bai-zhi | glacio | rectifier | hp | 8 | 4 | 6 | 0 |
| 长离 | char.chang-li | fusion | swiftblade | atk | 8 | 4 | 6 | 4 |
| 炽霞 | char.chi-xia | fusion | pistols | atk | 8 | 4 | 6 | 1 |
| 椿 | char.chun | havoc | swiftblade | atk | 8 | 4 | 6 | 1 |
| 丹瑾 | char.dan-jin | havoc | swiftblade | atk | 8 | 4 | 6 | 1 |
| 菲比 | char.fei-bi | spectro | rectifier | atk | 8 | 4 | 6 | 1 |
| 弗洛洛 | char.fu-luo-luo | havoc | rectifier | atk | 8 | 4 | 6 | 4 |
| 忌炎 | char.ji-yan | aero | broadblade | atk | 8 | 4 | 6 | 4 |
| 鉴心 | char.jian-xin | aero | gauntlets | atk | 8 | 4 | 6 | 4 |
| 卡卡罗 | char.ka-ka-luo | electro | broadblade | atk | 8 | 4 | 6 | 1 |
| 卡提希娅 | char.ka-ti-xi-ya | aero | swiftblade | hp | 8 | 4 | 6 | 3 |
| 坎特蕾拉 | char.kan-te-lei-la | havoc | rectifier | atk | 8 | 4 | 6 | 4 |
| 珂莱塔 | char.ke-lai-ta | glacio | pistols | def | 8 | 4 | 6 | 4 |
| 凌阳 | char.ling-yang | glacio | gauntlets | atk | 8 | 4 | 6 | 1 |
| 露帕 | char.lu-pa | fusion | broadblade | atk | 8 | 4 | 6 | 4 |
| 洛可可 | char.luo-ke-ke | havoc | gauntlets | atk | 8 | 4 | 6 | 1 |
| 莫特斐 | char.mo-te-fei | fusion | pistols | atk | 8 | 4 | 6 | 1 |
| 秋水 | char.qiu-shui | aero | pistols | atk | 8 | 4 | 6 | 1 |
| 散华 | char.san-hua | glacio | swiftblade | atk | 8 | 4 | 6 | 1 |
| 桃祈 | char.tao-qi | havoc | broadblade | def | 8 | 4 | 6 | 0 |
| 维里奈 | char.wei-li-nai | spectro | rectifier | atk | 8 | 4 | 6 | 1 |
| 相里要 | char.xiang-li-yao | electro | gauntlets | atk | 8 | 4 | 6 | 1 |
| 秧秧 | char.yang-yang | aero | swiftblade | atk | 8 | 4 | 6 | 1 |
| 吟霖 | char.yin-lin | electro | rectifier | atk | 8 | 4 | 6 | 4 |
| 渊武 | char.yuan-wu | electro | gauntlets | def | 8 | 4 | 6 | 0 |
| 赞妮 | char.zan-ni | spectro | gauntlets | atk | 8 | 4 | 6 | 2 |
| 折枝 | char.zhe-zhi | glacio | rectifier | atk | 8 | 4 | 6 | 4 |

## 未建模（待补）

- 延奏技能无 Lv1–10 伤害表（多为增益而非伤害段），未建技能记录。
- 共鸣回路 / 行级招式的倍率提升无法映射到表级技能 id，未建 mvChanges。
- 含状态机 / 转化比例 / 标记条件 / 免疫打断的子句未建模。
- HP/DEF 基准角色的面板公式形式沿用 F03（UNVERIFIED），与 ATK 同形假设未经实测。
- 角色统计 ≥20 级表含「突破前/突破后」双列且数值带千分位逗号：取**突破后**列并去逗号；个别单元格 wiki 留空（如桃祈 基础防御@40 突破后为 `&nbsp;`），该突破点**不臆造**，由插值覆盖。

共 208 条 defer，明细见 `.wiki-cache/characters-deferred.json`（gitignore）。

剩余 36 个角色（含 8 漂泊者变体）按每批 8–12 个后续扩充。复跑 `node tools/wiki-fetch.mjs --catalogue 1105` 后编辑 `tools/wiki-import-characters.mjs` 的 BATCH 表再 `--write`，最后 `npm run data:manifest`。
