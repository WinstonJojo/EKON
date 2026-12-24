# AGENTS.md — 工作区工程地图（EKON / AP Macro Unit 4）

> 本文件面向 AI 协作者与开发者，提供工作区定位、目录禁区与常用入口速查。
> 3D 桌面道具、交互状态与材质色板详见 [`游戏设计/game/ASSETS.md`](游戏设计/game/ASSETS.md)。

## 1. 目录速查

| 路径 | 定位与职责 | 是否现役 |
| --- | --- | --- |
| `游戏设计/game/` | **现役 3D 桌面卡牌游戏**（Vite + React 18 + R3F / Three.js + TS + Tailwind） | 现役 |
| `游戏设计/game/src/engine/` | 纯逻辑引擎、状态机 (`reducer.ts`)、类型 (`types.ts`)、战役与单元测试 | 现役 |
| `游戏设计/game/src/scene/` | R3F 3D 场景、道具组件、`spatialAnchors.ts` 单一坐标信源、`deskProps.ts` | 现役 |
| `游戏设计/game/src/components/` | HUD、卡片检视、电报阅读器 (`TelegramReader`)、`APClipboard` 等 2D 覆层 | 现役 |
| `游戏设计/game/src/sequencer/` | 演出节拍编排 (`beatCompiler.ts`, `useActionSequencer.ts`, `pacing.ts`) | 现役 |
| `游戏设计/game/src/data/` | 场景配置、训练关、开场影片、图文清单 (`artManifest.ts`, `*.json`) | 现役 |
| `游戏设计/game/src/audio/` | 音效与配乐调度 (`AudioDirector.ts`, `BgmEngine.ts`) | 现役 |
| `游戏设计/game/scripts/` | Blender 建模/烘焙、贴图切片、音频生成与 GLB 打包脚本 | 现役 |
| `游戏设计/game/public/assets/` | 已导出运行资产：`models/`（GLB + WebP）、`art/`、`audio/`、`film/`、`fonts/`、`site/` | 现役 |
| `游戏设计/游戏性设计/` | 规则书、动效/镜头/关卡规范文档，以及 `视觉审核稿_V4/`、`视觉审核稿_V5/` | 现役 |
| `研究档案/` | 四国（阿根廷/智利/德国/瑞士）经济学研报与史料档案 | 现役 |
| `展示内容/` | 演讲稿、PPT、图表集、Excel 工作簿及 `草稿/` 展示交付物 | 现役 |
| `游戏设计/index.html` | 项目档案门户与游戏本地入口页面 | 现役 |
| `启动_EKON.bat` / `启动_EKON.command` | Windows / macOS 本地静态服务一键启动器（优先读取 `游戏设计/game/dist/`） | 现役 |
| `【2026】AP Macroeconomics Unit 4 Project(3).pdf` | 原始项目任务书与评分量表（唯一要求准绳） | 参考 |
| `README.md` / `LICENSES.md` | 项目概览、部署说明与第三方开源/素材署名 | 参考 |
| `game/`（根目录） | 早期遗留空壳目录（仅含旧依赖与空 `scripts/`），**勿误作现役工程** | 遗留 |

## 2. 禁止递归扫描的目录

检索或枚举文件时，**严禁递归扫描**以下目录（体量大且为构建/依赖/工具缓存，会污染上下文）：

- `node_modules/`（含 `游戏设计/game/node_modules/`、`game/node_modules/`）
- `dist/`（含 `游戏设计/game/dist/`、`game/dist/`）
- `tmp/`
- `.officecli/`

同时建议跳过 `__pycache__/`、`.agents/` 缓存与 `.gitignore` 排除的历史备份/废弃渲染（`_backup_original_models/`、`release/`、`描述/`、`视觉审核稿_Round2/`、`视觉审核稿_V3/`、`视觉效果图/`）。

## 3. 常用命令

所有前端与资产打包命令均在 `游戏设计/game/` 下执行：

