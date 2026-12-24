# ASSETS.md — 3D 资产、桌面道具、交互与材质索引

> 适用工程：`游戏设计/game/`。坐标以游戏空间为准（`+X` 向右、`+Y` 向上、`+Z` 朝玩家），单一坐标信源为 [`src/scene/spatialAnchors.ts`](src/scene/spatialAnchors.ts)。
> 所有 `props_*` 图集由 [`src/scene/deskProps.ts`](src/scene/deskProps.ts) 按套共享单个 `MeshStandardMaterial`（`statues`/`dealer` 启用 `litByCandle`，`dealer` 额外启用 `BEACON` 宏）。

## 1. 桌面道具索引表

| 道具 / 节点名 | Blender 脚本与函数 | 导出 `.glb` / 贴图（`public/assets/models/`） | React 组件（`src/scene/`） | `spatialAnchors.ts` 锚点 / 旋转缩放 / 碰撞盒 | 交互作用与快捷键 |
| --- | --- | --- | --- | --- | --- |
| **指标仪表盒与底座**<br>`box_body`, `box_screen`, `box_bulb`, `riser_ct`, `riser_fs` | `scripts/build_props.py`<br>`meter_box()`, `card_cabinet()`, `crate()` | `props_statues.glb`<br>`props_statues_{base,normal,orm}.webp` | `VitalPedestals.tsx`<br>(`PedestalBase`) | `STATUE_LAYOUT.{CT,FS,RO}`，统一 `PEDESTAL_SCALE=0.68`；底座合并盒 `[1.43, riserH+0.5, 1.04]` | 点击切至指标特写；特写下连点 3 次触发震动与音效 |
| **CT 通胀控制蜡烛**<br>`candle_holder`, `candle_body`, `candle_top`, `cut_preview_ring` | `scripts/build_props.py`<br>`tallow_candle()` | 同上 `props_statues.*` | `VitalPedestals.tsx`<br>(`CTCandleProp`) | `STATUE_LAYOUT.CT` `[-4.82, 0.62, -1.92]`，`riserHeight=0.62`，`rotY=0.12`；挂点 `[0,0.72,-0.07]`；蜡身盒 `[0.78,0.98,0.57]` | 展示 CT 剩余量与出牌代价预览环 |
| **FS 金融稳定金库箱**<br>`vault_cage` | `scripts/build_props.py`<br>`strongbox()` | 同上 `props_statues.*` | `VitalPedestals.tsx`<br>(`FSVaultProp`) | `STATUE_LAYOUT.FS` `[-5.18, 0.32, 0.0]`，`riserHeight=0.32`，`rotY=0.20`；笼体盒 `[1.0,0.76,0.68]` | 展示 FS（金条随数值增减） |
| **RO 实体产出工厂**<br>`factory_body`, `flywheel`, `window_group_01..12`, `factory_skylight_glass` | `scripts/build_props.py`<br>`works()` | 同上 `props_statues.*` | `VitalPedestals.tsx` (`ROFactoryProp`) + `FactoryActivity.tsx` | `STATUE_LAYOUT.RO` `[-5.2, 0.0, 1.94]`，`riserHeight=0.0`，`rotY=0.28`；厂房盒 `[1.01,0.62,0.52]` + 烟囱 `[0.34,0.59,0.33]` | 飞轮转速与 13 扇窗灯随产出动态变化 |
| **敌方危机压力钟**<br>`clock_case` | `scripts/props_desk.py`<br>`clock_case()` | `props_desk.glb`<br>`props_desk_{base,normal,orm}.webp` | `CrisisFlipBar3D.tsx` | `ANCHOR_POSITIONS.enemyHq` `[-0.1, 0.02, -2.2]`，`scale=1.08`；碰撞盒 `[2.12, 1.06, 0.88]` | 悬停显示提示；可作敌方总部目标或点击检视 |
| **压力钟珐琅标牌**<br>`tag_body`, `tag_face` | `scripts/props_console.py`<br>`tag()` | `props_console.glb`<br>`props_console_{base,normal,orm}.webp` | `ClockTags3D.tsx` | 挂于钟顶 `[0.36+i*0.5, roofY, 0.06]`，`scale=1.2`（`NOOP_RAYCAST`） | 显示 `化解 ≤targetP` / `失控 >maxControlP` |
| **银行家绿罩台灯**<br>`lamp`, `lamp_lining`, `lamp_bulb`, `lamp_chain` | `scripts/props_desk.py`<br>`work_lamp()` | `props_desk.*` | `BankersLamp.tsx` | `ANCHOR_POSITIONS.bankerLamp` `[5.75, 0.0, -2.9]`，`rotY=-0.78`，`scale=1.08`；拉链盒 `[0.29,0.73,0.29]` @ `[0.346,1.07,0.48]` | 点击拉链开关台灯（触发摆动动画） |
| **玩家央行铭牌舱门**<br>`hq_plate`, `hq_hit_ring`, `hq_emblem_core` | `scripts/props_desk.py`<br>`bank_plate()` | `props_desk.*` | `DeskEnvironment.tsx` | `ANCHOR_POSITIONS.playerHq` `[-0.1, 0.0, 2.85]`（光束 `playerHqBeam` `[-0.1,0.18,2.85]`，电缆口 `[-1.38,0.1,2.81]`） | 受击红环震波与徽记发光反馈（无拾取） |
| **ENACTED 印章**<br>`stamp` | `scripts/props_desk.py`<br>`stamp()` | `props_desk.*` | `EnactedStamp3D.tsx` | `ANCHOR_POSITIONS.stampRest` `[4.6, 0.02, -1.06]`，`rotY=-0.25`，`scale=0.85`（`NOOP_RAYCAST`） | 政策打出时飞至目标盖章并留红/蓝印环 |
| **桌面杂物**<br>`clutter`, `unit_socket` | `scripts/props_desk.py` `table()`<br>`scripts/build_props.py` `shade()` | `props_desk.*`<br>`props_desk_shade.webp` | `DeskEnvironment.tsx`<br>(`DeskClutter`) | 阴影贴片 `[-0.1, 0.0185, 0.225]` / `[14.46, 8.13375]`（含碎纸机接触阴影） | 点桌面边缘切总览/俯视 |
| **手牌碎纸机**<br>`shredder_body`, `shredder_roller_front/back`, `shredder_scraps`, `shredder_lamp`, `shredder_counter` | `scripts/props_shredder.py`<br>`shredder()` 及子函数 | `props_shredder.glb`<br>`props_shredder_{base,normal,orm}.webp` | `Shredder3D.tsx` | `ANCHOR_POSITIONS.shredder` `[5.56, 0.0104, 0.18]`，`rotY=-0.26`，`scale=1.02`；碰撞盒 `[1.38,1.06,1.04]` | 点击或按 **`[D]`** 进入碎牌模式（粉碎不需要的手牌，**不可撤回**）；正面滚轮窗实时显示 `手牌数 / 上限` |
| **结算刀闸控制台**<br>`console_body`, `console_lever`, `console_sign`, `console_labels`, `console_policy` | `scripts/props_console.py`<br>`body()`, `lever()`, `screens()`, `console()` | `props_console.*` | `SettleConsole3D.tsx` | `ANCHOR_POSITIONS.settleConsole` `[3.72, 0.0, 2.92]`（窄屏左移 `≤0.42`），`rotY=-0.28`，`scale=0.92`；本体盒 `[1.46,0.96,1.04]`，拉杆盒 `[0.46,0.98,0.30]` | 拉闸结束回合 **`[E]` / `Enter`**（致死局按住 `0.65s`）；灯珠显示机构/政策余量 |
| **自动发牌机**<br>`dealer_base`, `dealer_pawl`, `dealer_head`, `dealer_lamp`, `dealer_wheel`, `dealer_feeder`, `dealer_deck`, `dealer_deck_face`, `dealer_counter`, `dealer_roller_low/top` | `scripts/props_dealer.py`<br>`dealer()` 及子函数 | `props_dealer.glb`<br>`props_dealer_{base,normal,orm}.webp` | `CardDealer3D.tsx` | `DEALER_POS` `[-3.5, 0, -3.2]`（`src/scene/cardDealer.ts`）；结算框 `SETTLEMENT_ZONE_BOUNDS.dealer` `[-4.1,-3.8]..[-2.9,-2.6]` | 无点击交互；按 `cardDealer` 帧状态转头、俯仰、滚轮出牌与红/橙灯警示 |
| **本回合电报**<br>程序化四折纸面（无 `.glb`） | `scripts/build_held_things.py` (`wire`)<br>`scripts/cut_held_things.py` | `public/assets/site/telegram.webp`<br>`telegram_bare.webp` | `Telegram3D.tsx` | `ANCHOR_POSITIONS.telegram` `[-2.92, 0.027, 2.07]`，`TELEGRAM_SIZE=[1,0.75]`，`TELEGRAM_TURN=-6.2°`，俯视 `TELEGRAM_LEAN` | 点击或按 **`[B]`** 俯身展开 `TelegramReader` |

