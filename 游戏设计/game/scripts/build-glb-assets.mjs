/**
 * Reproducible 3D .glb Asset Generation Pipeline
 * Argentina Macroeconomic Policy Card Game (AP Macro Unit 4)
 *
 * Generates all 11 stylized low-poly PBR .glb assets into:
 *   game/public/assets/models/*.glb
 *
 * Run from game/:
 *   node scripts/build-glb-assets.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Polyfill FileReader for Three.js GLTFExporter binary mode in Node.js 26+
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          if (typeof this.onloadend === 'function') this.onloadend();
          else if (typeof this.onload === 'function') this.onload();
        })
        .catch((err) => {
          this.error = err;
          if (typeof this.onerror === 'function') this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          if (typeof this.onloadend === 'function') this.onloadend();
          else if (typeof this.onload === 'function') this.onload();
        })
        .catch((err) => {
          this.error = err;
          if (typeof this.onerror === 'function') this.onerror(err);
        });
    }
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(GAME_ROOT, 'public', 'assets', 'models');

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Shared Material Palette (20th-Century Archival Banker Desk PBR Materials)
// ---------------------------------------------------------------------------

function makeMaterials() {
  return {
    walnutDark: new THREE.MeshStandardMaterial({
      name: 'mat_walnut_dark',
      color: '#2A1A10',
      roughness: 0.62,
      metalness: 0.04,
    }),
    walnutTable: new THREE.MeshStandardMaterial({
      name: 'mat_walnut_table',
      color: '#24170F',
      roughness: 0.58,
      metalness: 0.04,
    }),
    walnutTrim: new THREE.MeshStandardMaterial({
      name: 'mat_walnut_trim',
      color: '#3B2415',
      roughness: 0.54,
      metalness: 0.05,
    }),
    mahogany: new THREE.MeshStandardMaterial({
      name: 'mat_mahogany',
      color: '#4B1E12',
      roughness: 0.36,
      metalness: 0.06,
    }),
    brass: new THREE.MeshStandardMaterial({
      name: 'mat_aged_brass',
      color: '#C49A45',
      roughness: 0.34,
      metalness: 0.84,
    }),
    brassDark: new THREE.MeshStandardMaterial({
      name: 'mat_bronze_dark',
      color: '#82632C',
      roughness: 0.44,
      metalness: 0.78,
    }),
    brassBright: new THREE.MeshStandardMaterial({
      name: 'mat_brass_bright',
      color: '#DBB75E',
      roughness: 0.26,
      metalness: 0.88,
    }),
    castIron: new THREE.MeshStandardMaterial({
      name: 'mat_cast_iron',
      color: '#24262B',
      roughness: 0.52,
      metalness: 0.74,
    }),
    charcoalFelt: new THREE.MeshStandardMaterial({
      name: 'mat_charcoal_felt',
      color: '#181A1F',
      roughness: 0.92,
      metalness: 0.02,
    }),
    voidBlack: new THREE.MeshStandardMaterial({
      name: 'mat_void_black',
      color: '#06070A',
      roughness: 1.0,
      metalness: 0.0,
    }),
    burgundyRibbon: new THREE.MeshStandardMaterial({
      name: 'mat_burgundy_ribbon',
      color: '#5A1A1E',
      roughness: 0.76,
      metalness: 0.05,
    }),
    crimsonWax: new THREE.MeshStandardMaterial({
      name: 'mat_crimson_wax',
      color: '#A83226',
      roughness: 0.36,
      metalness: 0.04,
    }),
    rubberInk: new THREE.MeshStandardMaterial({
      name: 'mat_rubber_ink',
      color: '#5E1B18',
      roughness: 0.84,
      metalness: 0.02,
    }),
    emeraldGlass: new THREE.MeshStandardMaterial({
      name: 'mat_emerald_glass',
      color: '#1E6B43',
      emissive: '#0B351E',
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.08,
    }),
    milkGlass: new THREE.MeshStandardMaterial({
      name: 'mat_milk_glass',
      color: '#F3ECD6',
      emissive: '#FFE8B0',
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.02,
    }),
    vaultGlass: new THREE.MeshStandardMaterial({
      name: 'mat_vault_glass',
      color: '#E8F0F2',
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    goldBullion: new THREE.MeshStandardMaterial({
      name: 'mat_gold_bullion',
      color: '#D8A83A',
      roughness: 0.24,
      metalness: 0.9,
    }),
    redBrick: new THREE.MeshStandardMaterial({
      name: 'mat_red_brick',
      color: '#8D3D2D',
      roughness: 0.88,
      metalness: 0.03,
    }),
    darkBrick: new THREE.MeshStandardMaterial({
      name: 'mat_dark_brick',
      color: '#6E2D20',
      roughness: 0.9,
      metalness: 0.04,
    }),
    stonePlinth: new THREE.MeshStandardMaterial({
      name: 'mat_stone_plinth',
      color: '#9C9486',
      roughness: 0.86,
      metalness: 0.02,
    }),
    slateRoof: new THREE.MeshStandardMaterial({
      name: 'mat_slate_roof',
      color: '#3B3F46',
      roughness: 0.78,
      metalness: 0.14,
    }),
    parchment: new THREE.MeshStandardMaterial({
      name: 'mat_parchment',
      color: '#EFE5D0',
      roughness: 0.86,
      metalness: 0.02,
    }),
    cardEdge: new THREE.MeshStandardMaterial({
      name: 'mat_card_edge',
      color: '#C8B38C',
      roughness: 0.56,
      metalness: 0.18,
    }),
    cardBack: new THREE.MeshStandardMaterial({
      name: 'mat_card_back',
      color: '#4E1C1B',
      roughness: 0.62,
      metalness: 0.12,
    }),
    wickChar: new THREE.MeshStandardMaterial({
      name: 'mat_wick_char',
      color: '#1C1917',
      roughness: 0.95,
      metalness: 0.0,
    }),
    cutRingRed: new THREE.MeshStandardMaterial({
      name: 'mat_cut_preview_ring',
      color: '#FF3B30',
      emissive: '#FF2A1F',
      emissiveIntensity: 1.8,
      roughness: 0.25,
      metalness: 0.1,
    }),
  };
}

// ---------------------------------------------------------------------------
// Geometry Helpers
// ---------------------------------------------------------------------------

function sanitizeNormals(geom) {
  let norm = geom.getAttribute('normal');
  if (!norm) {
    geom.computeVertexNormals();
    norm = geom.getAttribute('normal');
  }
  for (let i = 0; i < norm.count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const len = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(len) || len < 1e-6) {
      norm.setXYZ(i, 0, 1, 0);
    } else if (Math.abs(len - 1) > 1e-4) {
      norm.setXYZ(i, nx / len, ny / len, nz / len);
    }
  }
  norm.needsUpdate = true;
  return geom;
}

function normalizeGeometry(geom, keepColor = false) {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  sanitizeNormals(g);
  const posCount = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  const allowed = new Set(keepColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv']);
  for (const key of Object.keys(g.attributes)) {
    if (!allowed.has(key)) {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function mergeParts(geoms, keepColor = false) {
  const normalized = geoms.map((g) => normalizeGeometry(g, keepColor));
  const merged = mergeGeometries(normalized, false);
  if (!merged) {
    throw new Error('mergeGeometries returned null — mismatched attributes!');
  }
  // Re-index welded identical position+normal+uv vertices to keep binary GLB compact (<1.5MB)
  const indexed = mergeVertices(merged, 1e-4);
  sanitizeNormals(indexed);
  return indexed;
}

function transformGeom(geom, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  geom.applyMatrix4(m);
  if (sx !== sy || sy !== sz) {
    sanitizeNormals(geom);
  }
  return geom;
}

function makeBox(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  return transformGeom(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

function makeCyl(rt, rb, h, segs = 12, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  return transformGeom(new THREE.CylinderGeometry(rt, rb, h, segs), x, y, z, rx, ry, rz);
}

function makeRivet(r, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.SphereGeometry(r, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
  return transformGeom(g, x, y, z, rx, ry, rz);
}

function createRoundedRectShape(w, h, r) {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return shape;
}

function makeRoundedRectFace(w, h, r, zOffset, flipBack = false) {
  const shape = createRoundedRectShape(w, h, r);
  const g = new THREE.ShapeGeometry(shape, 8);
  const pos = g.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const u = (px + w / 2) / w;
    const v = (py + h / 2) / h;
    uvs[i * 2] = flipBack ? 1 - u : u;
    uvs[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (flipBack) {
    // Rotate 180 deg around Y so face points toward -Z with valid CCW winding
    g.rotateY(Math.PI);
  }
  g.translate(0, 0, zOffset);
  g.computeVertexNormals();
  return g;
}

function makeArchedShape(w, h) {
  const hw = w / 2;
  const archR = hw;
  const rectH = Math.max(0.01, h - archR);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, rectH);
  shape.absarc(0, rectH, archR, 0, Math.PI, false);
  shape.lineTo(-hw, 0);
  return shape;
}

function makeArchedPaneGeom(w, h) {
  const shape = makeArchedShape(w, h);
  const g = new THREE.ShapeGeometry(shape, 10);
  const pos = g.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getX(i) + w / 2) / w;
    uvs[i * 2 + 1] = pos.getY(i) / h;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

function makeBeveledBullionGeom(w = 0.174, h = 0.145, d = 0.255) {
  // Classic trapezoidal bullion ingot cross-section extruded along Z with subtle chamfers
  const bw = w / 2;
  const tw = w * 0.36;
  const shape = new THREE.Shape();
  shape.moveTo(-bw, 0);
  shape.lineTo(bw, 0);
  shape.lineTo(tw, h);
  shape.lineTo(-tw, h);
  shape.closePath();

  const bevel = 0.012;
  const depth = d - bevel * 2;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 4,
  });
  g.translate(0, bevel * 0.85, -depth / 2);
  // Normalize bottom tightly to y = 0
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y, 0);
  g.computeVertexNormals();
  return g;
}

function makeOvalChainLink(length = 0.13, width = 0.068, tube = 0.014) {
  const pts = [];
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * (length * 0.5);
    const y = Math.sin(a) * (width * 0.5);
    pts.push(new THREE.Vector3(x, y, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(curve, 10, tube, 5, true);
}

// ---------------------------------------------------------------------------
// 1. enemy_black_mist_hat.glb (Approved A1: Homburg/Fedora + Pinpoint Eyes)
// ---------------------------------------------------------------------------

function buildEnemyBlackMistHat() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'enemy_black_mist_hat_scene';

  const hatRoot = new THREE.Group();
  hatRoot.name = 'hat_root';
  root.add(hatRoot);

  // Sculpted Homburg/Fedora crown (oval, center crease, front pinches)
  const radSegs = 32;
  const ringSegs = 14;
  const crownPositions = [];
  const crownUvs = [];
  const crownIndices = [];

  for (let iy = 0; iy <= ringSegs; iy++) {
    const v = iy / ringSegs; // 0 = base at brim (y=0.14), 1 = top apex
    for (let ix = 0; ix <= radSegs; ix++) {
      const u = ix / radSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta); // +X right
      const sinT = Math.sin(theta); // +Z front

      // Oval crown cross-section tapering softly toward top
      let rx = 0.43 * (1 - 0.16 * Math.pow(v, 1.3));
      let rz = 0.52 * (1 - 0.14 * Math.pow(v, 1.3));

      // Front side pinches (classic 1930s Fedora/Homburg dents near front-left & front-right)
      const frontMask = Math.max(0, sinT - 0.15) * Math.pow(Math.abs(cosT), 0.7);
      const pinchBand = Math.sin(Math.min(1, Math.max(0, (v - 0.28) / 0.62)) * Math.PI);
      const pinch = frontMask * pinchBand * 0.085;
      rx -= pinch;

      // Top dome closure
      let radialScale = 1.0;
      let y = 0.14 + v * 0.56;
      if (v > 0.72) {
        const tv = (v - 0.72) / 0.28; // 0 -> 1 across crown top
        radialScale = Math.cos(tv * Math.PI * 0.5);
        y = 0.14 + 0.72 * 0.56 + Math.sin(tv * Math.PI * 0.5) * 0.16;

        // Classic center Homburg trench running front-to-back along Z
        const centerProximity = Math.exp(-Math.pow(cosT * radialScale * 3.1, 2));
        const ridgeBoost = Math.exp(-Math.pow((Math.abs(cosT) - 0.65) * 3.0, 2)) * 0.032 * Math.sin(tv * Math.PI);
        const creaseDepth = 0.095 * centerProximity * Math.sin(Math.min(1, tv * 1.15) * Math.PI * 0.85);
        y += ridgeBoost - creaseDepth;
      }

      const px = cosT * rx * radialScale;
      const pz = sinT * rz * radialScale;

      crownPositions.push(px, y, pz);
      crownUvs.push(u, v);
    }
  }

  for (let iy = 0; iy < ringSegs; iy++) {
    for (let ix = 0; ix < radSegs; ix++) {
      const a = iy * (radSegs + 1) + ix;
      const b = a + 1;
      const c = a + (radSegs + 1);
      const d = c + 1;
      crownIndices.push(a, c, b, b, c, d);
    }
  }

  const crownGeom = new THREE.BufferGeometry();
  crownGeom.setAttribute('position', new THREE.Float32BufferAttribute(crownPositions, 3));
  crownGeom.setAttribute('uv', new THREE.Float32BufferAttribute(crownUvs, 2));
  crownGeom.setIndex(crownIndices);
  crownGeom.computeVertexNormals();

  // Curved thick Fedora/Homburg brim (front dips down mysteriously, sides curl gently up)
  const brimRadSegs = 36;
  const brimProfile = [
    // [tOut, yOffset] from inner crown top -> outer edge -> curled lip -> underside -> inner crown bottom
    [0.0, 0.025],
    [0.28, 0.014],
    [0.62, 0.008],
    [0.88, 0.022],
    [1.0, 0.038],
    [1.01, 0.024],
    [0.98, 0.004],
    [0.68, -0.015],
    [0.32, -0.012],
    [0.0, -0.01],
  ];

  const brimPos = [];
  const brimUv = [];
  const brimIdx = [];
  const pLen = brimProfile.length;

  for (let ip = 0; ip < pLen; ip++) {
    const [tOut, localY] = brimProfile[ip];
    for (let ix = 0; ix <= brimRadSegs; ix++) {
      const u = ix / brimRadSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const rx = 0.42 + tOut * 0.34;
      const rz = 0.51 + tOut * 0.38;

      // Iconic snap-brim wave: dips subtly in front (+Z), lifts cleanly on sides (±X) & slight kick in back (-Z)
      const sideCurl = Math.pow(Math.abs(cosT), 1.6) * 0.085 * tOut;
      const frontDip = Math.max(0, sinT) * -0.065 * Math.pow(tOut, 1.2);
      const backLift = Math.max(0, -sinT) * 0.03 * tOut;

      const px = cosT * rx;
      const pz = sinT * rz;
      const py = 0.145 + localY + sideCurl + frontDip + backLift;

      brimPos.push(px, py, pz);
      brimUv.push(u, ip / (pLen - 1));
    }
  }

  for (let ip = 0; ip < pLen - 1; ip++) {
    for (let ix = 0; ix < brimRadSegs; ix++) {
      const a = ip * (brimRadSegs + 1) + ix;
      const b = a + 1;
      const c = a + (brimRadSegs + 1);
      const d = c + 1;
      brimIdx.push(a, b, c, b, d, c);
    }
  }

  const brimGeom = new THREE.BufferGeometry();
  brimGeom.setAttribute('position', new THREE.Float32BufferAttribute(brimPos, 3));
  brimGeom.setAttribute('uv', new THREE.Float32BufferAttribute(brimUv, 2));
  brimGeom.setIndex(brimIdx);
  brimGeom.computeVertexNormals();

  const feltMesh = new THREE.Mesh(mergeParts([crownGeom, brimGeom]), M.charcoalFelt);
  feltMesh.name = 'fedora_felt_body';
  hatRoot.add(feltMesh);

  // Pitch-black shadow void cap recessed under the brim so no backface shows from low angles
  const voidCap = new THREE.Mesh(
    transformGeom(new THREE.CylinderGeometry(0.41, 0.34, 0.16, 20), 0, 0.09, 0, 0, 0, 0, 1.0, 1.0, 1.18),
    M.voidBlack,
  );
  voidCap.name = 'hat_inner_void';
  hatRoot.add(voidCap);

  // Dark Burgundy Grosgrain Ribbon wrapping base of crown + folded back-left bow (A1 reference)
  const ribbonPos = [];
  const ribbonUv = [];
  const ribbonIdx = [];
  const rSegs = 32;
  const rRows = [
    [0.162, 0.437, 0.527],
    [0.215, 0.429, 0.519],
    [0.285, 0.420, 0.510],
  ];
  for (let iy = 0; iy < rRows.length; iy++) {
    const [ry, rrx, rrz] = rRows[iy];
    for (let ix = 0; ix <= rSegs; ix++) {
      const u = ix / rSegs;
      const theta = u * Math.PI * 2;
      ribbonPos.push(Math.cos(theta) * rrx, ry, Math.sin(theta) * rrz);
      ribbonUv.push(u, iy / (rRows.length - 1));
    }
  }
  for (let iy = 0; iy < rRows.length - 1; iy++) {
    for (let ix = 0; ix < rSegs; ix++) {
      const a = iy * (rSegs + 1) + ix;
      const b = a + 1;
      const c = a + (rSegs + 1);
      const d = c + 1;
      ribbonIdx.push(a, c, b, b, c, d);
    }
  }
  const ribbonBand = new THREE.BufferGeometry();
  ribbonBand.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPos, 3));
  ribbonBand.setAttribute('uv', new THREE.Float32BufferAttribute(ribbonUv, 2));
  ribbonBand.setIndex(ribbonIdx);
  ribbonBand.computeVertexNormals();

  // Folded ribbon bow on back-left (visible in A1 BACK & SIDE views)
  const bowParts = [
    ribbonBand,
    makeBox(0.055, 0.125, 0.045, -0.37, 0.222, -0.27, 0, 0.72, 0),
    makeBox(0.11, 0.105, 0.032, -0.405, 0.224, -0.215, 0, 0.42, 0.08),
    makeBox(0.11, 0.105, 0.032, -0.315, 0.224, -0.325, 0, 1.02, -0.08),
    makeBox(0.04, 0.065, 0.025, -0.39, 0.18, -0.29, 0.18, 0.72, 0.25),
  ];
  const ribbonMesh = new THREE.Mesh(mergeParts(bowParts), M.burgundyRibbon);
  ribbonMesh.name = 'fedora_ribbon';
  hatRoot.add(ribbonMesh);

  // Two pinpoint glowing cool-white eyes right beneath the shadowed front brim
  const makeEyeMat = (name) =>
    new THREE.MeshStandardMaterial({
      name,
      color: '#F4F8FF',
      emissive: '#DCEEFF',
      emissiveIntensity: 2.8,
      roughness: 0.1,
      metalness: 0.0,
    });

  const eyeGeom = transformGeom(new THREE.SphereGeometry(0.034, 12, 10), 0, 0, 0, 0, 0, 0, 1.32, 0.78, 0.75);

  const eyeLeft = new THREE.Mesh(eyeGeom.clone(), makeEyeMat('mat_eye_left'));
  eyeLeft.name = 'eye_left';
  eyeLeft.position.set(-0.165, -0.095, 0.295);
  hatRoot.add(eyeLeft);

  const eyeRight = new THREE.Mesh(eyeGeom.clone(), makeEyeMat('mat_eye_right'));
  eyeRight.name = 'eye_right';
  eyeRight.position.set(0.165, -0.095, 0.295);
  hatRoot.add(eyeRight);

  return root;
}

// ---------------------------------------------------------------------------
// 2. pedestal_quantized.glb (Approved A2 Unified 15°-Tilted Industrial Base)
// ---------------------------------------------------------------------------

function buildPedestalQuantized() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'pedestal_quantized_scene';

  const W = 1.76; // X: [-0.88, +0.88]
  const H = 0.72; // Top mounting tray at y = 0.72
  const Z_BACK = -0.60;
  const Z_FRONT_BOT = 0.62;
  const TILT_DEG = 15;
  const TILT_RAD = (TILT_DEG * Math.PI) / 180;
  // Front sloped face rises from (y=0.07, z=0.61) up to (y=0.72, z=0.61 - 0.65 * tan(15°))
  const Z_FRONT_TOP = Z_FRONT_BOT - (H - 0.07) * Math.tan(TILT_RAD); // ≈ 0.4458

  // 1. Trapezoidal walnut wood core (extruded along X)
  const coreShape = new THREE.Shape();
  coreShape.moveTo(Z_BACK, 0.05);
  coreShape.lineTo(Z_FRONT_BOT, 0.05);
  coreShape.lineTo(Z_FRONT_BOT, 0.08);
  coreShape.lineTo(Z_FRONT_TOP, H - 0.02);
  coreShape.lineTo(Z_BACK, H - 0.02);
  coreShape.closePath();

  const coreExtrude = new THREE.ExtrudeGeometry(coreShape, {
    depth: W - 0.06,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  // ExtrudeGeometry extrudes along +Z; rotate -90° around Y so 2D X->world +Z, extrude->world +X
  // Wait: let's check rotation: rotateY(-PI/2) maps (x, y, z) -> (-z, y, x).
  // So 2D x (=Z coordinate!) becomes world +Z, and extrude z becomes world -X!
  coreExtrude.rotateY(-Math.PI / 2);
  coreExtrude.translate((W - 0.06) / 2, 0, 0);
  coreExtrude.computeVertexNormals();

  // Recessed walnut top deck inside brass mounting rim
  const topDeck = makeBox(W - 0.14, 0.024, Z_FRONT_TOP - Z_BACK - 0.10, 0, H - 0.012, (Z_BACK + Z_FRONT_TOP) * 0.5);

  const walnutMesh = new THREE.Mesh(mergeParts([coreExtrude, topDeck]), M.walnutDark);
  walnutMesh.name = 'pedestal_walnut_core';
  root.add(walnutMesh);

  // 2. Riveted aged-brass skirting, corner brackets, top mounting tray lip, and front bezel frame
  const brassParts = [];

  // Bottom stepped brass plinth skirt
  brassParts.push(makeBox(W + 0.04, 0.055, Z_FRONT_BOT - Z_BACK + 0.04, 0, 0.0275, (Z_BACK + Z_FRONT_BOT) * 0.5));
  brassParts.push(makeBox(W + 0.01, 0.032, Z_FRONT_BOT - Z_BACK + 0.01, 0, 0.068, (Z_BACK + Z_FRONT_BOT) * 0.5));

  // Top brass mounting tray rim (4 rails framing top deck at y = 0.72)
  const topDepth = Z_FRONT_TOP - Z_BACK;
  const topCenterZ = (Z_BACK + Z_FRONT_TOP) * 0.5;
  const rimH = 0.048;
  const rimT = 0.065;
  brassParts.push(makeBox(W + 0.03, rimH, rimT, 0, H - 0.01, Z_FRONT_TOP - rimT * 0.35)); // front rail
  brassParts.push(makeBox(W + 0.03, rimH, rimT, 0, H - 0.01, Z_BACK + rimT * 0.35)); // back rail
  brassParts.push(makeBox(rimT, rimH, topDepth + 0.02, -W / 2 + rimT * 0.35, H - 0.01, topCenterZ)); // left rail
  brassParts.push(makeBox(rimT, rimH, topDepth + 0.02, W / 2 - rimT * 0.35, H - 0.01, topCenterZ)); // right rail

  // 4 Top brass L-corner gusset plates with rivets (matches A2 TOP view!)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (W / 2 - 0.055);
      const cz = sz > 0 ? Z_FRONT_TOP - 0.055 : Z_BACK + 0.055;
      brassParts.push(makeBox(0.16, 0.014, 0.16, cx, H + 0.018, cz));
      brassParts.push(makeRivet(0.016, cx + sx * 0.045, H + 0.025, cz + sz * 0.045));
      brassParts.push(makeRivet(0.016, cx - sx * 0.045, H + 0.025, cz + sz * 0.045));
      brassParts.push(makeRivet(0.016, cx + sx * 0.045, H + 0.025, cz - sz * 0.045));
    }
  }

  // Side vertical & sloped corner edge brass trim strips + side corner rivets
  const slopeLen = Math.hypot(H - 0.07, Z_FRONT_BOT - Z_FRONT_TOP);
  const slopeMidY = (0.07 + H) * 0.5;
  const slopeMidZ = (Z_FRONT_BOT + Z_FRONT_TOP) * 0.5;
  for (const sx of [-1, 1]) {
    const xPos = sx * (W / 2 - 0.01);
    // Front sloped corner angle iron
    brassParts.push(makeBox(0.065, slopeLen, 0.065, xPos, slopeMidY, slopeMidZ, -TILT_RAD, 0, 0));
    // Rear vertical corner angle iron
    brassParts.push(makeBox(0.065, H - 0.06, 0.065, xPos, H * 0.5, Z_BACK + 0.015));
    // Side decorative rivets at top/bottom corners
    const sideRotZ = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    brassParts.push(makeRivet(0.015, sx * (W / 2 + 0.022), 0.12, Z_FRONT_BOT - 0.06, 0, 0, sideRotZ));
    brassParts.push(makeRivet(0.015, sx * (W / 2 + 0.022), 0.12, Z_BACK + 0.06, 0, 0, sideRotZ));
    brassParts.push(makeRivet(0.015, sx * (W / 2 + 0.022), H - 0.08, Z_FRONT_TOP - 0.05, 0, 0, sideRotZ));
    brassParts.push(makeRivet(0.015, sx * (W / 2 + 0.022), H - 0.08, Z_BACK + 0.06, 0, 0, sideRotZ));
  }

  // Front 15°-tilted unified brass display faceplate & bezel frame
  // Helper: place local coordinates (lx, ly, lz) onto the 15° front sloped face centered at (0, slopeMidY, slopeMidZ)
  const normalY = Math.sin(TILT_RAD);
  const normalZ = Math.cos(TILT_RAD);
  const upY = Math.cos(TILT_RAD);
  const upZ = -Math.sin(TILT_RAD);
  const onFrontSlope = (lx, ly, lz) => [
    lx,
    slopeMidY + ly * upY + lz * normalY,
    slopeMidZ + ly * upZ + lz * normalZ,
  ];

  // Outer raised brass escutcheon border frame around front panel + alarm bulb
  const escW = 1.56;
  const escH = 0.48;
  const barT = 0.042;
  const barD = 0.036;
  // Top & bottom bezel rails
  brassParts.push(makeBox(escW, barT, barD, ...onFrontSlope(0, escH / 2 - barT / 2, 0.018), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(escW, barT, barD, ...onFrontSlope(0, -escH / 2 + barT / 2, 0.018), -TILT_RAD, 0, 0));
  // Left, right, and inner divider rails separating panel_screen (left) from alarm_bulb (right)
  brassParts.push(makeBox(barT, escH, barD, ...onFrontSlope(-escW / 2 + barT / 2, 0, 0.018), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(barT, escH, barD, ...onFrontSlope(escW / 2 - barT / 2, 0, 0.018), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(0.034, escH - barT, barD, ...onFrontSlope(0.445, 0, 0.018), -TILT_RAD, 0, 0));

  // Brass backplate inside bezel behind screen & alarm bulb
  brassParts.push(makeBox(escW - 0.02, escH - 0.02, 0.018, ...onFrontSlope(0, 0, 0.004), -TILT_RAD, 0, 0));

  // Front bezel corner rivets
  for (const rx of [-escW / 2 + 0.024, 0.445, escW / 2 - 0.024]) {
    for (const ry of [-escH / 2 + 0.024, escH / 2 - 0.024]) {
      brassParts.push(makeRivet(0.013, ...onFrontSlope(rx, ry, 0.036), Math.PI / 2 - TILT_RAD, 0, 0));
    }
  }

  // Turned brass circular collar housing for rightmost alarm_bulb
  const bulbX = 0.605;
  brassParts.push(
    makeCyl(0.118, 0.138, 0.042, 20, ...onFrontSlope(bulbX, 0, 0.028), Math.PI / 2 - TILT_RAD, 0, 0),
  );
  // Subtle guard ring around alarm bulb
  const guardRing = transformGeom(
    new THREE.TorusGeometry(0.112, 0.014, 8, 20),
    ...onFrontSlope(bulbX, 0, 0.048),
    -TILT_RAD,
    0,
    0,
  );
  brassParts.push(guardRing);

  const brassMesh = new THREE.Mesh(mergeParts(brassParts), M.brass);
  brassMesh.name = 'pedestal_brass_hardware';
  root.add(brassMesh);

  // Required Node 1: panel_screen (512x160 = 3.2:1 planar quad with exact [0,1] UVs facing outward)
  const screenW = 1.152;
  const screenH = 0.36; // 1.152 / 0.36 = 3.200 exact match for 512x160 CanvasTexture!
  const panelScreenMat = new THREE.MeshStandardMaterial({
    name: 'mat_panel_screen',
    color: '#D8C9A8',
    roughness: 0.42,
    metalness: 0.08,
  });
  const panelScreen = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), panelScreenMat);
  panelScreen.name = 'panel_screen';
  panelScreen.position.set(...onFrontSlope(-0.155, 0, 0.022));
  panelScreen.rotation.set(-TILT_RAD, 0, 0);
  root.add(panelScreen);

  // Required Node 2: alarm_bulb (domed red-glass indicator lens at rightmost bezel)
  const alarmBulbMat = new THREE.MeshStandardMaterial({
    name: 'mat_alarm_bulb',
    color: '#C82222',
    emissive: '#6E0A0A',
    emissiveIntensity: 0.5,
    roughness: 0.15,
    metalness: 0.06,
  });
  const bulbGeom = new THREE.SphereGeometry(0.096, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  // Sphere hemisphere top points along +Y; rotate +90° around X so dome faces +Z (then -TILT_RAD tilts up 15°)
  bulbGeom.rotateX(Math.PI / 2);
  const alarmBulb = new THREE.Mesh(bulbGeom, alarmBulbMat);
  alarmBulb.name = 'alarm_bulb';
  alarmBulb.position.set(...onFrontSlope(bulbX, 0, 0.044));
  alarmBulb.rotation.set(-TILT_RAD, 0, 0);
  root.add(alarmBulb);

  return root;
}

// ---------------------------------------------------------------------------
// 3. vital_ct_candle.glb (Approved A2_1: Brass Saucer + Scale + Wax + Flame)
// ---------------------------------------------------------------------------

function buildVitalCtCandle() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'vital_ct_candle_scene';

  // 1. Aged brass candlestick saucer + urn socket + side finger-ring + vertical 0-100 scale ruler
  const saucerPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.36, 0.022),
    new THREE.Vector2(0.47, 0.075),
    new THREE.Vector2(0.515, 0.118),
    new THREE.Vector2(0.525, 0.138),
    new THREE.Vector2(0.495, 0.146),
    new THREE.Vector2(0.455, 0.115),
    new THREE.Vector2(0.32, 0.062),
    new THREE.Vector2(0.18, 0.068),
    new THREE.Vector2(0.145, 0.11),
    new THREE.Vector2(0.12, 0.155),
    new THREE.Vector2(0.165, 0.215),
    new THREE.Vector2(0.175, 0.285),
    new THREE.Vector2(0.228, 0.342),
    new THREE.Vector2(0.232, 0.366),
    new THREE.Vector2(0.195, 0.372),
    new THREE.Vector2(0.158, 0.352),
    new THREE.Vector2(0.152, 0.325),
    new THREE.Vector2(0.0, 0.325),
  ];
  const saucerGeom = new THREE.LatheGeometry(saucerPts, 28);

  // Curved brass finger-ring loop on +X side with classic thumb-rest finial (A2_1)
  const ringCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.46, 0.095, 0),
    new THREE.Vector3(0.58, 0.125, 0),
    new THREE.Vector3(0.67, 0.215, 0),
    new THREE.Vector3(0.65, 0.32, 0),
    new THREE.Vector3(0.55, 0.355, 0),
    new THREE.Vector3(0.46, 0.295, 0),
    new THREE.Vector3(0.44, 0.16, 0),
  ]);
  const fingerRing = new THREE.TubeGeometry(ringCurve, 22, 0.022, 8, false);

  // Decorative thumb curl at top of finger ring
  const thumbCurl = new THREE.SphereGeometry(0.028, 8, 6);
  transformGeom(thumbCurl, 0.675, 0.325, 0, 0, 0, 0, 1.2, 0.85, 0.85);

  // Vertical right-side brass 0-100 scale ruler (x = +0.34, z = -0.04, y = 0.05..1.48)
  const rulerParts = [
    // Foot pedestal welded to saucer/desk
    makeBox(0.14, 0.045, 0.07, 0.35, 0.0225, -0.04),
    // Main vertical brass ruler bar spanning candle height (y=0.34 is 0, y=1.44 is 100)
    makeBox(0.115, 1.44, 0.022, 0.35, 0.76, -0.04),
    // Rounded top finial cap
    makeCyl(0.057, 0.057, 0.022, 12, 0.35, 1.48, -0.04, Math.PI / 2, 0, 0),
  ];

  const brassHolderMesh = new THREE.Mesh(
    mergeParts([saucerGeom, fingerRing, thumbCurl, ...rulerParts]),
    M.brass,
  );
  brassHolderMesh.name = 'candlestick_holder';
  root.add(brassHolderMesh);

  // Etched dark-bronze 0-100 graduation ticks on the front face of the brass ruler
  const tickParts = [];
  for (let i = 0; i <= 10; i++) {
    const ty = 0.34 + (i / 10) * 1.10;
    const isMajor = i === 0 || i === 5 || i === 10;
    const tickW = isMajor ? 0.068 : 0.042;
    const tickH = isMajor ? 0.015 : 0.009;
    tickParts.push(makeBox(tickW, tickH, 0.008, 0.35 - (0.115 - tickW) * 0.42, ty, -0.026));
  }
  const rulerTicksMesh = new THREE.Mesh(mergeParts(tickParts), M.brassDark);
  rulerTicksMesh.name = 'ruler_ticks';
  root.add(rulerTicksMesh);

  // Required Node 1: candle_body (PIVOT AT BASE y=0 in local space -> placed at world y=0.34 inside cup!)
  // Runtime scales candle_body.scale.y = Math.max(0.08, ct / 100) cleanly downward!
  const CANDLE_BASE_Y = 0.34;
  const CANDLE_FULL_H = 1.10;

  const candleBody = new THREE.Group();
  candleBody.name = 'candle_body';
  candleBody.position.set(0, CANDLE_BASE_Y, 0);
  root.add(candleBody);

  // Sculpted organic hand-dipped crimson wax pillar with concave melted crater at top (local y: 0 -> 1.10)
  const waxProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.146, 0.0),
    new THREE.Vector2(0.145, 0.25),
    new THREE.Vector2(0.142, 0.65),
    new THREE.Vector2(0.146, 0.96),
    new THREE.Vector2(0.152, 1.055),
    new THREE.Vector2(0.138, 1.095),
    new THREE.Vector2(0.105, 1.088),
    new THREE.Vector2(0.055, 1.052),
    new THREE.Vector2(0.0, 1.045),
  ];
  const waxPillar = new THREE.LatheGeometry(waxProfile, 24);

  // Add subtle organic undulation around top rim + 6 melted wax drips cascading down sides
  const waxPos = waxPillar.getAttribute('position');
  for (let i = 0; i < waxPos.count; i++) {
    const px = waxPos.getX(i);
    const py = waxPos.getY(i);
    const pz = waxPos.getZ(i);
    if (py > 0.92) {
      const a = Math.atan2(pz, px);
      const t = (py - 0.92) / 0.18;
      const wave = (Math.sin(a * 3 + 0.4) * 0.016 + Math.cos(a * 5 - 0.8) * 0.009) * t;
      waxPos.setY(i, py + wave);
    }
  }
  waxPillar.computeVertexNormals();

  const dripSpecs = [
    { angle: 0.35, len: 0.36, rad: 0.022 },
    { angle: 1.25, len: 0.24, rad: 0.019 },
    { angle: 2.15, len: 0.42, rad: 0.024 },
    { angle: 3.10, len: 0.28, rad: 0.020 },
    { angle: 4.20, len: 0.33, rad: 0.021 },
    { angle: 5.35, len: 0.19, rad: 0.018 },
  ];
  const waxParts = [waxPillar];
  for (const d of dripSpecs) {
    const r = 0.143;
    const dx = Math.cos(d.angle) * r;
    const dz = Math.sin(d.angle) * r;
    const topY = CANDLE_FULL_H - 0.03;
    const botY = topY - d.len;
    // Tapered wax drip streak
    waxParts.push(makeCyl(d.rad * 0.85, d.rad * 0.65, d.len, 8, dx, (topY + botY) * 0.5, dz));
    // Teardrop bead at tip of drip
    waxParts.push(transformGeom(new THREE.SphereGeometry(d.rad * 1.12, 8, 6), dx, botY, dz, 0, 0, 0, 0.9, 1.35, 0.9));
  }

  const waxMesh = new THREE.Mesh(mergeParts(waxParts), M.crimsonWax);
  waxMesh.name = 'candle_wax_mesh';
  candleBody.add(waxMesh);

  // Curved charred cotton wick rising slightly out of the wax crater
  const wickCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.04, 0),
    new THREE.Vector3(0.004, 1.09, 0.002),
    new THREE.Vector3(0.012, 1.145, 0.005),
  ]);
  const wickMesh = new THREE.Mesh(new THREE.TubeGeometry(wickCurve, 8, 0.0085, 6, false), M.wickChar);
  wickMesh.name = 'candle_wick';
  candleBody.add(wickMesh);

  // Required Node 2: candle_flame (teardrop LatheGeometry with clean v in [0,1] from wick base to tip)
  const flamePts = [];
  const fSegs = 12;
  const FLAME_H = 0.32;
  for (let i = 0; i <= fSegs; i++) {
    const t = i / fSegs; // 0 = base, 1 = sharp tip
    // Classic smooth teardrop radius profile
    const r = Math.sin(Math.pow(t, 0.68) * Math.PI) * 0.068 * (1.0 - 0.25 * t);
    flamePts.push(new THREE.Vector2(Math.max(0.0005, r), t * FLAME_H));
  }
  const flameGeom = new THREE.LatheGeometry(flamePts, 16);
  // Ensure uv.y maps strictly 0 at base -> 1 at tip for candleFlameShader
  const fPos = flameGeom.getAttribute('position');
  const fUv = flameGeom.getAttribute('uv');
  for (let i = 0; i < fPos.count; i++) {
    fUv.setY(i, Math.min(1, Math.max(0, fPos.getY(i) / FLAME_H)));
  }
  sanitizeNormals(flameGeom);

  const flameMat = new THREE.MeshStandardMaterial({
    name: 'mat_candle_flame_fallback',
    color: '#FFF2B2',
    emissive: '#FF9A2E',
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
  });
  const candleFlame = new THREE.Mesh(flameGeom, flameMat);
  candleFlame.name = 'candle_flame';
  candleFlame.position.set(0.01, CANDLE_BASE_Y + CANDLE_FULL_H + 0.025, 0.004);
  root.add(candleFlame);

  // Required Node 3: cut_preview_ring (dashed crimson 3D ring encircling candle pillar for LIFE=COST hover)
  const dashCount = 12;
  const dashRadius = 0.215;
  const dashArc = ((Math.PI * 2) / dashCount) * 0.56;
  const dashParts = [];
  for (let i = 0; i < dashCount; i++) {
    const startA = (i / dashCount) * Math.PI * 2;
    const arcGeom = new THREE.TorusGeometry(dashRadius, 0.015, 6, 6, dashArc);
    // Torus lies in XY plane; rotateX(PI/2) puts it horizontal in XZ plane
    transformGeom(arcGeom, 0, 0, 0, Math.PI / 2, 0, startA);
    dashParts.push(arcGeom);
  }
  const cutPreviewRing = new THREE.Mesh(mergeParts(dashParts), M.cutRingRed);
  cutPreviewRing.name = 'cut_preview_ring';
  cutPreviewRing.position.set(0, CANDLE_BASE_Y + CANDLE_FULL_H * 0.72, 0);
  root.add(cutPreviewRing);

  return root;
}

// ---------------------------------------------------------------------------
// 4. vital_fs_vaultbox.glb (Approved A2_2: Brass Glass Vault + Hazard + Ingot)
// ---------------------------------------------------------------------------

function buildVitalFsVaultbox() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'vital_fs_vaultbox_scene';

  const W = 1.24; // X: [-0.62, +0.62]
  const D = 0.86; // Z: [-0.43, +0.43]
  const H = 1.04; // Y: [0, 1.04]
  const LID_Y = 0.82;
  const POST = 0.075;

  const brassParts = [];

  // Bottom solid brass base slab & corner lip
  brassParts.push(makeBox(W, 0.088, D, 0, 0.044, 0));

  // 4 vertical corner columns (base -> lid seam)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (W / 2 - POST / 2);
      const cz = sz * (D / 2 - POST / 2);
      brassParts.push(makeBox(POST, H - 0.08, POST, cx, 0.08 + (H - 0.08) * 0.5, cz));
      // Decorative corner gusset brackets at bottom & top of each vertical face
      brassParts.push(makeBox(0.14, 0.12, 0.025, sx * (W / 2 - 0.07), 0.13, sz * (D / 2 + 0.004)));
      brassParts.push(makeBox(0.14, 0.12, 0.025, sx * (W / 2 - 0.07), H - 0.06, sz * (D / 2 + 0.004)));
      brassParts.push(makeBox(0.025, 0.12, 0.14, sx * (W / 2 + 0.004), 0.13, sz * (D / 2 - 0.07)));
      brassParts.push(makeBox(0.025, 0.12, 0.14, sx * (W / 2 + 0.004), H - 0.06, sz * (D / 2 - 0.07)));

      // Rivets on front/back corner brackets
      const frontRotX = sz > 0 ? Math.PI / 2 : -Math.PI / 2;
      brassParts.push(makeRivet(0.013, sx * (W / 2 - 0.038), 0.13, sz * (D / 2 + 0.018), frontRotX, 0, 0));
      brassParts.push(makeRivet(0.013, sx * (W / 2 - 0.038), H - 0.055, sz * (D / 2 + 0.018), frontRotX, 0, 0));
      // Top lid corner rivets
      brassParts.push(makeRivet(0.013, sx * (W / 2 - 0.04), H + 0.004, sz * (D / 2 - 0.04)));
    }
  }

  // Horizontal mid-seam brass lid rim rails (at y = LID_Y)
  brassParts.push(makeBox(W + 0.018, 0.064, 0.064, 0, LID_Y, D / 2 - 0.025));
  brassParts.push(makeBox(W + 0.018, 0.064, 0.064, 0, LID_Y, -D / 2 + 0.025));
  brassParts.push(makeBox(0.064, 0.064, D + 0.018, -W / 2 + 0.025, LID_Y, 0));
  brassParts.push(makeBox(0.064, 0.064, D + 0.018, W / 2 - 0.025, LID_Y, 0));

  // Top perimeter brass lid frame rails (at y = H - 0.035)
  brassParts.push(makeBox(W + 0.012, 0.068, 0.068, 0, H - 0.034, D / 2 - 0.03));
  brassParts.push(makeBox(W + 0.012, 0.068, 0.068, 0, H - 0.034, -D / 2 + 0.03));
  brassParts.push(makeBox(0.068, 0.068, D + 0.012, -W / 2 + 0.03, H - 0.034, 0));
  brassParts.push(makeBox(0.068, 0.068, D + 0.012, W / 2 - 0.03, H - 0.034, 0));

  // Front brass latch clasp assembly (centered at x=0, z=+D/2, y=LID_Y)
  brassParts.push(makeBox(0.16, 0.14, 0.04, 0, LID_Y + 0.035, D / 2 + 0.018));
  brassParts.push(makeBox(0.11, 0.17, 0.045, 0, LID_Y - 0.045, D / 2 + 0.026));
  brassParts.push(makeCyl(0.022, 0.022, 0.15, 10, 0, LID_Y + 0.01, D / 2 + 0.042, 0, 0, Math.PI / 2));
  brassParts.push(makeRivet(0.016, 0, LID_Y - 0.095, D / 2 + 0.048, Math.PI / 2, 0, 0));

  // Rear 2 brass barrel hinges (at z=-D/2, y=LID_Y)
  for (const hx of [-0.32, 0.32]) {
    brassParts.push(makeBox(0.14, 0.13, 0.032, hx, LID_Y, -D / 2 - 0.012));
    brassParts.push(makeCyl(0.024, 0.024, 0.15, 10, hx, LID_Y, -D / 2 - 0.032, 0, 0, Math.PI / 2));
  }

  // Solid dark rear outer wall behind hazard_backplate so vault is opaque from behind
  brassParts.push(makeBox(W - 0.12, H - 0.14, 0.03, 0, 0.08 + (H - 0.14) * 0.5, -D / 2 + 0.025));

  const cageMesh = new THREE.Mesh(mergeParts(brassParts), M.brass);
  cageMesh.name = 'vault_brass_cage';
  root.add(cageMesh);

  // Required Node 1: glass_case (clear thick vault glass walls on front, left, right, and top lid)
  const glassParts = [
    // Front lower window
    makeBox(W - 0.15, LID_Y - 0.12, 0.018, 0, (0.09 + LID_Y - 0.03) * 0.5, D / 2 - 0.035),
    // Front upper lid strip window
    makeBox(W - 0.15, H - LID_Y - 0.10, 0.018, 0, (LID_Y + 0.03 + H - 0.068) * 0.5, D / 2 - 0.035),
    // Left side window
    makeBox(0.018, LID_Y - 0.12, D - 0.15, -W / 2 + 0.035, (0.09 + LID_Y - 0.03) * 0.5, 0),
    makeBox(0.018, H - LID_Y - 0.10, D - 0.15, -W / 2 + 0.035, (LID_Y + 0.03 + H - 0.068) * 0.5, 0),
    // Right side window
    makeBox(0.018, LID_Y - 0.12, D - 0.15, W / 2 - 0.035, (0.09 + LID_Y - 0.03) * 0.5, 0),
    makeBox(0.018, H - LID_Y - 0.10, D - 0.15, W / 2 - 0.035, (LID_Y + 0.03 + H - 0.068) * 0.5, 0),
    // Top lid clear viewing glass
    makeBox(W - 0.15, 0.018, D - 0.15, 0, H - 0.036, 0),
  ];
  const glassCase = new THREE.Mesh(mergeParts(glassParts), M.vaultGlass);
  glassCase.name = 'glass_case';
  root.add(glassCase);

  // Required Node 2: hazard_backplate (crisp baked diagonal crimson-and-charcoal hazard stripes!)
  // Built as crisp individual clipped diagonal polygon strips with vertex colors so ZERO blur occurs
  const hbW = W - 0.16; // 1.08
  const hbH = LID_Y - 0.11; // 0.71
  const hbPos = [];
  const hbNorm = [];
  const hbUv = [];
  const hbCol = [];

  const redCol = new THREE.Color('#8F1D1A');
  const darkCol = new THREE.Color('#1B1D22');

  // Sutherland-Hodgman clip a diagonal band u + v in [d0, d1] against rect [-hbW/2, hbW/2] x [-hbH/2, hbH/2]
  function clipPolyHalfPlane(poly, a, b, c) {
    // Keep points where a*x + b*y <= c
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const d1 = a * p1[0] + b * p1[1] - c;
      const d2 = a * p2[0] + b * p2[1] - c;
      if (d1 <= 0) out.push(p1);
      if ((d1 <= 0) !== (d2 <= 0)) {
        const t = d1 / (d1 - d2);
        out.push([p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])]);
      }
    }
    return out;
  }

  const baseRect = [
    [-hbW / 2, -hbH / 2],
    [hbW / 2, -hbH / 2],
    [hbW / 2, hbH / 2],
    [-hbW / 2, hbH / 2],
  ];

  // Diagonal lines x - y = const (45° bottom-left to top-right matching A2_2 FRONT!)
  const stripeW = 0.135;
  const minDiag = -hbW / 2 - hbH / 2 - stripeW;
  const maxDiag = hbW / 2 + hbH / 2 + stripeW;
  let stripeIdx = 0;
  for (let d0 = minDiag; d0 < maxDiag; d0 += stripeW) {
    const d1 = d0 + stripeW;
    // Keep x - y >= d0  <=>  -x + y <= -d0
    // Keep x - y <= d1  <=>   x - y <=  d1
    let poly = clipPolyHalfPlane(baseRect, -1, 1, -d0);
    poly = clipPolyHalfPlane(poly, 1, -1, d1);
    const col = stripeIdx % 2 === 0 ? redCol : darkCol;
    stripeIdx++;
    if (poly.length >= 3) {
      for (let i = 1; i < poly.length - 1; i++) {
        const tri = [poly[0], poly[i], poly[i + 1]];
        for (const [px, py] of tri) {
          hbPos.push(px, py, 0);
          hbNorm.push(0, 0, 1);
          hbUv.push((px + hbW / 2) / hbW, (py + hbH / 2) / hbH);
          hbCol.push(col.r, col.g, col.b);
        }
      }
    }
  }

  const hazardGeom = new THREE.BufferGeometry();
  hazardGeom.setAttribute('position', new THREE.Float32BufferAttribute(hbPos, 3));
  hazardGeom.setAttribute('normal', new THREE.Float32BufferAttribute(hbNorm, 3));
  hazardGeom.setAttribute('uv', new THREE.Float32BufferAttribute(hbUv, 2));
  hazardGeom.setAttribute('color', new THREE.Float32BufferAttribute(hbCol, 3));

  const hazardMat = new THREE.MeshStandardMaterial({
    name: 'mat_hazard_backplate',
    color: '#FFFFFF',
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.14,
  });
  const hazardBackplate = new THREE.Mesh(hazardGeom, hazardMat);
  hazardBackplate.name = 'hazard_backplate';
  hazardBackplate.position.set(0, 0.09 + hbH / 2, -D / 2 + 0.052);
  root.add(hazardBackplate);

  // Required Node 3: ingot_anchor (interior floor center where 20 InstancedMesh bullion bars sit)
  const ingotAnchor = new THREE.Group();
  ingotAnchor.name = 'ingot_anchor';
  ingotAnchor.position.set(0, 0.088, 0.02);
  root.add(ingotAnchor);

  // Required Node 4: ingot_prototype (single clean beveled trapezoidal bullion bar mesh)
  const ingotPrototype = new THREE.Mesh(makeBeveledBullionGeom(0.174, 0.142, 0.255), M.goldBullion);
  ingotPrototype.name = 'ingot_prototype';
  ingotPrototype.position.set(0, 0, 0);
  ingotAnchor.add(ingotPrototype);

  return root;
}

// ---------------------------------------------------------------------------
// 5. vital_ro_factory.glb (Approved A2_3: 3-Story Brick Factory + 12 Windows)
// ---------------------------------------------------------------------------

function buildVitalRoFactory() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'vital_ro_factory_scene';

  const PLINTH_H = 0.09;

  // 1. Light limestone architectural plinth with stepped chamfer
  const plinthParts = [
    makeBox(1.48, 0.055, 0.96, 0, 0.0275, 0),
    makeBox(1.42, 0.038, 0.90, 0, 0.072, 0),
  ];
  const plinthMesh = new THREE.Mesh(mergeParts(plinthParts), M.stonePlinth);
  plinthMesh.name = 'factory_stone_plinth';
  root.add(plinthMesh);

  // 2. Red-brick factory buildings + 2 tapered cylindrical smokestacks
  const brickParts = [];
  const darkBrickParts = [];
  const roofParts = [];
  const ironParts = [];

  // Main 3-story gabled brick hall on left-center: X in [-0.46, +0.06], Z in [-0.24, +0.30], Y in [0.09, 0.80]
  const hallW = 0.52;
  const hallD = 0.54;
  const hallX = -0.20;
  const hallZ = 0.03;
  const wallH = 0.68;
  const gablePeak = 0.83;

  const hallProfile = new THREE.Shape();
  hallProfile.moveTo(-hallW / 2, 0);
  hallProfile.lineTo(hallW / 2, 0);
  hallProfile.lineTo(hallW / 2, wallH);
  hallProfile.lineTo(0, gablePeak);
  hallProfile.lineTo(-hallW / 2, wallH);
  hallProfile.closePath();

  const hallGeom = new THREE.ExtrudeGeometry(hallProfile, { depth: hallD, bevelEnabled: false });
  hallGeom.translate(hallX, PLINTH_H, hallZ - hallD / 2);
  brickParts.push(hallGeom);

  // Decorative brick pilasters & string courses on main hall front facade (+Z)
  for (const px of [-0.44, -0.285, -0.115, 0.04]) {
    darkBrickParts.push(makeBox(0.032, wallH, 0.022, px, PLINTH_H + wallH / 2, hallZ + hallD / 2 + 0.008));
  }
  // Horizontal floor belt courses
  darkBrickParts.push(makeBox(hallW + 0.02, 0.024, hallD + 0.025, hallX, PLINTH_H + 0.255, hallZ));
  darkBrickParts.push(makeBox(hallW + 0.02, 0.024, hallD + 0.025, hallX, PLINTH_H + 0.475, hallZ));

  // Gable roof slopes + brick cornice coping over main hall
  const gableAngle = Math.atan2(gablePeak - wallH, hallW / 2);
  const slopeLen = Math.hypot(hallW / 2 + 0.03, gablePeak - wallH + 0.015);
  roofParts.push(
    makeBox(slopeLen, 0.026, hallD + 0.04, hallX - hallW * 0.25, PLINTH_H + (wallH + gablePeak) * 0.5 + 0.012, hallZ, 0, 0, gableAngle),
  );
  roofParts.push(
    makeBox(slopeLen, 0.026, hallD + 0.04, hallX + hallW * 0.25, PLINTH_H + (wallH + gablePeak) * 0.5 + 0.012, hallZ, 0, 0, -gableAngle),
  );
  // Roof ridge vent & miniature cupola chimney
  roofParts.push(makeBox(0.05, 0.04, hallD + 0.04, hallX, PLINTH_H + gablePeak + 0.02, hallZ));
  darkBrickParts.push(makeBox(0.06, 0.10, 0.06, hallX + 0.14, PLINTH_H + gablePeak - 0.02, hallZ - 0.12));

  // Small lean-to left annex (X in [-0.62, -0.46], Z in [-0.20, +0.26])
  const annexShape = new THREE.Shape();
  annexShape.moveTo(0, 0);
  annexShape.lineTo(0.17, 0);
  annexShape.lineTo(0.17, 0.34);
  annexShape.lineTo(0, 0.24);
  annexShape.closePath();
  const annexGeom = new THREE.ExtrudeGeometry(annexShape, { depth: 0.44, bevelEnabled: false });
  annexGeom.translate(-0.62, PLINTH_H, -0.20);
  brickParts.push(annexGeom);
  roofParts.push(makeBox(0.21, 0.022, 0.47, -0.535, PLINTH_H + 0.30, 0.02, 0, 0, 0.53));

  // Right-side 4-Bay Sawtooth-Roof Workshop Wing (X in [+0.06, +0.66], Z in [-0.24, +0.26])
  const wingX0 = 0.06;
  const wingW = 0.60;
  const wingD = 0.50;
  const wingZ = 0.01;
  const wingWallH = 0.36;
  const bayCount = 4;
  const bayW = wingW / bayCount; // 0.15

  brickParts.push(makeBox(wingW, wingWallH, wingD, wingX0 + wingW / 2, PLINTH_H + wingWallH / 2, wingZ));

  // Sawtooth gable bays along X (matching A2_3 FRONT & TOP!)
  for (let b = 0; b < bayCount; b++) {
    const bx0 = wingX0 + b * bayW;
    const toothShape = new THREE.Shape();
    toothShape.moveTo(0, 0);
    toothShape.lineTo(bayW, 0);
    toothShape.lineTo(bayW * 0.22, 0.17);
    toothShape.closePath();
    const toothGeom = new THREE.ExtrudeGeometry(toothShape, { depth: wingD - 0.02, bevelEnabled: false });
    toothGeom.translate(bx0, PLINTH_H + wingWallH, wingZ - (wingD - 0.02) / 2);
    brickParts.push(toothGeom);

    // Slate roof slope on long diagonal side + glazed skylight cap on steep side
    const longSlopeLen = Math.hypot(bayW * 0.78, 0.17) + 0.02;
    const longAng = Math.atan2(0.17, bayW * 0.78);
    roofParts.push(
      makeBox(
        longSlopeLen,
        0.02,
        wingD + 0.02,
        bx0 + bayW * 0.61,
        PLINTH_H + wingWallH + 0.088,
        wingZ,
        0,
        0,
        -longAng,
      ),
    );
    const steepSlopeLen = Math.hypot(bayW * 0.22, 0.17) + 0.01;
    const steepAng = Math.atan2(0.17, bayW * 0.22);
    ironParts.push(
      makeBox(
        steepSlopeLen,
        0.018,
        wingD,
        bx0 + bayW * 0.11,
        PLINTH_H + wingWallH + 0.085,
        wingZ,
        0,
        0,
        steepAng,
      ),
    );
    // Front pilaster dividers between workshop bays
    darkBrickParts.push(makeBox(0.022, wingWallH + 0.01, 0.018, bx0 + bayW, PLINTH_H + wingWallH / 2, wingZ + wingD / 2 + 0.006));
  }
  // Small metal exhaust pipe on far right end of workshop
  ironParts.push(makeCyl(0.016, 0.018, 0.22, 8, wingX0 + wingW - 0.04, PLINTH_H + wingWallH + 0.18, wingZ - 0.14));

  // Two Tall Tapered Cylindrical Brick Smokestacks on Rear-Left (A2_3!)
  const stacks = [
    { name: 'chimney_smoke_a', x: -0.37, z: -0.24 },
    { name: 'chimney_smoke_b', x: -0.17, z: -0.24 },
  ];
  const STACK_TOP_Y = 1.38;
  for (const st of stacks) {
    // Square brick chimney pedestal base
    darkBrickParts.push(makeBox(0.16, 0.34, 0.16, st.x, PLINTH_H + 0.17, st.z));
    // Tapered cylindrical brick shaft
    const shaftH = STACK_TOP_Y - (PLINTH_H + 0.30);
    brickParts.push(makeCyl(0.046, 0.068, shaftH, 16, st.x, PLINTH_H + 0.30 + shaftH / 2, st.z));
    // Crown flared brick lip at top
    darkBrickParts.push(makeCyl(0.058, 0.050, 0.048, 16, st.x, STACK_TOP_Y - 0.02, st.z));
    // 3 dark cast-iron tension bands around each smokestack
    for (const frac of [0.32, 0.62, 0.88]) {
      const bandY = PLINTH_H + 0.30 + shaftH * frac;
      const bandR = 0.068 - (0.068 - 0.046) * frac + 0.004;
      ironParts.push(makeCyl(bandR, bandR, 0.022, 16, st.x, bandY, st.z));
    }
    // Dark inner flue bore disk at stack mouth
    ironParts.push(makeCyl(0.036, 0.036, 0.012, 12, st.x, STACK_TOP_Y + 0.002, st.z));
  }

  // Central arched ground-floor wooden/iron factory double doors on main hall
  const doorArch = transformGeom(makeArchedPaneGeom(0.13, 0.19), hallX, PLINTH_H + 0.002, hallZ + hallD / 2 + 0.012);
  ironParts.push(doorArch);
  ironParts.push(makeBox(0.15, 0.018, 0.025, hallX, PLINTH_H + 0.01, hallZ + hallD / 2 + 0.012));

  // Build brick, dark brick, slate roof, and iron hardware meshes
  const brickMesh = new THREE.Mesh(mergeParts(brickParts), M.redBrick);
  brickMesh.name = 'factory_brick_walls';
  root.add(brickMesh);

  const darkBrickMesh = new THREE.Mesh(mergeParts(darkBrickParts), M.darkBrick);
  darkBrickMesh.name = 'factory_brick_trim';
  root.add(darkBrickMesh);

  const roofMesh = new THREE.Mesh(mergeParts(roofParts), M.slateRoof);
  roofMesh.name = 'factory_roofs';
  root.add(roofMesh);

  // Required Nodes: window_group_01 through window_group_12 (12 distinct arched window meshes, unique materials!)
  const windowSpecs = [
    // Main hall 3rd floor (3 windows)
    { id: '01', x: -0.365, y: PLINTH_H + 0.515, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.135 },
    { id: '02', x: -0.200, y: PLINTH_H + 0.525, z: hallZ + hallD / 2 + 0.012, w: 0.092, h: 0.145 },
    { id: '03', x: -0.035, y: PLINTH_H + 0.515, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.135 },
    // Main hall 2nd floor (3 windows)
    { id: '04', x: -0.365, y: PLINTH_H + 0.295, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.140 },
    { id: '05', x: -0.200, y: PLINTH_H + 0.295, z: hallZ + hallD / 2 + 0.012, w: 0.092, h: 0.140 },
    { id: '06', x: -0.035, y: PLINTH_H + 0.295, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.140 },
    // Main hall ground floor flanking arched doors (2 windows)
    { id: '07', x: -0.365, y: PLINTH_H + 0.055, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.150 },
    { id: '08', x: -0.035, y: PLINTH_H + 0.055, z: hallZ + hallD / 2 + 0.012, w: 0.088, h: 0.150 },
    // Sawtooth workshop wing front (4 large arched factory windows)
    { id: '09', x: wingX0 + bayW * 0.5, y: PLINTH_H + 0.075, z: wingZ + wingD / 2 + 0.012, w: 0.098, h: 0.205 },
    { id: '10', x: wingX0 + bayW * 1.5, y: PLINTH_H + 0.075, z: wingZ + wingD / 2 + 0.012, w: 0.098, h: 0.205 },
    { id: '11', x: wingX0 + bayW * 2.5, y: PLINTH_H + 0.075, z: wingZ + wingD / 2 + 0.012, w: 0.098, h: 0.205 },
    { id: '12', x: wingX0 + bayW * 3.5, y: PLINTH_H + 0.075, z: wingZ + wingD / 2 + 0.012, w: 0.098, h: 0.205 },
  ];

  for (const w of windowSpecs) {
    // Dark iron window sill + thin surround bezel & cross mullion bar baked into iron hardware
    ironParts.push(makeBox(w.w + 0.026, 0.018, 0.026, w.x, w.y - 0.006, w.z - 0.002));
    ironParts.push(makeBox(0.011, w.h * 0.92, 0.008, w.x, w.y + w.h * 0.46, w.z + 0.004));
    ironParts.push(makeBox(w.w * 0.94, 0.011, 0.008, w.x, w.y + w.h * 0.48, w.z + 0.004));

    // Distinct named window pane Mesh with its own dedicated material (safe independent emissive toggling!)
    const winMat = new THREE.MeshStandardMaterial({
      name: `mat_window_${w.id}`,
      color: '#F5C968',
      emissive: '#E8A535',
      emissiveIntensity: 0.85,
      roughness: 0.28,
      metalness: 0.1,
    });
    const paneMesh = new THREE.Mesh(makeArchedPaneGeom(w.w, w.h), winMat);
    paneMesh.name = `window_group_${w.id}`;
    paneMesh.position.set(w.x, w.y, w.z);
    root.add(paneMesh);
  }

  const ironMesh = new THREE.Mesh(mergeParts(ironParts), M.castIron);
  ironMesh.name = 'factory_iron_details';
  root.add(ironMesh);

  // Required Nodes: chimney_smoke_a and chimney_smoke_b (top emitter anchors)
  for (const st of stacks) {
    const anchor = new THREE.Group();
    anchor.name = st.name;
    anchor.position.set(st.x, STACK_TOP_Y + 0.02, st.z);
    root.add(anchor);
  }

  return root;
}

// ---------------------------------------------------------------------------
// 6. banker_lamp.glb (Classic Weighted Base + Curved Arm + Emerald Shade)
// ---------------------------------------------------------------------------

function buildBankerLamp() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'banker_lamp_scene';

  // Weighted stepped walnut inlay base disc
  const walnutInlay = new THREE.Mesh(makeCyl(0.50, 0.54, 0.075, 24, 0, 0.095, 0), M.walnutDark);
  walnutInlay.name = 'lamp_walnut_base_inlay';
  root.add(walnutInlay);

  // Stepped brass weighted base pedestal + central ornate column
  const basePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.58, 0.0),
    new THREE.Vector2(0.58, 0.045),
    new THREE.Vector2(0.53, 0.068),
    new THREE.Vector2(0.49, 0.132),
    new THREE.Vector2(0.44, 0.155),
    new THREE.Vector2(0.32, 0.195),
    new THREE.Vector2(0.22, 0.245),
    new THREE.Vector2(0.14, 0.28),
    new THREE.Vector2(0.155, 0.34),
    new THREE.Vector2(0.095, 0.40),
    new THREE.Vector2(0.075, 0.44),
    new THREE.Vector2(0.0, 0.44),
  ];
  const baseLathe = new THREE.LatheGeometry(basePts, 28);

  // Curved gooseneck brass arm arcing gently back and forward over desk
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.42, 0),
    new THREE.Vector3(0, 0.92, -0.08),
    new THREE.Vector3(0, 1.44, -0.02),
    new THREE.Vector3(0, 1.66, 0.18),
    new THREE.Vector3(0, 1.62, 0.38),
  ]);
  const neckTube = new THREE.TubeGeometry(neckCurve, 24, 0.048, 10, false);

  // Twin brass fork yoke grasping both sides of emerald glass shade + knurled thumbscrew finials
  const shadeCenter = [0, 1.56, 0.48];
  const shadePitch = 0.28; // tilts shade forward toward +Z to illuminate tabletop
  const forkParts = [
    baseLathe,
    neckTube,
    // Collar joint at top of gooseneck
    makeCyl(0.082, 0.072, 0.11, 14, 0, 1.62, 0.36, Math.PI / 2, 0, 0),
    // Cross-bar & twin side arms holding glass shade ends (X = ±0.59)
    makeBox(1.18, 0.042, 0.042, 0, 1.64, 0.38),
    makeBox(0.042, 0.042, 0.22, -0.59, 1.60, 0.45, shadePitch, 0, 0),
    makeBox(0.042, 0.042, 0.22, 0.59, 1.60, 0.45, shadePitch, 0, 0),
    // Brass end pivot thumbscrew caps
    makeCyl(0.056, 0.056, 0.05, 14, -0.615, 1.555, 0.48, 0, 0, Math.PI / 2),
    makeCyl(0.056, 0.056, 0.05, 14, 0.615, 1.555, 0.48, 0, 0, Math.PI / 2),
    makeCyl(0.032, 0.032, 0.085, 10, -0.645, 1.555, 0.48, 0, 0, Math.PI / 2),
    makeCyl(0.032, 0.032, 0.085, 10, 0.645, 1.555, 0.48, 0, 0, Math.PI / 2),
    // Inner brass bulb socket
    makeCyl(0.065, 0.065, 0.14, 12, 0, 1.56, 0.43, shadePitch, 0, Math.PI / 2),
  ];

  const brassBody = new THREE.Mesh(mergeParts(forkParts), M.brass);
  brassBody.name = 'lamp_brass_stand';
  root.add(brassBody);

  // Warm inner incandescent light bulb glowing under the shade
  const bulbMesh = new THREE.Mesh(
    transformGeom(new THREE.SphereGeometry(0.088, 12, 10), 0, 1.52, 0.47, 0, 0, 0, 1.35, 0.92, 0.92),
    M.milkGlass,
  );
  bulbMesh.name = 'lamp_inner_bulb';
  root.add(bulbMesh);

  // Required Node 1: lamp_shade (Iconic curved emerald-green cased glass banker's shade)
  // Build thick curved trough arch extruded along X with gently flared trapezoidal banker profile
  const shadeW = 1.14;
  const archPts = [];
  const archSegs = 16;
  const rOuter = 0.30;
  const rInner = 0.275;
  // Outer curve from front lip (+Z) over top to back lip (-Z)
  for (let i = 0; i <= archSegs; i++) {
    const a = -0.18 + (i / archSegs) * (Math.PI + 0.36);
    archPts.push(new THREE.Vector2(Math.cos(a) * rOuter, Math.sin(a) * rOuter * 0.88));
  }
  // Inner curve returning back lip to front lip
  for (let i = archSegs; i >= 0; i--) {
    const a = -0.18 + (i / archSegs) * (Math.PI + 0.36);
    archPts.push(new THREE.Vector2(Math.cos(a) * rInner, Math.sin(a) * rInner * 0.88));
  }
  const shadeShape = new THREE.Shape(archPts);
  const shadeGeom = new THREE.ExtrudeGeometry(shadeShape, {
    depth: shadeW,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  // Rotate so 2D X->world +Z, extrude->world X, centered at origin
  shadeGeom.rotateY(-Math.PI / 2);
  shadeGeom.translate(shadeW / 2, -0.06, 0);
  shadeGeom.computeVertexNormals();

  // Add curved solid emerald side cheek caps (slightly inset so shade closes nicely like real banker lamps!)
  const cheekShape = new THREE.Shape();
  for (let i = 0; i <= archSegs; i++) {
    const a = -0.18 + (i / archSegs) * (Math.PI + 0.36);
    const px = Math.cos(a) * rOuter;
    const py = Math.sin(a) * rOuter * 0.88;
    if (i === 0) cheekShape.moveTo(px, py);
    else cheekShape.lineTo(px, py);
  }
  cheekShape.closePath();
  const cheekL = new THREE.ExtrudeGeometry(cheekShape, { depth: 0.02, bevelEnabled: false });
  cheekL.rotateY(-Math.PI / 2);
  cheekL.translate(-shadeW / 2 + 0.015, -0.06, 0);

  const cheekR = new THREE.ExtrudeGeometry(cheekShape, { depth: 0.02, bevelEnabled: false });
  cheekR.rotateY(-Math.PI / 2);
  cheekR.translate(shadeW / 2 + 0.005, -0.06, 0);

  const lampShade = new THREE.Mesh(mergeParts([shadeGeom, cheekL, cheekR]), M.emeraldGlass);
  lampShade.name = 'lamp_shade';
  lampShade.position.set(...shadeCenter);
  lampShade.rotation.set(shadePitch, 0, 0);
  root.add(lampShade);

  // Required Node 2: pull_chain (beaded brass chain + acorn finial dangling under right side of shade)
  const chainParts = [];
  const beadCount = 13;
  const chainStartY = 0.0; // relative to pull_chain pivot at socket underside
  for (let i = 0; i < beadCount; i++) {
    const by = chainStartY - i * 0.036;
    chainParts.push(transformGeom(new THREE.SphereGeometry(0.013, 6, 5), 0, by, 0));
  }
  // Acorn pull finial at bottom of chain
  const finialPts = [
    new THREE.Vector2(0.0, -0.095),
    new THREE.Vector2(0.022, -0.065),
    new THREE.Vector2(0.030, -0.028),
    new THREE.Vector2(0.024, 0.0),
    new THREE.Vector2(0.0, 0.015),
  ];
  const finial = new THREE.LatheGeometry(finialPts, 10);
  finial.translate(0, chainStartY - beadCount * 0.036 - 0.01, 0);
  chainParts.push(finial);

  const pullChain = new THREE.Mesh(mergeParts(chainParts), M.brassBright);
  pullChain.name = 'pull_chain';
  pullChain.position.set(0.24, 1.46, 0.42);
  root.add(pullChain);

  return root;
}

// ---------------------------------------------------------------------------
// 7. enacted_stamp.glb (Turned Mahogany Handle + Brass Collar + Stamp Block)
// ---------------------------------------------------------------------------

function buildEnactedStamp() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'enacted_stamp_scene';

  // Required Node: stamp_root (bottom rubber face rests cleanly at y = 0!)
  const stampRoot = new THREE.Group();
  stampRoot.name = 'stamp_root';
  root.add(stampRoot);

  // 1. Crimson-inked vulcanized rubber die pad (y = 0..0.036)
  const rubberParts = [
    makeBox(0.70, 0.026, 0.32, 0, 0.018, 0),
    // Subtle raised rectangular border frame on underside (y = 0..0.008)
    makeBox(0.68, 0.008, 0.022, 0, 0.004, 0.14),
    makeBox(0.68, 0.008, 0.022, 0, 0.004, -0.14),
    makeBox(0.022, 0.008, 0.28, -0.33, 0.004, 0),
    makeBox(0.022, 0.008, 0.28, 0.33, 0.004, 0),
  ];
  const rubberMesh = new THREE.Mesh(mergeParts(rubberParts), M.rubberInk);
  rubberMesh.name = 'stamp_rubber_pad';
  stampRoot.add(rubberMesh);

  // 2. Stepped beveled mahogany wood base block + turned ergonomic mahogany handle
  const baseShape = createRoundedRectShape(0.74, 0.36, 0.035);
  const blockLower = new THREE.ExtrudeGeometry(baseShape, {
    depth: 0.085,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  blockLower.rotateX(-Math.PI / 2);
  blockLower.translate(0, 0.048, 0);

  const upperShape = createRoundedRectShape(0.64, 0.28, 0.03);
  const blockUpper = new THREE.ExtrudeGeometry(upperShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  blockUpper.rotateX(-Math.PI / 2);
  blockUpper.translate(0, 0.14, 0);

  // Turned bulbous mahogany banker handle (y = 0.28..1.02)
  const handlePts = [
    new THREE.Vector2(0.0, 0.28),
    new THREE.Vector2(0.095, 0.28),
    new THREE.Vector2(0.080, 0.35),
    new THREE.Vector2(0.068, 0.44),
    new THREE.Vector2(0.078, 0.54),
    new THREE.Vector2(0.118, 0.65),
    new THREE.Vector2(0.165, 0.76),
    new THREE.Vector2(0.182, 0.85),
    new THREE.Vector2(0.168, 0.935),
    new THREE.Vector2(0.118, 0.99),
    new THREE.Vector2(0.055, 1.015),
    new THREE.Vector2(0.0, 1.02),
  ];
  const handleGeom = new THREE.LatheGeometry(handlePts, 24);

  const woodMesh = new THREE.Mesh(mergeParts([blockLower, blockUpper, handleGeom]), M.mahogany);
  woodMesh.name = 'stamp_mahogany_body';
  stampRoot.add(woodMesh);

  // 3. Stepped aged-brass ferrule collar + front index plate + apex crown pin
  const ferrulePts = [
    new THREE.Vector2(0.0, 0.185),
    new THREE.Vector2(0.145, 0.185),
    new THREE.Vector2(0.145, 0.215),
    new THREE.Vector2(0.125, 0.228),
    new THREE.Vector2(0.125, 0.258),
    new THREE.Vector2(0.108, 0.275),
    new THREE.Vector2(0.105, 0.305),
    new THREE.Vector2(0.088, 0.312),
    new THREE.Vector2(0.0, 0.312),
  ];
  const ferrule = new THREE.LatheGeometry(ferrulePts, 24);
  const indexPlate = makeBox(0.36, 0.058, 0.016, 0, 0.10, 0.194);
  const crownPin = transformGeom(new THREE.SphereGeometry(0.026, 10, 8), 0, 1.022, 0, 0, 0, 0, 1.0, 0.55, 1.0);
  const brassMesh = new THREE.Mesh(
    mergeParts([
      ferrule,
      indexPlate,
      crownPin,
      makeRivet(0.011, -0.15, 0.10, 0.203, Math.PI / 2, 0, 0),
      makeRivet(0.011, 0.15, 0.10, 0.203, Math.PI / 2, 0, 0),
    ]),
    M.brass,
  );
  brassMesh.name = 'stamp_brass_ferrule';
  stampRoot.add(brassMesh);

  return root;
}

// ---------------------------------------------------------------------------
// 8. trinity_plaque.glb (Cast-Bronze Equilateral Triangle Frame A11-A)
// ---------------------------------------------------------------------------

function buildTrinityPlaque() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'trinity_plaque_scene';

  // Equilateral triangle lying flat on desk (Y = 0), apex pointing -Z, radius R = 0.74
  const R = 0.74;
  const vTop = new THREE.Vector2(0, -R);
  const vBL = new THREE.Vector2(-R * Math.sin(Math.PI / 3), R * 0.5);
  const vBR = new THREE.Vector2(R * Math.sin(Math.PI / 3), R * 0.5);
  const verts = [vTop, vBL, vBR];

  const bronzeParts = [];
  const trimBrassParts = [];

  // 3 thick cast-bronze beams connecting the 3 corners
  for (let i = 0; i < 3; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 3];
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.y + b.y) * 0.5;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.x - a.x, b.y - a.y);
    // Lower wide bronze step + upper chamfered ridge bar
    bronzeParts.push(makeBox(0.15, 0.068, len, mx, 0.034, mz, 0, angle, 0));
    trimBrassParts.push(makeBox(0.062, 0.022, len * 0.84, mx, 0.075, mz, 0, angle, 0));
    // Radial spoke linking vertex to central medallion
    const sx = a.x * 0.5;
    const sz = a.y * 0.5;
    const spokeAng = Math.atan2(a.x, a.y);
    bronzeParts.push(makeBox(0.075, 0.052, R * 0.88, sx, 0.026, sz, 0, spokeAng, 0));
  }

  // Central recessed circular medallion housing (at 0, 0, 0)
  bronzeParts.push(makeCyl(0.285, 0.315, 0.076, 24, 0, 0.038, 0));
  trimBrassParts.push(
    transformGeom(new THREE.TorusGeometry(0.265, 0.026, 8, 24), 0, 0.082, 0, Math.PI / 2, 0, 0),
  );
  // Central brass keystone triangle boss
  trimBrassParts.push(makeCyl(0.09, 0.12, 0.032, 3, 0, 0.086, 0, 0, Math.PI, 0));

  // Corner brass socket cups underneath the 3 interactive nodes
  for (const v of verts) {
    bronzeParts.push(makeCyl(0.255, 0.285, 0.084, 18, v.x, 0.042, v.y));
    // 3 miniature corner rivets around each socket cup
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
      trimBrassParts.push(makeRivet(0.015, v.x + Math.cos(a) * 0.23, 0.086, v.y + Math.sin(a) * 0.23));
    }
  }

  const frameMesh = new THREE.Mesh(mergeParts(bronzeParts), M.brassDark);
  frameMesh.name = 'trinity_bronze_frame';
  root.add(frameMesh);

  const trimMesh = new THREE.Mesh(mergeParts(trimBrassParts), M.brass);
  trimMesh.name = 'trinity_brass_filigree';
  root.add(trimMesh);

  // Recessed dark slate center medallion core
  const centerDisc = new THREE.Mesh(makeCyl(0.235, 0.235, 0.018, 20, 0, 0.074, 0), M.castIron);
  centerDisc.name = 'trinity_center_medallion';
  root.add(centerDisc);

  // Required Nodes: node_fixed_fx, node_free_capital, node_indep_monetary
  // Each is a single sculpted Mesh (beveled coin plaque + glowing outer status ring) with its OWN dedicated material!
  const nodeSpecs = [
    { name: 'node_fixed_fx', pos: [vTop.x, 0.086, vTop.y], matName: 'mat_trinity_fixed_fx' },
    { name: 'node_free_capital', pos: [vBL.x, 0.086, vBL.y], matName: 'mat_trinity_free_capital' },
    { name: 'node_indep_monetary', pos: [vBR.x, 0.086, vBR.y], matName: 'mat_trinity_indep_monetary' },
  ];

  const plaqueUnitGeom = mergeParts([
    makeCyl(0.185, 0.205, 0.042, 18, 0, 0.021, 0),
    transformGeom(new THREE.TorusGeometry(0.208, 0.024, 8, 20), 0, 0.032, 0, Math.PI / 2, 0, 0),
    makeCyl(0.125, 0.135, 0.016, 6, 0, 0.048, 0),
  ]);

  for (const ns of nodeSpecs) {
    const mat = new THREE.MeshStandardMaterial({
      name: ns.matName,
      color: '#C49A45',
      emissive: '#3D2A0A',
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.82,
    });
    const nodeMesh = new THREE.Mesh(plaqueUnitGeom.clone(), mat);
    nodeMesh.name = ns.name;
    nodeMesh.position.set(...ns.pos);
    root.add(nodeMesh);
  }

  return root;
}

// ---------------------------------------------------------------------------
// 9. crisis_flip_bar.glb (Riveted Brass INTENSITY P Split-Flap Bar + Dial)
// ---------------------------------------------------------------------------

function buildCrisisFlipBar() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'crisis_flip_bar_scene';

  const BAR_W = 2.30;
  const BAR_H = 0.58;
  const BAR_D = 0.44;
  const TILT_RAD = (18 * Math.PI) / 180; // Tilted 18° upward toward camera for crisp legibility

  const ironParts = [];
  const brassParts = [];

  // Weighted base foot rails resting cleanly at y = 0
  ironParts.push(makeBox(BAR_W, 0.06, BAR_D, 0, 0.03, 0));
  for (const fx of [-BAR_W / 2 + 0.14, BAR_W / 2 - 0.14]) {
    brassParts.push(makeBox(0.22, 0.075, BAR_D + 0.06, fx, 0.0375, 0));
  }

  // Main angled cast-iron body block (tilted back 18°, sits cleanly above y = 0)
  const centerY = 0.33;
  const centerZ = 0.0;
  const nY = Math.sin(TILT_RAD);
  const nZ = Math.cos(TILT_RAD);
  const uY = Math.cos(TILT_RAD);
  const uZ = -Math.sin(TILT_RAD);
  const onFace = (lx, ly, lz) => [
    lx,
    centerY + ly * uY + lz * nY,
    centerZ + ly * uZ + lz * nZ,
  ];

  ironParts.push(makeBox(BAR_W - 0.08, BAR_H - 0.06, 0.24, ...onFace(0, 0, -0.02), -TILT_RAD, 0, 0));

  // Riveted aged-brass outer perimeter frame rails around the entire bar
  const frameW = BAR_W;
  const frameH = BAR_H;
  const railT = 0.048;
  brassParts.push(makeBox(frameW, railT, 0.28, ...onFace(0, frameH / 2 - railT / 2, 0.01), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(frameW, railT, 0.28, ...onFace(0, -frameH / 2 + railT / 2, 0.01), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(railT, frameH, 0.28, ...onFace(-frameW / 2 + railT / 2, 0, 0.01), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(railT, frameH, 0.28, ...onFace(frameW / 2 - railT / 2, 0, 0.01), -TILT_RAD, 0, 0));

  // Vertical brass dividers separating [INTENSITY plaque] | [flip_tens] | [flip_ones] | [turn_dial]
  brassParts.push(makeBox(0.036, frameH - railT, 0.12, ...onFace(-0.26, 0, 0.08), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(0.026, frameH - railT, 0.12, ...onFace(0.095, 0, 0.08), -TILT_RAD, 0, 0));
  brassParts.push(makeBox(0.036, frameH - railT, 0.12, ...onFace(0.45, 0, 0.08), -TILT_RAD, 0, 0));

  // Left engraved-style brass nameplate housing (INTENSITY P zone)
  brassParts.push(makeBox(0.76, 0.36, 0.032, ...onFace(-0.69, 0, 0.115), -TILT_RAD, 0, 0));
  ironParts.push(makeBox(0.68, 0.26, 0.022, ...onFace(-0.69, 0, 0.128), -TILT_RAD, 0, 0));
  // Subtle decorative horizontal speed-ribs beside left nameplate
  for (const ry of [-0.07, 0, 0.07]) {
    brassParts.push(makeBox(0.08, 0.022, 0.02, ...onFace(-1.01, ry, 0.132), -TILT_RAD, 0, 0));
  }

  // Split-flap horizontal mechanical axle rod running behind flip_tens & flip_ones
  ironParts.push(makeCyl(0.014, 0.014, 0.72, 8, ...onFace(0.095, 0, 0.125), 0, 0, Math.PI / 2));

  // Rivets along top and bottom front brass rails
  for (const rx of [-1.06, -0.68, -0.26, 0.095, 0.45, 1.06]) {
    brassParts.push(makeRivet(0.014, ...onFace(rx, frameH / 2 - 0.024, 0.152), Math.PI / 2 - TILT_RAD, 0, 0));
    brassParts.push(makeRivet(0.014, ...onFace(rx, -frameH / 2 + 0.024, 0.152), Math.PI / 2 - TILT_RAD, 0, 0));
  }

  // Circular machined brass bezel housing for right-side turn_dial
  const dialX = 0.79;
  brassParts.push(makeCyl(0.265, 0.295, 0.085, 24, ...onFace(dialX, 0, 0.115), Math.PI / 2 - TILT_RAD, 0, 0));
  brassParts.push(
    transformGeom(new THREE.TorusGeometry(0.255, 0.022, 8, 24), ...onFace(dialX, 0, 0.156), -TILT_RAD, 0, 0),
  );
  // 4 mini bezel rivets around turn_dial
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    brassParts.push(
      makeRivet(
        0.012,
        ...onFace(dialX + Math.cos(a) * 0.255, Math.sin(a) * 0.255, 0.172),
        Math.PI / 2 - TILT_RAD,
        0,
        0,
      ),
    );
  }

  const ironMesh = new THREE.Mesh(mergeParts(ironParts), M.castIron);
  ironMesh.name = 'crisis_bar_iron_housing';
  root.add(ironMesh);

  const brassMesh = new THREE.Mesh(mergeParts(brassParts), M.brass);
  brassMesh.name = 'crisis_bar_brass_frame';
  root.add(brassMesh);

  // Required Nodes: flip_tens & flip_ones (clean upright [0,1] UV front quads, center pivot for 180° flip!)
  const makeFlipPlate = (name, xPos) => {
    const mat = new THREE.MeshStandardMaterial({
      name: `mat_${name}`,
      color: '#EAE0C8',
      roughness: 0.42,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.38), mat);
    plate.name = name;
    plate.position.set(...onFace(xPos, 0, 0.145));
    plate.rotation.set(-TILT_RAD, 0, 0);
    return plate;
  };

  root.add(makeFlipPlate('flip_tens', -0.082));
  root.add(makeFlipPlate('flip_ones', 0.272));

  // Required Node: turn_dial (clean circular disk with upright [0,1] UVs facing outward)
  const dialGeom = new THREE.CircleGeometry(0.238, 28);
  const dialMat = new THREE.MeshStandardMaterial({
    name: 'mat_turn_dial',
    color: '#E5D8BA',
    roughness: 0.4,
    metalness: 0.15,
  });
  const turnDial = new THREE.Mesh(dialGeom, dialMat);
  turnDial.name = 'turn_dial';
  turnDial.position.set(...onFace(dialX, 0, 0.154));
  turnDial.rotation.set(-TILT_RAD, 0, 0);
  root.add(turnDial);

  return root;
}

// ---------------------------------------------------------------------------
// 10. card_entity_3d.glb (2:3 Beveled Card + Wax Seal + X-Chain Lock Overlay)
// ---------------------------------------------------------------------------

function buildCardEntity3D() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'card_entity_3d_scene';

  // Exact spec dimensions: width=1.22, height=1.83, thickness=0.024
  // Orientation: XY plane, front faces +Z, top is +Y, centered at (0, 0, 0)
  const W = 1.22;
  const H = 1.83;
  const T = 0.024;
  const CORNER_R = 0.055;

  // Required Node 1: edge_trim (thick beveled rounded-rectangle card body)
  const bevel = 0.005;
  const bodyShape = createRoundedRectShape(W - bevel * 2, H - bevel * 2, CORNER_R - bevel * 0.5);
  const edgeGeom = new THREE.ExtrudeGeometry(bodyShape, {
    depth: T - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  edgeGeom.translate(0, 0, -(T - bevel * 2) * 0.5);
  edgeGeom.computeVertexNormals();

  const edgeTrim = new THREE.Mesh(edgeGeom, M.cardEdge);
  edgeTrim.name = 'edge_trim';
  root.add(edgeTrim);

  // Required Node 2: front_face (+Z normal, exact [0,1] edge-to-edge UVs for 512x768 CanvasTexture!)
  const frontMat = new THREE.MeshStandardMaterial({
    name: 'mat_card_front_face',
    color: '#FFFFFF',
    roughness: 0.48,
    metalness: 0.04,
  });
  const frontFace = new THREE.Mesh(
    makeRoundedRectFace(W - 0.008, H - 0.008, CORNER_R - 0.003, T * 0.5 + 0.0012, false),
    frontMat,
  );
  frontFace.name = 'front_face';
  root.add(frontFace);

  // Required Node 3: back_face (-Z normal, exact [0,1] UVs)
  const backFace = new THREE.Mesh(
    makeRoundedRectFace(W - 0.008, H - 0.008, CORNER_R - 0.003, -(T * 0.5 + 0.0012), true),
    M.cardBack,
  );
  backFace.name = 'back_face';
  root.add(backFace);

  // Required Node 4: wax_seal_mesh (raised 3D embossed circular wax seal at top-right matching A4 frames!)
  // Aligned to u≈0.835, v≈0.875 => x = +0.409, y = +0.686
  const sealShape = new THREE.Shape();
  const sealSegs = 28;
  const sealBaseR = 0.132;
  for (let i = 0; i <= sealSegs; i++) {
    const a = (i / sealSegs) * Math.PI * 2;
    const wobble =
      1.0 + Math.sin(a * 5 + 0.4) * 0.085 + Math.cos(a * 3 - 0.7) * 0.055 + Math.sin(a * 7) * 0.03;
    const px = Math.cos(a) * sealBaseR * wobble;
    const py = Math.sin(a) * sealBaseR * wobble;
    if (i === 0) sealShape.moveTo(px, py);
    else sealShape.lineTo(px, py);
  }
  const sealBlob = new THREE.ExtrudeGeometry(sealShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  const sealRing = new THREE.TorusGeometry(0.098, 0.014, 8, 22);
  sealRing.translate(0, 0, 0.017);
  const sealMedallion = transformGeom(
    new THREE.CylinderGeometry(0.084, 0.088, 0.012, 18),
    0,
    0,
    0.014,
    Math.PI / 2,
    0,
    0,
  );
  // Subtle raised central seal crest bar
  const sealCrest = makeBox(0.068, 0.068, 0.012, 0, 0, 0.022, 0, 0, Math.PI / 4);

  const waxSealMat = new THREE.MeshStandardMaterial({
    name: 'mat_card_wax_seal',
    color: '#A83226',
    roughness: 0.34,
    metalness: 0.08,
  });
  const waxSealMesh = new THREE.Mesh(
    mergeParts([sealBlob, sealRing, sealMedallion, sealCrest]),
    waxSealMat,
  );
  waxSealMesh.name = 'wax_seal_mesh';
  waxSealMesh.position.set(0.409, 0.686, T * 0.5 + 0.001);
  root.add(waxSealMesh);

  // Required Node 5: lock_chain_overlay (toggleable 3D X-shaped iron chains + center crimson lock seal!)
  const lockOverlay = new THREE.Group();
  lockOverlay.name = 'lock_chain_overlay';
  root.add(lockOverlay);

  const chainParts = [];
  const diagonals = [
    [new THREE.Vector3(-W * 0.48, -H * 0.47, 0.028), new THREE.Vector3(W * 0.48, H * 0.47, 0.028)],
    [new THREE.Vector3(-W * 0.48, H * 0.47, 0.036), new THREE.Vector3(W * 0.48, -H * 0.47, 0.036)],
  ];

  const baseLink = makeOvalChainLink(0.145, 0.072, 0.014);
  for (const [start, end] of diagonals) {
    const dir = new THREE.Vector3().subVectors(end, start);
    const totalLen = dir.length();
    const angZ = Math.atan2(dir.y, dir.x);
    const linkCount = 15;
    for (let i = 0; i < linkCount; i++) {
      const t = (i + 0.5) / linkCount;
      const p = new THREE.Vector3().lerpVectors(start, end, t);
      // Slight gentle outward arch near center where chains cross
      const archZ = Math.sin(t * Math.PI) * 0.014;
      const link = baseLink.clone();
      // Alternate link roll by 75° for authentic interlocking 3D iron chain silhouette!
      const twistX = i % 2 === 0 ? 0.25 : Math.PI * 0.5 - 0.18;
      transformGeom(link, p.x, p.y, p.z + archZ, twistX, 0, angZ);
      chainParts.push(link);
    }
    // Corner iron wrap clamp brackets gripping card edges
    for (const endPt of [start, end]) {
      chainParts.push(makeBox(0.085, 0.085, 0.042, endPt.x, endPt.y, 0.008, 0, 0, angZ));
    }
  }
  const chainMesh = new THREE.Mesh(mergeParts(chainParts), M.castIron);
  chainMesh.name = 'lock_chains_iron';
  lockOverlay.add(chainMesh);

  // Heavy central crimson lock seal clamping the X-intersection
  const centerLockMat = new THREE.MeshStandardMaterial({
    name: 'mat_lock_center_seal',
    color: '#8E1A18',
    emissive: '#380606',
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.12,
  });
  const centerLock = new THREE.Mesh(
    mergeParts([
      transformGeom(new THREE.CylinderGeometry(0.175, 0.195, 0.036, 20), 0, 0, 0.056, Math.PI / 2, 0, 0),
      transformGeom(new THREE.TorusGeometry(0.155, 0.022, 8, 20), 0, 0, 0.072),
    ]),
    centerLockMat,
  );
  centerLock.name = 'lock_center_seal';
  lockOverlay.add(centerLock);

  return root;
}

// ---------------------------------------------------------------------------
// 11. desk_environment.glb (Walnut Tabletop + Map + Clipboard + Quota Lamps + Pins)
// ---------------------------------------------------------------------------

function buildDeskEnvironment() {
  const M = makeMaterials();
  const root = new THREE.Scene();
  root.name = 'desk_environment_scene';

  // 1. Rich Walnut Executive Tabletop: X: [-11, 11], Z: [-6.5, 6.5], top surface at Y = 0
  const DESK_W = 22.0;
  const DESK_D = 13.0;
  const DESK_T = 0.42;

  const tabletopParts = [
    makeBox(DESK_W, DESK_T, DESK_D, 0, -DESK_T / 2, 0),
    // Stepped molded front & back edge aprons
    makeBox(DESK_W + 0.16, 0.12, 0.18, 0, -0.06, DESK_D / 2 + 0.04),
    makeBox(DESK_W + 0.16, 0.12, 0.18, 0, -0.06, -DESK_D / 2 - 0.04),
    makeBox(0.18, 0.12, DESK_D + 0.16, -DESK_W / 2 - 0.04, -0.06, 0),
    makeBox(0.18, 0.12, DESK_D + 0.16, DESK_W / 2 + 0.04, -0.06, 0),
  ];
  const deskSlab = new THREE.Mesh(mergeParts(tabletopParts), M.walnutTable);
  deskSlab.name = 'walnut_tabletop';
  root.add(deskSlab);

  // Subtle recessed dark walnut plank-groove inlays + thin aged brass perimeter inlay trim
  const inlayParts = [];
  for (const gz of [-4.2, -1.4, 1.4, 4.2]) {
    inlayParts.push(makeBox(DESK_W - 0.4, 0.004, 0.024, 0, 0.0005, gz));
  }
  const plankGrooves = new THREE.Mesh(mergeParts(inlayParts), M.walnutTrim);
  plankGrooves.name = 'desk_plank_inlays';
  root.add(plankGrooves);

  // Brass edge inlay strip & quota lamp housing base
  const deskBrassParts = [
    makeBox(DESK_W - 0.6, 0.008, 0.045, 0, 0.002, -DESK_D / 2 + 0.35),
    makeBox(DESK_W - 0.6, 0.008, 0.045, 0, 0.002, DESK_D / 2 - 0.35),
  ];

  // 2. Required Node: argentina_map_mesh
  // Exact spec: X: [-3.8, +3.6] (width=7.4, centerX=-0.1), Z: [-2.8, +2.6] (depth=5.4, centerZ=-0.1), Y=0.015
  // Gently curled parchment corners while keeping central play zone flat at Y=0.015!
  const MAP_X_MIN = -3.8;
  const MAP_X_MAX = 3.6;
  const MAP_Z_MIN = -2.8;
  const MAP_Z_MAX = 2.6;
  const MAP_W = MAP_X_MAX - MAP_X_MIN; // 7.4
  const MAP_D = MAP_Z_MAX - MAP_Z_MIN; // 5.4
  const MAP_CX = (MAP_X_MIN + MAP_X_MAX) * 0.5; // -0.1
  const MAP_CZ = (MAP_Z_MIN + MAP_Z_MAX) * 0.5; // -0.1
  const MAP_BASE_Y = 0.015;

  const mapGeom = new THREE.PlaneGeometry(MAP_W, MAP_D, 16, 12);
  // Rotate -90° around X: local +X -> world +X (u: 0->1), local +Y -> world -Z (v=1 at North/-Z, v=0 at South/+Z)
  mapGeom.rotateX(-Math.PI / 2);

  const mPos = mapGeom.getAttribute('position');
  for (let i = 0; i < mPos.count; i++) {
    const lx = mPos.getX(i); // [-3.7, +3.7]
    const lz = mPos.getZ(i); // [-2.7, +2.7]
    const nx = Math.abs(lx) / (MAP_W * 0.5); // 0..1
    const nz = Math.abs(lz) / (MAP_D * 0.5); // 0..1

    // Keep central card arena (nx < 0.82 && nz < 0.80) dead flat at Y=0.015 so cards never clip!
    const edgeX = Math.max(0, (nx - 0.82) / 0.18);
    const edgeZ = Math.max(0, (nz - 0.80) / 0.20);
    const cornerCurl = Math.pow(edgeX * edgeZ, 1.35) * 0.042;
    const edgeRipple =
      (Math.pow(edgeX, 2.2) + Math.pow(edgeZ, 2.2)) *
      (0.010 + 0.006 * Math.sin(lx * 2.1 + lz * 1.7));

    mPos.setY(i, MAP_BASE_Y + cornerCurl + edgeRipple);
  }
  mapGeom.computeVertexNormals();

  const mapMat = new THREE.MeshStandardMaterial({
    name: 'mat_argentina_map',
    color: '#EFE5D0',
    roughness: 0.86,
    metalness: 0.02,
  });
  const argentinaMapMesh = new THREE.Mesh(mapGeom, mapMat);
  argentinaMapMesh.name = 'argentina_map_mesh';
  argentinaMapMesh.position.set(MAP_CX, 0, MAP_CZ);
  root.add(argentinaMapMesh);

  // 3. Required Node: clipboard_stand (Right-side tilted wooden clipboard stand + rusted brass alligator clip)
  const clipboardStand = new THREE.Group();
  clipboardStand.name = 'clipboard_stand';
  clipboardStand.position.set(5.45, 0.0, 0.35);
  clipboardStand.rotation.set(0, -0.14, 0);
  root.add(clipboardStand);

  // Angled easel support wedge under the clipboard so it tilts gracefully toward camera
  const clipTilt = 0.085; // ~5° gentle desk tilt
  const boardW = 2.25;
  const boardD = 3.15;
  const clipWood = new THREE.Mesh(
    mergeParts([
      // Supporting wooden wedge rib underneath
      makeBox(boardW * 0.72, 0.22, 0.28, 0, 0.11, -boardD * 0.34),
      // Main beveled mahogany clipboard slab
      makeBox(boardW, 0.085, boardD, 0, 0.16, 0, clipTilt, 0, 0),
    ]),
    M.walnutTrim,
  );
  clipWood.name = 'clipboard_wood_board';
  clipboardStand.add(clipWood);

  // Slightly fanned stacked archival parchment ledger pages on clipboard
  const clipPaper = new THREE.Mesh(
    mergeParts([
      makeBox(boardW - 0.24, 0.018, boardD - 0.34, 0.02, 0.214, 0.04, clipTilt, 0.018, 0),
      makeBox(boardW - 0.26, 0.022, boardD - 0.36, 0, 0.232, 0.03, clipTilt, 0, 0),
    ]),
    M.parchment,
  );
  clipPaper.name = 'clipboard_paper_stack';
  clipboardStand.add(clipPaper);

  // Heavy rusted aged-brass spring alligator clip at top edge of clipboard
  const clipMetalParts = [
    // Flat base plate screwed to top of board
    makeBox(0.86, 0.045, 0.28, 0, 0.35, -boardD * 0.43, clipTilt, 0, 0),
    // Clamping jaw gripping top of paper
    makeBox(0.76, 0.04, 0.24, 0, 0.37, -boardD * 0.37, clipTilt + 0.06, 0, 0),
    // Spring hinge barrel & finger lever loop
    makeCyl(0.042, 0.042, 0.48, 12, 0, 0.40, -boardD * 0.44, 0, 0, Math.PI / 2),
    makeBox(0.26, 0.16, 0.036, 0, 0.45, -boardD * 0.47, clipTilt - 0.35, 0, 0),
    // Mounting rivets
    makeRivet(0.024, -0.34, 0.375, -boardD * 0.43, clipTilt, 0, 0),
    makeRivet(0.024, 0.34, 0.375, -boardD * 0.43, clipTilt, 0, 0),
  ];
  const clipMetal = new THREE.Mesh(mergeParts(clipMetalParts), M.brassDark);
  clipMetal.name = 'clipboard_alligator_clip';
  clipboardStand.add(clipMetal);

  // 4. Four Brass Action Quota Indicator Lamps (slim riveted brass console strip along bottom edge of map)
  // Positioned at Z = +2.86, X in [-1.40, +0.60], well clear of map (Z<=2.6) and pedestals!
  const QUOTA_Z = 2.86;
  const quotaHousing = new THREE.Mesh(
    mergeParts([
      makeBox(1.88, 0.09, 0.30, -0.40, 0.045, QUOTA_Z),
      makeBox(1.94, 0.032, 0.36, -0.40, 0.016, QUOTA_Z),
    ]),
    M.walnutDark,
  );
  quotaHousing.name = 'quota_lamp_console';
  root.add(quotaHousing);

  // Brass top escutcheon plate & rivets + 4 knurled circular lamp collars
  deskBrassParts.push(makeBox(1.84, 0.016, 0.26, -0.40, 0.098, QUOTA_Z));
  for (const rx of [-1.27, 0.47]) {
    for (const rz of [QUOTA_Z - 0.10, QUOTA_Z + 0.10]) {
      deskBrassParts.push(makeRivet(0.014, rx, 0.108, rz));
    }
  }
  // Divider bar between minion lamp (left) and 3 policy lamps (right)
  deskBrassParts.push(makeBox(0.028, 0.028, 0.22, -0.78, 0.112, QUOTA_Z));

  const quotaSpecs = [
    { name: 'quota_lamp_minion', x: -1.04, color: '#3B8CFF', emissive: '#1E6BFF' },
    { name: 'quota_lamp_policy_1', x: -0.50, color: '#E84A3C', emissive: '#CC261B' },
    { name: 'quota_lamp_policy_2', x: -0.14, color: '#E84A3C', emissive: '#CC261B' },
    { name: 'quota_lamp_policy_3', x: 0.22, color: '#E84A3C', emissive: '#CC261B' },
  ];

  const lampDomeGeom = new THREE.SphereGeometry(0.072, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
  for (const qs of quotaSpecs) {
    // Turned brass lamp collar socket
    deskBrassParts.push(makeCyl(0.088, 0.102, 0.045, 16, qs.x, 0.12, QUOTA_Z));
    deskBrassParts.push(
      transformGeom(new THREE.TorusGeometry(0.084, 0.012, 8, 16), qs.x, 0.142, QUOTA_Z, Math.PI / 2, 0, 0),
    );

    // Individual named glass dome lamp mesh with dedicated material!
    const lampMat = new THREE.MeshStandardMaterial({
      name: `mat_${qs.name}`,
      color: qs.color,
      emissive: qs.emissive,
      emissiveIntensity: 1.4,
      roughness: 0.16,
      metalness: 0.06,
    });
    const lampMesh = new THREE.Mesh(lampDomeGeom.clone(), lampMat);
    lampMesh.name = qs.name;
    lampMesh.position.set(qs.x, 0.138, QUOTA_Z);
    root.add(lampMesh);
  }

  // Subtle archival inkwell & brass coin stack on far-right walnut margin (pure atmosphere, clear of gameplay)
  deskBrassParts.push(makeCyl(0.19, 0.21, 0.055, 18, 4.12, 0.0275, -2.55));
  deskBrassParts.push(makeCyl(0.19, 0.19, 0.05, 18, 4.12, 0.08, -2.55));
  deskBrassParts.push(makeCyl(0.19, 0.19, 0.05, 18, 4.13, 0.13, -2.54));
  deskBrassParts.push(makeCyl(0.19, 0.19, 0.05, 18, 4.46, 0.025, -2.26));

  const deskBrassMesh = new THREE.Mesh(mergeParts(deskBrassParts), M.brass);
  deskBrassMesh.name = 'desk_brass_trim';
  root.add(deskBrassMesh);

  // 5. Required Node: desk_pins (Left-side aged-brass map thumbtacks & ongoing-law board pushpins)
  const pinUnitParts = [
    // Sharp steel-brass shaft inserted into desk
    makeCyl(0.012, 0.008, 0.09, 8, 0, 0.045, 0),
    // Turned brass pushpin waist & domed thumbtack head
    makeCyl(0.048, 0.036, 0.036, 12, 0, 0.098, 0),
    transformGeom(new THREE.SphereGeometry(0.068, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.105, 0, 0, 0, 0, 1.0, 0.52, 1.0),
  ];
  const pinUnit = mergeParts(pinUnitParts);

  const pinLocations = [
    // Map left corners
    { x: -3.66, y: 0.032, z: -2.66, rx: 0.08, rz: -0.06 },
    { x: -3.66, y: 0.032, z: 2.46, rx: -0.07, rz: 0.09 },
    // Left ongoing-regime zone pinning points
    { x: -4.95, y: 0.0, z: -1.15, rx: 0.12, rz: -0.14 },
    { x: -5.35, y: 0.0, z: 0.25, rx: -0.10, rz: 0.08 },
    { x: -4.85, y: 0.0, z: 1.55, rx: 0.06, rz: 0.15 },
    // Map upper-right corner tack
    { x: 3.46, y: 0.032, z: -2.66, rx: 0.09, rz: 0.11 },
  ];

  const allPins = pinLocations.map((p) =>
    transformGeom(pinUnit.clone(), p.x, p.y, p.z, p.rx, 0, p.rz),
  );
  const deskPins = new THREE.Mesh(mergeParts(allPins), M.brassBright);
  deskPins.name = 'desk_pins';
  root.add(deskPins);

  return root;
}

// ---------------------------------------------------------------------------
// Export + Binary .glb Validation Pipeline
// ---------------------------------------------------------------------------

const ASSET_REGISTRY = [
  {
    file: 'enemy_black_mist_hat.glb',
    builder: buildEnemyBlackMistHat,
    requiredNodes: ['hat_root', 'eye_left', 'eye_right'],
  },
  {
    file: 'pedestal_quantized.glb',
    builder: buildPedestalQuantized,
    requiredNodes: ['panel_screen', 'alarm_bulb'],
  },
  {
    file: 'vital_ct_candle.glb',
    builder: buildVitalCtCandle,
    requiredNodes: ['candle_body', 'candle_flame', 'cut_preview_ring'],
  },
  {
    file: 'vital_fs_vaultbox.glb',
    builder: buildVitalFsVaultbox,
    requiredNodes: ['glass_case', 'hazard_backplate', 'ingot_anchor', 'ingot_prototype'],
  },
  {
    file: 'vital_ro_factory.glb',
    builder: buildVitalRoFactory,
    requiredNodes: [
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
      'chimney_smoke_a',
      'chimney_smoke_b',
    ],
  },
  {
    file: 'banker_lamp.glb',
    builder: buildBankerLamp,
    requiredNodes: ['lamp_shade', 'pull_chain'],
  },
  {
    file: 'enacted_stamp.glb',
    builder: buildEnactedStamp,
    requiredNodes: ['stamp_root'],
  },
  {
    file: 'trinity_plaque.glb',
    builder: buildTrinityPlaque,
    requiredNodes: ['node_fixed_fx', 'node_free_capital', 'node_indep_monetary'],
  },
  {
    file: 'crisis_flip_bar.glb',
    builder: buildCrisisFlipBar,
    requiredNodes: ['flip_tens', 'flip_ones', 'turn_dial'],
  },
  {
    file: 'card_entity_3d.glb',
    builder: buildCardEntity3D,
    requiredNodes: ['front_face', 'back_face', 'edge_trim', 'wax_seal_mesh', 'lock_chain_overlay'],
  },
  {
    file: 'desk_environment.glb',
    builder: buildDeskEnvironment,
    requiredNodes: [
      'argentina_map_mesh',
      'clipboard_stand',
      'quota_lamp_minion',
      'quota_lamp_policy_1',
      'quota_lamp_policy_2',
      'quota_lamp_policy_3',
      'desk_pins',
    ],
  },
];

function computeSceneStats(scene) {
  scene.updateMatrixWorld(true);
  let triangles = 0;
  let meshes = 0;
  let nanCount = 0;

  scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      meshes++;
      const g = obj.geometry;
      const pos = g.getAttribute('position');
      if (pos) {
        for (let i = 0; i < pos.array.length; i++) {
          if (!Number.isFinite(pos.array[i])) nanCount++;
        }
      }
      if (g.index) {
        triangles += g.index.count / 3;
      } else if (pos) {
        triangles += pos.count / 3;
      }
    }
  });

  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  return {
    triangles: Math.round(triangles),
    meshes,
    nanCount,
    bounds: {
      min: box.min.toArray().map((n) => Number(n.toFixed(3))),
      max: box.max.toArray().map((n) => Number(n.toFixed(3))),
      size: size.toArray().map((n) => Number(n.toFixed(3))),
    },
  };
}

function validateGlbBuffer(buf, requiredNodes, fileName) {
  if (buf.byteLength < 20) {
    throw new Error(`${fileName}: GLB too small (${buf.byteLength} bytes)`);
  }
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== 'glTF') {
    throw new Error(`${fileName}: Invalid magic "${magic}" (expected "glTF")`);
  }
  const version = buf.readUInt32LE(4);
  if (version !== 2) {
    throw new Error(`${fileName}: Invalid glTF version ${version}`);
  }
  const declaredLen = buf.readUInt32LE(8);
  if (declaredLen !== buf.byteLength) {
    throw new Error(`${fileName}: Byte length mismatch (header=${declaredLen}, actual=${buf.byteLength})`);
  }

  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  if (jsonChunkType !== 0x4e4f534a) {
    throw new Error(`${fileName}: First chunk is not JSON`);
  }
  const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
  const nodeNames = new Set((gltfJson.nodes || []).map((n) => n.name).filter(Boolean));
  const missing = requiredNodes.filter((n) => !nodeNames.has(n));
  if (missing.length > 0) {
    throw new Error(`${fileName}: Missing required nodes: ${missing.join(', ')}`);
  }

  return {
    nodeCount: (gltfJson.nodes || []).length,
    materialCount: (gltfJson.materials || []).length,
    meshCount: (gltfJson.meshes || []).length,
    nodes: [...nodeNames],
  };
}

async function main() {
  const exporter = new GLTFExporter();
  let totalBytes = 0;
  let totalTriangles = 0;
  const manifest = [];

  console.log(`Building 11 3D .glb assets into ${OUTPUT_DIR}...\n`);

  for (const item of ASSET_REGISTRY) {
    const scene = item.builder();
    // Ensure every single mesh normal across the scene is strictly unit-length before export
    scene.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        sanitizeNormals(obj.geometry);
      }
    });
    const stats = computeSceneStats(scene);
    if (stats.nanCount > 0) {
      throw new Error(`${item.file}: Found ${stats.nanCount} NaN/Infinite vertex values!`);
    }

    const arrayBuf = await exporter.parseAsync(scene, {
      binary: true,
      onlyVisible: false,
      trs: false,
    });
    const buf = Buffer.from(arrayBuf);
    const glbInfo = validateGlbBuffer(buf, item.requiredNodes, item.file);

    const outPath = path.join(OUTPUT_DIR, item.file);
    fs.writeFileSync(outPath, buf);

    totalBytes += buf.byteLength;
    totalTriangles += stats.triangles;

    manifest.push({
      file: `./assets/models/${item.file}`,
      bytes: buf.byteLength,
      kb: Number((buf.byteLength / 1024).toFixed(1)),
      triangles: stats.triangles,
      materials: glbInfo.materialCount,
      bounds: stats.bounds,
      requiredNodes: item.requiredNodes,
    });

    console.log(
      `  [OK] ${item.file.padEnd(28)} ${(buf.byteLength / 1024).toFixed(1).padStart(6)} KB | ${String(
        stats.triangles,
      ).padStart(5)} tris | mats=${String(glbInfo.materialCount).padStart(2)} | size=${stats.bounds.size.join('×')}`,
    );
  }

  const totalMB = totalBytes / (1024 * 1024);
  console.log('\n------------------------------------------------------------------------');
  console.log(
    `TOTAL: ${ASSET_REGISTRY.length} .glb files | ${totalTriangles.toLocaleString()} triangles (budget <= 40,000) | ${totalMB.toFixed(
      3,
    )} MB (budget <= 2.50 MB)`,
  );
  console.log('------------------------------------------------------------------------');

  if (totalTriangles > 40000) {
    throw new Error(`Triangle budget exceeded: ${totalTriangles} > 40,000`);
  }
  if (totalBytes > 2.5 * 1024 * 1024) {
    throw new Error(`Size budget exceeded: ${totalMB.toFixed(3)} MB > 2.5 MB`);
  }

  console.log('\nMANIFEST_JSON_START');
  console.log(JSON.stringify(manifest, null, 2));
  console.log('MANIFEST_JSON_END');
}

main().catch((err) => {
  console.error('\n[BUILD FAILED]', err);
  process.exit(1);
});
