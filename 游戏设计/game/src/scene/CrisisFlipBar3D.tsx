import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LanguageMode, StageNumber, SubturnNumber } from '../engine/types';
import type {
  EnemyHqFlapTrigger,
  EnemyHqNixieTrigger,
  HologramDropTrigger,
  SequencerSpeed,
} from '../sequencer/types';
import { audioDirector } from '../audio/AudioDirector';
import { tableLabel } from '../components/tableLabel';
import { useDeskProps } from './deskProps';
import { computeCrisisFlapPlan } from './crisisFlapTiming';
import { ANCHOR_POSITIONS } from './spatialAnchors';

export interface CrisisFlipBar3DProps {
  bossPower: number;
  targetP: number;
  maxControlP?: number;
  stage: StageNumber;
  subturn: SubturnNumber;
  /** How many turns the stage has: the number behind the slash */
  turns: number;
  canTargetBoss: boolean;
  damageNonce?: number;
  onTargetBoss: () => void;
  onHoverTarget?: (target: { pos: [number, number, number]; hostile: boolean } | null) => void;
  /** True when Crisis Pressure has been shattered (P <= 0 early victory); defaults to bossPower <= 0 */
  shattered?: boolean;
  /** Disables mechanical flap flip, gear spin, Nixie sweep, shatter flicker, and recoil animations */
  reducedMotion?: boolean;
  /** Active action sequencer speed multiplier (1x / 2x) */
  sequencerSpeed?: SequencerSpeed;
  /** Dedicated turn-end close-up ceremonial split-flap trigger (Left score clock) */
  flapTrigger?: EnemyHqFlapTrigger | null;
  /** Dedicated turn-end close-up ceremonial Nixie ignition trigger (Right wave display) */
  nixieTrigger?: EnemyHqNixieTrigger | null;
  /** Suppresses animations & SFX during initial scene mount / attract / reset */
  silentInit?: boolean;
  /** Monotonic key forcing silent instant snap on stage reset / skipAll */
  silentResetKey?: string;
  /** True while the camera is inspecting the Enemy HQ close-up */
  isEnemyHqView?: boolean;
  /** Invoked when the user clicks the instrument outside boss-targeting to inspect close-up */
  onInspectEnemyHq?: () => void;
  /** When true, holds split-flap display at turnStartBossPower during PLAYER_ACTION until turn-end flapTrigger */
  deferMidTurnFlap?: boolean;
  /** Turn-start Crisis Pressure snapshot held while deferMidTurnFlap is active */
  turnStartBossPower?: number;
  /** Player's unsettled change to Crisis Pressure this turn, floated in gold above the clock (0 hides it) */
  pendingDelta?: number;
  /** Sends the gold total accelerating down into the clock */
  hologramDrop?: HologramDropTrigger | null;
  lang?: LanguageMode;
}

type PressureSeverity = 'safe' | 'strained' | 'uncontrolled';
type ScoreDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

const SCORE_DIGITS: readonly ScoreDigit[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const PRESSURE_SEVERITIES: readonly PressureSeverity[] = ['safe', 'strained', 'uncontrolled'];
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST: THREE.Object3D['raycast'] = THREE.Mesh.prototype.raycast;
const HALF_PI = Math.PI / 2;

// =========================================================================
// LAYOUT, shared with clock_case() in scripts/props_desk.py
// =========================================================================

// Console: the two signs on one line, the zone lamps below them
const LOWER_LEFT_CX = -0.4325;
const LOWER_RIGHT_CX = 0.565;
const PLAQUE_Y = 0.342;
const LOWER_TIER_Y = 0.242;
const LED_XS = [-0.576, -0.4325, -0.289] as const;

const ROOF_Y = 0.978;

// Left bay: split-flap pressure gauge (00..99)
const DRUM_AXLE_Y = 0.695;
const DRUM_AXLE_Z = 0.045;
const TENS_DRUM_X = -0.63;
const ONES_DRUM_X = -0.23;
const CENTER_GEAR_X = -0.43;
const LEFT_GEAR_X = -0.844;
const RIGHT_GEAR_X = -0.018;
const FLAP_W = 0.286;
const FLAP_HALF_H = 0.206;
const FLAP_FACE_Z = 0.206;
const DRUM_BLADE_COUNT = 24;

// Exact pitch-circle tangent meshing offsets for internal spur gear trains
const UPPER_PINION_Y = DRUM_AXLE_Y + 0.163;
const UPPER_PINION_Z = DRUM_AXLE_Z - 0.123;
const LOWER_RATCHET_Y = DRUM_AXLE_Y - 0.180;
const LOWER_RATCHET_Z = DRUM_AXLE_Z + 0.117;

// Right bay: three nixie tubes ("1", "/", "3")
const NIXIE_DECK_Y = 0.418;
const NIXIE_Z = 0.184;
const NIXIE_DIGIT_Y = 0.696;
const NIXIE_WAVE_X = 0.365;
const NIXIE_SLASH_X = 0.565;
const NIXIE_TOTAL_X = 0.765;

// Authentic Burroughs IN-18 cathode depth stack order (front-to-back physical Z planes inside glass bulb!)
const IN18_CATHODE_Z: readonly number[] = [
  0.002,  // 0 (mid)
  -0.022, // 1 (rear)
  -0.012, // 2 (mid-rear)
  0.024,  // 3 (frontmost)
  0.008,  // 4
  -0.004, // 5
  -0.018, // 6
  -0.008, // 7
  0.018,  // 8 (front)
  0.013,  // 9
];

// Authentic cold-cathode neon-argon glow discharge palette (Burroughs B-5092 / IN-18)
const NIXIE_WARM_CORE = new THREE.Color('#fff1cc');
const NIXIE_IGNITE_CORE = new THREE.Color('#ffffff');
const NIXIE_SHEATH_COLOR = new THREE.Color('#ff660e');
const NIXIE_IGNITE_SHEATH = new THREE.Color('#ffba4a');
const NIXIE_CORONA_COLOR = new THREE.Color('#ff4200');
const NIXIE_IGNITE_CORONA = new THREE.Color('#ff8e26');
const NIXIE_TRAIL_CORE = new THREE.Color('#ff8628');
const NIXIE_HAZE_COLOR = new THREE.Color('#ff7b1c');
const UNLIT_FILAMENT_COLOR = new THREE.Color('#3b281e');
const SPARK_FILAMENT_COLOR = new THREE.Color('#ffe0a8');

const LED_PALETTE = [
  {
    lit: '#2cff88',
    core: '#d8ffea',
    emissive: '#18e872',
    dim: '#0f3822',
    dimEmissive: '#072214',
    halo: '#38ff94',
    light: '#24ff80',
  }, // Safe Emerald
  {
    lit: '#ffbe34',
    core: '#fff2be',
    emissive: '#ff9614',
    dim: '#42280a',
    dimEmissive: '#261404',
    halo: '#ffbd3a',
    light: '#ffa81e',
  }, // Caution Amber
  {
    lit: '#ff3a2c',
    core: '#ffc9c2',
    emissive: '#ff1f14',
    dim: '#42100e',
    dimEmissive: '#260807',
    halo: '#ff4434',
    light: '#ff2b1c',
  }, // Danger Crimson
] as const;

// Slot-machine cathode-scrubbing digit sequence crossing distinct 3D Z-depth planes!
const SLOT_MACHINE_DIGITS = [0, 8, 4, 9, 5, 7, 3, 6, 0] as const;
const SLOT_STEP_THRESHOLDS = [0.0, 0.085, 0.16, 0.23, 0.31, 0.41, 0.54, 0.70, 0.86] as const;
const SURGE_SLOT_DIGITS = [8, 0, 5, 9, 6] as const;
const SURGE_STEP_THRESHOLDS = [0.0, 0.16, 0.34, 0.56, 0.78] as const;

/** Enamel of the pressure flaps. The zones keep their meaning: green in hand, ochre strained, red out of control. */
const FLAP_PALETTE: Record<
  PressureSeverity,
  { lit: string; body: string; seam: string; low: string; emissiveHex: string; seedBase: number }
> = {
  // p > maxControlP
  uncontrolled: { lit: '#ab2a1e', body: '#8c1c14', seam: '#1a0403', low: '#5a110b', emissiveHex: '#4a0f0a', seedBase: 3100 },
  // targetP < p <= maxControlP
  strained: { lit: '#c0901e', body: '#9c7414', seam: '#241a03', low: '#674c0b', emissiveHex: '#4a3706', seedBase: 4200 },
  // p <= targetP
  safe: { lit: '#2b7a58', body: '#1c6245', seam: '#04140d', low: '#103f2b', emissiveHex: '#0a3322', seedBase: 5300 },
};

/** Fonts that exist everywhere with much the same width; the flap squeezes them anyway */
const FLAP_FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const SIGN_FONT = '"Arial Narrow", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

function getSeverityForPower(
  power: number,
  targetP: number,
  maxControlP: number,
): PressureSeverity {
  return power <= targetP ? 'safe' : power <= maxControlP ? 'strained' : 'uncontrolled';
}

function clampPower(val: number): number {
  return Math.max(0, Math.min(99, Math.round(val)));
}

function isGlobalReducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true';
}

function lathe(profile: ReadonlyArray<readonly [number, number]>, segments = 32): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    raw.dispose();
    normalized.push(g);
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('CrisisFlipBar3D: failed to merge procedural geometries');
  }
  return merged;
}

/** Deterministic PRNG for procedural hammered cast-iron / brushed-brass / wood textures */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =========================================================================
// ARCHITECTURAL & MECHANICAL PROCEDURAL GEOMETRY BUILDERS
// =========================================================================

/** Precision machined multi-spoke brass spur gear with stepped rim collars, tapered spokes, and bolted center hub */
function buildSpurGearGeometry(
  pitchRadius: number,
  thickness: number,
  teeth: number,
  spokeCount = 6,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rootR = pitchRadius * 0.87;
  const tipR = pitchRadius * 1.075;
  const rimInnerR = pitchRadius * 0.70;
  const hubR = Math.max(0.023, pitchRadius * 0.31);

  const gearShape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.32;
    const a3 = a0 + step * 0.60;
    const a4 = a0 + step * 0.74;
    const pts: Array<[number, number]> = [
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * rootR, Math.sin(a1) * rootR],
      [Math.cos(a2) * tipR, Math.sin(a2) * tipR],
      [Math.cos(a3) * tipR, Math.sin(a3) * tipR],
      [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
    ];
    if (i === 0) {
      gearShape.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) gearShape.lineTo(pts[k][0], pts[k][1]);
    } else {
      for (let k = 0; k < pts.length; k++) gearShape.lineTo(pts[k][0], pts[k][1]);
    }
  }
  gearShape.closePath();

  if (spokeCount > 0 && rimInnerR > hubR + 0.015) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, rimInnerR, 0, Math.PI * 2, true);
    gearShape.holes.push(hole);
  }

  const ring = new THREE.ExtrudeGeometry(gearShape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0028,
    bevelSize: 0.0022,
    bevelSegments: 2,
    curveSegments: 20,
  });
  ring.translate(0, 0, -thickness * 0.5);
  ring.rotateY(HALF_PI);
  parts.push(ring);

  // Raised machined inner rim collars on both gear faces
  if (rimInnerR > hubR + 0.014) {
    for (const sx of [-1, 1]) {
      parts.push(
        new THREE.TorusGeometry((rimInnerR + rootR) * 0.49, thickness * 0.17, 7, 24)
          .rotateY(HALF_PI)
          .translate(sx * (thickness * 0.46), 0, 0),
      );
    }
  }

  // Stepped center boss hub + outer flange collar
  parts.push(
    new THREE.CylinderGeometry(hubR, hubR, thickness * 1.55, 20).rotateZ(HALF_PI),
    new THREE.CylinderGeometry(hubR * 1.18, hubR * 1.18, thickness * 0.92, 20).rotateZ(HALF_PI),
  );

  // Miniature hub bolts around center collar
  if (hubR >= 0.026) {
    const boltR = hubR * 0.72;
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2 + Math.PI * 0.25;
      parts.push(
        new THREE.CylinderGeometry(0.0036, 0.0036, thickness * 1.72, 6)
          .rotateZ(HALF_PI)
          .translate(0, Math.cos(a) * boltR, Math.sin(a) * boltR),
      );
    }
  }

  if (spokeCount > 0 && rimInnerR > hubR + 0.015) {
    const spokeLen = rimInnerR - hubR + 0.012;
    const spokeW = Math.max(0.011, pitchRadius * 0.115);
    const spokeMid = hubR + spokeLen * 0.5 - 0.004;
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      parts.push(
        new THREE.BoxGeometry(thickness * 0.68, spokeLen, spokeW)
          .translate(0, spokeMid, 0)
          .rotateX(a),
        // Central machined rib along each spoke
        new THREE.BoxGeometry(thickness * 0.95, spokeLen * 0.88, spokeW * 0.42)
          .translate(0, spokeMid, 0)
          .rotateX(a),
      );
    }
  }

  return mergeParts(parts);
}