> `clutter` 内含静态子件：`mat_and_tape`, `bundle`, `roll`, `oil_can`, `pencil_tin`, `key_ring`, `money`, `switch_box`, `cables`, `mug`, `bill_spike`, `ink_pad`, `date_stamp`。

### 配套空间 / 角色 / 卡牌模型（`src/scene/tablePictures.tsx` `MODELS` 预加载）

| 模型文件（`public/assets/models/`） | 烘焙/来源脚本 | 贴图文件 | 消费组件 | 关键锚点 / 说明 |
| --- | --- | --- | --- | --- |
| `desk_environment.glb` | 早期管线 `build_blender_assets.py` | 内嵌材质 | `DeskEnvironment.tsx` | 桌体、地图（`argentina_map_mesh`）与 `quota_lamp_*` |
| `card_entity_3d.glb` | 早期管线 `build_blender_assets.py` | 内嵌材质（含 `mat_card_back`） | `Card3D.tsx`, `CardDealer3D.tsx`, `BlackMistBoss.tsx` | 3D 实体牌壳；5 槽位 `SLOT_COLUMNS_X=[-2.48,-1.29,-0.1,1.09,2.28]`，`ENEMY_ROW_Z=-0.8`，`PLAYER_ROW_Z=1.0` |
| `back_room.glb` | `scripts/build_back_room.py` | `back_room_{main,red,tube}.webp` | `BackRoom.tsx` | 地下金库大厅背景，多光源光照烘焙后运行时混合 |
| `enemy_banker.glb` | `scripts/build_banker.py` | `banker_{main,red,eyes}.webp` | `BlackMistBoss.tsx` | `ANCHOR_POSITIONS.shadowEnemyRoot` `[-0.1, -1.78, -5.45]`；预览牌 `enemyPreviewCard` `[3.65, 2.38, -3.35]` |
| `banker_arm.glb` | `scripts/build_arms.py` + `build_banker.py` | `banker_arm_{main,red}.webp` | `BlackMistBoss.tsx` + `bankerArms.ts` | 右臂布料解算模型，运行时镜像驱动左右臂 |
| `banker_hand_{left,right}.glb` | `scripts/build_gloves.py` | `banker_glove{,_normal}.webp` | `BlackMistBoss.tsx` + `bankerDeal.ts` | 25 骨骼皮手套（源自 `enemy_hand_*.glb` MIT 骨架） |

