# 3D Model Asset Attribution (`game/public/assets/models/`)

## Sculpted Rigged Hand Models (`enemy_hand_left.glb`, `enemy_hand_right.glb`)

- **Project**: Immersive Web Working Group — `webxr-input-profiles` (`@webxr-input-profiles/assets@1.0.20`, `generic-hand` profile)
- **Repository**: https://github.com/immersive-web/webxr-input-profiles
- **Direct Download URLs**:
  - `enemy_hand_left.glb`: https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0.20/dist/profiles/generic-hand/left.glb
  - `enemy_hand_right.glb`: https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0.20/dist/profiles/generic-hand/right.glb
- **License**: **MIT License** (Copyright (c) 2019 Amazon)
  - License URL: https://github.com/immersive-web/webxr-input-profiles/blob/main/packages/assets/LICENSE.md
- **Usage & Adaptation in EKON**:
  - Loaded via Three.js `useGLTF` and cloned with `SkeletonUtils.clone` in `game/src/scene/BlackMistBoss.tsx`.
  - Anatomically paired across the table (`enemy_hand_right.glb` on viewer-left as the adversary's right hand; `enemy_hand_left.glb` on viewer-right as the adversary's left hand).
  - Posed via forward kinematics across all 25 WebXR phalanx joints: relaxed on the edge of the table, or flat on the card it covers (`game/src/scene/bankerDeal.ts`).
  - `banker_hand_left.glb` and `banker_hand_right.glb` are the same meshes and skeletons, thickened into worn leather gloves by `game/scripts/build_gloves.py`; `banker_glove.webp` and `banker_glove_normal.webp` are original procedural leather. The scene loads these two; the plain hands stay as their source.

## Opponent, Back Room and Table Props

- **Files**: `enemy_banker.glb`, `banker_*.webp`, `banker_arm.glb`; `back_room.glb`, `back_room_*.webp`; `props_statues.*`, `props_desk*.*`, `props_dealer*.*`
- **Origin**: Original EKON models, built from code in Blender by `build_banker.py`, `build_gloves.py`, `build_arms.py`, `build_back_room.py` and `build_props.py` (with `prop_kit.py`, `props_desk.py` and `props_dealer.py`) in `game/scripts/`. No third-party meshes, scans or textures. The banker's glasses come from the project's own `enemy_black_mist_hat.glb`.
- **Lighting**: The opponent's and the room's light is baked per lamp into the `.webp` files (Cycles) and mixed at runtime in `bankerMaterials.ts` and `BackRoom.tsx`. The gloves, the sleeves and the props are lit live, except for `props_desk_shade.webp`, the shade they throw on the table.
- **Packing**: `game/scripts/pack-built-models.mjs` compresses the built models (`EXT_meshopt_compression`) after each build.
- **Pictures of the title and the main menu**: `game/public/assets/site/room_*.webp`, original renders of the same room, opponent and props, built by `build_site_pictures.py` and `cut_site_pictures.py`.
- **Pictures of the pop-ups, the telegram and the charts**: `game/public/assets/site/held_*.webp`, `bend_*.png`, `ink_*.webp`, `telegram*.webp` and `manual_*.webp`: photographs of original models (telegram, newspaper, manual, case files, forms, cards, clipboard, card drawer, switch panel, hanging sheets), built by `surface_kit.py` (paper, cloth, wood and metal), `build_held_things.py`, `cut_held_things.py` and `build_manual_figures.py`. No scans or downloaded textures. The photographs in the case files are the project's own card paintings and, for Germany, the printing press of the opening film. `bend_*.png` says how far the page lets its type follow the paper, `ink_*.webp` how the paper takes the ink.
- **No longer loaded**: `enemy_black_mist_hat.glb`, `pedestal_quantized.glb`, `vital_*.glb`, `player_hq_crest.glb` and `enacted_stamp.glb` are the earlier versions of these models.
