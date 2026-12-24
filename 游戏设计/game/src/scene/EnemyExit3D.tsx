import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PracticeView } from '../data/practiceDesk';
import type { EnemyRole, KillVariant, LanguageMode } from '../engine/types';
import type { EnemyExit } from '../sequencer/types';
import { getOrCreateCardTexture } from './CardTextureCache';
import { getParticleSystem, type EnemyDissolveMode } from './fx/ParticleSystem3D';

type Props = {
  effect: EnemyExit;
  lang: LanguageMode;
  practice?: PracticeView;
  reducedMotion?: boolean;
};

type ExtendedEnemyExit = EnemyExit & {
  holdMs?: number;
  animDurationMs?: number;
};

const CARD_W = 1.04;
const CARD_H = 1.54;
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

function resolveDeathVfxMode(variant: KillVariant, role?: EnemyRole): EnemyDissolveMode {
  if (variant === 'boss_shatter') return 'boss_shatter';
  if (variant === 'overkill') return 'overkill';
  if (variant === 'multi_sweep') return 'multi_sweep';
  if (variant === 'chain_break') {
    if (role === 'booster') return 'chain_booster';
    if (role === 'spawner') return 'chain_spawner';
    return 'chain_guard';
  }
  return 'precision';
}

/** Dissolve pattern index and burn-line colour for each cause of death. */
const DISSOLVE_STYLE: Record<EnemyDissolveMode, { pattern: number; edge: string; heat: number }> = {
  precision: { pattern: 0, edge: '#E9CF98', heat: 0.8 },
  overkill: { pattern: 1, edge: '#FF6A24', heat: 1.6 },
  chain_guard: { pattern: 2, edge: '#C79A5C', heat: 0.6 },
  chain_booster: { pattern: 3, edge: '#E27A4A', heat: 1.1 },
  chain_spawner: { pattern: 4, edge: '#B4567C', heat: 0.9 },
  multi_sweep: { pattern: 5, edge: '#F4C45A', heat: 1.3 },
  boss_shatter: { pattern: 6, edge: '#FFE39A', heat: 1.7 },
};

interface TimingPhases {
  impactMs: number;
  activeDurMs: number;
  activeAfter: number;
}

/**
 * Synchronizes contact/detonation strictly to `effect.impactRatio` while separating
 * the main physical destruction window (`activeAfter`) from any trailing post-death
 * settle hold so the closeup remains vivid and readable for ~0.5s.
 */
function computeTimingPhases(
  elapsedMs: number,
  effect: EnemyExit,
  reducedMotion?: boolean,
): TimingPhases {
  const ext = effect as ExtendedEnemyExit;
  const totalDur = Math.max(360, effect.durationMs);
  const impactU = THREE.MathUtils.clamp(
    effect.impactRatio ?? (reducedMotion ? 0.14 : 0.24),
    0.05,
    0.55,
  );
  const impactMs = totalDur * impactU;

  let activeDurMs: number;
  if (typeof ext.animDurationMs === 'number' && ext.animDurationMs > 0) {
    activeDurMs = THREE.MathUtils.clamp(
      ext.animDurationMs,
      Math.min(totalDur, impactMs + 200),
      totalDur,
    );
  } else if (typeof ext.holdMs === 'number' && ext.holdMs > 0) {
    activeDurMs = THREE.MathUtils.clamp(
      totalDur - ext.holdMs,
      Math.min(totalDur, impactMs + 200),
      totalDur,
    );
  } else if (totalDur >= 950) {
    const minusHold = Math.max(380, totalDur - 500);
    activeDurMs = THREE.MathUtils.clamp(
      minusHold,
      Math.min(totalDur * 0.72, Math.max(impactMs + 260, totalDur * 0.62)),
      totalDur * 0.74,
    );
  } else {
    activeDurMs = totalDur;
  }

  const activeSpan = Math.max(160, activeDurMs - impactMs);
  const activeAfter =
    elapsedMs <= impactMs ? 0 : THREE.MathUtils.clamp((elapsedMs - impactMs) / activeSpan, 0, 1);

  return { impactMs, activeDurMs, activeAfter };
}