/** Solid watertight extruded C-arc dark-brass rear drum cradle shroud (visible from FRONT & TOP with zero backface culling) */
function buildDrumCradleShroudGeometry(
  innerR: number,
  outerR: number,
  widthX: number,
  startAngle: number,
  endAngle: number,
  segs = 28,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + (i / segs) * (endAngle - startAngle);
    const z = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(z, y);
    else shape.lineTo(z, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = startAngle + (i / segs) * (endAngle - startAngle);
    const z = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    shape.lineTo(z, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: widthX,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.translate(0, 0, -widthX * 0.5);
  geo.rotateY(-HALF_PI);
  return geo;
}

/** Dense 24-blade curved Solari radial card-stack fan with crisp cream-white edge rims & notched brass retainer discs */
function buildDrumStackGeometries(): {
  blades: THREE.BufferGeometry;
  bladeEdges: THREE.BufferGeometry;
  hubBrass: THREE.BufferGeometry;
} {
  const blades: THREE.BufferGeometry[] = [];
  const bladeEdges: THREE.BufferGeometry[] = [];
  const hubBrass: THREE.BufferGeometry[] = [];

  // Central machined drum core + notched side flange discs + outer retaining rings
  hubBrass.push(
    new THREE.CylinderGeometry(0.058, 0.058, FLAP_W + 0.024, 24).rotateZ(HALF_PI),
    new THREE.CylinderGeometry(0.114, 0.114, 0.011, 28)
      .rotateZ(HALF_PI)
      .translate(-(FLAP_W * 0.5 + 0.008), 0, 0),
    new THREE.CylinderGeometry(0.114, 0.114, 0.011, 28)
      .rotateZ(HALF_PI)
      .translate(FLAP_W * 0.5 + 0.008, 0, 0),
    new THREE.TorusGeometry(0.106, 0.0055, 8, 28)
      .rotateY(HALF_PI)
      .translate(-(FLAP_W * 0.5 + 0.014), 0, 0),
    new THREE.TorusGeometry(0.106, 0.0055, 8, 28)
      .rotateY(HALF_PI)
      .translate(FLAP_W * 0.5 + 0.014, 0, 0),
  );

  // Full 360-degree 24-blade radial Solari fan (max tip R = 0.1923m, >= 13.7mm clear of FLAP_FACE_Z = 0.206m at all angles!)
  const bladeRadialLen = 0.134;
  for (let i = 0; i < DRUM_BLADE_COUNT; i++) {
    const angle = (i / DRUM_BLADE_COUNT) * Math.PI * 2;
    const blade = new THREE.BoxGeometry(FLAP_W - 0.006, bladeRadialLen, 0.0038);
    blade.translate(0, 0.055 + bladeRadialLen * 0.5, 0);
    blade.rotateX(-angle);
    blades.push(blade);

    // Subtle cream-white card edge highlight rim on the outer tip of every blade
    const edge = new THREE.BoxGeometry(FLAP_W - 0.012, 0.0046, 0.0042);
    edge.translate(0, 0.055 + bladeRadialLen + 0.001, 0);
    edge.rotateX(-angle);
    bladeEdges.push(edge);
  }

  return {
    blades: mergeParts(blades),
    bladeEdges: mergeParts(bladeEdges),
    hubBrass: mergeParts(hubBrass),
  };
}

/** Detailed multi-ring knurled & fluted Nixie brass socket + steatite ceramic wafer + cathode pins + twin mica discs */
function buildNixieSocketParts(
  cx: number,
  cz: number,
  radiusScale: number,
  brassAged: THREE.BufferGeometry[],
  brassBright: THREE.BufferGeometry[],
  brassDark: THREE.BufferGeometry[],
  castIronDark: THREE.BufferGeometry[],
  steelAxle: THREE.BufferGeometry[],
  ceramic: THREE.BufferGeometry[],
  mica: THREE.BufferGeometry[],
): void {
  const s = radiusScale;
  // Multi-stepped machined brass socket barrel
  brassAged.push(
    lathe(
      [
        [0, 0],
        [0.116 * s, 0],
        [0.116 * s, 0.011],
        [0.110 * s, 0.017],
        [0.106 * s, 0.022],
        [0.106 * s, 0.058],
        [0.101 * s, 0.068],
        [0.094 * s, 0.076],
        [0.088 * s, 0.080],
        [0, 0.080],
      ],
      36,
    ).translate(cx, NIXIE_DECK_Y, cz),
  );
  // Twin bright machined socket collars (lower flare + upper glass seat ring)
  brassBright.push(
    new THREE.TorusGeometry(0.111 * s, 0.0046, 8, 32)
      .rotateX(HALF_PI)
      .translate(cx, NIXIE_DECK_Y + 0.014, cz),
    new THREE.TorusGeometry(0.099 * s, 0.0055, 8, 32)
      .rotateX(HALF_PI)
      .translate(cx, NIXIE_DECK_Y + 0.068, cz),
  );
  // 4 miniature deck-mounting flange screws around socket perimeter
  for (let m = 0; m < 4; m++) {
    const a = (m / 4) * Math.PI * 2 + Math.PI * 0.25;
    brassBright.push(
      new THREE.CylinderGeometry(0.0048, 0.0048, 0.007, 8).translate(
        cx + Math.cos(a) * 0.112 * s,
        NIXIE_DECK_Y + 0.011,
        cz + Math.sin(a) * 0.112 * s,
      ),
    );
  }
  // Fine vertical knurled fluting ribs around socket barrel
  const knurls = Math.max(16, Math.round(26 * s));
  for (let i = 0; i < knurls; i++) {
    const a = (i / knurls) * Math.PI * 2;
    brassDark.push(
      new THREE.BoxGeometry(0.0038, 0.032, 0.0055)
        .translate(0, NIXIE_DECK_Y + 0.041, 0.106 * s)
        .rotateY(a)
        .translate(cx, 0, cz),
    );
  }

  // Dark recessed socket interior seat
  castIronDark.push(
    new THREE.CylinderGeometry(0.086 * s, 0.086 * s, 0.014, 24).translate(
      cx,
      NIXIE_DECK_Y + 0.078,
      cz,
    ),
  );

  // Off-white glazed steatite ceramic base wafer sitting inside glass base
  ceramic.push(
    new THREE.CylinderGeometry(0.075 * s, 0.078 * s, 0.016, 24).translate(
      cx,
      NIXIE_DECK_Y + 0.092,
      cz,
    ),
  );

  // Miniature metallic cathode lead pins rising from ceramic base wafer up to the lower mica spacer
  const pinCount = s >= 0.85 ? 10 : 5;
  const pinRingR = 0.056 * s;
  for (let p = 0; p < pinCount; p++) {
    const a = (p / pinCount) * Math.PI * 2 + 0.2;
    steelAxle.push(
      new THREE.CylinderGeometry(0.0022, 0.0022, 0.048, 6).translate(
        cx + Math.cos(a) * pinRingR,
        NIXIE_DECK_Y + 0.116,
        cz + Math.sin(a) * pinRingR,
      ),
    );
  }

  // Upper & lower perforated translucent mica insulator spacer discs
  const micaBottomY = NIXIE_DECK_Y + 0.128;
  const micaTopY = s >= 0.85 ? 0.844 : 0.818;
  mica.push(
    new THREE.CylinderGeometry(0.078 * s, 0.078 * s, 0.005, 24).translate(cx, micaBottomY, cz),
    new THREE.CylinderGeometry(0.076 * s, 0.076 * s, 0.005, 24).translate(cx, micaTopY, cz),
  );

  // Twin vertical internal steel cathode/anode support rods clamping upper & lower mica discs
  const rodH = micaTopY - micaBottomY + 0.024;
  const rodMidY = (micaBottomY + micaTopY) * 0.5;
  for (const sx of [-0.065 * s, 0.065 * s]) {
    steelAxle.push(
      new THREE.CylinderGeometry(0.0032, 0.0032, rodH, 8).translate(cx + sx, rodMidY, cz - 0.008),
    );
    // Tiny upper mica clamping clips
    brassDark.push(
      new THREE.BoxGeometry(0.012 * s, 0.009, 0.012 * s).translate(cx + sx, micaTopY + 0.004, cz - 0.008),
    );
  }
}

// =========================================================================
// MUSEUM-GRADE BURROUGHS B-5092 / IN-18 NIXIE CATHODE WIRE TYPOGRAPHY
// =========================================================================

type Vec2 = readonly [number, number];
type NixieSegment =
  | { kind: 'line'; p0: Vec2; p1: Vec2 }
  | { kind: 'cubic'; p0: Vec2; c1: Vec2; c2: Vec2; p1: Vec2 };

const NIXIE_SCALE_X = 0.052;
const NIXIE_SCALE_Y = 0.132;
const NIXIE_WIRE_RADIUS = 0.0046;
const NIXIE_SLASH_RADIUS = 0.0043;
const NIXIE_GHOST_RADIUS = 0.0020;

/**
 * Hand-tuned Burroughs B-5092 / IN-18 cathode wire strokes in normalized [-1, 1] coordinates.
 * Uses exact LineCurve3 + CubicBezierCurve3 primitives so straight bars stay laser-straight
 * and bowls stay silky smooth with zero Catmull-Rom kinks!
 */
const BURROUGHS_DIGIT_STROKES: ReadonlyArray<ReadonlyArray<ReadonlyArray<NixieSegment>>> = [
  // 0: Tall graceful stadium oval
  [
    [
      { kind: 'cubic', p0: [0.0, 0.99], c1: [0.58, 0.99], c2: [0.78, 0.72], p1: [0.78, 0.34] },
      { kind: 'line', p0: [0.78, 0.34], p1: [0.78, -0.34] },
      { kind: 'cubic', p0: [0.78, -0.34], c1: [0.78, -0.72], c2: [0.58, -0.99], p1: [0.0, -0.99] },
      { kind: 'cubic', p0: [0.0, -0.99], c1: [-0.58, -0.99], c2: [-0.78, -0.72], p1: [-0.78, -0.34] },
      { kind: 'line', p0: [-0.78, -0.34], p1: [-0.78, 0.34] },
      { kind: 'cubic', p0: [-0.78, 0.34], c1: [-0.78, 0.72], c2: [-0.58, 0.99], p1: [0.0, 0.99] },
    ],
  ],
  // 1: Slender tall V4.2 Burroughs '1' with delicate angled top hook + subtle classic serif foot
  [
    [
      { kind: 'cubic', p0: [-0.40, 0.58], c1: [-0.22, 0.68], c2: [-0.04, 0.84], p1: [0.06, 0.98] },
      { kind: 'line', p0: [0.06, 0.98], p1: [0.06, -0.98] },
    ],
    [{ kind: 'line', p0: [-0.26, -0.98], p1: [0.36, -0.98] }],
  ],
  // 2: Sweeping arched Burroughs crown flowing cleanly into diagonal and crisp horizontal base
  [
    [
      { kind: 'cubic', p0: [-0.74, 0.56], c1: [-0.72, 0.90], c2: [-0.36, 1.00], p1: [0.02, 1.00] },
      { kind: 'cubic', p0: [0.02, 1.00], c1: [0.46, 1.00], c2: [0.78, 0.78], p1: [0.76, 0.44] },
      { kind: 'cubic', p0: [0.76, 0.44], c1: [0.74, 0.14], c2: [0.34, -0.14], p1: [-0.76, -0.98] },
      { kind: 'line', p0: [-0.76, -0.98], p1: [0.80, -0.98] },
    ],
  ],
  // 3: Iconic flat-top Burroughs B-5092 / V4.2 '3' (flat bar -> crisp diagonal -> full rounded lower teardrop loop)
  [
    [
      { kind: 'line', p0: [-0.70, 0.98], p1: [0.74, 0.98] },
      { kind: 'line', p0: [0.74, 0.98], p1: [-0.04, 0.14] },
      { kind: 'cubic', p0: [-0.04, 0.14], c1: [0.52, 0.16], c2: [0.84, -0.06], p1: [0.84, -0.42] },
      { kind: 'cubic', p0: [0.84, -0.42], c1: [0.84, -0.82], c2: [0.44, -1.00], p1: [0.0, -1.00] },
      { kind: 'cubic', p0: [0.0, -1.00], c1: [-0.42, -1.00], c2: [-0.74, -0.84], p1: [-0.80, -0.60] },
    ],
  ],
  // 4: Open architectural stem + crisp diagonal + clean horizontal crossbar
  [
    [
      { kind: 'line', p0: [0.38, 0.98], p1: [-0.82, -0.30] },
      { kind: 'line', p0: [-0.82, -0.30], p1: [0.84, -0.30] },
    ],
    [{ kind: 'line', p0: [0.38, 0.98], p1: [0.38, -0.98] }],
  ],
  // 5: Graceful curved Burroughs '5'
  [
    [
      { kind: 'line', p0: [0.72, 0.98], p1: [-0.56, 0.98] },
      { kind: 'line', p0: [-0.56, 0.98], p1: [-0.70, 0.12] },
      { kind: 'cubic', p0: [-0.70, 0.12], c1: [-0.36, 0.30], c2: [0.16, 0.30], p1: [0.54, 0.10] },
      { kind: 'cubic', p0: [0.54, 0.10], c1: [0.84, -0.08], c2: [0.86, -0.50], p1: [0.64, -0.78] },
      { kind: 'cubic', p0: [0.64, -0.78], c1: [0.40, -1.02], c2: [-0.46, -1.04], p1: [-0.78, -0.66] },
    ],
  ],
  // 6: Swooping graceful spine curving smoothly into balanced lower oval
  [
    [
      { kind: 'cubic', p0: [0.36, 0.98], c1: [-0.32, 0.72], c2: [-0.78, 0.24], p1: [-0.78, -0.36] },
      { kind: 'cubic', p0: [-0.78, -0.36], c1: [-0.78, -0.82], c2: [-0.40, -1.00], p1: [0.02, -1.00] },
      { kind: 'cubic', p0: [0.02, -1.00], c1: [0.50, -1.00], c2: [0.80, -0.74], p1: [0.80, -0.38] },
      { kind: 'cubic', p0: [0.80, -0.38], c1: [0.80, -0.02], c2: [0.46, 0.18], p1: [0.02, 0.18] },
      { kind: 'cubic', p0: [0.02, 0.18], c1: [-0.38, 0.18], c2: [-0.68, 0.00], p1: [-0.76, -0.26] },
    ],
  ],
  // 7: Crisp horizontal top bar with gentle mid-century curved downward stroke
  [
    [
      { kind: 'line', p0: [-0.78, 0.78], p1: [-0.78, 0.98] },
      { kind: 'line', p0: [-0.78, 0.98], p1: [0.78, 0.98] },
      { kind: 'cubic', p0: [0.78, 0.98], c1: [0.46, 0.44], c2: [0.02, -0.22], p1: [-0.24, -0.98] },
    ],
  ],
  // 8: Balanced double-oval Burroughs '8'
  [
    [
      { kind: 'cubic', p0: [0.0, 0.08], c1: [0.48, 0.08], c2: [0.68, 0.30], p1: [0.68, 0.56] },
      { kind: 'cubic', p0: [0.68, 0.56], c1: [0.68, 0.86], c2: [0.38, 1.00], p1: [0.0, 1.00] },
      { kind: 'cubic', p0: [0.0, 1.00], c1: [-0.38, 1.00], c2: [-0.68, 0.86], p1: [-0.68, 0.56] },
      { kind: 'cubic', p0: [-0.68, 0.56], c1: [-0.68, 0.30], c2: [-0.48, 0.08], p1: [0.0, 0.08] },
      { kind: 'cubic', p0: [0.0, 0.08], c1: [0.56, 0.08], c2: [0.80, -0.18], p1: [0.80, -0.48] },
      { kind: 'cubic', p0: [0.80, -0.48], c1: [0.80, -0.84], c2: [0.44, -1.00], p1: [0.0, -1.00] },
      { kind: 'cubic', p0: [0.0, -1.00], c1: [-0.44, -1.00], c2: [-0.80, -0.84], p1: [-0.80, -0.48] },
      { kind: 'cubic', p0: [-0.80, -0.48], c1: [-0.80, -0.18], c2: [-0.56, 0.08], p1: [0.0, 0.08] },
    ],
  ],
  // 9: Graceful upper oval with sweeping curved descender
  [
    [
      { kind: 'cubic', p0: [-0.36, -0.98], c1: [0.32, -0.72], c2: [0.78, -0.24], p1: [0.78, 0.36] },
      { kind: 'cubic', p0: [0.78, 0.36], c1: [0.78, 0.82], c2: [0.40, 1.00], p1: [-0.02, 1.00] },
      { kind: 'cubic', p0: [-0.02, 1.00], c1: [-0.50, 1.00], c2: [-0.80, 0.74], p1: [-0.80, 0.38] },
      { kind: 'cubic', p0: [-0.80, 0.38], c1: [-0.80, 0.02], c2: [-0.46, -0.18], p1: [-0.02, -0.18] },
      { kind: 'cubic', p0: [-0.02, -0.18], c1: [0.38, -0.18], c2: [0.68, 0.00], p1: [0.76, 0.26] },
    ],
  ],
];

const BURROUGHS_SLASH_STROKES: ReadonlyArray<ReadonlyArray<NixieSegment>> = [
  [{ kind: 'line', p0: [0.36, 0.96], p1: [-0.36, -0.96] }],
];

function getSegStartTangent(seg: NixieSegment): [number, number] {
  const dx = seg.kind === 'line' ? seg.p1[0] - seg.p0[0] : seg.c1[0] - seg.p0[0];
  const dy = seg.kind === 'line' ? seg.p1[1] - seg.p0[1] : seg.c1[1] - seg.p0[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

function getSegEndTangent(seg: NixieSegment): [number, number] {
  const dx = seg.kind === 'line' ? seg.p1[0] - seg.p0[0] : seg.p1[0] - seg.c2[0];
  const dy = seg.kind === 'line' ? seg.p1[1] - seg.p0[1] : seg.p1[1] - seg.c2[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

function buildNixieWireGeometry(
  strokes: ReadonlyArray<ReadonlyArray<NixieSegment>>,
  scaleX: number,
  scaleY: number,
  zPlane: number,
  radius: number,
  radialSegs = 10,
  tubularPerSeg = 18,
  addCaps = true,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const toVec3 = ([x, y]: Vec2) => new THREE.Vector3(x * scaleX, y * scaleY, zPlane);

  const pushSubPath = (segs: NixieSegment[]) => {
    if (segs.length === 0) return;
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (const seg of segs) {
      if (seg.kind === 'line') {
        path.add(new THREE.LineCurve3(toVec3(seg.p0), toVec3(seg.p1)));
      } else {
        path.add(
          new THREE.CubicBezierCurve3(
            toVec3(seg.p0),
            toVec3(seg.c1),
            toVec3(seg.c2),
            toVec3(seg.p1),
          ),
        );
      }
    }
    const segCount = Math.max(10, segs.length * tubularPerSeg);
    parts.push(new THREE.TubeGeometry(path, segCount, radius, radialSegs, false));
  };

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    // Split at sharp corners (> 28 deg tangent break) so TubeGeometry Frenet frames NEVER twist or pinch!
    let currentRun: NixieSegment[] = [stroke[0]];
    const cornerPts: Vec2[] = [];

    for (let i = 1; i < stroke.length; i++) {
      const prev = stroke[i - 1];
      const next = stroke[i];
      const [t0x, t0y] = getSegEndTangent(prev);
      const [t1x, t1y] = getSegStartTangent(next);
      const dot = t0x * t1x + t0y * t1y;
      if (dot < 0.88) {
        pushSubPath(currentRun);
        cornerPts.push(prev.p1);
        currentRun = [next];
      } else {
        currentRun.push(next);
      }
    }
    pushSubPath(currentRun);

    if (addCaps) {
      const startPt = toVec3(stroke[0].p0);
      const endPt = toVec3(stroke[stroke.length - 1].p1);
      if (startPt.distanceToSquared(endPt) > 1e-6) {
        parts.push(
          new THREE.SphereGeometry(radius * 1.02, 8, 6).translate(startPt.x, startPt.y, startPt.z),
          new THREE.SphereGeometry(radius * 1.02, 8, 6).translate(endPt.x, endPt.y, endPt.z),
        );
      }
      for (const cp of cornerPts) {
        const jPt = toVec3(cp);
        parts.push(new THREE.SphereGeometry(radius * 1.04, 10, 8).translate(jPt.x, jPt.y, jPt.z));
      }
    }
  }

  return parts.length === 1 ? parts[0] : mergeParts(parts);
}

interface StatueStaticGeometries {
  brassAged: THREE.BufferGeometry;
  brassBright: THREE.BufferGeometry;
  brassDark: THREE.BufferGeometry;
  castIronDark: THREE.BufferGeometry;
  steelAxle: THREE.BufferGeometry;
  ceramic: THREE.BufferGeometry;
  mica: THREE.BufferGeometry;
  mainGear: THREE.BufferGeometry;
  upperPinion: THREE.BufferGeometry;
  lowerRatchet: THREE.BufferGeometry;
  centerGear: THREE.BufferGeometry;
  drumBlades: THREE.BufferGeometry;
  drumBladeEdges: THREE.BufferGeometry;
  drumHubBrass: THREE.BufferGeometry;
  catchPawl: THREE.BufferGeometry;
  glassBulbMain: THREE.BufferGeometry;
  glassBulbSlash: THREE.BufferGeometry;
  anodeCageMain: THREE.BufferGeometry;
  anodeCageSlash: THREE.BufferGeometry;
  crackShellMain: THREE.BufferGeometry;
  ghostStackWire: THREE.BufferGeometry;
  slashWire: THREE.BufferGeometry;
  digits: THREE.BufferGeometry[];
}

/** The works: shafts, gears, drums and tubes. The case they are bolted into is `clock_case` in scripts/props_desk.py. */
function buildStatueGeometries(): StatueStaticGeometries {
  const brassAged: THREE.BufferGeometry[] = [];
  const brassBright: THREE.BufferGeometry[] = [];
  const brassDark: THREE.BufferGeometry[] = [];
  const castIronDark: THREE.BufferGeometry[] = [];
  const steelAxle: THREE.BufferGeometry[] = [];
  const ceramic: THREE.BufferGeometry[] = [];
  const mica: THREE.BufferGeometry[] = [];

  // =========================================================================
  // LEFT BAY: SPLIT-FLAP DRUMS
  // =========================================================================
  // Watertight solid C-arc dark-brass rear drum cradle shroud behind & beneath the two split-flap drums (solid from FRONT & TOP!)
  for (const dx of [TENS_DRUM_X, ONES_DRUM_X]) {
    brassDark.push(
      buildDrumCradleShroudGeometry(
        0.214,
        0.228,
        FLAP_W + 0.028,
        Math.PI * 0.62,
        Math.PI * 1.58,
        28,
      ).translate(dx, DRUM_AXLE_Y, DRUM_AXLE_Z),
    );
    // Thin subtle recessed dark card-stack shadow lips just behind front card top/bottom edges
    castIronDark.push(
      new THREE.BoxGeometry(FLAP_W - 0.004, 0.010, 0.024).translate(
        dx,
        DRUM_AXLE_Y + FLAP_HALF_H + 0.004,
        DRUM_AXLE_Z + FLAP_FACE_Z - 0.016,
      ),
      new THREE.BoxGeometry(FLAP_W - 0.004, 0.010, 0.024).translate(
        dx,
        DRUM_AXLE_Y - FLAP_HALF_H - 0.004,
        DRUM_AXLE_Z + FLAP_FACE_Z - 0.016,
      ),
    );
  }

  // Horizontal precision turned steel cross-shafts & tie-rods
  steelAxle.push(
    new THREE.CylinderGeometry(0.021, 0.021, 0.95, 18)
      .rotateZ(HALF_PI)
      .translate(-0.44, DRUM_AXLE_Y, DRUM_AXLE_Z),
    new THREE.CylinderGeometry(0.014, 0.014, 0.94, 14)
      .rotateZ(HALF_PI)
      .translate(-0.44, UPPER_PINION_Y, UPPER_PINION_Z),
    new THREE.CylinderGeometry(0.014, 0.014, 0.94, 14)
      .rotateZ(HALF_PI)
      .translate(-0.44, LOWER_RATCHET_Y, LOWER_RATCHET_Z),
    new THREE.CylinderGeometry(0.015, 0.015, 0.95, 16)
      .rotateZ(HALF_PI)
      .translate(-0.44, 0.942, 0.246),
    new THREE.CylinderGeometry(0.013, 0.013, 0.95, 14)
      .rotateZ(HALF_PI)
      .translate(-0.44, 0.942, -0.242),
  );

  // Detailed Bolted Pillow-Block Bearings (Left wall, Center stanchion, Right wall + Rear upper brackets visible from TOP!)
  brassAged.push(
    // Center stanchion pillar + pillow-block saddle
    new THREE.BoxGeometry(0.038, 0.276, 0.064).translate(CENTER_GEAR_X, 0.558, DRUM_AXLE_Z),
    new THREE.BoxGeometry(0.044, 0.022, 0.118).translate(CENTER_GEAR_X, 0.438, DRUM_AXLE_Z),
    new THREE.CylinderGeometry(0.048, 0.048, 0.044, 20)
      .rotateZ(HALF_PI)
      .translate(CENTER_GEAR_X, DRUM_AXLE_Y, DRUM_AXLE_Z),
    // Upper rear pillow-block hangers (prominent in TOP view!)
    new THREE.BoxGeometry(0.036, 0.056, 0.165).translate(-0.59, UPPER_PINION_Y, -0.175),
    new THREE.BoxGeometry(0.036, 0.056, 0.165).translate(-0.46, UPPER_PINION_Y, -0.175),
  );
  brassBright.push(
    new THREE.CylinderGeometry(0.032, 0.032, 0.050, 18)
      .rotateZ(HALF_PI)
      .translate(CENTER_GEAR_X, DRUM_AXLE_Y, DRUM_AXLE_Z),
    // Pillow-block hex bolts
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.016, 6).translate(CENTER_GEAR_X, 0.452, DRUM_AXLE_Z + 0.044),
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.016, 6).translate(CENTER_GEAR_X, 0.452, DRUM_AXLE_Z - 0.044),
    new THREE.CylinderGeometry(0.024, 0.024, 0.044, 16)
      .rotateZ(HALF_PI)
      .translate(-0.59, UPPER_PINION_Y, UPPER_PINION_Z),
    new THREE.CylinderGeometry(0.024, 0.024, 0.044, 16)
      .rotateZ(HALF_PI)
      .translate(-0.46, UPPER_PINION_Y, UPPER_PINION_Z),
  );
  // Inner wall main axle pillow-block bosses
  for (const bx of [-0.904, 0.010]) {
    brassAged.push(
      new THREE.CylinderGeometry(0.048, 0.052, 0.022, 20)
        .rotateZ(HALF_PI)
        .translate(bx, DRUM_AXLE_Y, DRUM_AXLE_Z),
      new THREE.CylinderGeometry(0.028, 0.032, 0.020, 16)
        .rotateZ(HALF_PI)
        .translate(bx, UPPER_PINION_Y, UPPER_PINION_Z),
      new THREE.CylinderGeometry(0.028, 0.032, 0.020, 16)
        .rotateZ(HALF_PI)
        .translate(bx, LOWER_RATCHET_Y, LOWER_RATCHET_Z),
    );
  }

  // Precision 3D Brass Split-Flap Side Hinge Clips gripping each card drum's horizontal center seam
  for (const dx of [TENS_DRUM_X, ONES_DRUM_X]) {
    for (const side of [-1, 1]) {
      const hx = dx + side * (FLAP_W * 0.5 + 0.006);
      const hz = DRUM_AXLE_Z + FLAP_FACE_Z;
      brassAged.push(new THREE.BoxGeometry(0.018, 0.030, 0.028).translate(hx, DRUM_AXLE_Y, hz));
      brassBright.push(
        new THREE.CylinderGeometry(0.007, 0.007, 0.024, 12)
          .rotateZ(HALF_PI)
          .translate(hx, DRUM_AXLE_Y, hz + 0.005),
      );
    }
  }

  // =========================================================================
  // RIGHT BAY: NIXIE TUBES
  // =========================================================================
  // Detailed Multi-Ring Knurled & Fluted Brass Nixie Sockets + Ceramic Wafers + Lead Pins + Mica Insulators
  buildNixieSocketParts(
    NIXIE_WAVE_X,
    NIXIE_Z,
    1.0,
    brassAged,
    brassBright,
    brassDark,
    castIronDark,
    steelAxle,
    ceramic,
    mica,
  );
  buildNixieSocketParts(
    NIXIE_SLASH_X,
    NIXIE_Z,
    0.62,
    brassAged,
    brassBright,
    brassDark,
    castIronDark,
    steelAxle,
    ceramic,
    mica,
  );
  buildNixieSocketParts(
    NIXIE_TOTAL_X,
    NIXIE_Z,
    1.0,
    brassAged,
    brassBright,
    brassDark,
    castIronDark,
    steelAxle,
    ceramic,
    mica,
  );

  // =========================================================================
  // ROTATING INTERNAL MECHANICAL GEARS, DENSE 24-BLADE DRUM STACKS & CATCH PAWLS
  // =========================================================================
  const mainGear = buildSpurGearGeometry(0.132, 0.023, 18, 6);
  const upperPinion = buildSpurGearGeometry(0.072, 0.021, 10, 4);
  const lowerRatchet = buildSpurGearGeometry(0.082, 0.021, 14, 5);
  const centerGear = buildSpurGearGeometry(0.096, 0.023, 14, 5);
  const { blades: drumBlades, bladeEdges: drumBladeEdges, hubBrass: drumHubBrass } =
    buildDrumStackGeometries();

  const catchPawl = mergeParts([
    new THREE.CylinderGeometry(0.023, 0.023, 0.048, 16).rotateZ(HALF_PI),
    new THREE.TorusGeometry(0.022, 0.004, 8, 16).rotateY(HALF_PI).translate(-0.022, 0, 0),
    new THREE.TorusGeometry(0.022, 0.004, 8, 16).rotateY(HALF_PI).translate(0.022, 0, 0),
    new THREE.BoxGeometry(0.032, 0.064, 0.017).translate(0, -0.028, 0.008),
    new THREE.BoxGeometry(0.040, 0.015, 0.024).translate(0, -0.056, 0.002),
  ]);

  // =========================================================================
  // BLOWN BOROSILICATE GLASS BULBS, HEX ANODE CAGES & BURROUGHS IN-18 CATHODES
  // =========================================================================
  const glassBulbMain = lathe(
    [
      [0.088, 0.494],
      [0.092, 0.514],
      [0.092, 0.836],
      [0.088, 0.858],
      [0.076, 0.878],
      [0.054, 0.894],
      [0.026, 0.903],
      [0.013, 0.908],
      [0.0095, 0.922],
      [0.0055, 0.930],
      [0.0, 0.933],
    ],
    36,
  );
  const glassBulbSlash = lathe(
    [
      [0.049, 0.488],
      [0.052, 0.508],
      [0.052, 0.812],
      [0.049, 0.832],
      [0.040, 0.848],
      [0.022, 0.860],
      [0.010, 0.866],
      [0.007, 0.878],
      [0.004, 0.885],
      [0.0, 0.888],
    ],
    28,
  );

  // Subtle internal metallic hexagonal honeycomb anode mesh cages inside each glass envelope
  const anodeCageMain = new THREE.CylinderGeometry(0.080, 0.080, 0.304, 28, 1, true).translate(
    0,
    NIXIE_DIGIT_Y,
    0,
  );
  const anodeCageSlash = new THREE.CylinderGeometry(0.043, 0.043, 0.280, 22, 1, true).translate(
    0,
    NIXIE_DIGIT_Y - 0.010,
    0,
  );

  const crackShellMain = new THREE.CylinderGeometry(0.094, 0.094, 0.34, 24, 1, true).translate(
    0,
    NIXIE_DIGIT_Y,
    0,
  );

  // Museum-grade Burroughs B-5092 / IN-18 digits (0..9) on authentic physical IN-18 Z-depth planes!
  const digits = BURROUGHS_DIGIT_STROKES.map((strokes, idx) => {
    const zPlane = IN18_CATHODE_Z[idx] ?? 0;
    return buildNixieWireGeometry(
      strokes,
      NIXIE_SCALE_X,
      NIXIE_SCALE_Y,
      zPlane,
      NIXIE_WIRE_RADIUS,
      10,
      20,
      true,
    );
  });

  const slashWire = buildNixieWireGeometry(
    BURROUGHS_SLASH_STROKES,
    0.048,
    0.126,
    0.008,
    NIXIE_SLASH_RADIUS,
    10,
    14,
    true,
  );

  // 5-plane unlit stacked cathode silhouettes (0, 2, 5, 6, 8) at distinct physical Z depths for authentic Nixie parallax!
  const ghostParts: THREE.BufferGeometry[] = [];
  for (const [dIdx, zOff] of [
    [0, -0.025],
    [6, -0.016],
    [2, -0.007],
    [5, 0.009],
    [8, 0.019],
  ] as const) {
    ghostParts.push(
      buildNixieWireGeometry(
        BURROUGHS_DIGIT_STROKES[dIdx],
        NIXIE_SCALE_X * 0.96,
        NIXIE_SCALE_Y * 0.96,
        zOff,
        NIXIE_GHOST_RADIUS,
        6,
        12,
        false,
      ),
    );
  }
  const ghostStackWire = mergeParts(ghostParts);

  return {
    brassAged: mergeParts(brassAged),
    brassBright: mergeParts(brassBright),
    brassDark: mergeParts(brassDark),
    castIronDark: mergeParts(castIronDark),
    steelAxle: mergeParts(steelAxle),
    ceramic: mergeParts(ceramic),
    mica: mergeParts(mica),
    mainGear,
    upperPinion,
    lowerRatchet,
    centerGear,
    drumBlades,
    drumBladeEdges,
    drumHubBrass,
    catchPawl,
    glassBulbMain,
    glassBulbSlash,
    anodeCageMain,
    anodeCageSlash,
    crackShellMain,
    ghostStackWire,
    slashWire,
    digits,
  };
}

// =========================================================================
// CANVAS TEXTURES (brushed metal, signs, flaps, glow)
// =========================================================================

/** Procedural tileable brushed antique-brass PBR texture suite (albedo + roughness + bump) */
function createBrushedBrassTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 256;
  const cAlb = document.createElement('canvas');
  cAlb.width = S;
  cAlb.height = S;
  const actx = cAlb.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = S;
  cRough.height = S;
  const rctx = cRough.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = S;
  cBump.height = S;
  const bctx = cBump.getContext('2d');

  const rng = mulberry32(9917);
  if (actx && rctx && bctx) {
    // Neutral bright warm base so brassAged / brassBright / brassDark tint cleanly via material.color
    actx.fillStyle = '#ebe0c8';
    actx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#c8c8c8';
    rctx.fillRect(0, 0, S, S);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, S, S);

    // Subtle organic oil-rubbed antique patina clouds (tile-friendly)
    for (let i = 0; i < 42; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const r = 18 + rng() * 44;
      const dark = rng() > 0.45;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const g = actx.createRadialGradient(x + ox, y + oy, 2, x + ox, y + oy, r);
          g.addColorStop(0, dark ? 'rgba(92, 68, 36, 0.075)' : 'rgba(255, 248, 224, 0.10)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          actx.fillStyle = g;
          actx.fillRect(0, 0, S, S);

          const rg = rctx.createRadialGradient(x + ox, y + oy, 2, x + ox, y + oy, r);
          rg.addColorStop(0, dark ? 'rgba(235, 235, 235, 0.12)' : 'rgba(150, 150, 150, 0.14)');
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          rctx.fillStyle = rg;
          rctx.fillRect(0, 0, S, S);
        }
      }
    }

    // Crisp horizontal machined brushed-brass hairline streaks
    for (let i = 0; i < 950; i++) {
      const y = rng() * S;
      const x = rng() * S;
      const w = 24 + rng() * 110;
      const bright = rng() > 0.48;
      actx.fillStyle = bright ? 'rgba(255, 250, 232, 0.085)' : 'rgba(64, 46, 22, 0.075)';
      actx.fillRect(x, y, w, 1);
      if (x + w > S) actx.fillRect(x - S, y, w, 1);

      rctx.fillStyle = bright ? 'rgba(135, 135, 135, 0.16)' : 'rgba(240, 240, 240, 0.14)';
      rctx.fillRect(x, y, w, 1);
      if (x + w > S) rctx.fillRect(x - S, y, w, 1);

      bctx.fillStyle = bright ? 'rgba(176, 176, 176, 0.22)' : 'rgba(84, 84, 84, 0.22)';
      bctx.fillRect(x, y, w, 1);
      if (x + w > S) bctx.fillRect(x - S, y, w, 1);
    }

    // Microscopic workshop wear specks
    for (let i = 0; i < 240; i++) {
      const x = rng() * S;
      const y = rng() * S;
      actx.fillStyle = 'rgba(42, 28, 12, 0.10)';
      actx.fillRect(x, y, 1.5, 1.5);
      bctx.fillStyle = 'rgba(56, 56, 56, 0.26)';
      bctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  return {
    map: setup(cAlb, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
  };
}

/** Procedural tileable hammered dark sand-cast iron PBR texture suite (albedo + roughness + bump) */
function createHammeredCastIronTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 256;
  const cAlb = document.createElement('canvas');
  cAlb.width = S;
  cAlb.height = S;
  const actx = cAlb.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = S;
  cRough.height = S;
  const rctx = cRough.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = S;
  cBump.height = S;
  const bctx = cBump.getContext('2d');

  const rng = mulberry32(7331);
  if (actx && rctx && bctx) {
    // Deep subtle oxidized slate-iron neutral base
    actx.fillStyle = '#c2c8c6';
    actx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#d2d2d2';
    rctx.fillRect(0, 0, S, S);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, S, S);

    // Hammered cast-iron dimples (tileable)
    for (let i = 0; i < 240; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const r = 4 + rng() * 11;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx < -r || cx > S + r || cy < -r || cy > S + r) continue;

          const bg = bctx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
          bg.addColorStop(0, 'rgba(38, 38, 38, 0.42)');
          bg.addColorStop(0.7, 'rgba(130, 130, 130, 0.10)');
          bg.addColorStop(1, 'rgba(205, 205, 205, 0.24)');
          bctx.fillStyle = bg;
          bctx.beginPath();
          bctx.arc(cx, cy, r, 0, Math.PI * 2);
          bctx.fill();

          const ag = actx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
          ag.addColorStop(0, 'rgba(55, 62, 60, 0.16)');
          ag.addColorStop(1, 'rgba(225, 232, 228, 0.09)');
          actx.fillStyle = ag;
          actx.beginPath();
          actx.arc(cx, cy, r, 0, Math.PI * 2);
          actx.fill();

          const rg = rctx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
          rg.addColorStop(0, 'rgba(240, 240, 240, 0.18)');
          rg.addColorStop(1, 'rgba(155, 155, 155, 0.12)');
          rctx.fillStyle = rg;
          rctx.beginPath();
          rctx.arc(cx, cy, r, 0, Math.PI * 2);
          rctx.fill();
        }
      }
    }

  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  return {
    map: setup(cAlb, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
  };
}