- **战区其余常用锚点**：右侧羊皮纸账条 `PARCHMENT_LEDGER_BOUNDS` `{ centerX: 3.56, centerZ: 0.02, width: 1.12, depth: 3.84, y: 0.036 }`；手牌扇形 `HAND_CENTER_X = -0.35`，`defaultHandOrigin = [0, 1.32, 5.75]`。
- **保留的源/遗留 `.glb`**（未被 `tablePictures.tsx` 预加载）：`enemy_hand_{left,right}.glb`（MIT 骨架源）、`enemy_black_mist_hat.glb`（眼镜来源），以及旧版 `enacted_stamp.glb`、`pedestal_quantized.glb`、`player_hq_crest.glb`、`vital_ct_candle.glb`、`vital_fs_vaultbox.glb`、`vital_ro_factory.glb`。

## 2. 核心交互入口速查

| 交互能力 | 状态 / Action / 回调函数 | 快捷键 | 所在文件与关键入口 |
| --- | --- | --- | --- |
| **碎牌模式（碎纸机）** | `discarding` / `toggleDiscard` / `DISCARD_CARD` | **`D`** 或点击桌面右侧碎纸机（随后按 `1–9/0` 或点击手牌；`Esc` 取消，**不可撤回**） | 状态与键盘监听：`src/App.tsx`（L274 `useState(false)`、L1524 `toggleDiscard`、L1820 监听）；3D 交互：`src/scene/Shredder3D.tsx`；引擎：`src/engine/types.ts` L1073、`src/engine/reducer.ts` L5135；视图：`src/scene/HandArc3D.tsx`、`src/components/BattleHudOverlay.tsx`、`src/components/WebGLFallback.tsx` |
| **经济图表板** | `handleToggleClipboard` / `effectiveClipboardOpen` | **`C`**（或右侧 `< 经济图表` 抽屉标签 / 菜单） | 状态与开关：`src/App.tsx`（L1161 `handleToggleClipboard`、L1857 监听）；UI：`src/components/APClipboard.tsx`、`src/components/PauseMenu.tsx`、`src/components/BattleHudOverlay.tsx`（独立放大弹窗：`src/components/ChartZoomModal.tsx`） |
| **撤回已出政策** | `undoSelecting` / `handleClickUndoCard` / `handleSelectUndoPolicy` / `UNDO_PLAYED_POLICY` | **`Z`**（切俯视后点击高亮牌；`Esc` 取消） | 状态与回调：`src/App.tsx`（L275、L1283、L1325、L1834 监听）；引擎：`src/engine/reducer.ts` L5138；高亮：`src/scene/HandArc3D.tsx`（`UNDO_CARD_UID`）、`src/scene/BattlefieldSlots.tsx`、`src/scene/DeskEnvironment.tsx`（账条边框变橙） |
| **结算拉杆** | `SettleConsole3D` / `armed` / `settling` / `lethal` / `handleEndTurn` / `END_TURN` | **`E` / `Enter`**（致死局按住 `0.65s`） | 3D 交互与按键：`src/scene/SettleConsole3D.tsx`（L332–364、L500–556）；装配条件：`src/scene/BankerDeskScene.tsx` L1134；回调：`src/App.tsx` L1734 `handleEndTurn`；引擎：`src/engine/reducer.ts` L5141 |
| **本回合电报** | `Telegram3D` / `openBriefing` / `readingTelegram` | **`B`**（打开/放下）或点击桌面电报 | 3D 纸面：`src/scene/Telegram3D.tsx`；俯身阅读：`src/components/TelegramReader.tsx`（capture `B` 关闭）；排版：`src/components/TelegramSheet.tsx`、`telegramFace.ts`；入口：`src/App.tsx` L732 `openBriefing`、L1862 监听 |
| **镜头与通用键位** | `cameraMode` / `handleStepBack` / `handleResetStage` / `sequencer.skipAll()` | `W/↑` 俯视、`S/↓` 总览、`Tab` 切换、`Esc` 返回/菜单、`R` 重置、`Space` 跳动画、`1–9/0` 选手牌 | `src/scene/BankerDeskScene.tsx` L735–768（镜头键位）；`src/App.tsx` L1798–1888（全局键位） |