const DISSOLVE_VERTEX = /* glsl */ `
  uniform float uProgress;
  uniform float uPattern;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    if (uPattern > 3.5 && uPattern < 4.5) {
      // Spawner core: the sheet twists and shrinks into its own centre.
      float r = length(p.xz);
      float a = uProgress * uProgress * 2.6 * (1.0 - min(1.0, r));
      p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz * (1.0 - 0.72 * uProgress * uProgress);
    } else if (uPattern > 0.5 && uPattern < 1.5) {
      p.y += uProgress * 0.24 * (1.0 - min(1.0, length(p.xz)));
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const DISSOLVE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uProgress;
  uniform float uPattern;
  uniform float uHeat;
  uniform float uCalm;
  uniform vec3 uEdge;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.54); }
  float noise(vec2 p) {
    vec2 q = floor(p), d = fract(p);
    d = d * d * (3.0 - 2.0 * d);
    return mix(mix(hash(q), hash(q + vec2(1, 0)), d.x),
               mix(hash(q + vec2(0, 1)), hash(q + vec2(1)), d.x), d.y);
  }

  // 0 = burns first, 1 = burns last. vUv.y = 0 is the card edge nearest the player.
  float burnOrder(vec2 uv) {
    vec2 c = uv - 0.5;
    if (uPattern < 0.5) return abs(c.x + c.y) * 1.02;                       // precision: diagonal seam
    if (uPattern < 1.5) return length(c * vec2(1.0, 1.25)) * 1.28;          // overkill: crater from the centre
    if (uPattern < 2.5) return uv.y * 0.95;                                 // guard: from the barrier edge
    if (uPattern < 3.5) return 0.86 - abs(sin(length(c) * 15.0)) * 0.6;     // booster: concentric aura rings
    if (uPattern < 4.5) return 1.0 - length(c) * 1.35;                      // spawner: rim into the core
    if (uPattern < 5.5) return uv.x * 0.95;                                 // sweep: blade direction
    return hash(floor(uv * vec2(7.0, 10.0))) * 0.9;                         // boss shatter: plates
  }

  void main() {
    vec3 ink = texture2D(uMap, vec2(vUv.x, 1.0 - vUv.y)).rgb;
    if (uCalm > 0.5) {
      float a = 1.0 - smoothstep(0.08, 0.94, uProgress);
      if (a <= 0.01) discard;
      gl_FragColor = vec4(ink * mix(1.0, 0.6, uProgress), a);
      #include <colorspace_fragment>
      return;
    }
    float order = clamp(burnOrder(vUv), 0.0, 1.0) * 0.8 + noise(vUv * 13.0) * 0.16 + noise(vUv * 38.0) * 0.06;
    float left = order - uProgress * 1.12;
    if (left < 0.0) discard;
    float lip = 1.0 - smoothstep(0.0, 0.05, left);
    float char_ = 1.0 - smoothstep(0.02, 0.16, left);
    vec3 col = mix(ink, vec3(0.05, 0.035, 0.028), char_ * 0.85);
    col += uEdge * lip * uHeat;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export function createDissolveMaterial(face: THREE.Texture, mode: EnemyDissolveMode, calm: boolean): THREE.ShaderMaterial {
  const style = DISSOLVE_STYLE[mode];
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: face },
      uProgress: { value: 0 },
      uPattern: { value: style.pattern },
      uHeat: { value: style.heat },
      uCalm: { value: calm ? 1 : 0 },
      uEdge: { value: new THREE.Color(style.edge) },
    },
    vertexShader: DISSOLVE_VERTEX,
    fragmentShader: DISSOLVE_FRAGMENT,
    transparent: calm,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/**
 * Enemy card leaving the board. The card face dissolves in one shader plane and every loose piece
 * (sparks, scraps, ash, rings) comes from the shared particle system, so an exit costs two draw calls.
 */
export function EnemyExit3D({ effect, lang, practice, reducedMotion }: Props) {
  const meshRef = useRef<THREE.Mesh>(null);
  const elapsedRef = useRef(0);
  const emittedRef = useRef(false);
  const practiceFace = practice?.faces[effect.cardId];
  const mode = resolveDeathVfxMode(effect.killVariant ?? 'precision', effect.killedRole);

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(CARD_W, CARD_H, 10, 14);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const material = useMemo(() => {
    const face = getOrCreateCardTexture({ cardId: effect.cardId, lang, hp: 0, incapacitated: true, practiceFace });
    return createDissolveMaterial(face, mode, Boolean(reducedMotion));
  }, [effect.cardId, lang, practiceFace, mode, reducedMotion]);

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    elapsedRef.current = 0;
    emittedRef.current = false;
  }, [effect.nonce]);

  useFrame((_, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    elapsedRef.current += Math.min(rawDelta, 0.05) * 1000;
    const { impactMs, activeDurMs, activeAfter } = computeTimingPhases(
      elapsedRef.current,
      effect,
      reducedMotion,
    );
    // BattlefieldSlots owns the card until the impact frame, then this plane takes over in place.
    const active = elapsedRef.current >= impactMs - 14 && activeAfter < 0.99;
    mesh.visible = active;
    material.uniforms.uProgress.value = activeAfter;
    if (active && !emittedRef.current) {
      emittedRef.current = true;
      if (!reducedMotion) {
        getParticleSystem().enemyDissolve(
          effect.origin,
          mode,
          activeDurMs - impactMs,
          effect.sweepIndex ?? 0,
        );
      }
    }
  });

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      position={[effect.origin[0], effect.origin[1] + 0.022, effect.origin[2]]}
      visible={false}
      raycast={NOOP_RAYCAST}
      renderOrder={6}
    />
  );
}
