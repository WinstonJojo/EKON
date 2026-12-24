# EKON 阿根廷四场景逐回合详细关卡设计与手感验证稿（v1.0）

> **定位**：紧接 [EKON_史实场景扩容与长回合节奏构想方案_v1.1.md](file:///e:/桌面/经济小组作业/游戏设计/游戏性设计/EKON_史实场景扩容与长回合节奏构想方案_v1.1.md) 的**可执行单国样板规格书**，直接对齐 `game/src/engine/types.ts`（62 张正式牌池）与 `argentinaCampaign.ts` 最新接口（含 `historicalEventCardIds`、`EnemyRegimeCardId`、两步工程与 Ekon Land 沙盒隔离）。  
> **实施前置条件**：待工作区正在进行的 **18 张扩展新卡引擎合入**（`cards.ts` 补齐 18 卡、`reducer.ts` 补齐 `GuardStat`/`enemyOngoing`/`ongoing_rate` 及三大轻量钩子、`tsc --noEmit` 绿灯）完成后，即可按本文档一键落入代码并实机试玩验证手感。

---

## 一、阿根廷四场景总览与「可击溃线性保护」参数表

| 场景 | 历史区间 | 回合数 | 初始三围 (`CT / FS / RO`) | 主危机 Boss 与主攻属性 | 初始 `P₀` | 每回合线性注压 `ΔP` | 总压力预算 | 化解阈值 `targetP` | 失控红线 `maxControlP` | 预期通关 / 极限击溃窗口 |
| :---: | :--- | :---: | :---: | :--- | :---: | :--- | :---: | :---: | :---: | :--- |
| **S1** | `1946–1990` | **6T（长）** | `48 / 48 / 46` | 通胀失控（`CT`） | **68** | `0 / +15 / +18 / +20 / +22 / +25` | `168` | `≤ 18` | `> 28` | 常规 T6 化解；高阶构筑 T4–T5 可压穿 `P = 0` |
| **S2** | `1991–2002` | **5T（长）** | `46 / 46 / 46` | 银行挤兑与违约（`FS`） | **64** | `0 / +16 / +19 / +22 / +25` | `146` | `≤ 16` | `> 27` | 常规 T5 化解（含 Route A/B）；高阶 T4 可压穿 `P = 0` |
| **S3** | `2007–2023` | **4T（中）** | `46 / 44 / 46` | 汇控失血与付息滞胀（`CT`） | **58** | `0 / +18 / +21 / +24` | `121` | `≤ 16` | `> 26` | 常规 T4 化解；拆体制＋连招 T3 可压穿 `P = 0` |
| **S4** | `2023.12–2026` | **3T（短）** | `38 / 42 / 48` | 恶性通胀惯性与衰退阵痛（`CT`） | **52** | `0 / +20 / +24` | `96` | `≤ 14` | `> 24` | 常规 T3 冲刺收官；零赤字乘算 T2–T3 爆发击溃 `P = 0` |

> **线性保护校验要点**：
> 1. **为何每回合可压 P 能力与总压力预算匹配？** 在现役+18 新卡环境下，玩家每回合消灭 2 张普通敌方约自然削减 `14–22 P`（含基础击杀 `4 P` + 额外击杀奖 `4–6 P` + 溢出溅射），加上穿透/两步工程爆发（`12–16 P`）与「零赤字法案」（`10–18 P`），单回合有效压 P 均值约 `22–28 P`。因此：
>    - S1（6 回合，总压 `168`，目标 `≤ 18`）需累计削减 `≥ 150 P`（均值 `25.0 P/回合`），T1–T2 绝不会误杀早泄，T4–T5 引擎成型后高手可实打实压穿 `P = 0`！
>    - S2（5 回合，总压 `146`，目标 `≤ 16`）需累计削减 `≥ 130 P`（均值 `26.0 P/回合`），货币局 2/2 爆发（`-14 P` + 全敌 12 伤）与智利浮动制（`-16 P`）成为节奏锚点！
>    - S3（4 回合，总压 `121`，目标 `≤ 16`）需累计削减 `≥ 105 P`（均值 `26.2 P/回合`），围绕破除敌方体制（硬通货荒/滞胀螺旋）展开高爽感反打！
>    - S4（3 回合，总压 `96`，目标 `≤ 14`）需累计削减 `≥ 82 P`（均值 `27.3 P/回合`），起手 `CT 38 / RO 48` 还原 2023 年底 211.4% 残局，靠「紧急行政令 + 零赤字法案」打出短局休克爆发！

---

## 二、逐场景、逐回合可执行脚本蓝图

> 字段说明：
> - **敌方波次（`spawnEnemyIds` + `spawnEnemyRegimeId`）**：常规敌方占敌方 5 格，敌方体制占 `enemyOngoing` 槽（需用「休克调价」或「马克币改」等移除）；
> - **史实手牌（`historicalHand`）**：固定 5 张，兼顾史实还原与反事实对照牌；
> - **史实高亮（`historicalEventCardIds`）**：带 `★` 的为该时间窗真实发生的历史政策/负面牌（触发新版牌面史实高亮），无 `★` 的为跨国对照/反事实政策；
> - **里程碑（`milestoneCardIds`）**：标明随机/演示模式下本回合必保的关键牌。

---

### 场景 1（S1 · **6 回合长局旗舰**）：财政主导与恶性通胀（1946–1990）

- **初始三围**：`CT 48 / FS 48 / RO 46` ｜ **初始 `P = 68`** ｜ **化解 `≤ 18` / 失控 `> 28`**
- **禁用牌（`bannedOrLockedCardIds`）**：`ar2_currency_board`、`ar2_corralito`、`ar2_sovereign_default`、`gl_zero_deficit_anchor`（1991 货币局、2001 冻结违约与 2024 零赤字改革在本阶段尚未出现）
- **核心节奏弧线**：`T1 建制铺垫（CT）→ T2 休克滞胀（CT/RO）→ T3 银行倒闭侧袭（FS/RO）→ T4 外债与议会拉锯（FS/RO）→ T5 奥币两步工程冲刺（CT）→ T6 3,079% 终局总清算（全维）`

| 回合 | 时间窗 & 史实数据 | 线性 `ΔP` | 宏观冲击 (`shock`) | 敌方波次 + 体制 | 史实 5 张手牌（`★` = 史实事件牌） | 里程碑与手感设计意图 |
| :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **T1** | `1946–1972`<br>1970 年首次换币去 2 个零 | `+0` | `ms:+1, dlf:+1` | `em_fiscal_deficit`<br>`em_credit_downgrade` | `ar1_bcra_nationalize`★<br>`ar1_price_commission`★<br>`gl_deficit_print`★<br>`gl_price_control`★<br>`intl_germany_rentenmark` | **铺垫拍**：体验「央行国有化」增伤与「物价专委」护盾，亦可反事实抢拍「地租马克」提前遏制赤字 |
| **T2** | `1973–1976`<br>1976 年通胀 444% | `+15` | `piE:+8, md:-1, rp:+2` | `em_wage_price_spiral`<br>`em_supply_bottleneck`<br>+ 体制 `em_regime_stagflation` | `ar1_rodrigazo_adjust`★<br>`gl_tax_bureau`★<br>`gl_price_control`★<br>`gl_forward_guidance`<br>`intl_brazil_urv` | **破体制爽点拍**：首次激活「休克调价」移除敌方复利体制「滞胀螺旋」并全屏扫 10 伤，击杀「供给断链」立回 `RO +5` 稳住实体血线 |
| **T3** *(新切)* | `1978–1981`<br>1980 年 BIR 破产牵连逾 70 家机构 | `+18` | `res:-4, dep:-4, bad:+6, rp:+2` | `em_margin_call`<br>`em_credit_crunch` | `gl_reserve_pool`★<br>`gl_ela_window`★<br>`gl_fx_intervene`★<br>`gl_clearing_house`<br>`gl_reserve_release` | **中段侧袭与呼吸拍（FS/RO）**：借 1980 BIR 银行倒闭潮切换主攻轴至 `FS` 与护盾；玩家可用「准备金池/央银清算所」抗住或用「逆周期释储」抢在「追保爆仓」碎盾前引爆反杀！ |
| **T4** *(新切)* | `1982–1984`<br>1983 年再削 4 零（累计去 6 零） | `+20` | `dlf:+2, slf:-1, rp:+3` | `em_debt_spiral_core`<br>`em_sovereign_debt`<br>`em_policy_gridlock` | `gl_debt_restructure`★<br>`gl_fiscal_austerity`★<br>`gl_deficit_print`★<br>`gl_emergency_decree`<br>`intl_germany_kfw` | **连斩续航拍**：用「债务展期」一枪 20 伤秒掉「债务挤出潮」母体连带清抛盘，再用单点清掉 11 HP「议会僵局」白嫖返还 +1 政策行动，大幅缓解长局疲劳！ |
| **T5** | `1985–1988`<br>1985 年通胀 672%（换币去 3 零） | `+22` | `piE:+5, res:-2, dep:-2` | `em_fiscal_deficit`<br>`em_panic_rumor`<br>`em_capital_strike` | `ar1_austral_plan`★<br>`gl_price_control`★<br>`gl_fx_intervene`★<br>`gl_rate_hike`★<br>`ar1_indep_charter_draft` | **两步工程起飞拍**：「奥币计划」正式登场！玩家可先以「央行章程法」废除「央行国有化」解开计数暂停，配合「产业停摆」拆除，让奥币计划稳步迈向 2/2 爆发 |
| **T6** | `1989–1990`<br>1989 年通胀约 3,079%（7 月单月 196.6%） | `+25` | `piE:+15, md:-2, res:-3, dep:-3` | `em_parallel_dollar`<br>`em_shadow_mint`<br>`em_vulture_fund` | `curse_black_fx`★<br>`ar1_plan_bonex`★<br>`gl_deficit_print`★<br>`ar1_indep_charter_draft`★<br>`intl_germany_dm_reform` | **终局清算拍**：T5 下场的「奥币计划」本回合末引爆 `CT +12 / P -12`（若 T1–T5 配合得当甚至可提前在 T5 压穿 `P = 0`）；「定存换债」清全负面扫场完成收官 |

---

### 场景 2（S2 · **5 回合长局**）：美元货币局兴衰、挤兑与主权违约（1991–2002）

- **初始三围**：`CT 46 / FS 46 / RO 46` ｜ **初始 `P = 64`** ｜ **化解 `≤ 16` / 失控 `> 27`**
- **禁用/受限说明**：货币局法案在场期间依法锁死 `gl_deficit_print`、`gl_rate_hike`、`gl_ela_window`；本阶段牌池排除 `ar1_bcra_nationalize`、`gl_zero_deficit_anchor`
- **核心节奏弧线**：`T1 硬锚立制 → T2 1995 龙舌兰 18% 存款流失纯 FS 压力考（货币局 2/2 落地！）→ T3 1998–2000 巴西贬值通缩 RO 衰退＋金融装甲 → T4 2001 挤兑与 Route A/B 分叉 → T5 2001.12–2002.2 围栏违约/浮动退出决战`

| 回合 | 时间窗 & 史实数据 | 线性 `ΔP` | 宏观冲击 (`shock`) | 敌方波次 + 体制 | 史实 5 张手牌（`★` = 史实事件牌） | 里程碑与手感设计意图 |
| :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **T1** | `1991–1994`<br>1994 年末通胀 3.9% | `+0` | `slf:+1, dlf:+2` | `em_sovereign_debt`<br>`em_flight_wave` | `ar2_currency_board`★<br>`gl_reserve_pool`★<br>`gl_clearing_house`<br>`gl_deficit_print`<br>`intl_brazil_urv` | **硬锚立制拍**：落子「货币局法案」（1/2）与「准备金池 / 央银清算所」，体会立法锁死赤字印钞前的最后一次窗口 |
| **T2** *(拆出)* | `1995`<br>1995 Q1 银行存款骤降约 18% | `+16` | `res:-5, dep:-5, rp:+2` | `em_bank_run_mob`<br>`em_margin_call` | `gl_fx_intervene`★<br>`gl_fiscal_austerity`★<br>`gl_reserve_release`<br>`gl_forward_guidance`<br>`intl_swiss_swap_line` | **龙舌兰纯 FS 压力考**：直面 1995 挤兑与「追保爆仓」碎盾威胁；同时 T1 货币局在本回合末达成 **2/2「硬通货定锚」**（全敌 12 伤 + `P -14`），完美复刻阿根廷硬扛龙舌兰危机后的短暂凯歌！ |
| **T3** *(拆出)* | `1998–2000`<br>1999 年通缩 −1.2%（年末 −1.8%） | `+19` | `dlf:+2, slf:-1, rp:+2` | `em_capital_strike`<br>`em_contagion_core`<br>`em_fiscal_deficit` | `ar2_imf_blindaje`★<br>`gl_fiscal_austerity`★<br>`gl_debt_restructure`★<br>`intl_chile_copper_fund`<br>`gl_ela_window` | **巴西贬值通缩衰退拍**：汇率不能贬、央行不能降息（`gl_ela_window` 遭锁），敌方「产业停摆」直击 `RO`；用「金融装甲」超上限叠盾并用「债务展期」稳定局势 |
| **T4** | `2001 (Q1–Q3)`<br>2001 年存款流失约 20%，物价 −1.5% | `+22` | `res:-6, dep:-6, slf:-2, rp:+3` | `em_bank_run_mob`<br>`em_debt_spiral_core`<br>`em_credit_downgrade` | `ar2_patacones`★<br>`gl_debt_restructure`★<br>`gl_emergency_decree`★<br>`intl_chile_float`<br>`intl_sweden_securum` | **Route A / B 命运分叉拍**：走史实（Route A）拍出「地方代用券」与「大换债/债务展期」苦撑；走改革（Route B）用「智利浮动制」替换货币局并提前 1 步完成「有序浮锚」，同步拍出「瑞典坏账银行」清零不良资产！ |
| **T5** | `2001.12–2002.2`<br>2002 年 GDP −10.9%、通胀 41% | `+25` | `slf:-2, rp:+4, piE:+4` | `em_speculative_attack`<br>`em_vulture_fund`<br>`em_contagion_core`<br>+ 体制 `em_regime_dollar_squeeze` *(仅 Route A)* | **Route A**：`curse_patacon`★ / `ar2_corralito`★ / `ar2_sovereign_default`★ / `ar2_pesification_shock`★ / `gl_reserve_pool`<br>**Route B**：`gl_debt_restructure` / `gl_fx_intervene` / `intl_swiss_ela` / `gl_rate_hike` / `gl_capital_control` | **终局决战拍**：Route A 在「硬通货荒」与千亿违约风暴中以「存款冻结令 + 主权违约 + 比索化法令」破局惨胜；Route B 无「硬通货荒」压制，借浮动汇率、加息与瑞士央行兜底体面收官 |

---

### 场景 3（S3 · **4 回合经典中局 · 新增**）：外汇枷锁、统计失真与央行付息通胀（2007–2023）

- **初始三围**：`CT 46 / FS 44 / RO 46` ｜ **初始 `P = 58`** ｜ **化解 `≤ 16` / 失控 `> 26`**
- **通胀映射器**：拟新增 `ARGENTINA_MODERN_MAPPER`（平滑适配 `20%–220%` 当代高通胀区间，`CT = 46` 对应约 `25%`，`CT = 15` 对应约 `215%`）
- **禁用牌**：`ar2_currency_board`、`ar1_bcra_nationalize`、`ar1_austral_plan`（1991 货币局与 20 世纪旧体制不再进入现代牌池）
- **核心特色**：全面展现 **18 张扩展新卡的机制碰撞**——以「硬通货荒」演绎净外储跌负、以「滞胀螺旋（`ongoing_rate` 复利）」演绎 LELIQ 高息票据滚雪球发钞，同时首次让「铜价稳定基金」「货币政策委员会」「央行货币互换」「马克币改」在现代汇控困境中大显身手！

| 回合 | 时间窗 & 史实数据 | 线性 `ΔP` | 宏观冲击 (`shock`) | 敌方波次 + 体制 | 史实 5 张手牌（`★` = 史实事件牌） | 里程碑与手感设计意图 |
| :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **T1** | `2007–2010`<br>官方 CPI 长期低报，仅约民间一半 | `+0` | `ms:+1, piE:+4, rp:+2` | `em_panic_rumor`<br>`em_fiscal_deficit`<br>`em_supply_bottleneck` | `gl_price_control`★<br>`gl_deficit_print`★<br>`gl_tax_bureau`★<br>`gl_clearing_house`<br>`intl_chile_copper_fund` | **大宗商品繁荣的岔路口**：史实走「价格管制 + 赤字印钞」透支顺差；反事实可抓住机遇拍出「铜价稳定基金（`ongoing_rate`）」克制印钞吃满 4→6→9→12 复利续航！ |
| **T2** | `2011–2015`<br>2013.2 遭 IMF 正式谴责（G20 首个） | `+18` | `slf:-2, res:-4, rp:+3` | `em_parallel_dollar`<br>`em_vulture_fund`<br>+ 体制 `em_regime_dollar_squeeze` | `gl_capital_control`★<br>`curse_black_fx`★<br>`intl_swiss_swap_line`★<br>`gl_debt_restructure`★<br>`intl_germany_dm_reform` | **外汇枷锁（El Cepo）与秃鹫基金**：敌方展开「硬通货荒」体制，同时 2014 秃鹫基金跨境追债；史实用「资本管制」堵死负面渗入＋「央行货币互换」补外储短板，或用「马克币改」直接拆体制反攻 |
| **T3** | `2016–2019`<br>2018 年签 IMF 570 亿美元救援协议 | `+21` | `slf:-2, res:-5, dep:-4, rp:+4` | `em_flight_wave`<br>`em_margin_call`<br>`em_credit_crunch` | `ar2_imf_blindaje`★<br>`gl_policy_committee`★<br>`gl_rate_hike`★<br>`gl_capital_control`★<br>`gl_forward_guidance` | **短暂退控与 2018 资本骤停**：借「货币政策委员会（+1 政策 / 0 机构）」体验 2016–2018 央行独立通胀目标制的高频操作，应对「追保爆仓 + 信贷冰封」与 570 亿 IMF 援助压力 |
| **T4** | `2020–2023`<br>2023 年 CPI 211.4%，基准利率 133% | `+24` | `ms:+3, piE:+16, res:-6, dlf:+2` | `em_debt_spiral_core`<br>`em_wage_price_spiral`<br>`em_shadow_mint`<br>+ 体制 `em_regime_stagflation` | `curse_black_fx`★<br>`gl_rate_hike`★<br>`gl_fiscal_austerity`★<br>`intl_swiss_swap_line`★<br>`intl_germany_dm_reform` | **LELIQ 付息雪球终局**：敌方开启「滞胀螺旋（复利 RO 流失 + RO 卡加费）」与「债务挤出潮」，复现萨金特-华莱士“高息发债反促发钞”困局；玩家需拆体制、断债务母体并将压力压至 `≤ 16` |

---

### 场景 4（S4 · **3 回合紧凑短局 · 新增**）：零赤字休克与去通胀重锚（2023.12–2026）

- **初始三围**：`CT 38 / FS 42 / RO 48` *(精准还原 2023.12 换届时高通胀残血、外储负值但尚存调整余地的起点)* ｜ **初始 `P = 52`** ｜ **化解 `≤ 14` / 失控 `> 24`**
- **通胀映射器**：拟新增 `ARGENTINA_DISINFLATION_MAPPER`（使 `CT 38 → 65` 直观映射单月急降与年度 CPI 从 `211% → 118% → 31.5%` 的去通胀实绩曲线）
- **核心特色**：**「零赤字法案（`gl_zero_deficit_anchor`）」主场舞台！** 把《阿根廷研报》表 1-3「零赤字改革三阶段」做成极度干脆利落的 3 回合高强度休克冲刺关，测试玩家对新机制卡（紧急行政令、前瞻指引、逆周期释储、零赤字法案、马克币改）的极限连携爽感！

| 回合 | 时间窗 & 史实数据 | 线性 `ΔP` | 宏观冲击 (`shock`) | 敌方波次 + 体制 | 史实 5 张手牌（`★` = 史实事件牌） | 里程碑与手感设计意图 |
| :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **T1** | `2023.12–2024.6`<br>单月 CPI 由 25.5% 降至 12 月 2.7% | `+0` | `dlf:-2, piE:-4, rp:+2` | `em_policy_gridlock`<br>`em_capital_strike`<br>+ 体制 `em_regime_stagflation` | `gl_zero_deficit_anchor`★<br>`gl_emergency_decree`★<br>`gl_fiscal_austerity`★<br>`intl_germany_dm_reform`<br>`intl_germany_kfw` | **休克止血与议会搏杀拍**：面对 2024 初「滞胀螺旋 + 议会僵局 + 产业停摆」，用「紧急行政令（1 机构换 2 政策 + 伤害 +3）」先秒 11 HP「议会僵局」白嫖返 1 政策，再接「财政紧缩 / 零赤字法案」打出开局连斩！ |
| **T2** | `2024.7–2025.7`<br>2024 年 CPI 117.8%，2025 年 GDP +4.4% | `+20` | `ms:-2, piE:-8, slf:+1` | `em_debt_spiral_core`<br>`em_supply_bottleneck`<br>+ 体制 `em_regime_dollar_squeeze` | `gl_forward_guidance`★<br>`gl_debt_restructure`★<br>`intl_swiss_swap_line`★<br>`gl_clearing_house`★<br>`intl_chile_float` | **拆弹央行付息负债拍**：0 耗「前瞻指引」半价润滑 + 加速「智利浮动制」工程进度，用「债务展期」秒杀「债务挤出潮」拆掉准财政隐患，同时用「央银清算所 / 央行货币互换」抬高濒危指标 |
| **T3** | `2025.4–2026`<br>2025 年 CPI 31.5%（2026.11 单月 1.5%） | `+24` | `res:+8, slf:+2, piE:-6` | `em_speculative_attack`<br>`em_flight_wave`<br>`em_vulture_fund` | `gl_zero_deficit_anchor`★<br>`ar2_imf_blindaje`★<br>`gl_reserve_release`★<br>`gl_fx_intervene`★<br>`gl_forward_guidance`★ | **解绑汇控与零赤字核爆收官拍**：IMF 200 亿 EFF 到账（「金融装甲」叠盾）遇解禁汇控后的投机抛压，借工程累计进度 + 「前瞻指引」半价打出「零赤字法案」高额乘算穿透与「逆周期释储」盾爆，轰穿 `P = 0` 提前击溃或稳压 `≤ 14` 完胜！ |

---

## 三、阿根廷四场景手感验证（Playtest & Telemetry）验收清单

待 18 张新卡落地后，实施阿根廷四场景时将通过以下 6 项硬指标做自动化与人工双轨验证：

1. **可变阶段引擎架构校验**：`StageNumber` 扩为 `1 | 2 | 3 | 4`，新增 `getCountryStages(country)` 辅助函数（阿根廷返回 `[1,2,3,4]`，德国/津巴布韦暂保持 `[1,2]` 零破坏），`PhaseTransitionModal` 与 `OutcomeModal` 自动识别是否存在下一阶段 `stage + 1`。
2. **跨阶段继承（R8）断层保护**：`S1 → S2`、`S2 → S3`、`S3 → S4` 均支持「按新阶段开局」或「带入继承」；继承时对明显属于上一个历史纪元的互斥旧体制（如将 `ar1_bcra_nationalize` 带入 S3/S4 或将 `ar2_currency_board` 带入 S3/S4）给出清晰退场处理，保留三围指标、机构奖励与滞留负面牌。
3. **长局线性保护数值验证（`blindClicker.test.ts` & `verify.ts`）**：
   - **盲点随机点击基准**：S1（6T）与 S2（5T）不出现无脑连点即轻松完胜（保持策略含金量），同时也不出现因长度拉长导致开局必死；
   - **战术 AI 验证**：S1–S4 全部达成 `clean_victory`，且至少 2 个场景（含 1 个长局如 S1/S2 与短局 S4）可实证触发 `P = 0` `CRISIS_SHATTERED` 提前击溃；
   - **史实脚本路线**：4 场景全部 18 回合均跑通预告与真实结算 100% 字节级一致，且 S1/S2 的 T1–T2 在常规手牌下不会意外误杀 `P = 0`。
4. **选关界面（`CountrySelectView.tsx`）4 页签无遮挡验证**：为阿根廷档案夹右侧支持动态 4 索引页签切换（德国/津巴布韦仍优雅渲染 2 页签），验证 1280×800 及 1920×1080 分辨率下标签不重叠、不裁切。
5. **现代低/去通胀图表可读性**：验证 S3（25%→211%）与 S4（211%→31.5%）在右侧 AP 宏观看板上的模拟曲线与历史参考线比例自然，无指数爆炸撑破纵轴。
6. **实机体验聚焦点（供您亲测手感）**：
   - S1（6T）中段 T3（1980 银行倒闭）→ T4（1982 债务＋议会僵局返动）是否成功打破“连打 6 回合枯燥感”？
   - S2（5T）把 1995 龙舌兰危机单切出来后，货币局 2/2 落地的节奏是否明显比旧版 4T 更顺？
   - S3（4T）对抗「硬通货荒」「滞胀螺旋」敌方体制的破局爽感是否到位？
   - S4（3T）作为休克冲刺终章，与 S1（6T）长局并排体验时，长短节奏反差是否鲜明过瘾？