## 3. 统一美术风格与材质速查（`scripts/prop_kit.py`）

- **美学基调**：地下金库战情室暗调工业风（Chiaroscuro 明暗对比 + 旧化烤漆钢板 + 铁锈/烟垢）。`prop_kit.Nodes` 使用 `K = 6.0` 缩小噪声频域以适配桌面尺幅，基础锈色（`RUST_DARK`/`RUST_MID`/`RUST_HOT`）与烟垢（`SOOT`）复用自 `build_back_room.py`。
- **贴图烘焙通道**：`bake()` 输出 `*_base.webp`（sRGB）、`*_orm.webp`（线性半分辨率：`R=AO`、`G=Roughness`、`B=Metalness`）、`*_normal.webp`（线性切线法线）；`live*` 节点由 `split_live()` 拆离不烘焙。

| 材质名 | 函数 | 基准色（线性 RGB） | 关键参数 | 典型道具 / 部位 |
| --- | --- | --- | --- | --- |
| `olive` | `painted` | `(0.108, 0.112, 0.070)` | `wear=0.62, rust=0.55` | 仪表盒壳、控制台机身、保险笼框、发牌机机身 |
| `grey` | `painted` | `(0.150, 0.150, 0.134)` | `wear=0.60, rust=0.60, gloss=0.46` | 索引柜、压力钟壳体、回合灯盒、发牌机料斗 |
| `black` | `painted` | `(0.021, 0.020, 0.019)` | `wear=0.46, rust=0.30, gloss=0.50` | 仪表盘内衬、铭牌底、电缆压头、字模刻度 |
| `red` | `painted` | `(0.270, 0.030, 0.018)` | `wear=0.56, rust=0.45, gloss=0.36` | 拉杆红握把、油壶、开关护板、红铅笔 |
| `cream` | `painted` | `(0.420, 0.370, 0.250)` | `wear=0.52, rust=0.50, gloss=0.34` | 控制台告示底板、发牌机铭牌、箱号牌 |
| `hazard` | `painted` | `(0.420, 0.250, 0.030)` + 黑斜条 `0.98` | `wear=0.66, rust=0.45, gloss=0.45` | 压力钟底座、控制台前唇/刀闸框、发牌机齿圈 |
| `green` | `painted` | `(0.016, 0.082, 0.040)` | `wear=0.46, gloss=0.17, grime=0.45` | 台灯搪瓷罩、加法机机身、工厂灯泡 |
| `white` | `painted` | `(0.560, 0.510, 0.400)` | `wear=0.44, gloss=0.18, grime=0.55` | 搪瓷杯、压力钟珐琅吊牌、警示牌底 |
| `steel` | `bare` | `(0.150,0.142,0.128)`–`(0.360,0.345,0.310)` | `rust=0.42, rough=0.42, metal=0.9` | 边框、螺丝、支架、护栏、齿轮、铁笼网 |
| `bright` | `bare` | `(0.300,0.290,0.265)`–`(0.560,0.545,0.500)` | `rust=0.22, rough=0.30, grime=0.5` | 刀闸铜片、钢尺、锁环、转轴、开关拨杆 |
| `iron` | `bare` | `(0.040,0.037,0.034)`–`(0.105,0.098,0.088)` | `rust=0.45, rough=0.62, metal=0.55` | 铸铁底座、央行舱门、烟囱、工厂梁架、飞轮 |
| `rust` | `bare` | `(0.085,0.060,0.044)`–`(0.200,0.150,0.110)` | `rust=0.95, rough=0.66, metal=0.5` | 工厂锈板、烟囱筒、铁轨、管道、翻斗车 |
| `tin` | `bare` | `(0.120,0.116,0.108)`–`(0.300,0.290,0.268)` | `rust=0.62, rough=0.50, metal=0.6` | 蜡烛托盘、铅笔罐、印泥盒、锯齿屋面、水塔 |
| `brass` | `bare` | `(0.150,0.086,0.026)`–`(0.430,0.270,0.090)` | `rust=0.16, rough=0.38, grime=0.85` | 挂锁、铭牌、刀闸电极夹、硬币、钥匙、铭文 |
| `wood` | `plain` | `(0.042,0.027,0.016)`–`(0.158,0.106,0.064)` | `rough=0.78, scale=1.5, relief=0.8` | 运输木箱、火柴梗、枕木、小木箱 |
| `handle` | `plain` | `(0.036,0.016,0.008)`–`(0.115,0.052,0.024)` | `rough=0.42, scale=1.8, spec=0.5` | 印章漆木柄、加法机摇把、发牌机飞轮手柄 |
| `rubber` | `plain` | `(0.010,0.010,0.010)`–`(0.026,0.025,0.023)` | `rough=0.66, scale=5.0, grime=0.4` | 机脚垫、电缆、传动皮带、发牌滚轮 |
| `mat` | `plain` | `(0.024,0.025,0.020)`–`(0.043,0.044,0.035)` | `rough=0.78, scale=0.55, grime=0.35` | 左侧指标仪表区桌面垫布 |
| `concrete` | `plain` | `(0.060,0.056,0.049)`–`(0.170,0.160,0.140)` | `rough=0.90, scale=2.4, relief=0.7` | 工厂台基、窗台与压顶线脚 |
| `brick` | `brick` | `(0.066,0.026,0.017)`–`(0.205,0.078,0.046)` | `rough=0.92`（灰缝/垂流污渍） | 工厂砖墙 |
| `coal` | `plain` | `(0.006,0.006,0.006)`–`(0.020,0.019,0.018)` | `rough=0.55, scale=9.0, relief=1.0` | 煤堆、灯座暗孔、蜡芯、火柴头 |
| `wax` | `plain` | `(0.315,0.012,0.016)`–`(0.635,0.044,0.032)` | `rough=0.40, scale=0.9, spec=0.5` | CT 红色脂蜡烛身、融蜡池与流痕 |
| `ash` / `cigar` / `coffee` | `plain` | 烟灰 `(0.090..0.300)` / 雪茄 / 咖啡 `(0.006..0.012)` | `rough=0.95 / 0.85 / 0.10` | 桌面预留烟灰与咖啡液面 |
| `string` / `tape` | `plain` | 麻绳 `(0.100..0.260)` / 胶带 `(0.028..0.072)` | `rough=0.95 / 0.72` | 案卷捆绳、木箱绳柄、滚轮防滑条 |
| `dymo` | `plain` | `(0.130,0.012,0.009)`–`(0.215,0.020,0.014)` | `rough=0.34, scale=2.0, spec=0.5` | `ALARM` / `PRESSURE` / `170 V` / `POLICY` 压印带 |
| `marking` | `plain` | `(0.150,0.092,0.012)`–`(0.390,0.260,0.045)` | `rough=0.78, grime=0.9` | 垫布角标胶带、`KEEP HANDS CLEAR` 警示条 |
| `ink` | `plain` | `(0.090,0.006,0.005)`–`(0.210,0.014,0.010)` | `rough=0.36, grime=0.7, spec=0.5` | 印泥盒海绵与印章底垫 |
| `ivory` / `bakelite` | `plain` | 象牙 `(0.400..0.600)` / 电木 `(0.012..0.034)` | `rough=0.40 / 0.34, spec=0.5` | 加法机按键、控制台刀闸绝缘座 |
| `letters` / `engraving` | `plain` | 浮雕字 `(0.420..0.620)` / 雕版 `(0.024..0.074)` | `rough=0.60 / 0.85` | 凸字标签、钞票凹版纹路 |
| `paper` / `typed` / `till` | `paper` | 泛黄 `(0.190..0.420)` / 打字纸 / 账条 `(0.330..0.500)` | `rough=0.92`（`typed`/`till` 含文本行） | 案卷纸芯、抽屉标签、加法机纸条 |
| `folder` / `blueprint` / `notes` | `paper` | 牛皮 `(0.090..0.215)` / 蓝图 `(0.016..0.100)` / 钞绿 `(0.078..0.180)` | `rough=0.92` | 案卷封皮、蓝图卷筒、纸币砖 |
| `live` / `live_red` / `live_warm` / `live_dark` | `glow` | 米白 / 红 `(1,0.1,0.04)` / 暖橙 `(1,0.52,0.16)` / 黑 | 不烘焙，单独拆 node | 仪表盘面、警示泡、灯罩内胆、窗灯、发牌计数 |

