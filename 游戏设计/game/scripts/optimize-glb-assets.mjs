#!/usr/bin/env node
/**
 * EKON 3D Card Game — Reproducible GLB Asset Optimization & Verification Pipeline
 *
 * Reads pristine originals from `/_backup_original_models/*.glb` (creating the backup
 * once if missing — never overwriting existing backups) and writes optimized glTF 2.0
 * binaries to `/game/public/assets/models/*.glb`.
 *
 * Dependencies (`@gltf-transform/core`, `@gltf-transform/extensions`,
 * `@gltf-transform/functions`, `meshoptimizer`) are resolved from `/tmp/ekon-glb-tools`
 * (or local `node_modules` if installed) so `game/package.json` stays untouched.
 *
 * Usage:
 *   node game/scripts/optimize-glb-assets.mjs
 *   node game/scripts/optimize-glb-assets.mjs --verify-only
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(GAME_DIR, '..');
const MODELS_DIR = path.join(GAME_DIR, 'public', 'assets', 'models');
const BACKUP_DIR = path.join(REPO_ROOT, '_backup_original_models');
const TOOLS_DIR = process.env.EKON_GLB_TOOLS_DIR || '/tmp/ekon-glb-tools';

async function loadDeps() {
  const resolvePkg = (pkgEntry) => {
    const candidate = path.join(TOOLS_DIR, 'node_modules', pkgEntry);
    if (fs.existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
    return pkgEntry;
  };

  const core = await import(resolvePkg('@gltf-transform/core/dist/index.js'));
  const extensions = await import(resolvePkg('@gltf-transform/extensions/dist/index.js'));
  const functions = await import(resolvePkg('@gltf-transform/functions/dist/index.js'));
  const meshopt = await import(resolvePkg('meshoptimizer/index.js'));

  const MeshoptSimplifier = meshopt.MeshoptSimplifier || meshopt.default;
  await Promise.all([MeshoptSimplifier.ready, meshopt.MeshoptDecoder.ready]);

  return {
    NodeIO: core.NodeIO,
    PropertyType: core.PropertyType,
    ALL_EXTENSIONS: extensions.ALL_EXTENSIONS,
    dedup: functions.dedup,
    prune: functions.prune,
    MeshoptSimplifier,
    MeshoptDecoder: meshopt.MeshoptDecoder,
  };
}

// ---------------------------------------------------------------------------
// Optimization Specification per GLB
// ---------------------------------------------------------------------------

/**
 * Per-node simplification parameters:
 * - ratio: target triangle ratio (0..1)
 * - error: max normalized quadric error (fraction of mesh radius)
 * - lockBorder: preserve topological open borders (default true)
 * - weldCos: optional normal dot threshold for angle-aware pre-weld on
 *            flat-shaded/beveled procedural meshes (e.g. 0.50 = 60 deg keeps
 *            90 deg architectural corners split while merging 30-45 deg bevels)
 * - uvTol:   UV tolerance during pre-weld (default 0.01; -1 ignores UV seams
 *            for seamless tiled procedural metal tubes like chain links)
 * - autoSmoothDeg: if set, recomputes area-weighted auto-smooth normals after
 *                  simplification, splitting creases above this angle
 * - reprojectTiledUVScale: if set, computes clean triplanar-style tiled UVs
 *                          after seam-welded simplification (for seamless metal)
 */
