# EKON — Economic Kinetics of Nations（国家经济动力学）

An interactive 3D macroeconomic policy card game and AP Macroeconomics Unit 4 (Monetary & Banking Systems) research archive built with **React**, **TypeScript**, **Three.js / React Three Fiber**, and **Tailwind CSS**.

## Highlights

- **3D Banker's Desk Sandbox**: Chiaroscuro WebGL war-room tabletop with sculpted 3D vital statues (`CT` Inflation Control Candle, `FS` Financial Stability Vault, `RO` Real Output Factory), Impossible Trinity Plaque, Shadow Crisis Opponent, and the V4.2 Enemy HQ instrument (mechanical oil-painted crisis-zone Solari split-flap pressure clock, radiant 3-stage jewel LEDs, and half-enclosed Burroughs IN-18 wave Nixie tubes).
- **3 Playable National Campaigns + Training Ground**: Two-stage historical & randomized campaigns for **Argentina**, **Germany**, and **Zimbabwe**, plus a guided 3-lesson Training Ground.
- **Live AP Macroeconomics Models**: Interactive Money Market, Loanable Funds & Fisher Effect, Commercial Bank T-Account, and Phillips Curve / Inflation Dynamics panels linked directly to card hover previews and plays.
- **Interactive Camera Modes & Inspection**: Four desktop views (`Overview`, `Tabletop`, `Indicators`, `Enemy HQ`), including an Enemy HQ close-up that showcases incoming next-wave enemy cards directly above the instrument.
- **Bilingual Support & Offline Launchers**: Bilingual (Chinese/English) and English UI modes, plus cross-platform local launch scripts (`启动_EKON.command` for macOS, `启动_EKON.bat` for Windows) and root archive portal (`index.html`).

## Repository Structure

```text
.
├── 启动_EKON.command            # macOS local HTTP launcher
├── 启动_EKON.bat                # Windows local HTTP launcher
├── LICENSES.md                 # Third-party library & asset attributions
├── 游戏设计/                    # Portal, 3D web game & design documents
│   ├── index.html              # Project archive portal & launch page
│   ├── game/                   # 3D web game (Vite + React + Three.js)
│   │   ├── src/                # Engine, cards, sequencer, audio, 3D scene & UI
│   │   ├── public/assets/      # Card illustrations, 3D GLB models & audio assets
│   │   ├── scripts/            # Asset preparation & verification scripts
│   │   └── 战役模型与史料.md    # Campaign model & historical source notes
│   └── 游戏性设计/              # Rules, design specifications & V4.2 blueprint
├── 研究档案/                    # 4-nation economic history dossiers (AR/DE/CL/CH)
└── 【2026】AP Macroeconomics Unit 4 Project(3).pdf
```

## Local Development

```bash
cd 游戏设计/game
npm install
npm run dev
```

## Tests & Production Build

```bash
cd 游戏设计/game
npm test
npm run build
```

The production static bundle is emitted to `游戏设计/game/dist/`. Once built, you can also launch the full portal and 3D game locally via `./启动_EKON.command` (macOS) or `启动_EKON.bat` (Windows).

## Static Deployment (Render / Vercel / Cloudflare Pages)

- **Root Directory**: `游戏设计/game`
- **Build Command**: `npm install && npm run build`
- **Publish Directory**: `dist`

## Licenses & Attribution

Third-party asset and library attributions are documented in [`LICENSES.md`](./LICENSES.md), [`游戏设计/game/public/assets/audio/ATTRIBUTION.md`](./游戏设计/game/public/assets/audio/ATTRIBUTION.md), and [`游戏设计/game/public/assets/models/ATTRIBUTION.md`](./游戏设计/game/public/assets/models/ATTRIBUTION.md).
