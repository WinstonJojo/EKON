# EKON — Third-Party Licenses & Asset Attribution

This document consolidates the licensing and attribution notices for all software libraries, 3D models, audio assets, and visual artworks bundled in this **EKON (Economic Kinetics of Nations)** release package.

---

## 1. EKON Original Content

Unless listed under Sections 2–4 below, the following assets in this distribution are original creations of the EKON AP Macroeconomics Project Team:

- **Application Code & UI**: Game engine, AP Macroeconomics graphs/models, Three.js scene integration, and HUD (`index.html`, `assets/index-*.js`, `assets/index-*.css`).
- **Card Illustrations & Frames**: All 39 `.webp` illustrations in `assets/art/` and all 6 `.png` card frames in `assets/frames/`.
- **Original 3D Tabletop Models**: 12 `.glb` models in `assets/models/` (`banker_lamp.glb`, `card_entity_3d.glb`, `crisis_flip_bar.glb`, `desk_environment.glb`, `enacted_stamp.glb`, `enemy_black_mist_hat.glb`, `pedestal_quantized.glb`, `player_hq_crest.glb`, `trinity_plaque.glb`, `vital_ct_candle.glb`, `vital_fs_vaultbox.glb`, `vital_ro_factory.glb`).
- **Original Soundtrack (BGM)**: 3 Baroque/Archival music tracks in `assets/audio/` (`bgm_dossier.mp3`, `bgm_baroque_study.mp3`, `bgm_baroque_salon.mp3`).

---

## 2. Audio Assets (`assets/audio/`)

All 19 non-BGM `.wav` files (`ambient_warroom.wav`, 10 `sfx_*.wav` Foley effects, and 8 `theme_*.wav` policy/event themes) are mastered from publicly licensed real-world recordings. Full per-file provenance and direct source URLs are documented in [`assets/audio/ATTRIBUTION.md`](./assets/audio/ATTRIBUTION.md).

### Summary of Audio Licenses

1. **CC BY 4.0 (Attribution Required)**
   - **File**: `assets/audio/theme_printing_press.wav`
   - **Source**: `WWS_Heidelbergplatenpress.ogg` — *Work with Sounds / Technisches Museum Wien* (via Wikimedia Commons)
   - **Source URL**: <https://upload.wikimedia.org/wikipedia/commons/5/55/WWS_Heidelbergplatenpress.ogg>
   - **License**: Creative Commons Attribution 4.0 International (<https://creativecommons.org/licenses/by/4.0/>)
   - **Modifications**: Trimmed, layered with CC0 paper/foley recordings, and mastered to 44.1 kHz 16-bit PCM WAV for in-game printing-press policy audio.
   - **Also contained in**: sounds in `assets/audio/fx/`, the score in `assets/audio/music/` and the soundtrack of `assets/film/opening.*`, into which pieces of this recording are cut, slowed down, filtered and mixed.

2. **Public Domain (Historical Broadcast & Foley Recordings)**
   - **File**: `assets/audio/theme_radio_speech.wav` — Source: `1941_Roosevelt_speech_pearlharbor_p1.ogg` (U.S. Government / Franklin D. Roosevelt historical radio address, via Wikimedia Commons, <https://upload.wikimedia.org/wikipedia/commons/4/46/1941_Roosevelt_speech_pearlharbor_p1.ogg>).
   - **File**: `assets/audio/sfx_pen_write.wav` — Source: `Writing_with_feltpen.ogg` (Public Domain via Wikimedia Commons, layered with CC0 USC Red Library paper/brush recordings).
   - **License**: Public Domain.

3. **CC0 1.0 Universal (Public Domain Dedication)**
   - **Kenney.nl Audio Packs** (Casino Audio, RPG Audio, Impact Sounds, Interface Sounds, Mechanical Keyboard SFX) — Author: Kenney Vleugels (<https://kenney.nl>), License: <https://creativecommons.org/publicdomain/zero/1.0/>.
   - **Internet Archive — USC Cinema / Sunset Editorial *Red Library*** (Ambience, Nature, Impacts, Foley Props, Music, Bells/Horns, Communications, Doors, Crowds) — License: <https://creativecommons.org/publicdomain/zero/1.0/>.
   - **Wikimedia Commons CC0 Studio Recordings** (`Bell-ring.flac`, `Gong_or_bell_vibrant_(short).ogg`, `Pararira_v1_-_Horn_1/2/3_No_Mute_*.wav`) — License: <https://creativecommons.org/publicdomain/zero/1.0/>.

---

## 3. Sculpted 3D Hand Models (`assets/models/`)

Full technical attribution is documented in [`assets/models/ATTRIBUTION.md`](./assets/models/ATTRIBUTION.md).

- **Files**: `assets/models/enemy_hand_left.glb`, `assets/models/enemy_hand_right.glb`, and `assets/models/banker_hand_left.glb`, `assets/models/banker_hand_right.glb`, the same meshes thickened into gloves
- **Project**: Immersive Web Working Group — `webxr-input-profiles` (`@webxr-input-profiles/assets@1.0.20`, `generic-hand` profile)
- **Repository**: <https://github.com/immersive-web/webxr-input-profiles>
- **License**: **MIT License** — Copyright (c) 2019 Amazon (<https://github.com/immersive-web/webxr-input-profiles/blob/main/packages/assets/LICENSE.md>)

---

## 4. Bundled Open-Source Runtime Libraries

The precompiled JavaScript bundles (`assets/index-*.js`, `assets/three-*.js`, `assets/r3f-*.js`) incorporate the following open-source libraries:

| Package | Version | License | Project URL |
|---|---|---|---|
| `react` | 18.3.1 | MIT | <https://react.dev> |
| `react-dom` | 18.3.1 | MIT | <https://react.dev> |
| `three` | 0.169.0 | MIT | <https://threejs.org> |
| `@react-three/fiber` | 8.17.10 | MIT | <https://github.com/pmndrs/react-three-fiber> |
| `@react-three/drei` | 9.114.3 | MIT | <https://github.com/pmndrs/drei> |
| `lucide-react` | ^0.460.0 | ISC | <https://lucide.dev> |

### MIT License (Summary Text)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: the above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

### ISC License (Summary Text)

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE.
