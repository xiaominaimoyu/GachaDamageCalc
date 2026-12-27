# M4 部署 runbook（所有者执行）

日期：2026-12-02。代码侧已就绪；本文是认证之后的执行步骤与上线前检查单。
**部署是共享状态动作，须由所有者本人执行或明确授权后执行。**

## 0. 前置（所有者）

1. Cloudflare 账号与认证：`npx wrangler login`（浏览器授权）。本机当前无认证，
   `wrangler whoami` 会挂起/失败 —— 这不是代码问题。
2. 部署项目名：即 `wrangler.jsonc` 的 `name`。**不得含「鸣潮」或任何游戏名/商标**。
   当前的 `gacha-dmg-calc` 是Cloudflare/wrangler 部署项目名，与站点名 GachaDamageCalc 不同，暂不改名，本身合规，可直接沿用。
3. 确认发布范围口径：v0.1 最多 50 人、不推广、不收费；站点保持 `noindex,nofollow`
   与 `public/robots.txt` 的 `Disallow: /`。**不要**为 SEO 分数去掉它们。
4. GitHub 账号账单：当前账号因 billing 被锁，Actions 不启动（run 46823411020）。
   解锁后 `ci.yml` 会自动跑六项门禁；在此之前以本地门禁为准。

## 1. 上线前检查单（全部须绿）

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run data:check
npm run build
```

- [ ] 六项全绿；`dist/third-party-notices.txt` 存在（R-4：MIT 版权随产物发布）
- [ ] `dist/index.html` 含 `noindex,nofollow` 与 meta description
- [ ] `dist/robots.txt` 为 `User-agent: * / Disallow: /`
- [ ] `npm run preview` 后浏览器核对：10 乘区、65 角色台账、算式抽屉、结果对照、
      页脚「非官方」声明与第三方许可链接可打开
- [ ] Lighthouse 移动端：无障碍 100、最佳实践 100；`is-crawlable` 失败为故意
- [ ] 冷加载 trace：LCP < 2.5s、CLS ≈ 0（基线 468ms / 0）
- [ ] 页脚非官方措辞已由所有者确认（HANDOFF 未决 6）

## 2. 部署

```sh
npm run build
npx wrangler deploy
```

`wrangler.jsonc` 只有 `assets`（无 Worker 脚本），`not_found_handling` 为
single-page-application。部署后记录版本号与 URL。

## 3. 部署后验证

- [ ] 线上 URL 打开：台账 65 角色、乘区明细与算式正常、零控制台报错
- [ ] `https://<部署项目名>.<账号子域>.workers.dev/third-party-notices.txt` 与 `/robots.txt` 可直接访问
- [ ] 响应头含 CSP（`public/_headers`）；抽查 `style-src 'self'` 生效（无内联 style）
- [ ] 搜索引擎不收录（noindex 生效）；不主动推广

## 4. 回滚

Cloudflare Workers 静态资源保留历史版本：在 dashboard 的 deployments 里回滚到上一版本，
或本地 `git checkout <上一提交> && npm run build && npx wrangler deploy`。
不要 force push 任何分支。

## 5. 之后仍缺（M5，所有者）

- ≥20 条游戏内实测对照（模板见 HANDOFF 第 7 节），先 C01 裁 P44/P54
- F04 结构 A/B、S6 建模、同奏乘区放法、系统性高估原因定案
- 光噪 / 风蚀 Lv90 已按 D20 以社区来源、draft/secondary 部分入库（计算结果只是估计，待游戏内读数升格）。骇破真实基础值与震谐档位常数仍须游戏内读数或官方公示，仍未入库；其余非直伤伤害基础值同样未入库
- 恒谐伤害链已提供；恒谐倍率基数等尚未公布的结算规则，以及尚未公布的角色：等官方公布后再补数据

以上任何一项未定案前，**不得**把里程碑写成验收通过。