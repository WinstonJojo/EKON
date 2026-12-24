import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { audioDirector } from '../audio/AudioDirector';

export interface HoveredTargetInfo {
  pos: [number, number, number];
  hostile: boolean;
}

export interface TargetingArc3DProps {
  active: boolean;
  originPos?: [number, number, number];
  hoveredTargetRef: React.MutableRefObject<HoveredTargetInfo | null>;
  defaultHostile?: boolean;
  reducedMotion?: boolean;
}

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_ORIGIN: [number, number, number] = [-0.1, 0.42, 2.95];

// Height calibration constants (internal to TargetingArc3D)
const ORIGIN_MIN_Y = 0.42; // Lifted clear of PlayerHQCrest3D
const DESK_HOVER_Y = 0.28; // Free desktop hover (unlocked)
const CARD_TARGET_Y = 0.26; // Locked enemy or friendly card hover plane
const BOSS_HQ_TARGET_Y = 0.72; // Locked Enemy HQ (Boss) front/top center alignment
const BOSS_Z_THRESHOLD = -1.5; // Boss HQ sits at z = -2.2 vs enemy row z = -0.8

// Sleek high-parabola ribbon + pre-allocated GPU particle stream budgets
const RIBBON_SEGMENTS = 44;
const RIBBON_VERT_COUNT = (RIBBON_SEGMENTS + 1) * 2;
const PARTICLE_COUNT = 44; // Strictly <= 48, zero per-frame allocations
const CLAW_COUNT = 4;

// Caliper claw radial tip positions (in reticle local XZ units)
const CLAW_OPEN_RADIUS = 0.365;
const CLAW_LOCKED_RADIUS = 0.185;
const CLAW_SPRING_K = 460;
const CLAW_SPRING_DAMP = 21;

// Pre-allocated static color palettes (zero per-frame hex parsing)
const PALETTE = {
  // Unlocked searching state: low-saturation warm vintage brass
  unlockedArcHostile: new THREE.Color('#B57652'),
  unlockedArcFriendly: new THREE.Color('#BCA06A'),
  unlockedHot: new THREE.Color('#E8CFA0'),
  unlockedReticle: new THREE.Color('#BDA06C'),
  unlockedClaw: new THREE.Color('#CCB17E'),

  // Locked hostile state: vivid danger crimson
  lockedHostileArc: new THREE.Color('#DF3A2E'),
  lockedHostileHot: new THREE.Color('#FF9475'),
  lockedHostileReticle: new THREE.Color('#E33F32'),
  lockedHostileClaw: new THREE.Color('#F25444'),

  // Locked friendly reinforcement state: warm sovereign gold
  lockedFriendlyArc: new THREE.Color('#E5B954'),
  lockedFriendlyHot: new THREE.Color('#FFF0BC'),
  lockedFriendlyReticle: new THREE.Color('#E6BC5C'),
  lockedFriendlyClaw: new THREE.Color('#F7D682'),
} as const;

/** Deterministic PRNG for stratified particle stream attributes */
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

/**
 * Sculpted vintage brass triangular caliper claw lying in local XZ plane.
 * Sharp tip sits at x = 0 pointing strictly inward (-X); beveled swallowtail extends to +X.
 */
function buildCaliperClawGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.0, 0.0);
  shape.lineTo(0.152, 0.068);
  shape.lineTo(0.194, 0.042);
  shape.lineTo(0.132, 0.0);
  shape.lineTo(0.194, -0.042);
  shape.lineTo(0.152, -0.068);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 1);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildRibbonGeometry(): {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  posAttr: THREE.BufferAttribute;
} {
  const positions = new Float32Array(RIBBON_VERT_COUNT * 3);
  const uvs = new Float32Array(RIBBON_VERT_COUNT * 2);
  const indices = new Uint16Array(RIBBON_SEGMENTS * 6);

  for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
    const u = i / RIBBON_SEGMENTS;
    const vi = i * 2;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 1;

    if (i < RIBBON_SEGMENTS) {
      const idx = i * 6;
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices[idx] = a;
      indices[idx + 1] = c;
      indices[idx + 2] = b;
      indices[idx + 3] = b;
      indices[idx + 4] = c;
      indices[idx + 5] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return { geometry, positions, posAttr };
}

function buildParticleGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(4311);
  const dummyPos = new Float32Array(PARTICLE_COUNT * 3);
  const phases = new Float32Array(PARTICLE_COUNT);
  const spreads = new Float32Array(PARTICLE_COUNT * 2);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const speedMuls = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    // Stratified along the arc so the stream is always cohesive without clumping
    phases[i] = (i + rand() * 0.85) / PARTICLE_COUNT;
    const angle = rand() * Math.PI * 2;
    const rad = 0.25 + Math.pow(rand(), 0.7) * 0.75;
    spreads[i * 2] = Math.cos(angle) * rad;
    spreads[i * 2 + 1] = Math.sin(angle) * rad;
    sizes[i] = 0.68 + rand() * 0.74;
    speedMuls[i] = 0.86 + rand() * 0.34;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpread', new THREE.BufferAttribute(spreads, 2));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSpeedMul', new THREE.BufferAttribute(speedMuls, 1));
  return geo;
}

function createRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uLocked: { value: 0 },
      uReducedMotion: { value: 0 },
      uColorPrimary: { value: PALETTE.unlockedArcHostile.clone() },
      uColorHot: { value: PALETTE.unlockedHot.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLocked;
      uniform float uReducedMotion;
      uniform vec3 uColorPrimary;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        float u = vUv.x;
        float distFromCenter = abs(vUv.y - 0.5) * 2.0;

        // Taper smoothly at both origin and reticle entry
        float endFade = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.935, u);

        // Dark archival ink contrast skirt + razor-sharp central filament
        float skirt = 1.0 - smoothstep(0.26, 0.98, distFromCenter);
        float coreBand = 1.0 - smoothstep(0.0, 0.36, distFromCenter);
        float hotSpine = 1.0 - smoothstep(0.0, 0.16, distFromCenter);

        // Surging chevron flow pulses along Bezier trajectory
        float flowSpeed = mix(1.35, 2.45, uLocked);
        float chevronCoord = u * 6.5 - distFromCenter * 0.22 - (uReducedMotion > 0.5 ? 0.0 : uTime * flowSpeed);
        float wave = 0.5 + 0.5 * sin(chevronCoord * 6.2831853);
        float surge = uReducedMotion > 0.5 ? 0.65 : pow(wave, 2.2);

        // Leading convergence glow right before entering the reticle
        float tipFocus = smoothstep(0.76, 0.96, u) * smoothstep(1.0, 0.96, u);

        vec3 inkContrast = uColorPrimary * 0.14;
        vec3 bodyColor = mix(inkContrast, uColorPrimary * (0.95 + 0.45 * surge), smoothstep(0.92, 0.25, distFromCenter));
        bodyColor = mix(bodyColor, uColorHot, hotSpine * (0.42 + 0.38 * surge + 0.25 * uLocked));
        bodyColor += uColorHot * (tipFocus * coreBand * (0.35 + 0.35 * uLocked));

        float alpha = (skirt * 0.36 + coreBand * (0.58 + 0.28 * surge) + hotSpine * 0.22) * endFade;
        alpha *= mix(0.76, 0.96, uLocked);
        if (alpha <= 0.004) discard;

        gl_FragColor = vec4(bodyColor, clamp(alpha, 0.0, 0.98));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createParticleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uStart: { value: new THREE.Vector3(...DEFAULT_ORIGIN) },
      uCtrl: { value: new THREE.Vector3(0, 1.5, 1.0) },
      uEnd: { value: new THREE.Vector3(0, DESK_HOVER_Y, -0.5) },
      uTime: { value: 0 },
      uSpeed: { value: 0.72 },
      uLocked: { value: 0 },
      uReducedMotion: { value: 0 },
      uPixelRatio: { value: 1 },
      uColorPrimary: { value: PALETTE.unlockedArcHostile.clone() },
      uColorHot: { value: PALETTE.unlockedHot.clone() },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute vec2 aSpread;
      attribute float aSize;
      attribute float aSpeedMul;

      uniform vec3 uStart;
      uniform vec3 uCtrl;
      uniform vec3 uEnd;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uLocked;
      uniform float uReducedMotion;
      uniform float uPixelRatio;

      varying float vLife;
      varying float vHot;

      void main() {
        float u = uReducedMotion > 0.5
          ? fract(aPhase)
          : fract(aPhase + uTime * uSpeed * aSpeedMul);

        float inv = 1.0 - u;
        vec3 curvePos = inv * inv * uStart + 2.0 * inv * u * uCtrl + u * u * uEnd;

        vec3 tang = 2.0 * inv * (uCtrl - uStart) + 2.0 * u * (uEnd - uCtrl);
        float tLen = length(tang);
        vec3 dir = tLen > 0.0001 ? tang / tLen : vec3(0.0, 0.0, -1.0);

        vec3 refUp = abs(dir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(dir, refUp));
        vec3 up = cross(right, dir);

        float envelope = sin(u * 3.14159265);
        float swirl = uReducedMotion > 0.5
          ? aPhase * 6.2831853
          : aPhase * 6.2831853 + uTime * 3.1 - u * 4.2;
        float cs = cos(swirl);
        float sn = sin(swirl);
        vec2 rotSpread = vec2(
          aSpread.x * cs - aSpread.y * sn,
          aSpread.x * sn + aSpread.y * cs
        );

        float spreadR = mix(0.078, 0.044, uLocked) * (0.22 + 0.78 * envelope);
        vec3 worldPos = curvePos + (right * rotSpread.x + up * rotSpread.y) * spreadR;

        vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float depth = max(1.2, -mvPosition.z);
        float sizeScale = mix(0.86, 1.18, uLocked) * (0.58 + 0.42 * envelope);
        gl_PointSize = clamp(aSize * sizeScale * uPixelRatio * (42.0 / depth), 2.5, 26.0);

        vLife = smoothstep(0.0, 0.11, u) * smoothstep(1.0, 0.87, u);
        vHot = fract(aPhase * 7.31);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLocked;
      uniform vec3 uColorPrimary;
      uniform vec3 uColorHot;
      varying float vLife;
      varying float vHot;

      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float r = length(p);
        if (r > 0.5) discard;

        // Crisp faceted ember spark (tight hot diamond-core + delicate aura)
        float diamond = abs(p.x) + abs(p.y);
        float core = smoothstep(0.24, 0.02, diamond);
        float halo = pow(max(0.0, 1.0 - r * 2.0), 2.1);

        vec3 col = mix(uColorPrimary, uColorHot, clamp(core * 0.85 + vHot * 0.28, 0.0, 1.0));
        float alpha = (core * 0.92 + halo * 0.52) * vLife * mix(0.72, 1.0, uLocked);
        if (alpha <= 0.005) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createVernierRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColorRing: { value: PALETTE.unlockedReticle.clone() },
      uColorHot: { value: PALETTE.unlockedHot.clone() },
      uLocked: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorRing;
      uniform vec3 uColorHot;
      uniform float uLocked;
      uniform float uPulse;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 0.99 || r < 0.36) discard;

        float angle = r > 0.0001 ? atan(p.y, p.x) : 0.0;
        float aNorm = fract(angle / 6.2831853 + 1.0);

        // Outer beveled brass bezel (r ~ 0.83..0.895) + inner vernier track (r ~ 0.69..0.715)
        float outerBand = smoothstep(0.818, 0.834, r) * (1.0 - smoothstep(0.888, 0.904, r));
        float innerTrack = smoothstep(0.684, 0.696, r) * (1.0 - smoothstep(0.714, 0.726, r));

        // 48 precision vernier graduation ticks around perimeter (every 4th medium, every 12th major)
        float tick48 = abs(fract(aNorm * 48.0 + 0.5) - 0.5);
        float fineMask = 1.0 - smoothstep(0.08, 0.16, tick48);
        float fineTicks = fineMask * smoothstep(0.742, 0.752, r) * (1.0 - smoothstep(0.826, 0.836, r));

        float tick12 = abs(fract(aNorm * 12.0 + 0.5) - 0.5);
        float medMask = 1.0 - smoothstep(0.045, 0.085, tick12);
        float medTicks = medMask * smoothstep(0.708, 0.718, r) * (1.0 - smoothstep(0.834, 0.844, r));

        // 4 major cardinal alignment indices + outer pip notches
        float tick4 = abs(fract(aNorm * 4.0 + 0.5) - 0.5);
        float majorMask = 1.0 - smoothstep(0.018, 0.036, tick4);
        float majorTicks = majorMask * smoothstep(0.650, 0.662, r) * (1.0 - smoothstep(0.935, 0.950, r));

        // Subtle segmented inner azimuth arcs (4 cardinal quadrants between diagonal 45-deg claw channels)
        float diagDist = abs(fract(aNorm * 4.0) - 0.5);
        float segGap = smoothstep(0.11, 0.16, diagDist);
        float innerArc = segGap * smoothstep(0.515, 0.528, r) * (1.0 - smoothstep(0.546, 0.560, r));

        // Brushed vintage brass directional metallic sheen
        float sheen = 0.80 + 0.20 * sin(angle * 2.0 + 0.75);

        float metalMask = clamp(
          outerBand * 0.95 +
          innerTrack * 0.62 +
          fineTicks * 0.58 +
          medTicks * 0.85 +
          majorTicks * 1.0 +
          innerArc * mix(0.45, 0.78, uLocked),
          0.0,
          1.0
        );

        // Dark etched contrast backing right behind the outer vernier band so it reads over any card
        float backing = smoothstep(0.66, 0.72, r) * (1.0 - smoothstep(0.89, 0.96, r)) * 0.42;

        float totalAlpha = max(backing, metalMask * mix(0.74, 0.95, uLocked));
        if (totalAlpha <= 0.005) discard;

        vec3 baseMetal = uColorRing * sheen;
        vec3 litMetal = mix(baseMetal, uColorHot, clamp(majorTicks * 0.55 + uPulse * 0.25, 0.0, 0.75));
        vec3 darkInk = vec3(0.035, 0.025, 0.02);
        vec3 finalCol = mix(darkInk, litMetal, smoothstep(0.05, 0.35, metalMask));

        gl_FragColor = vec4(finalCol, clamp(totalAlpha, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createClawMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColorClaw: { value: PALETTE.unlockedClaw.clone() },
      uColorHot: { value: PALETTE.unlockedHot.clone() },
      uLocked: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorClaw;
      uniform vec3 uColorHot;
      uniform float uLocked;
      varying vec3 vLocalPos;

      void main() {
        // Machined central caliper spine bevel (left/right facet contrast + glowing tip)
        float spine = 1.0 - smoothstep(0.0, 0.012, abs(vLocalPos.z));
        float facet = vLocalPos.z >= 0.0 ? 1.08 : 0.76;
        float tipGlow = 1.0 - smoothstep(0.0, 0.085, vLocalPos.x);
        float rearShade = smoothstep(0.19, 0.04, vLocalPos.x);

        // Thin dark perimeter rim along diagonal silhouette edges
        float maxEdgeZ = max(0.004, vLocalPos.x * 0.445);
        float edgeProx = abs(vLocalPos.z) / maxEdgeZ;
        float border = smoothstep(0.84, 0.98, edgeProx);

        vec3 metal = uColorClaw * facet * (0.72 + 0.32 * rearShade);
        metal = mix(metal, uColorHot, clamp(spine * 0.48 + tipGlow * (0.34 + 0.36 * uLocked), 0.0, 0.88));
        vec3 col = mix(metal, vec3(0.05, 0.03, 0.025), border * 0.65);

        float alpha = mix(0.82, 0.98, uLocked);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createCrosshairMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColorRing: { value: PALETTE.unlockedReticle.clone() },
      uColorHot: { value: PALETTE.unlockedHot.clone() },
      uLocked: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorRing;
      uniform vec3 uColorHot;
      uniform float uLocked;
      uniform float uPulse;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 0.98) discard;

        // Precision center weak-point dot
        float dotCore = 1.0 - smoothstep(0.085, 0.135, r);
        float dotCasing = (1.0 - smoothstep(0.135, 0.21, r)) * (1.0 - dotCore);

        // Delicate inner optical ring around center dot
        float innerRing = smoothstep(0.38, 0.415, r) * (1.0 - smoothstep(0.455, 0.49, r));

        // 4 interrupted cardinal crosshair hairlines (clean gap around center dot)
        float lineExtent = smoothstep(0.24, 0.30, r) * (1.0 - smoothstep(0.82, 0.92, r));
        float hLine = (1.0 - smoothstep(0.022, 0.044, abs(p.y))) * lineExtent;
        float vLine = (1.0 - smoothstep(0.022, 0.044, abs(p.x))) * lineExtent;
        float hairlines = max(hLine, vLine);

        // Subtle dark hairline casing for crisp contrast on bright parchment cards
        float hCase = (1.0 - smoothstep(0.044, 0.085, abs(p.y))) * lineExtent;
        float vCase = (1.0 - smoothstep(0.044, 0.085, abs(p.x))) * lineExtent;
        float casing = clamp(max(max(hCase, vCase), dotCasing) * 0.48, 0.0, 0.48);

        float fg = clamp(dotCore + hairlines * 0.92 + innerRing * mix(0.42, 0.76, uLocked), 0.0, 1.0);
        float alpha = max(casing * mix(0.6, 0.9, uLocked), fg * mix(0.76, 0.98, uLocked));
        if (alpha <= 0.005) discard;

        vec3 fgCol = mix(uColorRing, uColorHot, clamp(dotCore * 0.78 + uPulse * 0.28 + uLocked * 0.22, 0.0, 0.92));
        vec3 col = mix(vec3(0.04, 0.025, 0.02), fgCol, smoothstep(0.05, 0.35, fg));

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Vintage Brass Precision Targeting Arc & Reticle (`TargetingArc3D`):
 * - Zero occlusion/clipping across raised cards, taunt iron bars, and Enemy HQ box
 *   via `depthTest: false`, `depthWrite: false`, and strict `renderOrder` layers (20..24).
 * - Internal target-surface height calibration: origin y=0.42 (clear of PlayerHQCrest3D),
 *   free desk hover y=0.28, locked card y=0.26, locked Enemy HQ (Boss) y=0.72.
 * - Single-draw sleek high-parabola flow ribbon (`renderOrder=20`) + GPU `<points>` particle
 *   stream (`renderOrder=21`, 44 pre-allocated points) + vintage brass vernier caliper reticle
 *   (`renderOrder=22..24`) with crisp damped mechanical claw snap on lock.
 * - Zero per-frame heap allocations, zero real-time lights, full `reducedMotion` parity.
 */
export const TargetingArc3D: React.FC<TargetingArc3DProps> = ({
  active,
  originPos = DEFAULT_ORIGIN,
  hoveredTargetRef,
  defaultHostile = true,
  reducedMotion = false,
}) => {
  const { camera, pointer } = useThree();

  const groupRef = useRef<THREE.Group>(null);
  const reticleGroupRef = useRef<THREE.Group>(null);
  const reticleSpinRef = useRef<THREE.Group>(null);
  const clawMeshRef = useRef<THREE.InstancedMesh>(null);

  // Pre-allocated scratch math (strictly zero GC churn inside useFrame)
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const deskPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -DESK_HOVER_Y), []);
  const rawHit = useMemo(() => new THREE.Vector3(0, DESK_HOVER_Y, -0.5), []);
  const smoothEnd = useMemo(() => new THREE.Vector3(0, DESK_HOVER_Y, -0.5), []);
  const startVec = useMemo(
    () => new THREE.Vector3(originPos[0], Math.max(ORIGIN_MIN_Y, originPos[1]), originPos[2]),
    [originPos],
  );
  const ctrlVec = useMemo(() => new THREE.Vector3(), []);
  const ptA = useMemo(() => new THREE.Vector3(), []);
  const tangent = useMemo(() => new THREE.Vector3(), []);
  const viewDir = useMemo(() => new THREE.Vector3(), []);
  const sideVec = useMemo(() => new THREE.Vector3(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Pre-allocated live color accumulators
  const arcColorCurrent = useMemo(() => PALETTE.unlockedArcHostile.clone(), []);
  const hotColorCurrent = useMemo(() => PALETTE.unlockedHot.clone(), []);
  const ringColorCurrent = useMemo(() => PALETTE.unlockedReticle.clone(), []);
  const clawColorCurrent = useMemo(() => PALETTE.unlockedClaw.clone(), []);

  // Mutable animation state refs (zero allocations per frame)
  const lastLockRef = useRef({ active: false, x: 0, z: 0, hostile: false });
  const clawRadiusRef = useRef(CLAW_OPEN_RADIUS);
  const clawVelRef = useRef(0);
  const vernierAngleRef = useRef(0);
  const lockBlendRef = useRef(0);
  const reticleScaleRef = useRef(0.88);
  const bossTiltRef = useRef(0);

  const resources = useMemo(() => {
    const ribbon = buildRibbonGeometry();
    const ribbonMat = createRibbonMaterial();
    const particleGeo = buildParticleGeometry();
    const particleMat = createParticleMaterial();

    // Graduated brass outer vernier ring plane (radius ~0.62 -> outer bezel ~0.55)
    const vernierGeo = new THREE.PlaneGeometry(1.24, 1.24);
    vernierGeo.rotateX(-Math.PI / 2);
    const vernierMat = createVernierRingMaterial();

    // 4 symmetric sculpted caliper claws
    const clawGeo = buildCaliperClawGeometry();
    const clawMat = createClawMaterial();

    // Crisp center crosshair & weak-point dot plane (diameter 0.38 -> crosshair radius ~0.175)
    const crosshairGeo = new THREE.PlaneGeometry(0.38, 0.38);
    crosshairGeo.rotateX(-Math.PI / 2);
    const crosshairMat = createCrosshairMaterial();

    return {
      ribbonGeo: ribbon.geometry,
      ribbonPositions: ribbon.positions,
      ribbonPosAttr: ribbon.posAttr,
      ribbonMat,
      particleGeo,
      particleMat,
      vernierGeo,
      vernierMat,
      clawGeo,
      clawMat,
      crosshairGeo,
      crosshairMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.ribbonGeo.dispose();
      resources.ribbonMat.dispose();
      resources.particleGeo.dispose();
      resources.particleMat.dispose();
      resources.vernierGeo.dispose();
      resources.vernierMat.dispose();
      resources.clawGeo.dispose();
      resources.clawMat.dispose();
      resources.crosshairGeo.dispose();
      resources.crosshairMat.dispose();
    };
  }, [resources]);

  useEffect(() => {
    if (!active) {
      lastLockRef.current.active = false;
      clawRadiusRef.current = CLAW_OPEN_RADIUS;
      clawVelRef.current = 0;
      lockBlendRef.current = 0;
      reticleScaleRef.current = 0.88;
      bossTiltRef.current = 0;
    } else {
      smoothEnd.set(originPos[0], DESK_HOVER_Y, originPos[2] - 1.6);
    }
  }, [active, originPos, smoothEnd]);

  useFrame(({ clock, gl }, rawDelta) => {
    const grp = groupRef.current;
    if (!grp) return;
    if (!active) {
      grp.visible = false;
      return;
    }
    grp.visible = true;

    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    startVec.set(originPos[0], Math.max(ORIGIN_MIN_Y, originPos[1]), originPos[2]);

    const locked = hoveredTargetRef.current;
    const prevLock = lastLockRef.current;
    const isBossTarget = Boolean(locked && locked.pos[2] <= BOSS_Z_THRESHOLD);

    // Detect fresh lock acquisition or target switch without allocating strings
    const lockChanged = locked
      ? !prevLock.active ||
        Math.abs(locked.pos[0] - prevLock.x) > 0.01 ||
        Math.abs(locked.pos[2] - prevLock.z) > 0.01 ||
        locked.hostile !== prevLock.hostile
      : false;

    if (locked) {
      if (lockChanged) {
        audioDirector.playTargetLock();
        if (reducedMotion) {
          clawRadiusRef.current = CLAW_LOCKED_RADIUS;
          clawVelRef.current = 0;
        } else {
          // Crisp mechanical cock-and-snap inward impulse on every fresh lock
          clawRadiusRef.current = Math.max(clawRadiusRef.current, CLAW_LOCKED_RADIUS + 0.14);
          clawVelRef.current = -2.45;
        }
      }
      prevLock.active = true;
      prevLock.x = locked.pos[0];
      prevLock.z = locked.pos[2];
      prevLock.hostile = locked.hostile;

      // Internal target-surface height calibration (Boss HQ y=0.72, card target y=0.26)
      const calibratedY = isBossTarget ? BOSS_HQ_TARGET_Y : CARD_TARGET_Y;
      rawHit.set(locked.pos[0], calibratedY, locked.pos[2]);
    } else {
      prevLock.active = false;
      raycaster.setFromCamera(pointer, camera);
      if (raycaster.ray.intersectPlane(deskPlane, rawHit)) {
        rawHit.x = THREE.MathUtils.clamp(rawHit.x, -4.8, 5.2);
        rawHit.z = THREE.MathUtils.clamp(rawHit.z, -3.1, 2.75);
        rawHit.y = DESK_HOVER_Y;
      } else {
        rawHit.set(-0.1, DESK_HOVER_Y, -0.5);
      }
    }

    const followLambda = reducedMotion ? 60 : locked ? 28 : 22;
    const followK = 1 - Math.exp(-followLambda * dt);
    smoothEnd.lerp(rawHit, followK);

    // Smoothly blend lock state and semantic color palettes
    const lockTarget = locked ? 1 : 0;
    lockBlendRef.current = THREE.MathUtils.lerp(
      lockBlendRef.current,
      lockTarget,
      1 - Math.exp(-(reducedMotion ? 50 : 18) * dt),
    );
    const lockBlend = lockBlendRef.current;

    const isHostile = locked ? locked.hostile : defaultHostile;
    const targetArcCol = locked
      ? isHostile
        ? PALETTE.lockedHostileArc
        : PALETTE.lockedFriendlyArc
      : isHostile
        ? PALETTE.unlockedArcHostile
        : PALETTE.unlockedArcFriendly;
    const targetHotCol = locked
      ? isHostile
        ? PALETTE.lockedHostileHot
        : PALETTE.lockedFriendlyHot
      : PALETTE.unlockedHot;
    const targetRingCol = locked
      ? isHostile
        ? PALETTE.lockedHostileReticle
        : PALETTE.lockedFriendlyReticle
      : PALETTE.unlockedReticle;
    const targetClawCol = locked
      ? isHostile
        ? PALETTE.lockedHostileClaw
        : PALETTE.lockedFriendlyClaw
      : PALETTE.unlockedClaw;

    const colorK = 1 - Math.exp(-(reducedMotion ? 50 : 18) * dt);
    arcColorCurrent.lerp(targetArcCol, colorK);
    hotColorCurrent.lerp(targetHotCol, colorK);
    ringColorCurrent.lerp(targetRingCol, colorK);
    clawColorCurrent.lerp(targetClawCol, colorK);

    // High-parabola quadratic Bezier control point arching cleanly above cards and instruments
    const dist = startVec.distanceTo(smoothEnd);
    const arcLift = THREE.MathUtils.clamp(0.95 + dist * 0.18, 0.85, 1.95);
    ctrlVec.lerpVectors(startVec, smoothEnd, 0.46);
    ctrlVec.y = Math.max(startVec.y, smoothEnd.y) + arcLift;

    // 1. Update single-draw sleek camera-facing flow ribbon (`renderOrder = 20`)
    const positions = resources.ribbonPositions;
    const baseHalfW = THREE.MathUtils.lerp(0.052, 0.068, lockBlend);
    for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
      const u = i / RIBBON_SEGMENTS;
      const inv = 1 - u;

      ptA.set(
        inv * inv * startVec.x + 2 * inv * u * ctrlVec.x + u * u * smoothEnd.x,
        inv * inv * startVec.y + 2 * inv * u * ctrlVec.y + u * u * smoothEnd.y,
        inv * inv * startVec.z + 2 * inv * u * ctrlVec.z + u * u * smoothEnd.z,
      );

      // Exact analytic derivative tangent
      tangent.set(
        2 * inv * (ctrlVec.x - startVec.x) + 2 * u * (smoothEnd.x - ctrlVec.x),
        2 * inv * (ctrlVec.y - startVec.y) + 2 * u * (smoothEnd.y - ctrlVec.y),
        2 * inv * (ctrlVec.z - startVec.z) + 2 * u * (smoothEnd.z - ctrlVec.z),
      );

      viewDir.subVectors(camera.position, ptA);
      sideVec.crossVectors(tangent, viewDir);
      if (sideVec.lengthSq() > 1e-8) {
        sideVec.normalize();
      } else {
        sideVec.set(1, 0, 0);
      }

      const taper = Math.sin(Math.pow(u, 0.72) * Math.PI);
      const halfW = baseHalfW * (0.16 + 0.84 * taper);

      const baseIdx = i * 6;
      positions[baseIdx] = ptA.x - sideVec.x * halfW;
      positions[baseIdx + 1] = ptA.y - sideVec.y * halfW;
      positions[baseIdx + 2] = ptA.z - sideVec.z * halfW;
      positions[baseIdx + 3] = ptA.x + sideVec.x * halfW;
      positions[baseIdx + 4] = ptA.y + sideVec.y * halfW;
      positions[baseIdx + 5] = ptA.z + sideVec.z * halfW;
    }
    resources.ribbonPosAttr.needsUpdate = true;

    const rUniforms = resources.ribbonMat.uniforms;
    rUniforms.uTime.value = t;
    rUniforms.uLocked.value = lockBlend;
    rUniforms.uReducedMotion.value = reducedMotion ? 1 : 0;
    (rUniforms.uColorPrimary.value as THREE.Color).copy(arcColorCurrent);
    (rUniforms.uColorHot.value as THREE.Color).copy(hotColorCurrent);

    // 2. Update GPU particle flow stream uniforms (`renderOrder = 21`)
    const pUniforms = resources.particleMat.uniforms;
    (pUniforms.uStart.value as THREE.Vector3).copy(startVec);
    (pUniforms.uCtrl.value as THREE.Vector3).copy(ctrlVec);
    (pUniforms.uEnd.value as THREE.Vector3).copy(smoothEnd);
    pUniforms.uTime.value = t;
    pUniforms.uSpeed.value = THREE.MathUtils.lerp(0.68, 1.22, lockBlend);
    pUniforms.uLocked.value = lockBlend;
    pUniforms.uReducedMotion.value = reducedMotion ? 1 : 0;
    pUniforms.uPixelRatio.value = gl.getPixelRatio();
    (pUniforms.uColorPrimary.value as THREE.Color).copy(arcColorCurrent);
    (pUniforms.uColorHot.value as THREE.Color).copy(hotColorCurrent);

    // 3. Update Vintage Brass Precision Reticle (`renderOrder = 22..24`)
    const desiredClawR = locked ? CLAW_LOCKED_RADIUS : CLAW_OPEN_RADIUS;
    if (reducedMotion) {
      clawRadiusRef.current = desiredClawR;
      clawVelRef.current = 0;
    } else {
      // Crisp damped harmonic mechanical spring for caliper claw snap-in & bounce
      const force = (desiredClawR - clawRadiusRef.current) * CLAW_SPRING_K;
      clawVelRef.current += (force - clawVelRef.current * CLAW_SPRING_DAMP) * dt;
      clawRadiusRef.current = THREE.MathUtils.clamp(
        clawRadiusRef.current + clawVelRef.current * dt,
        0.11,
        0.44,
      );
    }

    // Unlocked: slow searching brass rotation; Locked: snap cleanly to cardinal/45-deg lock detent
    if (reducedMotion) {
      vernierAngleRef.current = 0;
    } else if (locked) {
      const quarter = Math.PI * 0.5;
      const nearestDetent = Math.round(vernierAngleRef.current / quarter) * quarter;
      vernierAngleRef.current = THREE.MathUtils.lerp(
        vernierAngleRef.current,
        nearestDetent,
        1 - Math.exp(-16 * dt),
      );
    } else {
      vernierAngleRef.current += dt * 0.52;
    }

    const desiredScale = locked ? (isBossTarget ? 1.14 : 1.0) : 0.88;
    reticleScaleRef.current = THREE.MathUtils.lerp(
      reticleScaleRef.current,
      desiredScale,
      1 - Math.exp(-(reducedMotion ? 50 : 18) * dt),
    );
    const desiredTilt = isBossTarget ? 0.32 : 0.0;
    bossTiltRef.current = THREE.MathUtils.lerp(
      bossTiltRef.current,
      desiredTilt,
      1 - Math.exp(-(reducedMotion ? 50 : 14) * dt),
    );

    const pulse = !reducedMotion && locked ? 0.5 + 0.5 * Math.sin(t * 7.2) : 0;

    if (reticleGroupRef.current) {
      reticleGroupRef.current.position.copy(smoothEnd);
      reticleGroupRef.current.rotation.set(bossTiltRef.current, 0, 0);
      const lockBreath = !reducedMotion && locked ? 1 + 0.022 * Math.sin(t * 7.2) : 1;
      reticleGroupRef.current.scale.setScalar(reticleScaleRef.current * lockBreath);
    }

    if (reticleSpinRef.current) {
      reticleSpinRef.current.rotation.y = vernierAngleRef.current;
    }

    // Update 4 symmetric triangular caliper claw matrices (zero allocations)
    if (clawMeshRef.current) {
      const tipR = clawRadiusRef.current;
      const clawScale = THREE.MathUtils.lerp(0.92, 1.08, lockBlend);
      for (let i = 0; i < CLAW_COUNT; i++) {
        const angle = Math.PI * 0.25 + i * (Math.PI * 0.5);
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        dummy.position.set(ca * tipR, 0, -sa * tipR);
        dummy.rotation.set(0, angle, 0);
        dummy.scale.set(clawScale, 1, clawScale);
        dummy.updateMatrix();
        clawMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      clawMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    const vUniforms = resources.vernierMat.uniforms;
    (vUniforms.uColorRing.value as THREE.Color).copy(ringColorCurrent);
    (vUniforms.uColorHot.value as THREE.Color).copy(hotColorCurrent);
    vUniforms.uLocked.value = lockBlend;
    vUniforms.uPulse.value = pulse;

    const cUniforms = resources.clawMat.uniforms;
    (cUniforms.uColorClaw.value as THREE.Color).copy(clawColorCurrent);
    (cUniforms.uColorHot.value as THREE.Color).copy(hotColorCurrent);
    cUniforms.uLocked.value = lockBlend;

    const xUniforms = resources.crosshairMat.uniforms;
    (xUniforms.uColorRing.value as THREE.Color).copy(ringColorCurrent);
    (xUniforms.uColorHot.value as THREE.Color).copy(hotColorCurrent);
    xUniforms.uLocked.value = lockBlend;
    xUniforms.uPulse.value = pulse;
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Single-draw sleek high-parabola flow ribbon */}
      <mesh
        geometry={resources.ribbonGeo}
        material={resources.ribbonMat}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
        renderOrder={20}
      />

      {/* Pre-allocated GPU particle flow stream along Bezier trajectory (44 points) */}
      <points
        geometry={resources.particleGeo}
        material={resources.particleMat}
        frustumCulled={false}
        raycast={NOOP_RAYCAST}
        renderOrder={21}
      />

      {/* Vintage Brass Precision Target Reticle (always visible while targeting: searching -> snapped lock) */}
      <group ref={reticleGroupRef}>
        <group ref={reticleSpinRef}>
          {/* Graduated brass outer vernier ring */}
          <mesh
            geometry={resources.vernierGeo}
            material={resources.vernierMat}
            frustumCulled={false}
            raycast={NOOP_RAYCAST}
            renderOrder={22}
          />

          {/* 4 symmetric triangular caliper claws */}
          <instancedMesh
            ref={clawMeshRef}
            args={[resources.clawGeo, resources.clawMat, CLAW_COUNT]}
            frustumCulled={false}
            raycast={NOOP_RAYCAST}
            renderOrder={23}
          />
        </group>

        {/* Subtle center weak-point crosshair dot & interrupted hairlines */}
        <mesh
          geometry={resources.crosshairGeo}
          material={resources.crosshairMat}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
          renderOrder={24}
        />
      </group>
    </group>
  );
};