/** Procedural fine metallic hexagonal honeycomb wire-mesh alpha texture for inside Nixie glass bulbs */
function createAnodeHexMeshTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, W, H);
    // Tileable hexagonal honeycomb grid
    const cols = 8;
    const dx = W / cols; // 32
    const r = dx / Math.sqrt(3); // ~18.475
    const rowH = r * 1.5; // ~27.71
    const rows = Math.ceil(H / rowH) + 2;

    ctx.strokeStyle = 'rgba(232, 194, 148, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';

    const drawHex = (cx: number, cy: number, rad: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    };

    for (let row = -1; row < rows; row++) {
      const cy = row * rowH;
      const xOffset = (row & 1) === 0 ? 0 : dx * 0.5;
      for (let col = -1; col <= cols + 1; col++) {
        const cx = col * dx + xOffset;
        drawHex(cx, cy, r);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 4.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const half = size * 0.5;
    for (let py = 0; py < size; py++) {
      const ny = (py + 0.5) / half - 1;
      for (let px = 0; px < size; px++) {
        const nx = (px + 0.5) / half - 1;
        const d = Math.pow(Math.pow(Math.abs(nx), 2.5) + Math.pow(Math.abs(ny), 2.5), 1 / 2.5);
        const idx = (py * size + px) * 4;
        const alpha =
          d < 1
            ? Math.min(1, Math.exp(-2.3 * d * d) * Math.min(1, (1 - d) / 0.42) * 0.88)
            : 0;
        img.data[idx] = 8;
        img.data[idx + 1] = 5;
        img.data[idx + 2] = 3;
        img.data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A strip of enamelled tin, chipped round its screws. Both languages, since the case has no room for a switch. */
function createSignTexture(zh: string, en: string, widthPx: number): THREE.CanvasTexture {
  const W = widthPx;
  const H = 96;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = mulberry32(W * 7 + 13);
    ctx.fillStyle = '#c3b894';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#5b1a12';
    ctx.lineWidth = 4;
    ctx.strokeRect(9, 9, W - 18, H - 18);

    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5b1a12';
    ctx.font = `900 58px ${SIGN_FONT}`;
    const gap = 26;
    const zhW = ctx.measureText(zh).width;
    ctx.save();
    ctx.font = `bold 40px ${SIGN_FONT}`;
    const enW = ctx.measureText(en).width;
    ctx.restore();
    const fit = Math.min(1, (W - 150) / (zhW + gap + enW));
    ctx.save();
    ctx.translate(W / 2, H / 2 + 3);
    ctx.scale(fit, 1);
    ctx.textAlign = 'left';
    ctx.fillText(zh, -(zhW + gap + enW) / 2, 0);
    ctx.font = `bold 40px ${SIGN_FONT}`;
    ctx.fillText(en, -(zhW + gap + enW) / 2 + zhW + gap, 2);
    ctx.restore();

    wearEnamel(ctx, rng, W, H, 20);
    for (const x of [32, W - 32]) {
      ctx.fillStyle = '#2a1a12';
      ctx.beginPath();
      ctx.arc(x, H / 2, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8a8274';
      ctx.beginPath();
      ctx.arc(x, H / 2, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b1613';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 8, H / 2 - 6);
      ctx.lineTo(x + 8, H / 2 + 6);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soot in the corners, greasy smears, hairline scratches, and chips along the edges down to rust */
function wearEnamel(ctx: CanvasRenderingContext2D, rng: () => number, W: number, H: number, chips: number): void {
  for (let i = 0; i < 16; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const r = 24 + rng() * W * 0.22;
    const smear = ctx.createRadialGradient(x, y, 2, x, y, r);
    smear.addColorStop(0, `rgba(18, 12, 8, ${0.05 + rng() * 0.085})`);
    smear.addColorStop(1, 'rgba(18, 12, 8, 0)');
    ctx.fillStyle = smear;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const a = (rng() - 0.5) * 1.1 + (rng() > 0.7 ? 1.4 : 0);
    const len = 14 + rng() * 80;
    ctx.strokeStyle = rng() > 0.45 ? 'rgba(8, 5, 4, 0.34)' : 'rgba(226, 210, 176, 0.13)';
    ctx.lineWidth = 0.6 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  for (let i = 0; i < chips; i++) {
    const along = rng();
    const side = Math.floor(rng() * 4);
    const x = side === 0 ? 0 : side === 1 ? W : along * W;
    const y = side === 2 ? 0 : side === 3 ? H : along * H;
    const r = 3 + rng() * rng() * 15;
    for (const [scale, tone] of [[1.25, '#1c0e08'], [0.92, rng() > 0.5 ? '#5c2f18' : '#6d655a']] as const) {
      ctx.fillStyle = tone;
      ctx.beginPath();
      for (let k = 0; k <= 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const rr = r * scale * (0.68 + 0.32 * Math.sin(a * 3 + i) * Math.cos(a * 2 + along * 9));
        ctx.lineTo(x + Math.cos(a) * rr * 1.3, y + Math.sin(a) * rr);
      }
      ctx.fill();
    }
  }
}

/**
 * One digit of the pressure gauge: a split flap of stamped tin, enamelled in the colour of its zone and handled for years.
 * Drawn once at 356 x 512 (the shape of FLAP_W by twice FLAP_HALF_H) and cut into its two halves.
 */
function createSplitFlapHalfTextures(
  digit: ScoreDigit,
  severity: PressureSeverity,
): {
  top: THREE.CanvasTexture;
  bottom: THREE.CanvasTexture;
} {
  const W = 356;
  const H = 512;
  const HALF_H = H / 2;
  const full = document.createElement('canvas');
  full.width = W;
  full.height = H;
  const ctx = full.getContext('2d');
  const pal = FLAP_PALETTE[severity];
  const rng = mulberry32(pal.seedBase + Number(digit) * 131);

  if (ctx) {
    const r = 16;
    const notchW = 13;
    const notchH = 24;
    // Rounded corners, and cut-outs where the hinge clips grip the middle
    ctx.beginPath();
    ctx.moveTo(2 + r, 2);
    ctx.lineTo(W - 2 - r, 2);
    ctx.quadraticCurveTo(W - 2, 2, W - 2, 2 + r);
    ctx.lineTo(W - 2, HALF_H - notchH);
    ctx.lineTo(W - 2 - notchW, HALF_H - notchH);
    ctx.lineTo(W - 2 - notchW, HALF_H + notchH);
    ctx.lineTo(W - 2, HALF_H + notchH);
    ctx.lineTo(W - 2, H - 2 - r);
    ctx.quadraticCurveTo(W - 2, H - 2, W - 2 - r, H - 2);
    ctx.lineTo(2 + r, H - 2);
    ctx.quadraticCurveTo(2, H - 2, 2, H - 2 - r);
    ctx.lineTo(2, HALF_H + notchH);
    ctx.lineTo(2 + notchW, HALF_H + notchH);
    ctx.lineTo(2 + notchW, HALF_H - notchH);
    ctx.lineTo(2, HALF_H - notchH);
    ctx.lineTo(2, 2 + r);
    ctx.quadraticCurveTo(2, 2, 2 + r, 2);
    ctx.closePath();
    ctx.save();
    ctx.clip();

    const ground = ctx.createLinearGradient(0, 0, 0, H);
    ground.addColorStop(0, pal.lit);
    ground.addColorStop(0.46, pal.body);
    ground.addColorStop(0.5, pal.seam);
    ground.addColorStop(0.54, pal.body);
    ground.addColorStop(1, pal.low);
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, W, H);

    // Stencilled numeral, squeezed to fill the flap
    ctx.save();
    ctx.translate(W / 2, HALF_H + 10);
    ctx.scale(0.94, 1.14);
    ctx.font = `900 388px ${FLAP_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillText(digit, 3, 4);
    ctx.fillStyle = '#e6dcc2';
    ctx.fillText(digit, 0, 0);
    ctx.restore();

    wearEnamel(ctx, rng, W, H, 23);

    // Darkened by the hands that wind it
    const rim = ctx.createRadialGradient(W / 2, HALF_H, W * 0.34, W / 2, HALF_H, H * 0.62);
    rim.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rim.addColorStop(1, 'rgba(4, 2, 1, 0.43)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, W, H);

    const hinge = ctx.createLinearGradient(0, HALF_H - 20, 0, HALF_H + 20);
    hinge.addColorStop(0, 'rgba(0, 0, 0, 0)');
    hinge.addColorStop(0.5, 'rgba(0, 0, 0, 0.86)');
    hinge.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = hinge;
    ctx.fillRect(0, HALF_H - 20, W, 40);
    ctx.fillStyle = '#060505';
    ctx.fillRect(0, HALF_H - 5, W, 10);
    ctx.fillStyle = 'rgba(232, 222, 198, 0.14)';
    ctx.fillRect(14, HALF_H + 5, W - 28, 1.6);
    for (const x of [notchW, W - notchW - 15]) {
      ctx.fillStyle = '#6b655b';
      ctx.fillRect(x, HALF_H - 14, 15, 28);
      ctx.fillStyle = '#a39b8c';
      ctx.fillRect(x + 3, HALF_H - 11, 9, 5);
    }
    ctx.restore();
  }

  const slice = (sy: number): THREE.CanvasTexture => {
    const part = document.createElement('canvas');
    part.width = W;
    part.height = HALF_H;
    part.getContext('2d')?.drawImage(full, 0, sy, W, HALF_H, 0, 0, W, HALF_H);
    const tex = new THREE.CanvasTexture(part);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  return { top: slice(0), bottom: slice(HALF_H) };
}

function createFlapShadowGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(4, 3, 2, 0.92)');
    grad.addColorStop(0.58, 'rgba(4, 3, 2, 0.56)');
    grad.addColorStop(1, 'rgba(4, 3, 2, 0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrackedGlassTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const originX = 128;
    const originY = 122;
    const grad = ctx.createRadialGradient(originX, originY, 2, originX, originY, 26);
    grad.addColorStop(0, 'rgba(235, 224, 206, 0.85)');
    grad.addColorStop(0.45, 'rgba(205, 190, 170, 0.35)');
    grad.addColorStop(1, 'rgba(205, 190, 170, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(originX, originY, 26, 0, Math.PI * 2);
    ctx.fill();

    const rays = [
      [-0.35, -0.92, 96],
      [0.42, -0.88, 108],
      [0.95, -0.22, 102],
      [0.78, 0.62, 114],
      [0.08, 0.96, 98],
      [-0.72, 0.68, 104],
      [-0.94, -0.14, 92],
    ];
    for (const [dx, dy, len] of rays) {
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      const midX = originX + dx * len * 0.48 + dy * 10;
      const midY = originY + dy * len * 0.48 - dx * 10;
      const endX = originX + dx * len;
      const endY = originY + dy * len;
      ctx.lineTo(midX, midY);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = 'rgba(245, 238, 224, 0.78)';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(25, 18, 14, 0.55)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLedHaloTexture(tightHotCore = false): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 1, c, c, c - 2);
    if (tightHotCore) {
      g.addColorStop(0, 'rgba(255,255,255,1.0)');
      g.addColorStop(0.24, 'rgba(255,255,255,0.88)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    } else {
      g.addColorStop(0, 'rgba(255,255,255,0.92)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.58)');
      g.addColorStop(0.62, 'rgba(255,255,255,0.20)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// =========================================================================
// CUSTOM SHADERS: 3-LAYER NIXIE IONIZATION GLOW & BOROSILICATE FRESNEL GLASS
// =========================================================================

/** Soft view-angle-feathered cold-cathode neon plasma sheath / corona around thin cathode wire */
function createPlasmaSheathMaterial(
  initialColor: THREE.Color,
  offset: number,
  falloffPower: number,
  initialOpacity = 0.62,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: initialColor.clone() },
      uOpacity: { value: initialOpacity },
      uOffset: { value: offset },
      uFalloff: { value: falloffPower },
    },
    vertexShader: /* glsl */ `
      uniform float uOffset;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 displaced = position + normal * uOffset;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFalloff;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
        float soft = pow(facing, uFalloff);
        gl_FragColor = vec4(uColor, uOpacity * soft);
      }
    `,
  });
}

function createPlasmaHazeMaterial(initialColor: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uHeat: { value: initialColor.clone() },
      uPower: { value: 1.0 },
      uFlare: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHeat;
      uniform float uPower;
      uniform float uFlare;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * vec2(1.24, 0.96);
        float d = length(p);
        float a = (1.0 - smoothstep(0.0, 0.5, d)) * (0.26 + 0.52 * uFlare) * uPower;
        gl_FragColor = vec4(uHeat, a);
      }
    `,
  });
}

/**
 * Blown borosilicate glass bulb shader:
 * Crystal-clear center so Nixie digits stay razor-sharp, with crisp Fresnel rim reflections,
 * dual studio cylindrical specular streaks, crown pip highlight, and warm internal neon refraction!
 */
function createBorosilicateGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uNeonPower: { value: 1.0 },
      uNeonColor: { value: new THREE.Color('#ff8428') },
      uGlassRim: { value: new THREE.Color('#f7eee0') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying float vLocalY;
      void main() {
        vLocalY = position.y;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNeonPower;
      uniform vec3 uNeonColor;
      uniform vec3 uGlassRim;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying float vLocalY;
      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.55);

        // Dual studio vertical cylindrical reflection streaks (key left-top + warm fill right)
        vec3 L1 = normalize(vec3(-0.62, 0.44, 0.65));
        vec3 L2 = normalize(vec3(0.68, 0.22, 0.68));
        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);
        float spec1 = pow(max(dot(N, H1), 0.0), 42.0) * 0.72;
        float spec2 = pow(max(dot(N, H2), 0.0), 28.0) * 0.32;

        // Subtle crown specular sheen near pinched exhaust tip
        float crown = smoothstep(0.84, 0.925, vLocalY) * (0.28 + 0.42 * fresnel);

        vec3 warmBounce = uNeonColor * (0.14 + 0.48 * fresnel) * uNeonPower;
        vec3 col = mix(warmBounce, uGlassRim, clamp(fresnel * 0.62 + spec1 + spec2 + crown, 0.0, 1.0));
        col += vec3(1.0, 0.97, 0.92) * (spec1 * 0.85 + spec2 * 0.45);

        float alpha = clamp(0.042 + fresnel * 0.48 + spec1 * 0.62 + spec2 * 0.30 + crown * 0.34, 0.0, 0.78);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// =========================================================================
// AUTHENTIC SOLARI SPLIT-FLAP DUAL-LEAF KINEMATICS ENGINE
// =========================================================================

type FlapPhase = 'ramp' | 'steady' | 'decel';

interface ScheduledFlapCard {
  fromDigit: number;
  toDigit: number;
  fromSeverity: PressureSeverity;
  toSeverity: PressureSeverity;
  releaseAtSec: number;
  flightSec: number;
  isFinal: boolean;
  phase: FlapPhase;
  stepIndex: number;
  totalSteps: number;
}

interface ActiveFallingLeaf {
  active: boolean;
  fromDigit: number;
  toDigit: number;
  fromSeverity: PressureSeverity;
  toSeverity: PressureSeverity;
  elapsed: number;
  flightSec: number;
  impactFired: boolean;
  isFinal: boolean;
  stepIndex: number;
  totalSteps: number;
}

interface DrumScheduleState {
  drum: 'tens' | 'ones';
  active: boolean;
  elapsed: number;
  direction: 1 | -1 | 0;
  finalDelta: number;
  playSound: boolean;
  latchOnComplete: boolean;
  severity: PressureSeverity;
  staticTopDigit: number;
  staticBottomDigit: number;
  windupEndSec: number;
  rampEndSec: number;
  decelStartSec: number;
  cascadeEndSec: number;
  queue: ScheduledFlapCard[];
  nextQueueIdx: number;
  nextSlotToggle: 0 | 1;
  leaves: [ActiveFallingLeaf, ActiveFallingLeaf];
}

function createEmptyLeaf(): ActiveFallingLeaf {
  return {
    active: false,
    fromDigit: 0,
    toDigit: 0,
    fromSeverity: 'safe',
    toSeverity: 'safe',
    elapsed: 0,
    flightSec: 0.16,
    impactFired: false,
    isFinal: false,
    stepIndex: 0,
    totalSteps: 1,
  };
}

function createDrumState(
  drum: 'tens' | 'ones',
  initDigit: number,
  initSeverity: PressureSeverity,
): DrumScheduleState {
  return {
    drum,
    active: false,
    elapsed: 0,
    direction: 0,
    finalDelta: 0,
    playSound: false,
    latchOnComplete: false,
    severity: initSeverity,
    staticTopDigit: initDigit,
    staticBottomDigit: initDigit,
    windupEndSec: 0,
    rampEndSec: 0,
    decelStartSec: 0,
    cascadeEndSec: 0,
    queue: [],
    nextQueueIdx: 0,
    nextSlotToggle: 0,
    leaves: [createEmptyLeaf(), createEmptyLeaf()],
  };
}

function buildDrumPhaseWeights(
  cardCount: number,
  rampUpWeights: readonly number[],
  decelWeights: readonly number[],
): { weights: number[]; phases: FlapPhase[] } {
  const weights: number[] = [];
  const phases: FlapPhase[] = [];

  if (cardCount <= 0) return { weights, phases };
  if (cardCount === 1) {
    weights.push(decelWeights[decelWeights.length - 1] ?? 1.0);
    phases.push('decel');
    return { weights, phases };
  }
  if (cardCount === 2) {
    weights.push(rampUpWeights[0] ?? 1.22, decelWeights[decelWeights.length - 1] ?? 1.85);
    phases.push('ramp', 'decel');
    return { weights, phases };
  }

  const totalEnvelope = rampUpWeights.length + decelWeights.length;
  if (cardCount < totalEnvelope) {
    const decelCount = Math.min(decelWeights.length, Math.ceil(cardCount / 2));
    const rampCount = cardCount - decelCount;
    const decelOffset = decelWeights.length - decelCount;
    for (let i = 0; i < rampCount; i++) {
      weights.push(rampUpWeights[i]);
      phases.push('ramp');
    }
    for (let i = 0; i < decelCount; i++) {
      weights.push(decelWeights[decelOffset + i]);
      phases.push('decel');
    }
    return { weights, phases };
  }

  const steadyCount = cardCount - totalEnvelope;
  for (let i = 0; i < rampUpWeights.length; i++) {
    weights.push(rampUpWeights[i]);
    phases.push('ramp');
  }
  for (let i = 0; i < steadyCount; i++) {
    weights.push(1.0);
    phases.push('steady');
  }
  for (let i = 0; i < decelWeights.length; i++) {
    weights.push(decelWeights[i]);
    phases.push('decel');
  }
  return { weights, phases };
}

interface BuiltDrumSchedule {
  cards: ScheduledFlapCard[];
  windupEndSec: number;
  rampEndSec: number;
  decelStartSec: number;
  cascadeEndSec: number;
}

function buildSolariDrumCards(
  startDigit: number,
  cardCount: number,
  startDelaySec: number,
  flapsDurationSec: number,
  rampUpWeights: readonly number[],
  decelWeights: readonly number[],
  fromP: number,
  toP: number,
  targetP: number,
  maxControlP: number,
  step: 1 | -1,
): BuiltDrumSchedule {
  if (cardCount <= 0) {
    return {
      cards: [],
      windupEndSec: startDelaySec,
      rampEndSec: startDelaySec,
      decelStartSec: startDelaySec,
      cascadeEndSec: startDelaySec,
    };
  }

  const { weights, phases } = buildDrumPhaseWeights(cardCount, rampUpWeights, decelWeights);
  const sumW = Math.max(1e-6, weights.reduce((a, b) => a + b, 0));
  const usableBudget = Math.max(0.08, flapsDurationSec);
  const cards: ScheduledFlapCard[] = [];
  let cursor = startDelaySec;
  let cur = startDigit % 10;
  let curSeverity = getSeverityForPower(fromP, targetP, maxControlP);
  const endSeverity = getSeverityForPower(toP, targetP, maxControlP);

  let rampEndSec = startDelaySec;
  let decelStartSec = startDelaySec + usableBudget;
  let sawDecel = false;

  for (let i = 0; i < cardCount; i++) {
    const next = (cur + step + 10) % 10;
    const isFinal = i === cardCount - 1;
    const phase = phases[i];
    const nextSeverity = isFinal
      ? endSeverity
      : getSeverityForPower(
          Math.round(THREE.MathUtils.lerp(fromP, toP, (i + 1) / cardCount)),
          targetP,
          maxControlP,
        );
    const slotSec = usableBudget * (weights[i] / sumW);
    const nextSlotSec = !isFinal ? usableBudget * (weights[i + 1] / sumW) : slotSec;
    const flightSec = isFinal
      ? Math.max(0.05, slotSec)
      : Math.min((slotSec + nextSlotSec) * 0.88, Math.max(0.036, slotSec * 1.55));

    if (phase === 'ramp') {
      rampEndSec = cursor + slotSec;
    } else if (phase === 'decel' && !sawDecel) {
      sawDecel = true;
      decelStartSec = cursor;
    }

    cards.push({
      fromDigit: cur,
      toDigit: next,
      fromSeverity: curSeverity,
      toSeverity: nextSeverity,
      releaseAtSec: cursor,
      flightSec,
      isFinal,
      phase,
      stepIndex: i,
      totalSteps: cardCount,
    });
    cursor += slotSec;
    cur = next;
    curSeverity = nextSeverity;
  }

  return {
    cards,
    windupEndSec: startDelaySec,
    rampEndSec,
    decelStartSec,
    cascadeEndSec: startDelaySec + usableBudget,
  };
}

function evaluateSolariLeafAngle(u: number, isFinal: boolean): number {
  if (u <= 0) return 0;
  if (u < 0.12) {
    const p = u / 0.12;
    return p * p * 0.19;
  }
  if (u < 0.76) {
    const p = (u - 0.12) / 0.64;
    const accel = Math.pow(p, 1.88);
    return 0.19 + (Math.PI - 0.19) * accel;
  }
  const b1Amp = isFinal ? 0.23 : 0.17;
  const b2Amp = isFinal ? 0.075 : 0.048;
  if (u < 0.90) {
    const p = (u - 0.76) / 0.14;
    return Math.PI - Math.sin(p * Math.PI) * b1Amp;
  }
  const p = Math.min(1, (u - 0.90) / 0.10);
  return Math.PI - Math.sin(p * Math.PI) * b2Amp;
}

// =========================================================================
// Gold hologram: the player's unsettled Crisis Pressure total, floating above the clock
// =========================================================================

const HOLOGRAM_REST_Y = ROOF_Y + 0.27;
/** Where the falling total meets the top of the clock */
const HOLOGRAM_MOUTH_Y = ROOF_Y + 0.02;
const HOLOGRAM_W = 1.24;
const HOLOGRAM_H = 0.62;

/** Red = crisp glyphs, green = their soft halo; the shader colors both. */
function drawHologramText(canvas: HTMLCanvasElement, text: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${text.length > 2 ? 176 : 196}px 'Times New Roman', Georgia, serif`;
  const y = h * 0.53;
  // The blurred copy comes from the shadow alone: the glyphs themselves are drawn off-canvas
  ctx.fillStyle = '#0f0';
  ctx.shadowColor = '#0f0';
  ctx.shadowOffsetX = w * 2;
  for (const blur of [14, 34]) {
    ctx.shadowBlur = blur;
    ctx.fillText(text, w / 2 - w * 2, y);
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.fillStyle = '#f00';
  ctx.fillText(text, w / 2, y);
}

const PendingPressureHologram: React.FC<{
  delta: number;
  drop: HologramDropTrigger | null;
  reducedMotion: boolean;
  resetKey: string;
}> = ({ delta, drop, reducedMotion, resetKey }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const anim = useRef({ shown: 0, opacity: 0, pop: 0, dropSec: 0, dropElapsed: -1 });
  const lastDropNonce = useRef(drop?.nonce ?? 0);
  const value = Math.round(delta) || 0;

  const { canvas, texture, material } = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        uMap: { value: tex },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uFlash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uTime;
        uniform float uOpacity;
        uniform float uFlash;
        varying vec2 vUv;
        void main() {
          vec4 texel = texture2D(uMap, vUv);
          float fill = texel.r;
          float halo = texel.g * (1.0 - fill);

          // Polished-metal ramp: dark bronze base, bright band above the middle, pale gold crown
          vec3 gold = mix(vec3(0.34, 0.12, 0.012), vec3(0.88, 0.42, 0.055), smoothstep(0.22, 0.47, vUv.y));
          gold = mix(gold, vec3(1.0, 0.74, 0.27), smoothstep(0.47, 0.55, vUv.y));
          gold = mix(gold, vec3(0.80, 0.36, 0.045), smoothstep(0.55, 0.64, vUv.y) * 0.75);
          gold = mix(gold, vec3(1.0, 0.66, 0.20), smoothstep(0.66, 0.78, vUv.y));

          // Slow glint sweeping across the metal
          float glint = fract(uTime * 0.16) * 3.0 - 1.0;
          gold += vec3(1.0, 0.72, 0.30) * 0.45 * exp(-pow((vUv.x + vUv.y * 0.35 - glint) * 9.0, 2.0));

          float lines = 0.80 + 0.20 * sin((vUv.y * 46.0 + uTime * 1.1) * 6.2832);
          float band = exp(-pow((fract(vUv.y - uTime * 0.22) - 0.5) * 11.0, 2.0));
          float body = fill * (0.84 * lines + 0.16 * band);

          vec3 col = gold * (1.0 + uFlash * 0.8);
          float a = body * 0.92 * uOpacity;
          float glow = halo * (0.34 + 0.10 * band + uFlash * 0.35) * uOpacity;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a + vec3(0.92, 0.50, 0.12) * glow, a);
        }
      `,
    });
    return { canvas: cv, texture: tex, material: mat };
  }, []);

  useEffect(
    () => () => {
      texture.dispose();
      material.dispose();
    },
    [texture, material],
  );

  useEffect(() => {
    const a = anim.current;
    if (value === 0 || value === a.shown) return;
    a.shown = value;
    a.pop = 1;
    drawHologramText(canvas, value < 0 ? `\u2212${-value}` : `+${value}`);
    texture.needsUpdate = true;
  }, [value, canvas, texture]);

  useEffect(() => {
    anim.current.opacity = 0;
    anim.current.dropElapsed = -1;
  }, [resetKey]);

  useEffect(() => {
    if (!drop || drop.nonce === lastDropNonce.current) return;
    lastDropNonce.current = drop.nonce;
    anim.current.dropSec = Math.max(0.06, drop.durationMs / 1000);
    anim.current.dropElapsed = 0;
  }, [drop]);

  useFrame(({ camera, clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const a = anim.current;
    const dt = Math.min(rawDelta, 0.05);
    const still = reducedMotion || isGlobalReducedMotion();

    let fall = 0;
    if (a.dropElapsed >= 0) {
      a.dropElapsed += dt;
      fall = Math.min(1, a.dropElapsed / a.dropSec);
      // Swallowed by the clock: stay gone until the next turn's first change
      if (value === 0) {
        a.dropElapsed = -1;
        a.opacity = 0;
        fall = 1;
      }
    }
    const target = value === 0 || fall >= 1 ? 0 : 1;
    a.opacity = THREE.MathUtils.damp(a.opacity, target, fall >= 1 ? 40 : target ? 11 : 7, dt);
    a.pop = Math.max(0, a.pop - dt * 4.2);
    // After a total cancels out, the next change starts from a fresh draw even if it is the same number
    if (value === 0 && a.opacity < 0.01) a.shown = 0;

    mesh.visible = a.opacity >= 0.01;
    if (!mesh.visible) return;

    const t = still ? 0 : clock.elapsedTime;
    // A short lift before it accelerates down into the mechanism
    const dive = still ? 0 : fall * fall * fall;
    const lift = still ? 0 : Math.sin(Math.min(1, fall * 2.4) * Math.PI) * 0.035;
    const hover = still || fall > 0 ? 0 : Math.sin(t * 1.5) * 0.012;
    mesh.position.y = THREE.MathUtils.lerp(HOLOGRAM_REST_Y, HOLOGRAM_MOUTH_Y, dive) + lift + hover;
    const pop = still ? 0 : Math.sin(a.pop * Math.PI) * 0.14;
    mesh.scale.set((1 + pop) * (1 - dive * 0.38), (1 + pop) * (1 + dive * 0.1), 1);
    mesh.quaternion.copy(camera.quaternion);

    material.uniforms.uTime.value = t;
    material.uniforms.uOpacity.value = a.opacity;
    material.uniforms.uFlash.value = Math.max(still ? 0 : a.pop * 0.7, dive);
  });

  return (
    <mesh
      ref={meshRef}
      name="hq_pending_hologram"
      position={[-0.44, HOLOGRAM_REST_Y, 0.06]}
      material={material}
      visible={false}
      renderOrder={12}
      raycast={NOOP_RAYCAST}
    >
      <planeGeometry args={[HOLOGRAM_W, HOLOGRAM_H]} />
    </mesh>
  );
};

/**
 * The enemy's headquarters: a timer off some press or furnace, in chipped sheet steel (`clock_case`).
 * - Left, an open bay with the split-flap drums that show the crisis pressure (00..99), their gears and pawls, and three
 *   zone lamps below. The lamps only glow and spill additive pools; there are no real-time lights in here.
 * - Right, three nixie tubes behind a guard rail: stage now / stages in all.
 */
export const CrisisFlipBar3D: React.FC<CrisisFlipBar3DProps> = ({
  bossPower,
  targetP,
  maxControlP = targetP + 12,
  stage: _stage,
  subturn,
  turns,
  canTargetBoss,
  damageNonce = 0,
  onTargetBoss,
  onHoverTarget,
  shattered,
  reducedMotion = false,
  sequencerSpeed: _sequencerSpeed = 1,
  flapTrigger = null,
  nixieTrigger = null,
  silentInit = false,
  silentResetKey = '',
  isEnemyHqView = false,
  onInspectEnemyHq,
  deferMidTurnFlap = false,
  turnStartBossPower,
  pendingDelta = 0,
  hologramDrop = null,
  lang = 'bilingual',
}) => {
  const clampedP = clampPower(bossPower);
  const isShattered = shattered ?? bossPower <= 0;
  const initialDisplayedP =
    deferMidTurnFlap && !isShattered && turnStartBossPower !== undefined
      ? clampPower(turnStartBossPower)
      : clampedP;

  const canClickToInspect = !canTargetBoss && !isEnemyHqView && Boolean(onInspectEnemyHq);
  const absorbCloseupClick = !canTargetBoss && Boolean(isEnemyHqView);
  const hitboxActive = canTargetBoss || canClickToInspect || absorbCloseupClick;

  const geos = useMemo(buildStatueGeometries, []);
  const { material: propMaterial, part } = useDeskProps('desk');
  // Its own copy, so that the whole case can light up under the pointer
  const caseMaterial = useMemo(() => {
    const material = propMaterial.clone();
    material.emissive.set('#ffb45e');
    material.emissiveMap = material.map;
    material.emissiveIntensity = 0;
    return material;
  }, [propMaterial]);
  useEffect(() => () => caseMaterial.dispose(), [caseMaterial]);

  const textures = useMemo(() => {
    const brass = createBrushedBrassTextures();
    const iron = createHammeredCastIronTextures();
    const anodeHex = createAnodeHexMeshTexture();
    const contactShadow = createContactShadowTexture();
    const crisisPlaque = createSignTexture('危机压力', 'CRISIS PRESSURE', 1024);
    const stagePlaque = createSignTexture('阶段', 'STAGE', 704);
    const flapShadow = createFlapShadowGradientTexture();
    const crackedGlass = createCrackedGlassTexture();
    const ledHaloCore = createLedHaloTexture(true);
    const ledHaloWide = createLedHaloTexture(false);
    const flaps = {} as Record<
      PressureSeverity,
      Record<ScoreDigit, { top: THREE.CanvasTexture; bottom: THREE.CanvasTexture }>
    >;
    for (const sev of PRESSURE_SEVERITIES) {
      flaps[sev] = {} as Record<ScoreDigit, { top: THREE.CanvasTexture; bottom: THREE.CanvasTexture }>;
      for (const d of SCORE_DIGITS) {
        flaps[sev][d] = createSplitFlapHalfTextures(d, sev);
      }
    }
    return {
      brassMap: brass.map,
      brassRough: brass.roughnessMap,
      brassBump: brass.bumpMap,
      ironMap: iron.map,
      ironRough: iron.roughnessMap,
      ironBump: iron.bumpMap,
      anodeHex,
      contactShadow,
      crisisPlaque,
      stagePlaque,
      flapShadow,
      crackedGlass,
      ledHaloCore,
      ledHaloWide,
      flaps,
    };
  }, []);

  const mats = useMemo(() => {
    const brassAged = new THREE.MeshStandardMaterial({
      color: '#7d7466',
      map: textures.brassMap,
      roughnessMap: textures.brassRough,
      bumpMap: textures.brassBump,
      bumpScale: 0.0042,
      metalness: 0.72,
      roughness: 0.50,
      envMapIntensity: 1.0,
    });
    const brassBright = new THREE.MeshStandardMaterial({
      color: '#a89c86',
      map: textures.brassMap,
      roughnessMap: textures.brassRough,
      bumpMap: textures.brassBump,
      bumpScale: 0.0024,
      metalness: 0.80,
      roughness: 0.38,
      envMapIntensity: 1.1,
    });
    const brassDark = new THREE.MeshStandardMaterial({
      color: '#3d3831',
      map: textures.brassMap,
      roughnessMap: textures.brassRough,
      bumpMap: textures.brassBump,
      bumpScale: 0.0052,
      metalness: 0.72,
      roughness: 0.46,
      envMapIntensity: 0.92,
    });
    const castIronDark = new THREE.MeshStandardMaterial({
      color: '#1b1f1e',
      map: textures.ironMap,
      roughnessMap: textures.ironRough,
      bumpMap: textures.ironBump,
      bumpScale: 0.006,
      metalness: 0.44,
      roughness: 0.62,
      envMapIntensity: 0.72,
    });
    const steelAxle = new THREE.MeshStandardMaterial({
      color: '#adb5bc',
      map: textures.brassMap,
      roughnessMap: textures.brassRough,
      metalness: 0.90,
      roughness: 0.24,
      envMapIntensity: 1.25,
    });
    // Warm smoked dark bakelite tube base wafer matching V4.2 moody bronze/bakelite socket interior
    const ceramic = new THREE.MeshStandardMaterial({
      color: '#30241b',
      roughness: 0.44,
      metalness: 0.08,
      envMapIntensity: 0.62,
    });
    const mica = new THREE.MeshStandardMaterial({
      color: '#8a765c',
      roughness: 0.36,
      metalness: 0.24,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
    });
    const drumBlades = new THREE.MeshStandardMaterial({
      color: '#252930',
      map: textures.ironMap,
      metalness: 0.24,
      roughness: 0.56,
      envMapIntensity: 0.74,
    });
    const drumBladeEdges = new THREE.MeshStandardMaterial({
      color: '#dfd5bf',
      roughness: 0.64,
      metalness: 0.08,
      emissive: new THREE.Color('#2a241b'),
      emissiveIntensity: 0.16,
    });
    const anodeMesh = new THREE.MeshStandardMaterial({
      color: '#a88764',
      map: textures.anodeHex,
      emissive: new THREE.Color('#3a1f0a'),
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.36,
      metalness: 0.72,
      roughness: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glassBulb = createBorosilicateGlassMaterial();
    const crackOverlay = new THREE.MeshBasicMaterial({
      map: textures.crackedGlass,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ghostWire = new THREE.MeshStandardMaterial({
      color: '#463226',
      metalness: 0.76,
      roughness: 0.42,
      transparent: true,
      opacity: 0.34,
    });
    const contactShadow = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    const sign = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, metalness: 0.05, roughness: 0.55 });
    const crisisPlaque = sign(textures.crisisPlaque);
    const stagePlaque = sign(textures.stagePlaque);

    // Right Wave Nixie 3-Layer Cold-Cathode Materials (Hot Core + Tight Ionization Sheath + Soft Warm Corona)
    const waveCore = new THREE.MeshBasicMaterial({ color: NIXIE_WARM_CORE.clone(), toneMapped: false });
    const waveSheath = createPlasmaSheathMaterial(NIXIE_SHEATH_COLOR, 0.0064, 0.78, 0.72);
    const waveCorona = createPlasmaSheathMaterial(NIXIE_CORONA_COLOR, 0.0160, 1.72, 0.32);
    const waveHaze = createPlasmaHazeMaterial(NIXIE_HAZE_COLOR);
    const waveTrailCore = new THREE.MeshBasicMaterial({
      color: NIXIE_TRAIL_CORE.clone(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const staticNixieCore = new THREE.MeshBasicMaterial({ color: NIXIE_WARM_CORE.clone(), toneMapped: false });
    const staticNixieSheath = createPlasmaSheathMaterial(NIXIE_SHEATH_COLOR, 0.0064, 0.78, 0.66);
    const staticNixieCorona = createPlasmaSheathMaterial(NIXIE_CORONA_COLOR, 0.0160, 1.72, 0.28);
    const slashHaze = createPlasmaHazeMaterial(NIXIE_HAZE_COLOR);
    const totalHaze = createPlasmaHazeMaterial(NIXIE_HAZE_COLOR);

    const shroudBounce = new THREE.MeshBasicMaterial({
      map: textures.ledHaloWide,
      color: new THREE.Color('#ff7b1e'),
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const spill = () =>
      new THREE.MeshBasicMaterial({
        map: textures.ledHaloWide,
        color: new THREE.Color('#ff7a24'),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
    const ledSpill = spill();
    const nixieSpill = spill();

    // Radiant 3-Stage Status LED Materials: glossy glass jewel dome + incandescent inner core + dual optical bloom
    const ledJewels = LED_PALETTE.map(
      (entry) =>
        new THREE.MeshPhysicalMaterial({
          color: entry.dim,
          emissive: new THREE.Color(entry.dimEmissive),
          emissiveIntensity: 0.14,
          roughness: 0.08,
          metalness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.45,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
        }),
    );
    const ledInnerCores = LED_PALETTE.map(
      (entry) =>
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(entry.dim),
          toneMapped: false,
        }),
    );
    const ledHaloCore = new THREE.MeshBasicMaterial({
      map: textures.ledHaloCore,
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ledHaloWide = new THREE.MeshBasicMaterial({
      map: textures.ledHaloWide,
      color: new THREE.Color(LED_PALETTE[0].halo),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const warnGlow = new THREE.MeshBasicMaterial({
      map: textures.ledHaloWide,
      color: '#C4211A',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // Split flaps: alphaTest cuts their corners and hinge notches
    const initSev: PressureSeverity = 'safe';
    const makeFlapMat = (map: THREE.CanvasTexture) =>
      new THREE.MeshStandardMaterial({
        map,
        alphaTest: 0.45,
        color: '#ffffff',
        roughness: 0.50,
        metalness: 0.06,
        envMapIntensity: 0.85,
        emissive: new THREE.Color(FLAP_PALETTE[initSev].emissiveHex),
        emissiveIntensity: 0.18,
      });
    const makeShadowMat = () =>
      new THREE.MeshBasicMaterial({
        map: textures.flapShadow,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });

    const tensStaticTop = makeFlapMat(textures.flaps[initSev]['0'].top);
    const tensStaticBottom = makeFlapMat(textures.flaps[initSev]['0'].bottom);
    const tensLeafFronts: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
      makeFlapMat(textures.flaps[initSev]['0'].top),
      makeFlapMat(textures.flaps[initSev]['0'].top),
    ];
    const tensLeafBacks: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
      makeFlapMat(textures.flaps[initSev]['0'].bottom),
      makeFlapMat(textures.flaps[initSev]['0'].bottom),
    ];
    const tensShadowBottom = makeShadowMat();

    const onesStaticTop = makeFlapMat(textures.flaps[initSev]['0'].top);
    const onesStaticBottom = makeFlapMat(textures.flaps[initSev]['0'].bottom);
    const onesLeafFronts: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
      makeFlapMat(textures.flaps[initSev]['0'].top),
      makeFlapMat(textures.flaps[initSev]['0'].top),
    ];
    const onesLeafBacks: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
      makeFlapMat(textures.flaps[initSev]['0'].bottom),
      makeFlapMat(textures.flaps[initSev]['0'].bottom),
    ];
    const onesShadowBottom = makeShadowMat();

    return {
      brassAged,
      brassBright,
      brassDark,
      castIronDark,
      steelAxle,
      ceramic,
      mica,
      drumBlades,
      drumBladeEdges,
      anodeMesh,
      glassBulb,
      crackOverlay,
      ghostWire,
      contactShadow,
      crisisPlaque,
      stagePlaque,
      waveCore,
      waveSheath,
      waveCorona,
      waveHaze,
      waveTrailCore,
      staticNixieCore,
      staticNixieSheath,
      staticNixieCorona,
      slashHaze,
      totalHaze,
      shroudBounce,
      ledSpill,
      nixieSpill,
      ledJewels,
      ledInnerCores,
      ledHaloCore,
      warnGlow,
      ledHaloWide,
      tensStaticTop,
      tensStaticBottom,
      tensLeafFronts,
      tensLeafBacks,
      tensShadowBottom,
      onesStaticTop,
      onesStaticBottom,
      onesLeafFronts,
      onesLeafBacks,
      onesShadowBottom,
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      geos.brassAged.dispose();
      geos.brassBright.dispose();
      geos.brassDark.dispose();
      geos.castIronDark.dispose();
      geos.steelAxle.dispose();
      geos.ceramic.dispose();
      geos.mica.dispose();
      geos.mainGear.dispose();
      geos.upperPinion.dispose();
      geos.lowerRatchet.dispose();
      geos.centerGear.dispose();
      geos.drumBlades.dispose();
      geos.drumBladeEdges.dispose();
      geos.drumHubBrass.dispose();
      geos.catchPawl.dispose();
      geos.glassBulbMain.dispose();
      geos.glassBulbSlash.dispose();
      geos.anodeCageMain.dispose();
      geos.anodeCageSlash.dispose();
      geos.crackShellMain.dispose();
      geos.ghostStackWire.dispose();
      geos.slashWire.dispose();
      for (const d of geos.digits) d.dispose();

      Object.values(mats).forEach((m) => {
        if (Array.isArray(m)) {
          m.forEach((item) => item.dispose());
        } else {
          m.dispose();
        }
      });

      textures.brassMap.dispose();
      textures.brassRough.dispose();
      textures.brassBump.dispose();
      textures.ironMap.dispose();
      textures.ironRough.dispose();
      textures.ironBump.dispose();
      textures.anodeHex.dispose();
      textures.contactShadow.dispose();
      textures.crisisPlaque.dispose();
      textures.stagePlaque.dispose();
      textures.flapShadow.dispose();
      textures.crackedGlass.dispose();
      textures.ledHaloCore.dispose();
      textures.ledHaloWide.dispose();
      for (const sev of PRESSURE_SEVERITIES) {
        for (const d of SCORE_DIGITS) {
          textures.flaps[sev][d].top.dispose();
          textures.flaps[sev][d].bottom.dispose();
        }
      }
    };
  }, [geos, mats, textures]);

  // Refs for animated 3D assemblies
  const rootGroupRef = useRef<THREE.Group>(null);
  const bodyTiltGroupRef = useRef<THREE.Group>(null);
  const ledHaloCoreRef = useRef<THREE.Mesh>(null);
  const ledHaloWideRef = useRef<THREE.Mesh>(null);
  const warnGlowRef = useRef<THREE.Mesh>(null);
  /** Crimson warning pulse behind the digits while enemy cards push the pressure up */
  const warnPulseRef = useRef({ elapsed: 0, durationSec: 0 });
  const ledSpillRef = useRef<THREE.Mesh>(null);

  // Left Split-Flap mechanical refs
  const leftMainGearRef = useRef<THREE.Mesh>(null);
  const leftUpperPinionRef = useRef<THREE.Mesh>(null);
  const leftLowerRatchetRef = useRef<THREE.Mesh>(null);
  const rightMainGearRef = useRef<THREE.Mesh>(null);
  const rightUpperPinionRef = useRef<THREE.Mesh>(null);
  const rightLowerIdlerRef = useRef<THREE.Mesh>(null);
  const centerGearRef = useRef<THREE.Mesh>(null);
  const tensStackRef = useRef<THREE.Group>(null);
  const onesStackRef = useRef<THREE.Group>(null);
  const tensPawlRef = useRef<THREE.Mesh>(null);
  const onesPawlRef = useRef<THREE.Mesh>(null);
  const tensLeaf0Ref = useRef<THREE.Group>(null);
  const tensLeaf1Ref = useRef<THREE.Group>(null);
  const onesLeaf0Ref = useRef<THREE.Group>(null);
  const onesLeaf1Ref = useRef<THREE.Group>(null);
  const tensShadowRef = useRef<THREE.Mesh>(null);
  const onesShadowRef = useRef<THREE.Mesh>(null);

  // Right Wave Nixie active & afterglow-trail filament mesh refs (stable initial geometry ref so React re-renders never overwrite imperative slot-machine swaps!)
  const initialWaveDigitGeoRef = useRef<THREE.BufferGeometry>(geos.digits[subturn]);
  const waveCoreMeshRef = useRef<THREE.Mesh>(null);
  const waveSheathMeshRef = useRef<THREE.Mesh>(null);
  const waveCoronaMeshRef = useRef<THREE.Mesh>(null);
  const waveTrailMeshRef = useRef<THREE.Mesh>(null);

  const isHoveredRef = useRef(false);
  const [hoveredMode, setHoveredMode] = useState<'none' | 'target' | 'inspect'>('none');

  // Recoil, shatter, check-pulse, and reset tracking refs
  const mountedRef = useRef(false);
  const lastSilentKeyRef = useRef(silentResetKey);
  const lastFlapNonceRef = useRef(0);
  const lastNixieNonceRef = useRef(0);
  const lastTurnStartPropRef = useRef<number | undefined>(turnStartBossPower);
  const damageTimerRef = useRef(0);
  const prevShatteredRef = useRef(isShattered);
  const shatterSputterRef = useRef(0);
  const shatterRecoilRef = useRef(0);
  const cabinetFlapKickRef = useRef(0);
  const ledSurgeRef = useRef(0);

  // Dignified mechanical check-pulse state (zero-delta turn-end confirmation — NOT a fake 10-card loop!)
  const checkPulseRef = useRef<{
    active: boolean;
    elapsed: number;
    durationSec: number;
    tensClicked: boolean;
    onesClicked: boolean;
    latched: boolean;
    playSound: boolean;
  }>({
    active: false,
    elapsed: 0,
    durationSec: 0.42,
    tensClicked: false,
    onesClicked: false,
    latched: false,
    playSound: false,
  });

  // Left Solari Split-Flap dual-drum controller refs
  const initialSeverity = getSeverityForPower(initialDisplayedP, targetP, maxControlP);
  const targetPowerRef = useRef(initialDisplayedP);
  /** Currently displayed split-flap score — drives 3-stage LED color sync dynamically! */
  const displayedPowerRef = useRef(initialDisplayedP);
  const tensDrumRef = useRef<DrumScheduleState>(
    createDrumState('tens', Math.floor(initialDisplayedP / 10), initialSeverity),
  );
  const onesDrumRef = useRef<DrumScheduleState>(
    createDrumState('ones', initialDisplayedP % 10, initialSeverity),
  );
  const gearAngleRef = useRef(0);
  const gearVelRef = useRef(0);
  const tensStackAngleRef = useRef(0);
  const onesStackAngleRef = useRef(0);
  const tensPawlKickRef = useRef(0);
  const onesPawlKickRef = useRef(0);

  // Right Burroughs Nixie slot-machine & glow-discharge controller refs
  const prevSubturnPropRef = useRef<SubturnNumber>(subturn);
  const nixieAnimRef = useRef<{
    active: boolean;
    elapsed: number;
    durationSec: number;
    fromDigit: number;
    toDigit: number;
    surgeOnly: boolean;
    lastSlotIdx: number;
    ignited: boolean;
    currentWireDigit: number;
    trailDigit: number;
    trailAlpha: number;
  }>({
    active: false,
    elapsed: 0,
    durationSec: 1.5,
    fromDigit: subturn,
    toDigit: subturn,
    surgeOnly: false,
    lastSlotIdx: -1,
    ignited: true,
    currentWireDigit: subturn,
    trailDigit: subturn,
    trailAlpha: 0,
  });
  const nixieFlareRef = useRef(0);

  const getDrumBindings = (drum: 'tens' | 'ones') =>
    drum === 'tens'
      ? {
          staticTop: mats.tensStaticTop,
          staticBottom: mats.tensStaticBottom,
          leafFronts: mats.tensLeafFronts,
          leafBacks: mats.tensLeafBacks,
          leafRefs: [tensLeaf0Ref, tensLeaf1Ref] as const,
          shadowMat: mats.tensShadowBottom,
          shadowRef: tensShadowRef,
          pawlKickRef: tensPawlKickRef,
          stackAngleRef: tensStackAngleRef,
        }
      : {
          staticTop: mats.onesStaticTop,
          staticBottom: mats.onesStaticBottom,
          leafFronts: mats.onesLeafFronts,
          leafBacks: mats.onesLeafBacks,
          leafRefs: [onesLeaf0Ref, onesLeaf1Ref] as const,
          shadowMat: mats.onesShadowBottom,
          shadowRef: onesShadowRef,
          pawlKickRef: onesPawlKickRef,
          stackAngleRef: onesStackAngleRef,
        };

  const applyFlapAppearance = (
    mat: THREE.MeshStandardMaterial,
    map: THREE.CanvasTexture,
    severity: PressureSeverity,
  ) => {
    mat.map = map;
    mat.emissive.set(FLAP_PALETTE[severity].emissiveHex);
    mat.emissiveIntensity = 0.18;
    mat.needsUpdate = true;
  };

  const snapDrumToDigit = (
    drum: 'tens' | 'ones',
    digit: number,
    severity?: PressureSeverity,
  ) => {
    const safe = ((Math.round(digit) % 10) + 10) % 10;
    const glyph = String(safe) as ScoreDigit;
    const st = drum === 'tens' ? tensDrumRef.current : onesDrumRef.current;
    const sev = severity ?? st.severity;
    const bind = getDrumBindings(drum);

    st.active = false;
    st.queue = [];
    st.nextQueueIdx = 0;
    st.severity = sev;
    st.staticTopDigit = safe;
    st.staticBottomDigit = safe;
    st.leaves[0].active = false;
    st.leaves[1].active = false;

    applyFlapAppearance(bind.staticTop, textures.flaps[sev][glyph].top, sev);
    applyFlapAppearance(bind.staticBottom, textures.flaps[sev][glyph].bottom, sev);
    bind.shadowMat.opacity = 0;

    for (const ref of bind.leafRefs) {
      if (ref.current) {
        ref.current.visible = false;
        ref.current.rotation.x = 0;
      }
    }
  };

  const snapSplitFlapToValue = (val: number) => {
    const clamped = clampPower(val);
    const sev = getSeverityForPower(clamped, targetP, maxControlP);
    checkPulseRef.current.active = false;
    targetPowerRef.current = clamped;
    displayedPowerRef.current = clamped;
    snapDrumToDigit('tens', Math.floor(clamped / 10), sev);
    snapDrumToDigit('ones', clamped % 10, sev);
  };

  const setWaveFilamentDigit = (digit: number, captureTrail = false) => {
    const safe = Math.max(0, Math.min(9, Math.round(digit)));
    const nx = nixieAnimRef.current;
    if (captureTrail && nx.currentWireDigit !== safe) {
      nx.trailDigit = nx.currentWireDigit;
      nx.trailAlpha = 0.85;
      if (waveTrailMeshRef.current) {
        waveTrailMeshRef.current.geometry = geos.digits[nx.trailDigit];
        waveTrailMeshRef.current.visible = true;
      }
    }
    const targetGeo = geos.digits[safe];
    if (waveCoreMeshRef.current && waveCoreMeshRef.current.geometry !== targetGeo) {
      waveCoreMeshRef.current.geometry = targetGeo;
    }
    if (waveSheathMeshRef.current && waveSheathMeshRef.current.geometry !== targetGeo) {
      waveSheathMeshRef.current.geometry = targetGeo;
    }
    if (waveCoronaMeshRef.current && waveCoronaMeshRef.current.geometry !== targetGeo) {
      waveCoronaMeshRef.current.geometry = targetGeo;
    }
    nx.currentWireDigit = safe;
  };

  const launchSolariCascade = (
    fromP: number,
    toP: number,
    budgetSec: number,
    playSound: boolean,
    ceremonial: boolean,
    checkPulseOnly = false,
    direction?: 'up' | 'down',
  ) => {
    const start = clampPower(fromP);
    const end = clampPower(toP);
    const delta = end - start;
    const dir: 1 | -1 | 0 = delta > 0 ? 1 : delta < 0 ? -1 : 0;

    // Crisp dignified mechanical check-pulse for zero net change (NO fake 10-card loop!)
    if (checkPulseOnly || delta === 0) {
      snapSplitFlapToValue(end);
      if (ceremonial) {
        checkPulseRef.current = {
          active: true,
          elapsed: 0,
          durationSec: THREE.MathUtils.clamp(budgetSec * 0.92, 0.18, 0.40),
          tensClicked: false,
          onesClicked: false,
          latched: false,
          playSound,
        };
        gearVelRef.current = 3.4;
        if (playSound) audioDirector.playSplitFlapWindup();
      }
      return;
    }

    const fromT = Math.floor(start / 10);
    const toT = Math.floor(end / 10);
    const fromO = start % 10;
    const toO = end % 10;

    // Hold displayedPowerRef at `start` until the final locking leaf lands so LED color shifts right on impact!
    snapSplitFlapToValue(start);
    targetPowerRef.current = end;
    displayedPowerRef.current = start;

    // Digits count up when pressure rises and down when it falls. beatCompiler sizes the time window
    // from computeCrisisFlapPlan, so keep the two in sync.
    const step: 1 | -1 = delta < 0 ? -1 : 1;
    const stepsT = ((toT - fromT) * step + 10) % 10;
    const stepsO = ((toO - fromO) * step + 10) % 10;

    let tensCardsCount = 0;
    let onesCardsCount = 0;
    let windupSec = 0.02;
    let onesFlapsSec = Math.max(0.14, budgetSec - 0.06);
    let tensDelay = windupSec;
    let tensFlapsSec = 0;
    let rampUpWeights: readonly number[] = [1.22];
    let decelWeights: readonly number[] = [1.36, 1.85];

    const startSev = getSeverityForPower(start, targetP, maxControlP);

    if (!ceremonial) {
      // Mid-turn live card play (when deferMidTurnFlap is false or shattered): a few brisk flips
      tensCardsCount = Math.min(stepsT, 3);
      onesCardsCount = Math.min(stepsO, 4);
      if (tensCardsCount < stepsT) {
        snapDrumToDigit('tens', (toT - tensCardsCount * step + 10) % 10, startSev);
      }
      if (onesCardsCount < stepsO) {
        snapDrumToDigit('ones', (toO - onesCardsCount * step + 10) % 10, startSev);
      }
      tensDelay = windupSec + (onesCardsCount >= 4 ? 0.03 : 0);
      tensFlapsSec = tensCardsCount > 0 ? Math.max(0.12, onesFlapsSec * 0.84) : 0;
    } else {
      // CEREMONIAL ENEMY HQ CLOSE-UP: proportional Solari timing plan scaled to trigger durationMs (1x / 2x)
      const plan = computeCrisisFlapPlan(start, end, direction ?? (delta < 0 ? 'down' : 'up'), false);
      const timeScale = plan.windowMs > 0 ? (budgetSec * 1000) / plan.windowMs : 1;
      windupSec = (plan.windupMs * timeScale) / 1000;
      onesFlapsSec = Math.max(0.12, (plan.scheduledFlapsMs * timeScale) / 1000);
      tensCardsCount = plan.tensCardsCount;
      onesCardsCount = plan.onesCardsCount;
      rampUpWeights = plan.rampUpWeights;
      decelWeights = plan.decelWeights;
      tensDelay = windupSec + (onesCardsCount >= 4 ? 0.055 * timeScale : 0);
      const tensAvailableSec = Math.max(0.12, onesFlapsSec - (tensDelay - windupSec));
      tensFlapsSec =
        tensCardsCount > 0
          ? Math.min(
              tensAvailableSec,
              Math.max(0.14 * timeScale, onesFlapsSec * (tensCardsCount === 1 ? 0.55 : 0.88)),
            )
          : 0;
    }

    if (playSound && ceremonial && (tensCardsCount > 0 || onesCardsCount > 0)) {
      audioDirector.playSplitFlapWindup();
      gearVelRef.current = 2.2 * step;
    }

    const curT = tensDrumRef.current.staticTopDigit;
    const curO = onesDrumRef.current.staticTopDigit;

    const tensSchedule = buildSolariDrumCards(
      curT,
      tensCardsCount,
      tensDelay,
      tensFlapsSec,
      rampUpWeights,
      decelWeights,
      start,
      end,
      targetP,
      maxControlP,
      step,
    );
    const onesSchedule = buildSolariDrumCards(
      curO,
      onesCardsCount,
      windupSec,
      onesFlapsSec,
      rampUpWeights,
      decelWeights,
      start,
      end,
      targetP,
      maxControlP,
      step,
    );
    const tCards = tensSchedule.cards;
    const oCards = onesSchedule.cards;

    const onesFinishesLast =
      oCards.length > 0 &&
      (tCards.length === 0 ||
        oCards[oCards.length - 1].releaseAtSec + oCards[oCards.length - 1].flightSec >=
          tCards[tCards.length - 1].releaseAtSec + tCards[tCards.length - 1].flightSec);

    tensDrumRef.current.direction = dir;
    onesDrumRef.current.direction = dir;
    if (tCards.length > 0) {
      const st = tensDrumRef.current;
      st.active = true;
      st.elapsed = 0;
      st.finalDelta = delta;
      st.playSound = playSound;
      st.latchOnComplete = ceremonial && !onesFinishesLast;
      st.windupEndSec = tensSchedule.windupEndSec;
      st.rampEndSec = tensSchedule.rampEndSec;
      st.decelStartSec = tensSchedule.decelStartSec;
      st.cascadeEndSec = tensSchedule.cascadeEndSec;
      st.queue = tCards;
      st.nextQueueIdx = 0;
      st.nextSlotToggle = 0;
    }

    if (oCards.length > 0) {
      const st = onesDrumRef.current;
      st.active = true;
      st.elapsed = 0;
      st.finalDelta = delta;
      st.playSound = playSound;
      st.latchOnComplete = ceremonial && onesFinishesLast;
      st.windupEndSec = onesSchedule.windupEndSec;
      st.rampEndSec = onesSchedule.rampEndSec;
      st.decelStartSec = onesSchedule.decelStartSec;
      st.cascadeEndSec = onesSchedule.cascadeEndSec;
      st.queue = oCards;
      st.nextQueueIdx = 0;
      st.nextSlotToggle = 0;
    }
  };

  // Keep hover cursor and target beam strictly clean across mode transitions
  useEffect(() => {
    if (!canTargetBoss && !canClickToInspect && isHoveredRef.current) {
      isHoveredRef.current = false;
      setHoveredMode('none');
      onHoverTarget?.(null);
      document.body.style.cursor = 'auto';
    } else if (!canTargetBoss && isHoveredRef.current && hoveredMode === 'target') {
      onHoverTarget?.(null);
      setHoveredMode(canClickToInspect ? 'inspect' : 'none');
      document.body.style.cursor = canClickToInspect ? 'pointer' : 'auto';
    }
  }, [canTargetBoss, canClickToInspect, hoveredMode, onHoverTarget]);

  useEffect(() => {
    return () => {
      if (isHoveredRef.current) {
        isHoveredRef.current = false;
        onHoverTarget?.(null);
        document.body.style.cursor = 'auto';
      }
    };
  }, [onHoverTarget]);

  // Initial mount & silent reset snap
  useEffect(() => {
    if (!mountedRef.current || silentInit || lastSilentKeyRef.current !== silentResetKey) {
      mountedRef.current = true;
      lastSilentKeyRef.current = silentResetKey;
      lastTurnStartPropRef.current = turnStartBossPower;
      const snapVal =
        deferMidTurnFlap && !isShattered && turnStartBossPower !== undefined
          ? clampPower(turnStartBossPower)
          : clampedP;
      snapSplitFlapToValue(snapVal);
      prevSubturnPropRef.current = subturn;
      nixieAnimRef.current.active = false;
      nixieAnimRef.current.ignited = true;
      nixieAnimRef.current.trailAlpha = 0;
      if (waveTrailMeshRef.current) waveTrailMeshRef.current.visible = false;
      setWaveFilamentDigit(subturn, false);
      nixieFlareRef.current = 0;
      // Reset nonce guards cleanly on silent reset (0 when cleared, current nonce if already queued)
      lastFlapNonceRef.current = flapTrigger ? flapTrigger.nonce : 0;
      lastNixieNonceRef.current = nixieTrigger ? nixieTrigger.nonce : 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [silentInit, silentResetKey]);

  // Keep stationary split-flap oil-zone colors synced if stage thresholds (targetP / maxControlP) change
  useEffect(() => {
    if (!mountedRef.current) return;
    if (tensDrumRef.current.active || onesDrumRef.current.active) return;
    const desiredSev = getSeverityForPower(displayedPowerRef.current, targetP, maxControlP);
    if (tensDrumRef.current.severity !== desiredSev) {
      snapDrumToDigit('tens', tensDrumRef.current.staticBottomDigit, desiredSev);
    }
    if (onesDrumRef.current.severity !== desiredSev) {
      snapDrumToDigit('ones', onesDrumRef.current.staticBottomDigit, desiredSev);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetP, maxControlP]);

  useEffect(() => {
    if (damageNonce > 0) {
      const noMotion = reducedMotion || isGlobalReducedMotion();
      if (!noMotion) damageTimerRef.current = 0.28;
    }
  }, [damageNonce, reducedMotion]);

  useEffect(() => {
    const wasShattered = prevShatteredRef.current;
    prevShatteredRef.current = isShattered;
    const noMotion = reducedMotion || isGlobalReducedMotion();
    if (!wasShattered && isShattered && !noMotion) {
      shatterSputterRef.current = 0.62;
      shatterRecoilRef.current = 0.36;
    } else if (!isShattered) {
      shatterSputterRef.current = 0;
      shatterRecoilRef.current = 0;
    }
  }, [isShattered, reducedMotion]);

  // Step 6a: Ceremonial Turn-End Left Solari Split-Flap Cascade Trigger (turn-start -> turn-end!)
  // Note: beatCompiler already scales flapTrigger.durationMs by sequencer speed (1x / 2x) — do NOT double-divide!
  useEffect(() => {
    if (!flapTrigger || flapTrigger.nonce <= lastFlapNonceRef.current) return;
    lastFlapNonceRef.current = flapTrigger.nonce;
    if (silentInit) {
      snapSplitFlapToValue(flapTrigger.toPower);
      return;
    }

    const noMotion = reducedMotion || isGlobalReducedMotion();
    const fromP = clampPower(flapTrigger.fromPower);
    const toP = clampPower(flapTrigger.toPower);

    if (noMotion) {
      snapSplitFlapToValue(toP);
      ledSurgeRef.current = 1.25;
      audioDirector.playSplitFlapLatch(toP - fromP);
      return;
    }

    const isCheckOnly = Boolean(flapTrigger.checkPulseOnly) || fromP === toP;
    if (flapTrigger.direction === 'up') {
      warnPulseRef.current = { elapsed: 0, durationSec: flapTrigger.durationMs / 1000 + 0.25 };
    }
    const budgetSec = Math.max(isCheckOnly ? 0.18 : 0.38, flapTrigger.durationMs / 1000);
    launchSolariCascade(fromP, toP, budgetSec, true, true, isCheckOnly, flapTrigger.direction);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flapTrigger, reducedMotion, silentInit]);

  // Mid-turn split-flap sync:
  // - When deferMidTurnFlap is TRUE & !isShattered: hold at turnStartBossPower during PLAYER_ACTION
  //   (only snap silently if turnStartBossPower itself resets between turns while idle).
  // - When isShattered becomes TRUE (mid-turn victory shatter) or deferMidTurnFlap is FALSE: update live!
  useEffect(() => {
    if (!mountedRef.current || silentInit) {
      const snapVal =
        deferMidTurnFlap && !isShattered && turnStartBossPower !== undefined
          ? clampPower(turnStartBossPower)
          : clampedP;
      snapSplitFlapToValue(snapVal);
      lastTurnStartPropRef.current = turnStartBossPower;
      return;
    }

    if (deferMidTurnFlap && !isShattered) {
      if (
        turnStartBossPower !== undefined &&
        lastTurnStartPropRef.current !== turnStartBossPower
      ) {
        lastTurnStartPropRef.current = turnStartBossPower;
        const startClamped = clampPower(turnStartBossPower);
        const drumsIdle = !tensDrumRef.current.active && !onesDrumRef.current.active;
        if (drumsIdle && targetPowerRef.current !== startClamped) {
          snapSplitFlapToValue(startClamped);
        }
      }
      return;
    }

    lastTurnStartPropRef.current = turnStartBossPower;
    if (targetPowerRef.current === clampedP) return;
    const noMotion = reducedMotion || isGlobalReducedMotion();
    if (noMotion) {
      snapSplitFlapToValue(clampedP);
      return;
    }
    const prevDisplayed = targetPowerRef.current;
    launchSolariCascade(prevDisplayed, clampedP, 0.36, true, false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clampedP, deferMidTurnFlap, turnStartBossPower, isShattered, reducedMotion, silentInit]);

  // Step 6b: Ceremonial Right Burroughs Nixie Slot-Machine & Glow-Discharge Ignition Trigger
  // Note: beatCompiler already scales nixieTrigger.durationMs by sequencer speed (1x / 2x) — do NOT double-divide!
  useEffect(() => {
    if (!nixieTrigger || nixieTrigger.nonce <= lastNixieNonceRef.current) return;
    lastNixieNonceRef.current = nixieTrigger.nonce;
    if (silentInit) {
      prevSubturnPropRef.current = nixieTrigger.toSubturn;
      setWaveFilamentDigit(nixieTrigger.toSubturn, false);
      return;
    }

    const noMotion = reducedMotion || isGlobalReducedMotion();
    const fromDigit = nixieTrigger.fromSubturn;
    const toDigit = nixieTrigger.toSubturn;

    // The last turn has no next one: keep the tubes steady and lit without switching animation
    if (fromDigit >= turns && toDigit >= turns) {
      prevSubturnPropRef.current = toDigit;
      nixieAnimRef.current.active = false;
      nixieAnimRef.current.ignited = true;
      setWaveFilamentDigit(toDigit, false);
      return;
    }

    if (noMotion) {
      prevSubturnPropRef.current = toDigit;
      setWaveFilamentDigit(toDigit, false);
      nixieFlareRef.current = 1.0;
      audioDirector.playNixieIgnite({
        waveNumber: toDigit,
        surgeOnly: nixieTrigger.surgeOnly,
        shattered: isShattered,
      });
      return;
    }

    const durSec = Math.max(0.45, nixieTrigger.durationMs / 1000);
    prevSubturnPropRef.current = toDigit;
    setWaveFilamentDigit(fromDigit, false);
    nixieAnimRef.current = {
      active: true,
      elapsed: 0,
      durationSec: durSec,
      fromDigit,
      toDigit,
      surgeOnly: Boolean(nixieTrigger.surgeOnly),
      lastSlotIdx: -1,
      ignited: false,
      currentWireDigit: fromDigit,
      trailDigit: fromDigit,
      trailAlpha: 0,
    };
    audioDirector.playNixieRelayStep(0, 9);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nixieTrigger, reducedMotion, silentInit, isShattered]);

  // Fallback sync when subturn changes outside ceremonial nixieTrigger
  useEffect(() => {
    if (!mountedRef.current || silentInit) {
      prevSubturnPropRef.current = subturn;
      setWaveFilamentDigit(subturn, false);
      return;
    }
    if (prevSubturnPropRef.current !== subturn) {
      prevSubturnPropRef.current = subturn;
      if (!nixieAnimRef.current.active || nixieAnimRef.current.toDigit !== subturn) {
        nixieAnimRef.current.active = false;
        nixieAnimRef.current.ignited = true;
        setWaveFilamentDigit(subturn, false);
        nixieFlareRef.current = 0.85;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subturn, silentInit]);

  // Per-frame physics updater for one Solari split-flap drum (zero heap allocations)
  const stepDrumPhysics = (st: DrumScheduleState, dt: number): boolean => {
    if (!st.active) return false;
    const bind = getDrumBindings(st.drum);
    st.elapsed += dt;

    while (st.nextQueueIdx < st.queue.length && st.elapsed >= st.queue[st.nextQueueIdx].releaseAtSec) {
      const card = st.queue[st.nextQueueIdx++];
      const slotIdx = st.nextSlotToggle;
      st.nextSlotToggle = slotIdx === 0 ? 1 : 0;

      const leaf = st.leaves[slotIdx];
      if (leaf.active) {
        const oldGlyph = String(leaf.toDigit) as ScoreDigit;
        st.staticBottomDigit = leaf.toDigit;
        st.severity = leaf.toSeverity;
        applyFlapAppearance(
          bind.staticBottom,
          textures.flaps[leaf.toSeverity][oldGlyph].bottom,
          leaf.toSeverity,
        );
      }

      const fromGlyph = String(card.fromDigit) as ScoreDigit;
      const toGlyph = String(card.toDigit) as ScoreDigit;

      st.staticTopDigit = card.toDigit;
      applyFlapAppearance(
        bind.staticTop,
        textures.flaps[card.toSeverity][toGlyph].top,
        card.toSeverity,
      );

      applyFlapAppearance(
        bind.leafFronts[slotIdx],
        textures.flaps[card.fromSeverity][fromGlyph].top,
        card.fromSeverity,
      );
      applyFlapAppearance(
        bind.leafBacks[slotIdx],
        textures.flaps[card.toSeverity][toGlyph].bottom,
        card.toSeverity,
      );

      leaf.active = true;
      leaf.fromDigit = card.fromDigit;
      leaf.toDigit = card.toDigit;
      leaf.fromSeverity = card.fromSeverity;
      leaf.toSeverity = card.toSeverity;
      leaf.elapsed = 0;
      leaf.flightSec = card.flightSec;
      leaf.impactFired = false;
      leaf.isFinal = card.isFinal;
      leaf.stepIndex = card.stepIndex;
      leaf.totalSteps = card.totalSteps;

      const leafGroup = bind.leafRefs[slotIdx].current;
      if (leafGroup) {
        leafGroup.visible = true;
        leafGroup.rotation.x = 0;
        leafGroup.position.z = 0.008;
      }
      const otherRef = bind.leafRefs[slotIdx === 0 ? 1 : 0].current;
      if (otherRef) {
        otherRef.position.z = 0.0045;
      }

      bind.pawlKickRef.current = 1.0;
      const turn = st.direction < 0 ? -1 : 1;
      bind.stackAngleRef.current += (turn * (Math.PI * 2)) / DRUM_BLADE_COUNT;
      if (card.phase === 'decel') {
        const decelFloor = card.isFinal ? 2.8 : 5.2;
        gearVelRef.current = turn * Math.max(Math.min(turn * gearVelRef.current, 10.5), decelFloor);
      } else {
        const accelFloor = card.phase === 'steady' ? 12.6 : 6.2;
        gearVelRef.current = turn * Math.max(turn * gearVelRef.current, accelFloor);
      }
    }

    let anyLeafRunning = false;
    let maxShadowStrength = 0;
    let shadowSlideFrac = 0;

    for (let s = 0; s < 2; s++) {
      const leaf = st.leaves[s];
      const grp = bind.leafRefs[s].current;
      if (!leaf.active || !grp) continue;

      leaf.elapsed += dt;
      const u = Math.min(1, leaf.elapsed / Math.max(0.032, leaf.flightSec));
      const angle = evaluateSolariLeafAngle(u, leaf.isFinal);
      grp.rotation.x = angle;

      const frontShade = 0.56 + 0.44 * Math.max(0, Math.cos(angle));
      const backShade = 0.52 + 0.48 * Math.max(0, -Math.cos(angle));
      bind.leafFronts[s].color.setRGB(frontShade, frontShade, frontShade);
      bind.leafBacks[s].color.setRGB(backShade, backShade, backShade);

      if (angle > 0.14 && angle < Math.PI - 0.10) {
        const sh = Math.sin(angle);
        if (sh > maxShadowStrength) {
          maxShadowStrength = sh;
          shadowSlideFrac = angle / Math.PI;
        }
      }

      // Exact Solari card-on-card impact moment (u >= 0.76) -> ASMR clack + LED & stationary-drum zone commit!
      if (!leaf.impactFired && u >= 0.76) {
        leaf.impactFired = true;
        cabinetFlapKickRef.current = Math.min(1.4, cabinetFlapKickRef.current + (leaf.isFinal ? 1.15 : 0.62));
        if (leaf.isFinal && st.latchOnComplete) {
          // Switch LED severity color right as the ceremonial final card slams onto the new score!
          displayedPowerRef.current = targetPowerRef.current;
          ledSurgeRef.current = 1.5;
          // If only one drum flipped across a zone threshold (e.g. 27 Red -> 25 Ochre), sync the stationary drum now!
          const otherDrum: 'tens' | 'ones' = st.drum === 'tens' ? 'ones' : 'tens';
          const otherSt = otherDrum === 'tens' ? tensDrumRef.current : onesDrumRef.current;
          const endSev = getSeverityForPower(targetPowerRef.current, targetP, maxControlP);
          if (!otherSt.active && otherSt.severity !== endSev) {
            snapDrumToDigit(otherDrum, otherSt.staticBottomDigit, endSev);
          }
        }
        if (st.playSound) {
          audioDirector.playSplitFlap({
            direction: st.direction,
            stepIndex: leaf.stepIndex,
            totalSteps: leaf.totalSteps,
            drum: st.drum,
            level: leaf.isFinal ? 1.0 : undefined,
          });
        }
      }

      if (u >= 1) {
        leaf.active = false;
        grp.visible = false;
        grp.rotation.x = 0;
        bind.leafFronts[s].color.setRGB(1, 1, 1);
        bind.leafBacks[s].color.setRGB(1, 1, 1);

        const toGlyph = String(leaf.toDigit) as ScoreDigit;
        st.staticBottomDigit = leaf.toDigit;
        st.severity = leaf.toSeverity;
        applyFlapAppearance(
          bind.staticBottom,
          textures.flaps[leaf.toSeverity][toGlyph].bottom,
          leaf.toSeverity,
        );

        if (leaf.isFinal && st.latchOnComplete) {
          displayedPowerRef.current = targetPowerRef.current;
          ledSurgeRef.current = Math.max(ledSurgeRef.current, 1.35);
          if (st.playSound) {
            audioDirector.playSplitFlapLatch(st.finalDelta);
          }
        }
      } else {
        anyLeafRunning = true;
      }
    }

    bind.shadowMat.opacity = maxShadowStrength * 0.66;
    if (bind.shadowRef.current) {
      bind.shadowRef.current.scale.y = 0.45 + 0.55 * shadowSlideFrac;
      bind.shadowRef.current.position.y = -FLAP_HALF_H * (0.28 + 0.22 * shadowSlideFrac);
    }

    if (!anyLeafRunning && st.nextQueueIdx >= st.queue.length) {
      st.active = false;
      bind.shadowMat.opacity = 0;
      return false;
    }
    return true;
  };

  // Main per-frame update loop (zero heap allocations!)
  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const noMotion = reducedMotion || isGlobalReducedMotion();

    // -----------------------------------------------------------------------
    // 1. Body damage recoil, shatter tilt & tactile Solari impact micro-shudder
    // -----------------------------------------------------------------------
    if (damageTimerRef.current > 0) damageTimerRef.current = Math.max(0, damageTimerRef.current - dt);
    if (shatterRecoilRef.current > 0) shatterRecoilRef.current = Math.max(0, shatterRecoilRef.current - dt);
    if (shatterSputterRef.current > 0) shatterSputterRef.current = Math.max(0, shatterSputterRef.current - dt);
    if (cabinetFlapKickRef.current > 0) {
      cabinetFlapKickRef.current = Math.max(0, cabinetFlapKickRef.current - dt * 13.5);
    }
    if (ledSurgeRef.current > 0) ledSurgeRef.current = Math.max(0, ledSurgeRef.current - dt * 2.8);

    if (rootGroupRef.current) {
      const dmgShake =
        !noMotion && damageTimerRef.current > 0
          ? Math.sin(t * 78) * 0.052 * (damageTimerRef.current / 0.28)
          : 0;
      const shatterShake =
        !noMotion && shatterRecoilRef.current > 0
          ? Math.sin(t * 95) * 0.072 * (shatterRecoilRef.current / 0.36)
          : 0;
      rootGroupRef.current.position.x = ANCHOR_POSITIONS.enemyHq[0] + dmgShake + shatterShake;
    }

    if (bodyTiltGroupRef.current) {
      const targetRotZ = isShattered ? -0.042 : 0;
      const flapKickRotX =
        !noMotion && cabinetFlapKickRef.current > 0 ? cabinetFlapKickRef.current * 0.0085 : 0;
      const targetRotX = (isShattered ? 0.024 : 0) + flapKickRotX;
      const dmgKickZ =
        !noMotion && damageTimerRef.current > 0
          ? Math.sin(t * 54) * 0.024 * (damageTimerRef.current / 0.28)
          : 0;
      if (noMotion) {
        bodyTiltGroupRef.current.rotation.z = targetRotZ;
        bodyTiltGroupRef.current.rotation.x = targetRotX;
      } else {
        bodyTiltGroupRef.current.rotation.z =
          THREE.MathUtils.damp(bodyTiltGroupRef.current.rotation.z, targetRotZ, 9, dt) + dmgKickZ;
        bodyTiltGroupRef.current.rotation.x = THREE.MathUtils.damp(
          bodyTiltGroupRef.current.rotation.x,
          targetRotX,
          16,
          dt,
        );
      }
    }

    // -----------------------------------------------------------------------
    // 2. Left Solari Dual-Drum Kinematics, Zero-Delta Check-Pulse & Meshing Gears
    // -----------------------------------------------------------------------
    const tensRunning = stepDrumPhysics(tensDrumRef.current, dt);
    const onesRunning = stepDrumPhysics(onesDrumRef.current, dt);
    const anyDrumRunning = tensRunning || onesRunning;

    // Guarantee displayedPowerRef and BOTH drums' oil-zone colors sync cleanly once any cascade finishes
    if (!anyDrumRunning) {
      if (displayedPowerRef.current !== targetPowerRef.current) {
        displayedPowerRef.current = targetPowerRef.current;
      }
      const settledSev = getSeverityForPower(displayedPowerRef.current, targetP, maxControlP);
      if (tensDrumRef.current.severity !== settledSev) {
        snapDrumToDigit('tens', tensDrumRef.current.staticBottomDigit, settledSev);
      }
      if (onesDrumRef.current.severity !== settledSev) {
        snapDrumToDigit('ones', onesDrumRef.current.staticBottomDigit, settledSev);
      }
    }

    // Dignified mechanical check-pulse (for net-0 turn-end verification: gear twitch + pawl taps + LED shimmer)
    const cp = checkPulseRef.current;
    if (cp.active) {
      cp.elapsed += dt;
      const cpu = Math.min(1, cp.elapsed / Math.max(0.16, cp.durationSec));
      if (!cp.tensClicked && cpu >= 0.15) {
        cp.tensClicked = true;
        tensPawlKickRef.current = 0.72;
        cabinetFlapKickRef.current = Math.max(cabinetFlapKickRef.current, 0.35);
      }
      if (!cp.onesClicked && cpu >= 0.36) {
        cp.onesClicked = true;
        onesPawlKickRef.current = 0.78;
        cabinetFlapKickRef.current = Math.max(cabinetFlapKickRef.current, 0.42);
      }
      if (!cp.latched && cpu >= 0.56) {
        cp.latched = true;
        gearVelRef.current = -1.65; // crisp brass detent rebound kickback
        ledSurgeRef.current = Math.max(ledSurgeRef.current, 1.15);
        if (cp.playSound) audioDirector.playSplitFlapLatch(0);
      }
      if (cpu >= 1) {
        cp.active = false;
      }
    }

    if (!anyDrumRunning && isShattered && onesLeaf0Ref.current && !noMotion) {
      if (!onesLeaf0Ref.current.visible) {
        applyFlapAppearance(mats.onesLeafFronts[0], textures.flaps.safe['0'].top, 'safe');
        applyFlapAppearance(mats.onesLeafBacks[0], textures.flaps.safe['0'].bottom, 'safe');
        mats.onesLeafFronts[0].color.setRGB(1, 1, 1);
        mats.onesLeafBacks[0].color.setRGB(1, 1, 1);
        onesLeaf0Ref.current.visible = true;
      }
      onesLeaf0Ref.current.rotation.x = THREE.MathUtils.damp(onesLeaf0Ref.current.rotation.x, 0.44, 6, dt);
    }

    if (anyDrumRunning) {
      const primaryDrum = onesDrumRef.current.active ? onesDrumRef.current : tensDrumRef.current;
      const turn = primaryDrum.direction < 0 ? -1 : 1;
      const e = primaryDrum.elapsed;
      let targetSpeed = 12.6;
      let dampRate = 12;
      if (e < primaryDrum.windupEndSec) {
        const u = primaryDrum.windupEndSec > 0 ? e / primaryDrum.windupEndSec : 1;
        targetSpeed = THREE.MathUtils.lerp(2.2, 5.8, u);
        dampRate = 10;
      } else if (e < primaryDrum.rampEndSec) {
        const u = (e - primaryDrum.windupEndSec) / Math.max(0.01, primaryDrum.rampEndSec - primaryDrum.windupEndSec);
        targetSpeed = THREE.MathUtils.lerp(5.8, 12.6, u);
        dampRate = 12;
      } else if (e < primaryDrum.decelStartSec) {
        targetSpeed = 12.6;
        dampRate = 14;
      } else {
        const u = Math.min(
          1,
          (e - primaryDrum.decelStartSec) / Math.max(0.01, primaryDrum.cascadeEndSec - primaryDrum.decelStartSec),
        );
        targetSpeed = THREE.MathUtils.lerp(12.6, 2.4, u * u);
        dampRate = 12;
      }
      gearVelRef.current = THREE.MathUtils.damp(gearVelRef.current, targetSpeed * turn, dampRate, dt);
    } else {
      gearVelRef.current = THREE.MathUtils.damp(gearVelRef.current, 0, 10, dt);
    }
    gearAngleRef.current += gearVelRef.current * dt;
    const ga = gearAngleRef.current;

    if (leftMainGearRef.current) leftMainGearRef.current.rotation.x = ga;
    if (leftUpperPinionRef.current) leftUpperPinionRef.current.rotation.x = -ga * 1.8;
    if (leftLowerRatchetRef.current) leftLowerRatchetRef.current.rotation.x = -ga * 1.28;
    if (rightMainGearRef.current) rightMainGearRef.current.rotation.x = ga;
    if (rightUpperPinionRef.current) rightUpperPinionRef.current.rotation.x = -ga * 1.8;
    if (rightLowerIdlerRef.current) rightLowerIdlerRef.current.rotation.x = -ga * 1.28;
    if (centerGearRef.current) centerGearRef.current.rotation.x = ga * 1.38;

    if (tensStackRef.current) {
      tensStackRef.current.rotation.x = THREE.MathUtils.damp(
        tensStackRef.current.rotation.x,
        tensStackAngleRef.current,
        14,
        dt,
      );
    }
    if (onesStackRef.current) {
      onesStackRef.current.rotation.x = THREE.MathUtils.damp(
        onesStackRef.current.rotation.x,
        onesStackAngleRef.current,
        14,
        dt,
      );
    }

    if (tensPawlKickRef.current > 0) tensPawlKickRef.current = Math.max(0, tensPawlKickRef.current - dt * 7.5);
    if (onesPawlKickRef.current > 0) onesPawlKickRef.current = Math.max(0, onesPawlKickRef.current - dt * 7.5);
    if (tensPawlRef.current) {
      tensPawlRef.current.rotation.x = -Math.sin(tensPawlKickRef.current * Math.PI) * 0.34;
    }
    if (onesPawlRef.current) {
      onesPawlRef.current.rotation.x = -Math.sin(onesPawlKickRef.current * Math.PI) * 0.34;
    }

    // -----------------------------------------------------------------------
    // 3. Radiant Lower-Left 3-LED Jewel Status Panel (Synced to displayedPowerRef!)
    // -----------------------------------------------------------------------
    const shownP = displayedPowerRef.current;
    const liveSeverity: PressureSeverity =
      shownP <= targetP ? 'safe' : shownP <= maxControlP ? 'strained' : 'uncontrolled';
    const activeLedIdx: 0 | 1 | 2 | null = isShattered
      ? null
      : liveSeverity === 'safe'
        ? 0
        : liveSeverity === 'strained'
          ? 1
          : 2;

    let activePulseMul = 1.0;
    for (let i = 0; i < 3; i++) {
      const ledMat = mats.ledJewels[i];
      const coreMat = mats.ledInnerCores[i];
      const spec = LED_PALETTE[i];
      if (!ledMat || !coreMat || !spec) continue;
      if (i === activeLedIdx) {
        const baseEmissive =
          i === 2 && !noMotion
            ? 4.0 + 1.35 * (0.5 + 0.5 * Math.sin(t * 7.6))
            : i === 1 && !noMotion
              ? 3.75 + 0.55 * Math.sin(t * 3.4)
              : 3.65;
        activePulseMul =
          i === 2 && !noMotion
            ? 0.92 + 0.32 * (0.5 + 0.5 * Math.sin(t * 7.6))
            : i === 1 && !noMotion
              ? 0.95 + 0.14 * Math.sin(t * 3.4)
              : 1.0;
        ledMat.color.set(spec.lit);
        ledMat.emissive.set(spec.emissive);
        ledMat.emissiveIntensity = baseEmissive + ledSurgeRef.current * 2.1;
        ledMat.opacity = 0.68;
        coreMat.color.set(spec.core);
      } else {
        // Glossy dark-tinted glass jewel sheen when unlit (NOT flat dead matte!)
        ledMat.color.set(spec.dim);
        ledMat.emissive.set(spec.dimEmissive);
        ledMat.emissiveIntensity = 0.16;
        ledMat.opacity = 0.94;
        coreMat.color.set(spec.dim);
      }
    }

    if (ledHaloCoreRef.current && ledHaloWideRef.current) {
      if (activeLedIdx === null) {
        ledHaloCoreRef.current.visible = false;
        ledHaloWideRef.current.visible = false;
        mats.ledHaloCore.opacity = 0;
        mats.ledHaloWide.opacity = 0;
      } else {
        const activeSpec = LED_PALETTE[activeLedIdx];
        const lx = LED_XS[activeLedIdx];
        ledHaloCoreRef.current.visible = true;
        ledHaloWideRef.current.visible = true;
        ledHaloCoreRef.current.position.x = lx;
        ledHaloWideRef.current.position.x = lx;

        const surge = ledSurgeRef.current;
        mats.ledHaloCore.color.set(activeSpec.core);
        mats.ledHaloCore.opacity = Math.min(1.0, (0.78 * activePulseMul) + surge * 0.25);

        mats.ledHaloWide.color.set(activeSpec.halo);
        mats.ledHaloWide.opacity = Math.min(0.98, (0.68 * activePulseMul) + surge * 0.34);

        const haloScale = 1.0 + surge * 0.32 + (activePulseMul - 1.0) * 0.28;
        ledHaloWideRef.current.scale.set(haloScale, haloScale, 1);
      }
    }

    const warnGlow = warnGlowRef.current;
    if (warnGlow) {
      const wp = warnPulseRef.current;
      const live = wp.elapsed < wp.durationSec;
      if (live) {
        wp.elapsed += dt;
        const u = Math.min(1, wp.elapsed / wp.durationSec);
        mats.warnGlow.opacity = 0.34 * Math.sin(u * Math.PI) * (0.55 + 0.45 * Math.sin(wp.elapsed * 13));
      }
      warnGlow.visible = live;
    }

    // The lamp's colour on the bezel, fascia and mahogany lip around it: a soft additive pool, not a real light
    if (ledSpillRef.current) {
      ledSpillRef.current.visible = activeLedIdx !== null;
      if (activeLedIdx !== null) {
        ledSpillRef.current.position.x = LED_XS[activeLedIdx];
        mats.ledSpill.color.set(LED_PALETTE[activeLedIdx].light);
        mats.ledSpill.opacity = Math.min(0.62, 0.30 * activePulseMul + ledSurgeRef.current * 0.24);
      }
    }

    // -----------------------------------------------------------------------
    // 4. Right Burroughs/IN-18 Nixie Tube 3D Depth-Stack Slot-Machine & 3-Layer HV Glow Discharge
    // -----------------------------------------------------------------------
    nixieFlareRef.current *= Math.exp(-4.6 * dt);
    const nx = nixieAnimRef.current;
    if (nx.trailAlpha > 0) {
      nx.trailAlpha = Math.max(0, nx.trailAlpha - dt * 8.5);
      mats.waveTrailCore.opacity = nx.trailAlpha * 0.58;
      if (nx.trailAlpha <= 0.01 && waveTrailMeshRef.current) {
        waveTrailMeshRef.current.visible = false;
      }
    }

    let wavePowerMul = 1.0;
    let staticPowerMul = 1.0;
    let igniteFlash = 0;

    if (nx.active) {
      nx.elapsed += dt;
      const u = Math.min(1, nx.elapsed / Math.max(0.45, nx.durationSec));

      if (nx.surgeOnly) {
        if (u < 0.16) {
          const p = u / 0.16;
          wavePowerMul = Math.max(0.08, (1 - p * 0.9) * (0.55 + 0.45 * Math.sin(t * 110)));
          staticPowerMul = 0.78 + 0.15 * Math.sin(t * 88);
        } else if (u < 0.58) {
          const p = (u - 0.16) / 0.42;
          let slotIdx = 0;
          for (let i = SURGE_STEP_THRESHOLDS.length - 1; i >= 0; i--) {
            if (p >= SURGE_STEP_THRESHOLDS[i]) {
              slotIdx = i;
              break;
            }
          }
          if (slotIdx !== nx.lastSlotIdx) {
            nx.lastSlotIdx = slotIdx;
            setWaveFilamentDigit(SURGE_SLOT_DIGITS[slotIdx], true);
            audioDirector.playNixieRelayStep(slotIdx + 1, SURGE_SLOT_DIGITS.length + 1);
          }
          wavePowerMul = 0.74 + 0.36 * Math.abs(Math.sin(t * 92));
          staticPowerMul = 0.86;
          igniteFlash = 0.25;
        } else {
          if (!nx.ignited) {
            nx.ignited = true;
            setWaveFilamentDigit(nx.toDigit, true);
            nixieFlareRef.current = 1.25;
            audioDirector.playNixieIgnite({
              waveNumber: nx.toDigit,
              surgeOnly: true,
              shattered: isShattered,
            });
          }
          const postU = (u - 0.58) / 0.42;
          igniteFlash = Math.exp(-postU * 3.8);
          const settleHum = postU < 0.38 ? 0.93 + 0.13 * Math.sin(t * 60 * Math.PI * 0.5) : 1.0;
          wavePowerMul = (1.05 + 0.72 * igniteFlash) * settleHum;
          staticPowerMul = (1.05 + 0.52 * igniteFlash) * settleHum;
        }
      } else {
        if (u < 0.14) {
          const p = u / 0.14;
          wavePowerMul = Math.max(0.05, (1 - p) * (0.5 + 0.5 * Math.sin(t * 125)));
          staticPowerMul = 0.90;
        } else if (u < 0.64) {
          const p = (u - 0.14) / 0.50;
          let slotIdx = 0;
          for (let i = SLOT_STEP_THRESHOLDS.length - 1; i >= 0; i--) {
            if (p >= SLOT_STEP_THRESHOLDS[i]) {
              slotIdx = i;
              break;
            }
          }
          if (slotIdx !== nx.lastSlotIdx) {
            nx.lastSlotIdx = slotIdx;
            let candidate: number = SLOT_MACHINE_DIGITS[slotIdx];
            if (slotIdx === SLOT_MACHINE_DIGITS.length - 1 && candidate === nx.toDigit) {
              candidate = (candidate + 3) % 10;
            }
            setWaveFilamentDigit(candidate, true);
            audioDirector.playNixieRelayStep(slotIdx + 1, SLOT_MACHINE_DIGITS.length + 1);
          }
          wavePowerMul = 0.78 + 0.38 * Math.abs(Math.sin(t * 86));
          staticPowerMul = 0.88 + 0.04 * Math.sin(t * 64);
          igniteFlash = 0.22 + 0.18 * p;
        } else {
          if (!nx.ignited) {
            nx.ignited = true;
            setWaveFilamentDigit(nx.toDigit, true);
            nixieFlareRef.current = 1.35;
            audioDirector.playNixieIgnite({
              waveNumber: nx.toDigit,
              surgeOnly: false,
              shattered: isShattered,
            });
          }
          const postU = (u - 0.64) / 0.36;
          igniteFlash = Math.exp(-postU * 3.6);
          const microSettle = postU < 0.42 ? 0.92 + 0.14 * Math.sin(postU * 26) : 1.0;
          wavePowerMul = (1.06 + 0.82 * igniteFlash) * microSettle;
          staticPowerMul = 1.0 + 0.28 * igniteFlash;
        }
      }

      if (u >= 1) {
        nx.active = false;
        setWaveFilamentDigit(nx.toDigit, false);
      }
    }

    if (isShattered) {
      let spark = 0;
      if (!noMotion && shatterSputterRef.current > 0) {
        const rem = shatterSputterRef.current / 0.62;
        const burst = Math.sin(t * 68) * Math.sin(t * 143 + 1.1);
        spark = burst > 0.36 ? rem * 0.92 : 0;
      }
      if (spark > 0.01) {
        mats.waveCore.color.lerpColors(UNLIT_FILAMENT_COLOR, SPARK_FILAMENT_COLOR, spark);
        mats.staticNixieCore.color.lerpColors(UNLIT_FILAMENT_COLOR, SPARK_FILAMENT_COLOR, spark * 0.8);
        mats.waveSheath.uniforms.uOpacity.value = 0.68 * spark;
        mats.waveCorona.uniforms.uOpacity.value = 0.30 * spark;
        mats.staticNixieSheath.uniforms.uOpacity.value = 0.54 * spark;
        mats.staticNixieCorona.uniforms.uOpacity.value = 0.24 * spark;
        mats.waveHaze.uniforms.uPower.value = 0.72 * spark;
        mats.slashHaze.uniforms.uPower.value = 0.48 * spark;
        mats.totalHaze.uniforms.uPower.value = 0.58 * spark;
        mats.glassBulb.uniforms.uNeonPower.value = 0.7 * spark;
        mats.shroudBounce.opacity = 0.24 * spark;
        mats.nixieSpill.opacity = 0.30 * spark;
      } else {
        mats.waveCore.color.copy(UNLIT_FILAMENT_COLOR);
        mats.staticNixieCore.color.copy(UNLIT_FILAMENT_COLOR);
        mats.waveSheath.uniforms.uOpacity.value = 0;
        mats.waveCorona.uniforms.uOpacity.value = 0;
        mats.staticNixieSheath.uniforms.uOpacity.value = 0;
        mats.staticNixieCorona.uniforms.uOpacity.value = 0;
        mats.waveHaze.uniforms.uPower.value = 0;
        mats.slashHaze.uniforms.uPower.value = 0;
        mats.totalHaze.uniforms.uPower.value = 0;
        mats.glassBulb.uniforms.uNeonPower.value = 0.0;
        mats.shroudBounce.opacity = 0;
        mats.nixieSpill.opacity = 0;
      }
      mats.waveHaze.uniforms.uFlare.value = 0;
      mats.slashHaze.uniforms.uFlare.value = 0;
      mats.totalHaze.uniforms.uFlare.value = 0;
    } else {
      const gentleHum = noMotion ? 1.0 : 0.97 + 0.03 * Math.sin(t * 2.8);
      const hoverBoost = hoveredMode === 'target' && canTargetBoss ? 1.12 : 1.0;

      mats.waveCore.color.lerpColors(NIXIE_WARM_CORE, NIXIE_IGNITE_CORE, Math.min(1, igniteFlash));
      mats.staticNixieCore.color.lerpColors(
        NIXIE_WARM_CORE,
        NIXIE_IGNITE_CORE,
        Math.min(1, igniteFlash * 0.48),
      );
      mats.waveSheath.uniforms.uColor.value.lerpColors(
        NIXIE_SHEATH_COLOR,
        NIXIE_IGNITE_SHEATH,
        Math.min(1, igniteFlash),
      );
      mats.waveSheath.uniforms.uOpacity.value = Math.min(0.98, 0.72 * wavePowerMul * gentleHum * hoverBoost);
      mats.waveCorona.uniforms.uColor.value.lerpColors(
        NIXIE_CORONA_COLOR,
        NIXIE_IGNITE_CORONA,
        Math.min(1, igniteFlash),
      );
      mats.waveCorona.uniforms.uOpacity.value = Math.min(0.62, 0.32 * wavePowerMul * gentleHum * hoverBoost);

      mats.staticNixieSheath.uniforms.uColor.value.copy(NIXIE_SHEATH_COLOR);
      mats.staticNixieSheath.uniforms.uOpacity.value = Math.min(
        0.92,
        0.66 * staticPowerMul * gentleHum * hoverBoost,
      );
      mats.staticNixieCorona.uniforms.uColor.value.copy(NIXIE_CORONA_COLOR);
      mats.staticNixieCorona.uniforms.uOpacity.value = Math.min(
        0.54,
        0.28 * staticPowerMul * gentleHum * hoverBoost,
      );

      mats.waveHaze.uniforms.uPower.value = 0.96 * wavePowerMul * gentleHum * hoverBoost;
      mats.waveHaze.uniforms.uFlare.value = Math.max(nixieFlareRef.current, igniteFlash * 0.95);
      mats.slashHaze.uniforms.uPower.value = 0.76 * staticPowerMul * gentleHum * hoverBoost;
      mats.slashHaze.uniforms.uFlare.value = nixieFlareRef.current * 0.45;
      mats.totalHaze.uniforms.uPower.value = 0.90 * staticPowerMul * gentleHum * hoverBoost;
      mats.totalHaze.uniforms.uFlare.value = nixieFlareRef.current * 0.45;

      mats.glassBulb.uniforms.uNeonPower.value =
        Math.min(1.5, (0.88 + 0.55 * Math.max(nixieFlareRef.current, igniteFlash)) * gentleHum);

      mats.shroudBounce.opacity = Math.min(
        0.74,
        (0.26 + 0.36 * Math.max(nixieFlareRef.current, igniteFlash)) * gentleHum,
      );
      mats.nixieSpill.opacity = Math.min(
        0.6,
        (0.17 + 0.46 * Math.max(nixieFlareRef.current * 0.85, igniteFlash)) *
          Math.max(0.25, wavePowerMul * 0.5 + 0.5) *
          gentleHum,
      );
    }

    // Under the pointer the case glows: strongly while a card is aimed at it, faintly when a click would only look closer
    const targeted = hoveredMode === 'target' && canTargetBoss;
    const inspected = hoveredMode === 'inspect' && canClickToInspect;
    caseMaterial.emissiveIntensity = targeted ? 0.62 : inspected ? 0.26 : 0;
    mats.brassBright.emissive.setHex(targeted ? 0x6b4512 : inspected ? 0x4a310e : 0x000000);
    mats.brassBright.emissiveIntensity = targeted ? 0.38 : inspected ? 0.22 : 0;
  });

  return (
    <group ref={rootGroupRef} position={ANCHOR_POSITIONS.enemyHq} scale={1.08} name="v4_2_crisis_statue">
      {/* Lightweight invisible hitbox supporting Boss Targeting, Click-to-Inspect, and Close-Up Click Absorption */}
      <mesh
        position={[0.02, 0.54, 0]}
        visible={hitboxActive}
        raycast={hitboxActive ? DEFAULT_MESH_RAYCAST : NOOP_RAYCAST}
        onClick={(e) => {
          if (canTargetBoss) {
            e.stopPropagation();
            onTargetBoss();
          } else if (canClickToInspect) {
            e.stopPropagation();
            tableLabel.hide('clock');
            onInspectEnemyHq?.();
          } else if (absorbCloseupClick) {
            e.stopPropagation();
          }
        }}
        onPointerOver={(e) => {
          if (canTargetBoss) {
            e.stopPropagation();
            isHoveredRef.current = true;
            setHoveredMode('target');
            onHoverTarget?.({ pos: ANCHOR_POSITIONS.enemyHqBeam, hostile: true });
            document.body.style.cursor = 'pointer';
          } else if (canClickToInspect) {
            e.stopPropagation();
            isHoveredRef.current = true;
            setHoveredMode('inspect');
            tableLabel.show(
              'clock',
              lang === 'en' ? `Crisis pressure ${clampedP}` : `危机压力 ${clampedP}`,
              lang === 'en'
                ? `Contained at ${targetP} or less, out of control above ${maxControlP}`
                : `不超过 ${targetP} 即化解，高于 ${maxControlP} 失控`,
            );
            document.body.style.cursor = 'pointer';
          } else if (absorbCloseupClick) {
            e.stopPropagation();
            document.body.style.cursor = 'auto';
          }
        }}
        onPointerOut={() => {
          if (isHoveredRef.current) {
            isHoveredRef.current = false;
            setHoveredMode('none');
            tableLabel.hide('clock');
            if (canTargetBoss) onHoverTarget?.(null);
            document.body.style.cursor = 'auto';
          }
        }}
      >
        <boxGeometry args={[2.12, 1.06, 0.88]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>

      {/* Soft grounded contact shadow decal beneath the 4 plinth feet */}
      <mesh
        position={[0.0, 0.002, 0]}
        rotation={[-HALF_PI, 0, 0]}
        material={mats.contactShadow}
        raycast={NOOP_RAYCAST}
      >
        <planeGeometry args={[2.28, 1.02]} />
      </mesh>

      <group ref={bodyTiltGroupRef}>
        {/* The case throws the shadow; the works sit inside that outline */}
        <mesh name="v42_statue_case" geometry={part('clock_case')} material={caseMaterial} castShadow receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_brass_aged" geometry={geos.brassAged} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_brass_bright" geometry={geos.brassBright} material={mats.brassBright} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_brass_dark" geometry={geos.brassDark} material={mats.brassDark} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_cast_iron_dark" geometry={geos.castIronDark} material={mats.castIronDark} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_steel_axles" geometry={geos.steelAxle} material={mats.steelAxle} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_nixie_ceramic" geometry={geos.ceramic} material={mats.ceramic} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh name="v42_statue_nixie_mica" geometry={geos.mica} material={mats.mica} raycast={NOOP_RAYCAST} />

        {/* Console: the pressure sign over its three lamps on the left, the stage sign on the right */}
        <mesh position={[LOWER_LEFT_CX, PLAQUE_Y, 0.3494]} material={mats.crisisPlaque} receiveShadow raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.578, 0.054]} />
        </mesh>
        <mesh position={[LOWER_RIGHT_CX, PLAQUE_Y, 0.3494]} material={mats.stagePlaque} receiveShadow raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.376, 0.054]} />
        </mesh>

        {/* Radiant 3-Stage Status Jewel LEDs (inner hot core, glossy dome, dual optical bloom) */}
        {LED_XS.map((lx, idx) => (
          <group key={idx} position={[lx, LOWER_TIER_Y, 0.351]}>
            {/* Incandescent inner hot filament core (toneMapped: false) */}
            <mesh position={[0, 0, 0.003]} rotation={[HALF_PI, 0, 0]} material={mats.ledInnerCores[idx]} renderOrder={1} raycast={NOOP_RAYCAST}>
              <sphereGeometry args={[0.0124, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            </mesh>
            {/* Outer glossy clearcoated glass jewel dome */}
            <mesh rotation={[HALF_PI, 0, 0]} material={mats.ledJewels[idx]} renderOrder={2} raycast={NOOP_RAYCAST}>
              <sphereGeometry args={[0.0192, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
            </mesh>
          </group>
        ))}
        {/* Dual-layer additive optical bloom halo (tight hot white-tinted center flare + wider vivid colored glow) */}
        <mesh
          ref={ledHaloWideRef}
          position={[LED_XS[0], LOWER_TIER_Y, 0.373]}
          material={mats.ledHaloWide}
          renderOrder={3}
          raycast={NOOP_RAYCAST}
        >
          <planeGeometry args={[0.168, 0.168]} />
        </mesh>
        <mesh
          ref={ledHaloCoreRef}
          position={[LED_XS[0], LOWER_TIER_Y, 0.376]}
          material={mats.ledHaloCore}
          renderOrder={4}
          raycast={NOOP_RAYCAST}
        >
          <planeGeometry args={[0.074, 0.074]} />
        </mesh>
        <mesh ref={ledSpillRef} position={[LED_XS[0], LOWER_TIER_Y + 0.02, 0.365]} material={mats.ledSpill} renderOrder={2} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.92, 0.42]} />
        </mesh>
        {/* The same pool lying on the parchment in front of the plinth */}
        <mesh position={[LOWER_LEFT_CX + 0.05, 0.012, 0.66]} rotation={[-HALF_PI, 0, 0]} material={mats.ledSpill} renderOrder={2} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[1.1, 0.62]} />
        </mesh>

        {/* LEFT MODULE: DETAILED MECHANICAL SOLARI SPLIT-FLAP CRISIS PRESSURE CLOCK (00..99) */}
        <mesh ref={leftMainGearRef} position={[LEFT_GEAR_X, DRUM_AXLE_Y, DRUM_AXLE_Z]} geometry={geos.mainGear} material={mats.brassBright} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh ref={leftUpperPinionRef} position={[LEFT_GEAR_X, UPPER_PINION_Y, UPPER_PINION_Z]} geometry={geos.upperPinion} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh ref={leftLowerRatchetRef} position={[LEFT_GEAR_X, LOWER_RATCHET_Y, LOWER_RATCHET_Z]} geometry={geos.lowerRatchet} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />

        <mesh ref={centerGearRef} position={[CENTER_GEAR_X, DRUM_AXLE_Y, DRUM_AXLE_Z]} geometry={geos.centerGear} material={mats.brassBright} receiveShadow raycast={NOOP_RAYCAST} />

        <mesh ref={rightMainGearRef} position={[RIGHT_GEAR_X, DRUM_AXLE_Y, DRUM_AXLE_Z]} geometry={geos.mainGear} material={mats.brassBright} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh ref={rightUpperPinionRef} position={[RIGHT_GEAR_X, UPPER_PINION_Y, UPPER_PINION_Z]} geometry={geos.upperPinion} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh ref={rightLowerIdlerRef} position={[RIGHT_GEAR_X, LOWER_RATCHET_Y, LOWER_RATCHET_Z]} geometry={geos.lowerRatchet} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />

        <mesh ref={tensPawlRef} position={[TENS_DRUM_X, 0.942, 0.246]} geometry={geos.catchPawl} material={mats.brassBright} raycast={NOOP_RAYCAST} />
        <mesh ref={onesPawlRef} position={[ONES_DRUM_X, 0.942, 0.246]} geometry={geos.catchPawl} material={mats.brassBright} raycast={NOOP_RAYCAST} />

        {/* TENS Split-Flap Drum (dense 24-blade fan + cream rims + dual overlapping leaves + moving shadow!) */}
        <group position={[TENS_DRUM_X, DRUM_AXLE_Y, DRUM_AXLE_Z]}>
          <group ref={tensStackRef}>
            <mesh geometry={geos.drumBlades} material={mats.drumBlades} receiveShadow raycast={NOOP_RAYCAST} />
            <mesh geometry={geos.drumBladeEdges} material={mats.drumBladeEdges} raycast={NOOP_RAYCAST} />
            <mesh geometry={geos.drumHubBrass} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />
          </group>
          <group position={[0, 0, FLAP_FACE_Z]}>
            <mesh position={[0, FLAP_HALF_H * 0.5, 0]} material={mats.tensStaticTop} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <mesh position={[0, -FLAP_HALF_H * 0.5, 0]} material={mats.tensStaticBottom} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <mesh ref={tensShadowRef} position={[0, -FLAP_HALF_H * 0.5, 0.0022]} material={mats.tensShadowBottom} renderOrder={2} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <group ref={tensLeaf0Ref} position={[0, 0, 0.006]} visible={false}>
              <mesh position={[0, FLAP_HALF_H * 0.5, 0.0018]} material={mats.tensLeafFronts[0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
              <mesh position={[0, FLAP_HALF_H * 0.5, -0.0018]} rotation={[Math.PI, 0, 0]} material={mats.tensLeafBacks[0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
            </group>
            <group ref={tensLeaf1Ref} position={[0, 0, 0.008]} visible={false}>
              <mesh position={[0, FLAP_HALF_H * 0.5, 0.0018]} material={mats.tensLeafFronts[1]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
              <mesh position={[0, FLAP_HALF_H * 0.5, -0.0018]} rotation={[Math.PI, 0, 0]} material={mats.tensLeafBacks[1]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
            </group>
          </group>
        </group>

        {/* ONES Split-Flap Drum (dense 24-blade fan + cream rims + dual overlapping leaves + moving shadow!) */}
        <group position={[ONES_DRUM_X, DRUM_AXLE_Y, DRUM_AXLE_Z]}>
          <group ref={onesStackRef}>
            <mesh geometry={geos.drumBlades} material={mats.drumBlades} receiveShadow raycast={NOOP_RAYCAST} />
            <mesh geometry={geos.drumBladeEdges} material={mats.drumBladeEdges} raycast={NOOP_RAYCAST} />
            <mesh geometry={geos.drumHubBrass} material={mats.brassAged} receiveShadow raycast={NOOP_RAYCAST} />
          </group>
          <group position={[0, 0, FLAP_FACE_Z]}>
            <mesh position={[0, FLAP_HALF_H * 0.5, 0]} material={mats.onesStaticTop} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <mesh position={[0, -FLAP_HALF_H * 0.5, 0]} material={mats.onesStaticBottom} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <mesh ref={onesShadowRef} position={[0, -FLAP_HALF_H * 0.5, 0.0022]} material={mats.onesShadowBottom} renderOrder={2} raycast={NOOP_RAYCAST}>
              <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
            </mesh>
            <group ref={onesLeaf0Ref} position={[0, 0, 0.006]} visible={false}>
              <mesh position={[0, FLAP_HALF_H * 0.5, 0.0018]} material={mats.onesLeafFronts[0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
              <mesh position={[0, FLAP_HALF_H * 0.5, -0.0018]} rotation={[Math.PI, 0, 0]} material={mats.onesLeafBacks[0]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
            </group>
            <group ref={onesLeaf1Ref} position={[0, 0, 0.008]} visible={false}>
              <mesh position={[0, FLAP_HALF_H * 0.5, 0.0018]} material={mats.onesLeafFronts[1]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
              <mesh position={[0, FLAP_HALF_H * 0.5, -0.0018]} rotation={[Math.PI, 0, 0]} material={mats.onesLeafBacks[1]} raycast={NOOP_RAYCAST}>
                <planeGeometry args={[FLAP_W, FLAP_HALF_H]} />
              </mesh>
            </group>
          </group>
        </group>

        <mesh ref={warnGlowRef} position={[-0.44, DRUM_AXLE_Y, 0.36]} material={mats.warnGlow} visible={false} renderOrder={5} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[1.5, 1.05]} />
        </mesh>

        {/* RIGHT MODULE: HALF-ENCLOSED ROUNDED-RECTANGLE BURROUGHS NIXIE WAVE BAY ("1 / 4") */}
        <mesh position={[0.565, 0.70, 0.30]} material={mats.nixieSpill} renderOrder={3} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[1.35, 1.25]} />
        </mesh>

        {/* Individual warm neon bounce pools nested cleanly in front of the 3 concave curved dark-iron alcoves */}
        <mesh position={[NIXIE_WAVE_X, NIXIE_DIGIT_Y, 0.078]} material={mats.shroudBounce} renderOrder={1} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.20, 0.44]} />
        </mesh>
        <mesh position={[NIXIE_SLASH_X, NIXIE_DIGIT_Y, 0.078]} material={mats.shroudBounce} renderOrder={1} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.11, 0.38]} />
        </mesh>
        <mesh position={[NIXIE_TOTAL_X, NIXIE_DIGIT_Y, 0.078]} material={mats.shroudBounce} renderOrder={1} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[0.20, 0.44]} />
        </mesh>

        {/* Tube 0 (Left): Active Current Wave Nixie Tube (1 / 2 / 3 — 3-Layer Cold-Cathode Glow + Hex Anode Mesh!) */}
        <group position={[NIXIE_WAVE_X, 0, NIXIE_Z]}>
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.ghostStackWire} material={mats.ghostWire} raycast={NOOP_RAYCAST} />
          <mesh
            ref={waveTrailMeshRef}
            position={[0, NIXIE_DIGIT_Y, 0]}
            geometry={initialWaveDigitGeoRef.current}
            material={mats.waveTrailCore}
            visible={false}
            renderOrder={1}
            raycast={NOOP_RAYCAST}
          />
          <mesh
            ref={waveCoreMeshRef}
            position={[0, NIXIE_DIGIT_Y, 0]}
            geometry={initialWaveDigitGeoRef.current}
            material={mats.waveCore}
            raycast={NOOP_RAYCAST}
          />
          <mesh
            ref={waveSheathMeshRef}
            position={[0, NIXIE_DIGIT_Y, 0]}
            geometry={initialWaveDigitGeoRef.current}
            material={mats.waveSheath}
            renderOrder={2}
            raycast={NOOP_RAYCAST}
          />
          <mesh
            ref={waveCoronaMeshRef}
            position={[0, NIXIE_DIGIT_Y, 0]}
            geometry={initialWaveDigitGeoRef.current}
            material={mats.waveCorona}
            renderOrder={2}
            raycast={NOOP_RAYCAST}
          />
          <mesh geometry={geos.anodeCageMain} material={mats.anodeMesh} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh geometry={geos.glassBulbMain} material={mats.glassBulb} renderOrder={3} raycast={NOOP_RAYCAST} />
          {isShattered && (
            <mesh rotation={[0, 0.24, 0]} geometry={geos.crackShellMain} material={mats.crackOverlay} renderOrder={4} raycast={NOOP_RAYCAST} />
          )}
          <mesh position={[0, NIXIE_DIGIT_Y, 0.056]} material={mats.waveHaze} renderOrder={4} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.28, 0.40]} />
          </mesh>
        </group>

        {/* Tube 1 (Center): Slender Neon Slash '/' Indicator Tube */}
        <group position={[NIXIE_SLASH_X, 0, NIXIE_Z]}>
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.slashWire} material={mats.staticNixieCore} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.slashWire} material={mats.staticNixieSheath} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.slashWire} material={mats.staticNixieCorona} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh geometry={geos.anodeCageSlash} material={mats.anodeMesh} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh geometry={geos.glassBulbSlash} material={mats.glassBulb} renderOrder={3} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0.038]} material={mats.slashHaze} renderOrder={4} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.16, 0.35]} />
          </mesh>
        </group>

        {/* Tube 2 (Right): how many turns the stage has */}
        <group position={[NIXIE_TOTAL_X, 0, NIXIE_Z]}>
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.ghostStackWire} material={mats.ghostWire} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.digits[turns]} material={mats.staticNixieCore} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.digits[turns]} material={mats.staticNixieSheath} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh position={[0, NIXIE_DIGIT_Y, 0]} geometry={geos.digits[turns]} material={mats.staticNixieCorona} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh geometry={geos.anodeCageMain} material={mats.anodeMesh} renderOrder={2} raycast={NOOP_RAYCAST} />
          <mesh geometry={geos.glassBulbMain} material={mats.glassBulb} renderOrder={3} raycast={NOOP_RAYCAST} />
          {isShattered && (
            <mesh rotation={[0, -0.32, 0]} geometry={geos.crackShellMain} material={mats.crackOverlay} renderOrder={4} raycast={NOOP_RAYCAST} />
          )}
          <mesh position={[0, NIXIE_DIGIT_Y, 0.056]} material={mats.totalHaze} renderOrder={4} raycast={NOOP_RAYCAST}>
            <planeGeometry args={[0.28, 0.40]} />
          </mesh>
        </group>
      </group>

      <PendingPressureHologram
        delta={silentInit ? 0 : pendingDelta}
        drop={hologramDrop}
        reducedMotion={reducedMotion}
        resetKey={silentResetKey}
      />
    </group>
  );
};