### 现役视觉审核稿参考路径

- [`../游戏性设计/视觉审核稿_V4/V4.2_敌方危机数值雕像_对调三视图.jpg`](../游戏性设计/视觉审核稿_V4/V4.2_敌方危机数值雕像_对调三视图.jpg) — 敌方危机压力钟结构与对调三视图基准
- [`../游戏性设计/视觉审核稿_V5/V5.0_地下金库背景_三视图空间设计.jpg`](../游戏性设计/视觉审核稿_V5/V5.0_地下金库背景_三视图空间设计.jpg) — 地下金库空间布局三视图
- [`../游戏性设计/视觉审核稿_V5/V5.1_地下金库_第一人称纯空间视角效果图.jpg`](../游戏性设计/视觉审核稿_V5/V5.1_地下金库_第一人称纯空间视角效果图.jpg) — 第一人称纯空间光影参考
- [`../游戏性设计/视觉审核稿_V5/V5.2_地下金库_第一人称对坐氛围效果图.jpg`](../游戏性设计/视觉审核稿_V5/V5.2_地下金库_第一人称对坐氛围效果图.jpg) — 第一人称对坐整体氛围与明暗基准
- [`../游戏性设计/视觉审核稿_V6/V6.1_手牌碎纸机_三视图设计.jpg`](../游戏性设计/视觉审核稿_V6/V6.1_手牌碎纸机_三视图设计.jpg) — 右侧手牌碎纸机（直驱内嵌马达、`SHREDDER` 金属铭牌、`手牌数/上限` 滚轮计数与焊丝网碎纸篮）定稿三视图