```bash
cd 游戏设计/game

# 开发与预览
npm run dev          # 启动 Vite 开发服务器
npm run preview      # 预览 dist/ 生产包

# 校验与测试
npm test             # 运行 verify / edgeCases / campaigns / training / vitalColor / blindClicker 全套测试
npm run verify       # 仅运行 src/engine/verify.ts
npm run test:edge    # 仅运行 src/engine/edgeCases.test.ts
npm run catalog      # 执行 scripts/export-catalog.ts 导出卡牌清单

# 构建（产物输出至 游戏设计/game/dist/）
npm run build        # 执行 tsc --noEmit && vite build
```

Blender 脚本入口（在 `游戏设计/game/` 下运行，需本机已安装 Blender）：

```bash
# 桌面道具分套建模/预览/烘焙（set 可选：statues | dealer | console | desk | shredder）
blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --set statues --preview /tmp/p
blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --set statues --bake public/assets/models
blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --shade public/assets/models/props_desk_shade.webp

# 场景、角色与外围摄影资产
blender -b --factory-startup -P scripts/build_back_room.py -- --bake public/assets/models [--samples 512]
blender -b --factory-startup -P scripts/build_banker.py -- --bake public/assets/models [--samples 192]
blender -b --factory-startup -P scripts/build_gloves.py -- --bake public/assets/models
blender -b --factory-startup -P scripts/build_arms.py -- --preview /tmp/arm
blender -b --factory-startup -P scripts/build_held_things.py -- --work DIR --only book
blender -b --factory-startup -P scripts/build_site_pictures.py -- --shot room --out DIR
blender -b -P scripts/build_opening_film.py -- --tex <tex> --out <frames> --shot coin

# 烘焙后压缩 GLB（EXT_meshopt_compression）
EKON_GLB_TOOLS_DIR=<含 node_modules/meshoptimizer 的目录> node scripts/pack-built-models.mjs [name.glb ...]
```

> 备注：`scripts/build_blender_assets.py` 与 `scripts/build-glb-assets.mjs` 为早期 V3.4 资产管线脚本；`scripts/optimize-glb-assets.mjs` 用于优化/校验（含 `--verify-only`）。

## 4. 现有 `.agents/skills/` 与视觉审核稿规范

- **现有 Skills**：
  - `ap-macro-unit4-project`（`.agents/skills/ap-macro-unit4-project/SKILL.md`）：AP 宏观经济 Unit 4 国家专题项目工作流，涵盖 4 个分支——国家经济史与双分析研报起草/重修、多国横评与锁题决策、项目交付物制作（时间轴/动态图/A2 海报/演讲稿）、史料与数据口径复核；引用根目录任务书 PDF 与 `references/country-baselines.md`。
  - （该 Skill 文中提及的 `zh-writing-style`、`docx-versioning-and-layout`、`officecli` 属外部环境约定，当前工作区 `.agents/skills/` 下未内置。）
- **三视图与视觉审核稿存放规范**：
  - 现役审核稿按大版本分目录存于 `游戏设计/游戏性设计/视觉审核稿_V<N>/`，命名采用 `V<主>.<次>_<模块名>_<视角说明>.jpg`。
  - 当前现役参考图：
    - `游戏设计/游戏性设计/视觉审核稿_V4/V4.2_敌方危机数值雕像_对调三视图.jpg`
    - `游戏设计/游戏性设计/视觉审核稿_V5/V5.0_地下金库背景_三视图空间设计.jpg`
    - `游戏设计/游戏性设计/视觉审核稿_V5/V5.1_地下金库_第一人称纯空间视角效果图.jpg`
    - `游戏设计/游戏性设计/视觉审核稿_V5/V5.2_地下金库_第一人称对坐氛围效果图.jpg`
    - `游戏设计/游戏性设计/视觉审核稿_V6/V6.1_手牌碎纸机_三视图设计.jpg`
  - 已被替代的旧稿（如 `V4_*`、`V4.1_*`、`视觉审核稿_Round2/`、`视觉审核稿_V3/`、`视觉效果图/`）须留在 `.gitignore` 排除列表内，新增审核稿请递增版本号并同步更新 `ASSETS.md` 参考路径。