const GLB_SPECS = {
  'enemy_black_mist_hat.glb': {
    pruneNodes: ['left_hand_root', 'right_hand_root'],
    simplify: {
      mask_mesh: { ratio: 0.25, error: 0.012, lockBorder: true },
      fedora_felt_body: { ratio: 0.23, error: 0.012, lockBorder: true },
      spectacles_mesh: { ratio: 0.32, error: 0.018, lockBorder: true },
      trenchcoat_cape_mesh: { ratio: 0.34, error: 0.018, lockBorder: true },
      fedora_ribbon: { ratio: 0.34, error: 0.018, lockBorder: true },
      eye_socket_void: { ratio: 0.45, error: 0.02, lockBorder: true },
      spectacles_lenses: { ratio: 0.45, error: 0.02, lockBorder: true },
    },
    mustExistNodes: [
      'hat_root',
      'eye_left',
      'eye_right',
      'eye_socket_void',
      'fedora_felt_body',
      'fedora_ribbon',
      'hat_inner_void',
      'mask_mesh',
      'spectacles_lenses',
      'spectacles_mesh',
      'upper_trenchcoat',
      'trenchcoat_cape_mesh',
      'trenchcoat_epaulet_buttons',
      'trenchcoat_inner_void',
    ],
    mustKeepExactTris: ['eye_left', 'eye_right', 'hat_inner_void', 'trenchcoat_epaulet_buttons', 'trenchcoat_inner_void'],
  },

  'desk_environment.glb': {
    // Never shown: props_desk.glb took the place of the props, back_room.glb that of the bank hall's walls
    pruneNodes: [
      'clipboard_stand',
      'desk_brass_trim',
      'desk_pins',
      'quota_lamp_console',
      'prop_lamp_cable',
      'prop_pocket_watch_dial',
      'prop_wax_seals',
      'prop_inkwell_glass',
      'prop_inkwell_fluid',
      'prop_fountain_pen',
      'prop_compass_dividers',
      'back_wainscot_wall',
      'office_window_panes',
      'office_mullions_and_arch',
      'office_window_stone_trim',
      'office_fluted_pilasters',
      'office_bookshelves_wood',
      'office_ledger_books',
      'office_side_drapes',
      'office_wall_sconces',
      'office_sconce_globes',
    ],
    simplify: {
      desk_brass_corner_plates: { ratio: 0.26, error: 0.018, lockBorder: true },
      desk_apron_and_legs: { ratio: 0.38, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'walnut_tabletop',
      'desk_leather_inlay',
      'desk_plank_inlays',
      'desk_apron_and_legs',
      'desk_brass_corner_plates',
      'argentina_map_mesh',
      'quota_lamp_minion',
      'quota_lamp_policy_1',
      'quota_lamp_policy_2',
      'quota_lamp_policy_3',
    ],
    mustKeepExactTris: [
      'walnut_tabletop',
      'desk_leather_inlay',
      'desk_plank_inlays',
      'argentina_map_mesh',
      'quota_lamp_minion',
      'quota_lamp_policy_1',
      'quota_lamp_policy_2',
      'quota_lamp_policy_3',
    ],
  },

  'vital_ct_candle.glb': {
    simplify: {
      candle_wax_mesh: { ratio: 0.11, error: 0.024, lockBorder: true },
      candlestick_holder: { ratio: 0.23, error: 0.018, lockBorder: true },
      cut_preview_ring: { ratio: 0.28, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'candlestick_holder',
      'ruler_ticks',
      'candle_body',
      'candle_wax_mesh',
      'candle_wick',
      'candle_flame',
      'cut_preview_ring',
    ],
    mustKeepExactTris: ['candle_flame', 'candle_wick', 'ruler_ticks'],
  },

  'pedestal_quantized.glb': {
    simplify: {
      pedestal_brass_hardware: { ratio: 0.24, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'pedestal_walnut_core',
      'pedestal_mahogany_skirt',
      'pedestal_brass_hardware',
      'pedestal_brass_fillets',
      'panel_screen',
      'alarm_bulb',
    ],
    mustKeepExactTris: ['panel_screen', 'alarm_bulb', 'pedestal_walnut_core', 'pedestal_brass_fillets'],
  },

  'trinity_plaque.glb': {
    simplify: {
      trinity_brass_filigree: { ratio: 0.25, error: 0.018, lockBorder: true },
      trinity_bronze_frame: { ratio: 0.48, error: 0.02, lockBorder: true },
      node_fixed_fx: { ratio: 0.34, error: 0.02, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
      node_free_capital: { ratio: 0.34, error: 0.02, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
      node_indep_monetary: { ratio: 0.34, error: 0.02, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
    },
    mustExistNodes: [
      'trinity_obsidian_stele',
      'trinity_bronze_frame',
      'trinity_brass_filigree',
      'trinity_center_medallion',
      'node_fixed_fx',
      'node_free_capital',
      'node_indep_monetary',
    ],
    mustKeepExactTris: ['trinity_obsidian_stele', 'trinity_center_medallion'],
  },

  'card_entity_3d.glb': {
    pruneNodes: ['wax_seal_mesh'],
    simplify: {
      lock_chains_iron: {
        ratio: 0.25,
        error: 0.022,
        lockBorder: true,
        weldCos: 0.80,
        uvTol: -1,
        reprojectTiledUVScale: 6.0,
      },
      lock_center_seal: { ratio: 0.48, error: 0.02, lockBorder: true },
    },
    mustExistNodes: [
      'edge_trim',
      'front_face',
      'back_face',
      'lock_chain_overlay',
      'lock_center_seal',
      'lock_chains_iron',
    ],
    mustKeepExactTris: ['front_face', 'back_face', 'edge_trim'],
  },

  'banker_lamp.glb': {
    simplify: {
      lamp_brass_stand: { ratio: 0.42, error: 0.018, lockBorder: true },
      pull_chain: { ratio: 0.38, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'lamp_walnut_base_inlay',
      'lamp_brass_stand',
      'lamp_inner_bulb',
      'lamp_shade',
      'pull_chain',
    ],
    mustKeepExactTris: ['lamp_walnut_base_inlay', 'lamp_inner_bulb', 'lamp_shade'],
  },

  'player_hq_crest.glb': {
    simplify: {
      hq_center_medallion: { ratio: 0.48, error: 0.018, lockBorder: true },
      hq_brass_frame: { ratio: 0.46, error: 0.018, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
      hq_hit_ring: { ratio: 0.42, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'hq_crest_root',
      'hq_brass_frame',
      'hq_center_medallion',
      'hq_conduit_anchor',
      'hq_emblem_core',
      'hq_hit_ring',
      'hq_plinth_iron',
    ],
    mustKeepExactTris: ['hq_emblem_core', 'hq_plinth_iron'],
  },

  'vital_fs_vaultbox.glb': {
    simplify: {
      vault_brass_cage: { ratio: 0.42, error: 0.018, lockBorder: true },
      ingot_prototype: { ratio: 0.36, error: 0.022, lockBorder: true },
    },
    mustExistNodes: [
      'vault_brass_cage',
      'vault_interior_gold_tray',
      'glass_case',
      'hazard_backplate',
      'ingot_anchor',
      'ingot_prototype',
    ],
    mustKeepExactTris: ['vault_interior_gold_tray', 'glass_case', 'hazard_backplate'],
  },

  'vital_ro_factory.glb': {
    simplify: {
      factory_iron_details: { ratio: 0.46, error: 0.018, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
      factory_stone_plinth: { ratio: 0.46, error: 0.018, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
    },
    mustExistNodes: [
      'window_group_01',
      'window_group_02',
      'window_group_03',
      'window_group_04',
      'window_group_05',
      'window_group_06',
      'window_group_07',
      'window_group_08',
      'window_group_09',
      'window_group_10',
      'window_group_11',
      'window_group_12',
      'factory_stone_plinth',
      'factory_brick_walls',
      'factory_brick_trim',
      'factory_roofs',
      'factory_iron_details',
      'factory_skylight_glass',
      'chimney_smoke_a',
      'chimney_smoke_b',
    ],
    mustKeepExactTris: [
      'window_group_01',
      'window_group_02',
      'window_group_03',
      'window_group_04',
      'window_group_05',
      'window_group_06',
      'window_group_07',
      'window_group_08',
      'window_group_09',
      'window_group_10',
      'window_group_11',
      'window_group_12',
      'factory_brick_walls',
      'factory_skylight_glass',
    ],
  },

  'crisis_flip_bar.glb': {
    simplify: {
      crisis_bar_brass_frame: { ratio: 0.46, error: 0.018, lockBorder: true, weldCos: 0.50, uvTol: 0.01, autoSmoothDeg: 42 },
    },
    mustExistNodes: [
      'crisis_bar_iron_housing',
      'crisis_bar_brass_frame',
      'flip_tens',
      'flip_ones',
      'turn_dial',
    ],
    mustKeepExactTris: ['flip_tens', 'flip_ones', 'turn_dial', 'crisis_bar_iron_housing'],
  },

  'enacted_stamp.glb': {
    simplify: {
      stamp_brass_ferrule: { ratio: 0.56, error: 0.018, lockBorder: true },
      stamp_mahogany_body: { ratio: 0.56, error: 0.018, lockBorder: true },
    },
    mustExistNodes: [
      'stamp_root',
      'stamp_brass_ferrule',
      'stamp_mahogany_body',
      'stamp_rubber_pad',
    ],
    mustKeepExactTris: ['stamp_rubber_pad'],
  },

  'enemy_hand_left.glb': {
    untouchedCopy: true,
    mustExistNodes: ['Armature', 'l_handMeshNode', 'wrist', 'thumb-tip', 'index-finger-tip'],
    mustKeepExactTris: ['l_handMeshNode'],
  },

  'enemy_hand_right.glb': {
    untouchedCopy: true,
    mustExistNodes: ['Armature', 'r_handMeshNode', 'wrist', 'thumb-tip', 'index-finger-tip'],
    mustKeepExactTris: ['r_handMeshNode'],
  },
};

/**
 * Models our own Blender scripts write straight into the game, with the parts the scene asks for. They are checked but
 * never backed up or rewritten: a backup would be out of date after the next build, and restoring it would undo that build.
 */
const HAND_NODES = ['Armature', 'wrist', 'thumb-tip', 'index-finger-tip'];
const BUILT_MODELS = {
  'back_room.glb': ['back_room_shell'],
  'enemy_banker.glb': ['banker_coat', 'banker_hat', 'banker_face', 'banker_lenses'],
  'banker_hand_left.glb': [...HAND_NODES, 'l_handMeshNode'],
  'banker_hand_right.glb': [...HAND_NODES, 'r_handMeshNode'],
  'banker_arm.glb': ['arm_mesh', 'upper', 'fore', 'cuff'],
  'props_statues.glb': [
    'box_body', 'box_bulb', 'box_screen', 'riser_ct', 'riser_fs', 'candle_body', 'candle_holder', 'candle_top',
    'cut_preview_ring', 'vault_cage', 'factory_body', 'factory_skylight_glass', 'flywheel',
    ...Array.from({ length: 12 }, (_, i) => `window_group_${String(i + 1).padStart(2, '0')}`),
  ],
  'props_desk.glb': [
    'clock_case', 'clutter', 'unit_socket', 'stamp', 'lamp', 'lamp_bulb', 'lamp_chain', 'lamp_lining',
    'hq_plate', 'hq_hit_ring', 'hq_emblem_core',
  ],
  'props_console.glb': ['console_body', 'console_lever', 'console_labels', 'console_policy', 'console_sign', 'tag_body', 'tag_face'],
  'props_dealer.glb': [
    'dealer_base', 'dealer_head', 'dealer_feeder', 'dealer_deck', 'dealer_deck_face', 'dealer_roller_top',
    'dealer_roller_low', 'dealer_wheel', 'dealer_pawl', 'dealer_lamp', 'dealer_counter',
  ],
  'props_shredder.glb': [
    'shredder_body', 'shredder_roller_front', 'shredder_roller_back', 'shredder_scraps', 'shredder_lamp', 'shredder_counter',
  ],
};

// ---------------------------------------------------------------------------
// Geometry Helpers
// ---------------------------------------------------------------------------

function weldVerticesAngleAware(posArr, nrmArr, uvArr, idxArr, cosThresh, uvTol) {
  const vCount = posArr.length / 3;
  const buckets = new Map();
  const remap = new Uint32Array(vCount);
  const outPos = [];
  const outNrm = [];
  const outUv = [];
  const counts = [];

  for (let i = 0; i < vCount; i++) {
    const px = posArr[i * 3];
    const py = posArr[i * 3 + 1];
    const pz = posArr[i * 3 + 2];
    const nx = nrmArr ? nrmArr[i * 3] : 0;
    const ny = nrmArr ? nrmArr[i * 3 + 1] : 1;
    const nz = nrmArr ? nrmArr[i * 3 + 2] : 0;
    const u = uvArr ? uvArr[i * 2] : 0;
    const v = uvArr ? uvArr[i * 2 + 1] : 0;

    const key = `${Math.round(px * 1e4)},${Math.round(py * 1e4)},${Math.round(pz * 1e4)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }

    let match = -1;
    for (const c of list) {
      const dot = nx * c.nx + ny * c.ny + nz * c.nz;
      if (dot >= cosThresh) {
        if (uvTol < 0 || !uvArr || (Math.abs(u - c.u) <= uvTol && Math.abs(v - c.v) <= uvTol)) {
          match = c.id;
          break;
        }
      }
    }

    if (match >= 0) {
      remap[i] = match;
      outNrm[match * 3] += nx;
      outNrm[match * 3 + 1] += ny;
      outNrm[match * 3 + 2] += nz;
      counts[match]++;
    } else {
      const id = counts.length;
      remap[i] = id;
      outPos.push(px, py, pz);
      outNrm.push(nx, ny, nz);
      if (uvArr) outUv.push(u, v);
      counts.push(1);
      list.push({ id, nx, ny, nz, u, v });
    }
  }

  for (let i = 0; i < counts.length; i++) {
    const x = outNrm[i * 3];
    const y = outNrm[i * 3 + 1];
    const z = outNrm[i * 3 + 2];
    const len = Math.hypot(x, y, z) || 1;
    outNrm[i * 3] = x / len;
    outNrm[i * 3 + 1] = y / len;
    outNrm[i * 3 + 2] = z / len;
  }

  const cleanIdx = [];
  for (let i = 0; i < idxArr.length; i += 3) {
    const a = remap[idxArr[i]];
    const b = remap[idxArr[i + 1]];
    const c = remap[idxArr[i + 2]];
    if (a !== b && b !== c && a !== c) {
      cleanIdx.push(a, b, c);
    }
  }

  return {
    pos: new Float32Array(outPos),
    nrm: nrmArr ? new Float32Array(outNrm) : null,
    uv: uvArr ? new Float32Array(outUv) : null,
    idx: new Uint32Array(cleanIdx),
  };
}

/**
 * Splits normals cleanly along creases sharper than `angleDeg` while keeping
 * smooth area-weighted normals on curved surfaces <= `angleDeg`.
 * Prevents pillowy shading on hard-edged architectural bevels after simplification.
 */
function recomputeAutoSmoothNormals(posArr, uvArr, idxArr, angleDeg) {
  const cosSplit = Math.cos((angleDeg * Math.PI) / 180);
  const triCount = idxArr.length / 3;
  const faceNrm = new Float32Array(triCount * 3);
  const faceArea = new Float32Array(triCount);

  // Map quantized position -> list of incident triangles
  const posKeyOfVert = new Array(posArr.length / 3);
  const posToTris = new Map();

  for (let v = 0; v < posKeyOfVert.length; v++) {
    posKeyOfVert[v] = `${Math.round(posArr[v * 3] * 1e4)},${Math.round(posArr[v * 3 + 1] * 1e4)},${Math.round(posArr[v * 3 + 2] * 1e4)}`;
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = idxArr[t * 3];
    const i1 = idxArr[t * 3 + 1];
    const i2 = idxArr[t * 3 + 2];

    const ax = posArr[i0 * 3], ay = posArr[i0 * 3 + 1], az = posArr[i0 * 3 + 2];
    const bx = posArr[i1 * 3], by = posArr[i1 * 3 + 1], bz = posArr[i1 * 3 + 2];
    const cx = posArr[i2 * 3], cy = posArr[i2 * 3 + 1], cz = posArr[i2 * 3 + 2];

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);

    if (len > 1e-12) {
      faceNrm[t * 3] = nx / len;
      faceNrm[t * 3 + 1] = ny / len;
      faceNrm[t * 3 + 2] = nz / len;
      faceArea[t] = len * 0.5;
    } else {
      faceNrm[t * 3] = 0;
      faceNrm[t * 3 + 1] = 1;
      faceNrm[t * 3 + 2] = 0;
      faceArea[t] = 0;
    }

    for (const vi of [i0, i1, i2]) {
      const k = posKeyOfVert[vi];
      let arr = posToTris.get(k);
      if (!arr) {
        arr = [];
        posToTris.set(k, arr);
      }
      arr.push(t);
    }
  }

  const outPos = [];
  const outNrm = [];
  const outUv = [];
  const outIdx = [];
  const vertDedupe = new Map();

  for (let t = 0; t < triCount; t++) {
    if (faceArea[t] <= 1e-12) continue;
    const fnx = faceNrm[t * 3];
    const fny = faceNrm[t * 3 + 1];
    const fnz = faceNrm[t * 3 + 2];

    for (let corner = 0; corner < 3; corner++) {
      const vi = idxArr[t * 3 + corner];
      const k = posKeyOfVert[vi];
      const incident = posToTris.get(k) || [t];

      let snx = 0, sny = 0, snz = 0;
      for (const ot of incident) {
        const w = faceArea[ot];
        if (w <= 1e-12) continue;
        const onx = faceNrm[ot * 3];
        const ony = faceNrm[ot * 3 + 1];
        const onz = faceNrm[ot * 3 + 2];
        if (fnx * onx + fny * ony + fnz * onz >= cosSplit) {
          snx += onx * w;
          sny += ony * w;
          snz += onz * w;
        }
      }
      const slen = Math.hypot(snx, sny, snz);
      if (slen > 1e-12) {
        snx /= slen;
        sny /= slen;
        snz /= slen;
      } else {
        snx = fnx;
        sny = fny;
        snz = fnz;
      }

      const u = uvArr ? uvArr[vi * 2] : 0;
      const v = uvArr ? uvArr[vi * 2 + 1] : 0;
      const dKey = `${vi}|${Math.round(snx * 200)},${Math.round(sny * 200)},${Math.round(snz * 200)}`;
      let newId = vertDedupe.get(dKey);
      if (newId === undefined) {
        newId = outPos.length / 3;
        vertDedupe.set(dKey, newId);
        outPos.push(posArr[vi * 3], posArr[vi * 3 + 1], posArr[vi * 3 + 2]);
        outNrm.push(snx, sny, snz);
        if (uvArr) outUv.push(u, v);
      }
      outIdx.push(newId);
    }
  }

  return {
    pos: new Float32Array(outPos),
    nrm: new Float32Array(outNrm),
    uv: uvArr ? new Float32Array(outUv) : null,
    idx: new Uint32Array(outIdx),
  };
}

function reprojectTriplanarUV(posArr, nrmArr, scale) {
  const vCount = posArr.length / 3;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const x = posArr[i * 3];
    const y = posArr[i * 3 + 1];
    const z = posArr[i * 3 + 2];
    const ax = Math.abs(nrmArr[i * 3]);
    const ay = Math.abs(nrmArr[i * 3 + 1]);
    const az = Math.abs(nrmArr[i * 3 + 2]);
    if (ax >= ay && ax >= az) {
      uv[i * 2] = y * scale;
      uv[i * 2 + 1] = z * scale;
    } else if (ay >= ax && ay >= az) {
      uv[i * 2] = x * scale;
      uv[i * 2 + 1] = z * scale;
    } else {
      uv[i * 2] = x * scale;
      uv[i * 2 + 1] = y * scale;
    }
  }
  return uv;
}

function simplifyPrimitiveWithConfig(doc, prim, cfg, MeshoptSimplifier) {
  const posAcc = prim.getAttribute('POSITION');
  const nrmAcc = prim.getAttribute('NORMAL');
  const uvAcc = prim.getAttribute('TEXCOORD_0');
  const idxAcc = prim.getIndices();
  if (!posAcc || !idxAcc) return { srcTris: 0, dstTris: 0, error: 0 };

  let posArr = new Float32Array(posAcc.getArray());
  let nrmArr = nrmAcc ? new Float32Array(nrmAcc.getArray()) : null;
  let uvArr = uvAcc ? new Float32Array(uvAcc.getArray()) : null;
  let idxArr = new Uint32Array(idxAcc.getArray());

  const srcTris = idxArr.length / 3;
  const targetIndices = Math.max(12, Math.floor(srcTris * cfg.ratio) * 3);

  if (cfg.weldCos !== undefined) {
    const welded = weldVerticesAngleAware(
      posArr,
      nrmArr,
      uvArr,
      idxArr,
      cfg.weldCos,
      cfg.uvTol !== undefined ? cfg.uvTol : 0.01,
    );
    posArr = welded.pos;
    nrmArr = welded.nrm;
    uvArr = welded.uv;
    idxArr = welded.idx;
  }

  const flags = cfg.lockBorder === false ? [] : ['LockBorder'];
  const [simplifiedIdx, achievedError] = MeshoptSimplifier.simplify(
    idxArr,
    posArr,
    3,
    targetIndices,
    cfg.error ?? 0.018,
    flags,
  );

  // Compact vertex attributes to eliminate unused vertices
  const [remap, uniqueCount] = MeshoptSimplifier.compactMesh(simplifiedIdx);

  const compactVec = (src, stride) => {
    const dst = new Float32Array(uniqueCount * stride);
    for (let oldIdx = 0; oldIdx < remap.length; oldIdx++) {
      const newIdx = remap[oldIdx];
      if (newIdx !== 0xffffffff) {
        for (let k = 0; k < stride; k++) {
          dst[newIdx * stride + k] = src[oldIdx * stride + k];
        }
      }
    }
    return dst;
  };

  let finalPos = compactVec(posArr, 3);
  let finalNrm = nrmArr ? compactVec(nrmArr, 3) : null;
  let finalUv = uvArr ? compactVec(uvArr, 2) : null;
  let finalIdx = new Uint32Array(simplifiedIdx);

  if (cfg.autoSmoothDeg !== undefined) {
    const smoothed = recomputeAutoSmoothNormals(finalPos, finalUv, finalIdx, cfg.autoSmoothDeg);
    finalPos = smoothed.pos;
    finalNrm = smoothed.nrm;
    finalUv = smoothed.uv;
    finalIdx = smoothed.idx;
  }

  if (cfg.reprojectTiledUVScale !== undefined && finalNrm) {
    finalUv = reprojectTriplanarUV(finalPos, finalNrm, cfg.reprojectTiledUVScale);
  }

  // Ensure unit normals (guard against degenerate zero normals)
  if (finalNrm) {
    for (let i = 0; i < finalNrm.length; i += 3) {
      const len = Math.hypot(finalNrm[i], finalNrm[i + 1], finalNrm[i + 2]);
      if (!Number.isFinite(len) || len < 1e-6) {
        finalNrm[i] = 0;
        finalNrm[i + 1] = 1;
        finalNrm[i + 2] = 0;
      } else {
        finalNrm[i] /= len;
        finalNrm[i + 1] /= len;
        finalNrm[i + 2] /= len;
      }
    }
  }

  // Write fresh compacted accessors (and dispose unshared old ones)
  const buffer = posAcc.getBuffer();
  const vertCount = finalPos.length / 3;
  const typedIdx = vertCount <= 65534 ? new Uint16Array(finalIdx) : new Uint32Array(finalIdx);

  const newPosAcc = doc.createAccessor().setType('VEC3').setArray(finalPos).setBuffer(buffer);
  prim.setAttribute('POSITION', newPosAcc);
  if (posAcc.listParents().length === 1) posAcc.dispose();

  if (finalNrm && nrmAcc) {
    const newNrmAcc = doc.createAccessor().setType('VEC3').setArray(finalNrm).setBuffer(buffer);
    prim.setAttribute('NORMAL', newNrmAcc);
    if (nrmAcc.listParents().length === 1) nrmAcc.dispose();
  }

  if (finalUv && uvAcc) {
    const newUvAcc = doc.createAccessor().setType('VEC2').setArray(finalUv).setBuffer(buffer);
    prim.setAttribute('TEXCOORD_0', newUvAcc);
    if (uvAcc.listParents().length === 1) uvAcc.dispose();
  }

  const newIdxAcc = doc.createAccessor().setType('SCALAR').setArray(typedIdx).setBuffer(buffer);
  prim.setIndices(newIdxAcc);
  if (idxAcc.listParents().length === 1) idxAcc.dispose();

  return { srcTris, dstTris: typedIdx.length / 3, error: achievedError };
}

// ---------------------------------------------------------------------------
// Material Extension Stripping & Subtree Pruning
// ---------------------------------------------------------------------------

function disposeNodeSubtree(node) {
  for (const child of [...node.listChildren()]) {
    disposeNodeSubtree(child);
  }
  node.dispose();
}

function stripHeavyMaterialExtensions(doc) {
  const root = doc.getRoot();
  let strippedClearcoat = 0;
  let strippedSpecular = 0;

  for (const mat of root.listMaterials()) {
    const clearcoat = mat.getExtension('KHR_materials_clearcoat');
    if (clearcoat) {
      const cf = clearcoat.getClearcoatFactor();
      const curR = mat.getRoughnessFactor();
      if (cf > 0) {
        if (curR > 0.25) {
          // Subtle roughness compensation to preserve lacquered sheen under MeshStandardMaterial
          mat.setRoughnessFactor(Math.max(0.12, Math.min(1.0, curR * (1 - cf * 0.30))));
        } else {
          mat.setRoughnessFactor(Math.max(0.02, curR * (1 - cf * 0.14)));
        }
      }
      mat.setExtension('KHR_materials_clearcoat', null);
      strippedClearcoat++;
    }

    const specular = mat.getExtension('KHR_materials_specular');
    if (specular) {
      mat.setExtension('KHR_materials_specular', null);
      strippedSpecular++;
    }
  }

  // Remove unused extension declarations from the document header
  for (const ext of [...root.listExtensionsUsed()]) {
    if (ext.extensionName === 'KHR_materials_clearcoat' || ext.extensionName === 'KHR_materials_specular') {
      ext.dispose();
    }
  }

  return { strippedClearcoat, strippedSpecular };
}

// ---------------------------------------------------------------------------
// Verification & Metrics Engine
// ---------------------------------------------------------------------------

function computeWorldMatrix(node) {
  // glTF-transform Node.getWorldMatrix() returns column-major 4x4 array
  return node.getWorldMatrix();
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function validateGlbBinaryContainer(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`File too small: ${filePath}`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== 0x46546c67) throw new Error(`Invalid GLB magic: 0x${magic.toString(16)}`);
  if (version !== 2) throw new Error(`Unsupported glTF version: ${version}`);
  if (totalLen !== buf.length) throw new Error(`GLB length mismatch: header=${totalLen}, actual=${buf.length}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error(`First chunk is not JSON`);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  JSON.parse(jsonText);
  return buf.length;
}

function analyzeDocument(doc, fileSizeBytes) {
  const root = doc.getRoot();
  let tris = 0;
  let drawCalls = 0;
  let geomVramBytes = 0;
  let texVramBytes = 0;
  let nanErrors = 0;
  let indexErrors = 0;

  const nodeNames = new Set();
  const nodeTris = new Map();
  const nodeTransforms = new Map();
  const nodeBBoxes = new Map();
  const nodeSemantics = new Map();
  const nodeUvHashes = new Map();
  const sceneMin = [Infinity, Infinity, Infinity];
  const sceneMax = [-Infinity, -Infinity, -Infinity];

  for (const node of root.listNodes()) {
    const name = node.getName();
    if (name) {
      nodeNames.add(name);
      nodeTransforms.set(name, {
        t: [...node.getTranslation()],
        r: [...node.getRotation()],
        s: [...node.getScale()],
      });
    }
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = computeWorldMatrix(node);
    const nMin = [Infinity, Infinity, Infinity];
    const nMax = [-Infinity, -Infinity, -Infinity];
    let nTris = 0;
    const semSet = new Set();
    const uvHash = crypto.createHash('sha256');
    let hasUv = false;

    for (const prim of mesh.listPrimitives()) {
      drawCalls++;
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const vCount = pos ? pos.getCount() : 0;
      const pTris = idx ? idx.getCount() / 3 : vCount / 3;
      tris += pTris;
      nTris += pTris;

      // Geometry VRAM (all attributes + indices)
      for (const sem of prim.listSemantics()) {
        semSet.add(sem);
        const acc = prim.getAttribute(sem);
        const arr = acc?.getArray();
        if (arr) {
          if (sem === 'TEXCOORD_0') {
            hasUv = true;
            uvHash.update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
          }
          geomVramBytes += arr.byteLength;
          for (let i = 0; i < arr.length; i++) {
            if (!Number.isFinite(arr[i])) nanErrors++;
          }
        }
      }
      if (idx) {
        const iArr = idx.getArray();
        geomVramBytes += iArr.byteLength;
        for (let i = 0; i < iArr.length; i++) {
          if (iArr[i] >= vCount || iArr[i] < 0) indexErrors++;
        }
      }

      if (pos) {
        const pArr = pos.getArray();
        for (let i = 0; i < vCount; i++) {
          const [wx, wy, wz] = transformPoint(wm, pArr[i * 3], pArr[i * 3 + 1], pArr[i * 3 + 2]);
          if (wx < nMin[0]) nMin[0] = wx;
          if (wy < nMin[1]) nMin[1] = wy;
          if (wz < nMin[2]) nMin[2] = wz;
          if (wx > nMax[0]) nMax[0] = wx;
          if (wy > nMax[1]) nMax[1] = wy;
          if (wz > nMax[2]) nMax[2] = wz;

          if (wx < sceneMin[0]) sceneMin[0] = wx;
          if (wy < sceneMin[1]) sceneMin[1] = wy;
          if (wz < sceneMin[2]) sceneMin[2] = wz;
          if (wx > sceneMax[0]) sceneMax[0] = wx;
          if (wy > sceneMax[1]) sceneMax[1] = wy;
          if (wz > sceneMax[2]) sceneMax[2] = wz;
        }
      }
    }

    if (name) {
      nodeTris.set(name, Math.round(nTris));
      nodeSemantics.set(name, semSet);
      if (hasUv) nodeUvHashes.set(name, uvHash.digest('hex'));
      if (Number.isFinite(nMin[0])) {
        nodeBBoxes.set(name, { min: nMin, max: nMax });
      }
    }
  }

  for (const tex of root.listTextures()) {
    const sz = tex.getSize();
    if (sz && sz[0] > 0 && sz[1] > 0) {
      // Uncompressed RGBA8 + mipmap chain (~1.333x)
      texVramBytes += sz[0] * sz[1] * 4 * 1.3333;
    }
  }

  const exts = root.listExtensionsUsed().map((e) => e.extensionName);

  return {
    fileSizeBytes,
    tris: Math.round(tris),
    drawCalls,
    textures: root.listTextures().length,
    materials: root.listMaterials().length,
    geomVramBytes,
    texVramBytes,
    totalVramBytes: geomVramBytes + texVramBytes,
    exts,
    nanErrors,
    indexErrors,
    nodeNames,
    nodeTris,
    nodeTransforms,
    nodeBBoxes,
    nodeSemantics,
    nodeUvHashes,
    sceneBBox: { min: sceneMin, max: sceneMax },
  };
}

function computeBBoxDriftPct(beforeBox, afterBox) {
  if (!beforeBox || !afterBox) return 0;
  const diag = Math.hypot(
    beforeBox.max[0] - beforeBox.min[0],
    beforeBox.max[1] - beforeBox.min[1],
    beforeBox.max[2] - beforeBox.min[2],
  );
  if (diag < 1e-6) return 0;
  let maxDelta = 0;
  for (let i = 0; i < 3; i++) {
    maxDelta = Math.max(
      maxDelta,
      Math.abs(beforeBox.min[i] - afterBox.min[i]),
      Math.abs(beforeBox.max[i] - afterBox.max[i]),
    );
  }
  return (maxDelta / diag) * 100;
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

// ---------------------------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------------------------

async function ensureBackups() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const glbs = fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith('.glb') && !BUILT_MODELS[f]).sort();
  let created = 0;
  for (const f of glbs) {
    const src = path.join(MODELS_DIR, f);
    const dst = path.join(BACKUP_DIR, f);
    if (!fs.existsSync(dst)) {
      fs.copyFileSync(src, dst);
      created++;
    }
  }
  console.log(`[backup] ${BACKUP_DIR} ready (${glbs.length} GLBs verified, ${created} newly backed up)`);
}

async function main() {
  const verifyOnly = process.argv.includes('--verify-only');
  await ensureBackups();

  const { NodeIO, PropertyType, ALL_EXTENSIONS, dedup, prune, MeshoptSimplifier, MeshoptDecoder } = await loadDeps();
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    // Our own models are packed (scripts/pack-built-models.mjs)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const originals = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.glb') && !BUILT_MODELS[f]);
  const files = [...originals, ...Object.keys(BUILT_MODELS)].sort();
  const results = [];
  let failures = 0;

  for (const file of files) {
    const built = BUILT_MODELS[file];
    const spec = built ? { mustExistNodes: built } : GLB_SPECS[file] || {};
    const dstPath = path.join(MODELS_DIR, file);
    const srcPath = built ? dstPath : path.join(BACKUP_DIR, file);

    if (!verifyOnly && !built) {
      if (spec.untouchedCopy) {
        fs.copyFileSync(srcPath, dstPath);
      } else {
        const doc = await io.read(srcPath);
        const root = doc.getRoot();

        // 1. Prune explicitly dead subtrees
        if (spec.pruneNodes?.length) {
          for (const targetName of spec.pruneNodes) {
            const matches = root.listNodes().filter((n) => n.getName() === targetName);
            for (const node of matches) {
              disposeNodeSubtree(node);
            }
          }
        }

        // 2. Clear textures on materials unconditionally overwritten at runtime
        if (spec.clearMaterialTextures) {
          for (const [matName, overrides] of Object.entries(spec.clearMaterialTextures)) {
            const mat = root.listMaterials().find((m) => m.getName() === matName);
            if (mat) {
              mat.setBaseColorTexture(null);
              mat.setNormalTexture(null);
              mat.setMetallicRoughnessTexture(null);
              mat.setEmissiveTexture(null);
              mat.setOcclusionTexture(null);
              if (overrides.baseColorFactor) mat.setBaseColorFactor(overrides.baseColorFactor);
              if (overrides.emissiveFactor) mat.setEmissiveFactor(overrides.emissiveFactor);
              mat.setExtension('KHR_materials_emissive_strength', null);
            }
          }
        }

        // 3. Per-node silhouette-preserving meshoptimizer simplification
        if (spec.simplify) {
          for (const [nodeName, cfg] of Object.entries(spec.simplify)) {
            const node = root.listNodes().find((n) => n.getName() === nodeName);
            if (!node || !node.getMesh()) {
              console.warn(`[warn] ${file}: node "${nodeName}" not found for simplify`);
              continue;
            }
            for (const prim of node.getMesh().listPrimitives()) {
              simplifyPrimitiveWithConfig(doc, prim, cfg, MeshoptSimplifier);
            }
          }
        }

        // 4. Strip KHR_materials_clearcoat and KHR_materials_specular (keep KHR_materials_emissive_strength)
        stripHeavyMaterialExtensions(doc);

        // 5. Deduplicate identical textures & accessors (regardless of texture names)
        //    and identical materials that share the same name (preserving distinct dynamic slots),
        //    then prune unused resources while keeping empty anchor leaf nodes AND ALL vertex
        //    attributes (keepAttributes: true prevents stripping TEXCOORD_0 on runtime-textured
        //    meshes like front_face, argentina_map_mesh, panel_screen, flip_tens/ones, candle_flame)!
        await doc.transform(
          dedup({
            propertyTypes: [PropertyType.TEXTURE, PropertyType.ACCESSOR],
            keepUniqueNames: false,
          }),
          dedup({
            propertyTypes: [PropertyType.MATERIAL],
            keepUniqueNames: true,
          }),
          prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }),
        );

        await io.write(dstPath, doc);
      }
    }

    // -----------------------------------------------------------------------
    // Verification: BEFORE (backup) vs AFTER (output)
    // -----------------------------------------------------------------------
    const beforeSize = validateGlbBinaryContainer(srcPath);
    const afterSize = validateGlbBinaryContainer(dstPath);
    const beforeDoc = await io.read(srcPath);
    const afterDoc = await io.read(dstPath);
    const before = analyzeDocument(beforeDoc, beforeSize);
    const after = analyzeDocument(afterDoc, afterSize);

    const issues = [];

    if (spec.untouchedCopy && sha256File(srcPath) !== sha256File(dstPath)) {
      issues.push('Expected byte-identical untouched copy');
    }
    if (after.nanErrors > 0) issues.push(`${after.nanErrors} NaN/Inf attribute values`);
    if (after.indexErrors > 0) issues.push(`${after.indexErrors} out-of-range indices`);

    // Verify no clearcoat or specular extensions remain
    if (!spec.untouchedCopy) {
      if (after.exts.includes('KHR_materials_clearcoat')) issues.push('KHR_materials_clearcoat still present');
      if (after.exts.includes('KHR_materials_specular')) issues.push('KHR_materials_specular still present');
    }

    // Verify pruned nodes are gone
    for (const pName of spec.pruneNodes || []) {
      if (after.nodeNames.has(pName)) issues.push(`Pruned node still exists: ${pName}`);
    }

    // Verify every referenced node still exists & transforms match
    for (const reqName of spec.mustExistNodes || []) {
      if (!after.nodeNames.has(reqName)) {
        issues.push(`Missing required node: ${reqName}`);
        continue;
      }
      const bt = before.nodeTransforms.get(reqName);
      const at = after.nodeTransforms.get(reqName);
      if (bt && at) {
        for (const k of ['t', 'r', 's']) {
          for (let i = 0; i < bt[k].length; i++) {
            if (Math.abs(bt[k][i] - at[k][i]) > 1e-4) {
              issues.push(`Transform drift on ${reqName}.${k}[${i}]`);
            }
          }
        }
      }
    }

    // Verify untouched-tri nodes kept exact triangle counts AND byte-identical TEXCOORD_0 UVs
    for (const exName of spec.mustKeepExactTris || []) {
      const bt = before.nodeTris.get(exName);
      const at = after.nodeTris.get(exName);
      if (bt !== at) {
        issues.push(`Expected exact tris on ${exName}: before=${bt}, after=${at}`);
      }
      const bUvHash = before.nodeUvHashes.get(exName);
      const aUvHash = after.nodeUvHashes.get(exName);
      if (bUvHash && bUvHash !== aUvHash) {
        issues.push(`TEXCOORD_0 modified on exact node ${exName}`);
      }
    }

    // Verify EVERY surviving mesh preserved all original vertex semantics (especially TEXCOORD_0!)
    for (const [nName, afterSems] of after.nodeSemantics.entries()) {
      const beforeSems = before.nodeSemantics.get(nName);
      if (!beforeSems) continue;
      for (const sem of beforeSems) {
        if (!afterSems.has(sem)) {
          issues.push(`Stripped vertex attribute ${sem} on ${nName}`);
        }
      }
    }

    // Verify bounding boxes across all surviving nodes
    let maxNodeDriftPct = 0;
    let worstDriftNode = '';
    for (const [nName, afterBox] of after.nodeBBoxes.entries()) {
      const beforeBox = before.nodeBBoxes.get(nName);
      if (!beforeBox) continue;
      const drift = computeBBoxDriftPct(beforeBox, afterBox);
      if (drift > maxNodeDriftPct) {
        maxNodeDriftPct = drift;
        worstDriftNode = nName;
      }
    }
    if (maxNodeDriftPct > 2.0) {
      issues.push(`BBox drift ${maxNodeDriftPct.toFixed(2)}% on ${worstDriftNode} (> 2.0%)`);
    }

    if (issues.length > 0) failures++;
    results.push({ file, before, after, maxNodeDriftPct, worstDriftNode, issues });
  }

  // -------------------------------------------------------------------------
  // Print Summary Table
  // -------------------------------------------------------------------------
  console.log('\n================ BEFORE vs AFTER GLB METRICS ================');
  const header = [
    'File'.padEnd(26),
    'Size(KB)'.padStart(15),
    'Tris'.padStart(16),
    'Draws'.padStart(9),
    'Tex'.padStart(7),
    'VRAM(MB)'.padStart(15),
    'BBoxDrift'.padStart(10),
    'Status',
  ].join(' | ');
  console.log(header);
  console.log('-'.repeat(header.length));

  let totBeforeSize = 0, totAfterSize = 0;
  let totBeforeTris = 0, totAfterTris = 0;
  let totBeforeDraws = 0, totAfterDraws = 0;
  let totBeforeTex = 0, totAfterTex = 0;
  let totBeforeVram = 0, totAfterVram = 0;

  for (const r of results) {
    totBeforeSize += r.before.fileSizeBytes;
    totAfterSize += r.after.fileSizeBytes;
    totBeforeTris += r.before.tris;
    totAfterTris += r.after.tris;
    totBeforeDraws += r.before.drawCalls;
    totAfterDraws += r.after.drawCalls;
    totBeforeTex += r.before.textures;
    totAfterTex += r.after.textures;
    totBeforeVram += r.before.totalVramBytes;
    totAfterVram += r.after.totalVramBytes;

    const szStr = `${(r.before.fileSizeBytes / 1024).toFixed(0)}->${(r.after.fileSizeBytes / 1024).toFixed(0)}`;
    const triStr = `${r.before.tris}->${r.after.tris}`;
    const drwStr = `${r.before.drawCalls}->${r.after.drawCalls}`;
    const texStr = `${r.before.textures}->${r.after.textures}`;
    const vramStr = `${(r.before.totalVramBytes / 1048576).toFixed(1)}->${(r.after.totalVramBytes / 1048576).toFixed(1)}`;
    const driftStr = `${r.maxNodeDriftPct.toFixed(2)}%`;
    const status = r.issues.length === 0 ? 'OK' : `FAIL: ${r.issues.join('; ')}`;

    console.log(
      [
        r.file.padEnd(26),
        szStr.padStart(15),
        triStr.padStart(16),
        drwStr.padStart(9),
        texStr.padStart(7),
        vramStr.padStart(15),
        driftStr.padStart(10),
        status,
      ].join(' | '),
    );
  }

  console.log('-'.repeat(header.length));
  const pct = (a, b) => (((b - a) / a) * 100).toFixed(1) + '%';
  console.log(
    [
      `TOTAL (${results.length} GLBs)`.padEnd(26),
      `${(totBeforeSize / 1024).toFixed(0)}->${(totAfterSize / 1024).toFixed(0)}`.padStart(15),
      `${totBeforeTris}->${totAfterTris}`.padStart(16),
      `${totBeforeDraws}->${totAfterDraws}`.padStart(9),
      `${totBeforeTex}->${totAfterTex}`.padStart(7),
      `${(totBeforeVram / 1048576).toFixed(1)}->${(totAfterVram / 1048576).toFixed(1)}`.padStart(15),
      ''.padStart(10),
      failures === 0 ? 'ALL PASS' : `${failures} FAILED`,
    ].join(' | '),
  );
  console.log(
    `Reductions: Size ${pct(totBeforeSize, totAfterSize)} | Tris ${pct(totBeforeTris, totAfterTris)} | Textures ${pct(totBeforeTex, totAfterTex)} | VRAM ${pct(totBeforeVram, totAfterVram)}`,
  );

  // Estimated triangles of the battle scene, bare table with ten cards: the original models against the ones it loads now
  const byFile = new Map(results.map((r) => [r.file, r]));
  const tris = (which, file, node) =>
    (node ? byFile.get(file)?.[which].nodeTris.get(node) : byFile.get(file)?.[which].tris) ?? 0;
  const sum = (which, files) => files.reduce((total, file) => total + tris(which, file), 0);
  const tenCards = (which) =>
    10 * ['front_face', 'back_face', 'edge_trim'].reduce((total, node) => total + tris(which, 'card_entity_3d.glb', node), 0);
  const liveBefore =
    sum('before', [
      'enemy_black_mist_hat.glb', 'enemy_hand_left.glb', 'enemy_hand_right.glb', 'desk_environment.glb', 'vital_ct_candle.glb',
      'trinity_plaque.glb', 'banker_lamp.glb', 'player_hq_crest.glb', 'vital_fs_vaultbox.glb', 'vital_ro_factory.glb',
      'crisis_flip_bar.glb', 'enacted_stamp.glb',
    ]) -
    17424 - 56 + // hidden parts of the opponent and of the desk
    3 * tris('before', 'pedestal_quantized.glb') +
    19 * tris('before', 'vital_fs_vaultbox.glb', 'ingot_prototype') +
    tenCards('before');
  const liveAfter =
    sum('after', ['desk_environment.glb', ...Object.keys(BUILT_MODELS)]) +
    2 * ['box_body', 'box_bulb', 'box_screen'].reduce((total, node) => total + tris('after', 'props_statues.glb', node), 0) +
    tenCards('after');
  console.log(
    `Estimated battle scene triangles (3 gauges, 10 cards): ${liveBefore.toLocaleString()} -> ${liveAfter.toLocaleString()} (${pct(liveBefore, liveAfter)})`,
  );

  if (failures > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
