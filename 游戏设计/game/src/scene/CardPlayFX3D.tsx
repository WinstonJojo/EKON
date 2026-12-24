import type { PracticeView } from '../data/practiceDesk';
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LanguageMode } from '../engine/types';
import { getOrCreateCardTexture } from './CardTextureCache';
import { getParticleSystem, type Vec3Tuple } from './fx/ParticleSystem3D';
import type {
  CardActivationTone,
  CardActivationTrigger,
  CardExitTrigger,
  CardFlightStyle,
  CardFlightTrigger,
  CardLandingKind,
  ConduitArcTrigger,
  DustBurstMode,
  DustBurstTrigger,
  FloatingNumberTone,
  FloatingNumberTrigger,
  PaperShatterTrigger,
  ParticleBurst,
  ShieldFortifyTrigger,
  ShieldRippleTrigger,
} from '../sequencer/types';

export type { CardFlightTrigger, DustBurstTrigger, PaperShatterTrigger };

export interface CardPlayFX3DProps {
  practice?: PracticeView;
  lang: LanguageMode;
  flight: CardFlightTrigger | null;
  cardExit?: CardExitTrigger | null;
  dustBurst: DustBurstTrigger | null;
  paperShatter: PaperShatterTrigger | null;
  conduitArcs?: ConduitArcTrigger[];
  shieldRipple?: ShieldRippleTrigger | null;
  shieldFortify?: ShieldFortifyTrigger | null;
  cardActivations?: CardActivationTrigger[];
  particleBursts?: ParticleBurst[];
  floatingNumbers?: FloatingNumberTrigger[];
  reducedMotion?: boolean;
  sceneResetKey?: string;
  hitstopNonce?: number;
  hitstopDurationMs?: number;
}

function resolveActivationColors(tone: CardActivationTone): { ring: string; mote: string } {
  switch (tone) {
    case 'emerald':
      return { ring: '#6FD4A4', mote: '#BDF5D8' };
    case 'prussian':
      return { ring: '#69B0E6', mote: '#C2E3FA' };
    case 'ivory':
      return { ring: '#F2D696', mote: '#FFF3D1' };
    case 'crimson':
      return { ring: '#EB8350', mote: '#FFD19C' };
    case 'gold':
    default:
      return { ring: '#F0C764', mote: '#FFEBB0' };
  }
}

const FONT_SONGTI =
  '"Songti SC", "STSong", "Noto Serif SC", "Kaiti SC", "Times New Roman", Georgia, serif';

const FONT_STENCIL = '"DIN Condensed", "Arial Narrow", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif';
const FLOAT_INK: Record<FloatingNumberTone, string> = {
  damage: '#ff5b45',
  stat_loss: '#ff5b45',
  boss_up: '#ff5b45',
  stat_gain: '#ffc56a',
  boss_down: '#ffc56a',
  shield: '#bfe3cf',
  intl: '#a9d3f2',
};

/** A figure over whatever changed, no plate behind it. What the thing itself already says is left out; other words stay small. */
function createFloatingNumberTexture(
  text: string,
  tone: FloatingNumberTone,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const [, words, figure] = /^(.*?)\s*([+-]\d+)?$/.exec(text) ?? [text, text, undefined];
    const big = (size: number) => `800 ${size}px ${FONT_STENCIL}`;
    let wordSize = figure ? 40 : 58;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = big(108);
    const figureWidth = figure ? ctx.measureText(figure).width : 0;
    ctx.font = big(wordSize);
    const gap = words && figure ? 14 : 0;
    while (wordSize > 24 && ctx.measureText(words).width + gap + figureWidth > 480) {
      wordSize -= 2;
      ctx.font = big(wordSize);
    }
    const wordWidth = words ? ctx.measureText(words).width : 0;
    let x = 256 - (wordWidth + gap + figureWidth) / 2;
    const write = (part: string, size: number, y: number) => {
      ctx.font = big(size);
      ctx.strokeStyle = 'rgba(8, 4, 3, 0.9)';
      ctx.lineWidth = Math.max(8, size * 0.13);
      ctx.strokeText(part, x, y);
      ctx.fillStyle = FLOAT_INK[tone];
      ctx.fillText(part, x, y);
    };
    if (words) {
      write(words, wordSize, figure ? 82 : 66);
      x += wordWidth + gap;
    }
    if (figure) write(figure, 108, 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** How long a figure stays up */
const FLOAT_SEC = 1;

const FloatingNumberSprite: React.FC<{ item: FloatingNumberTrigger }> = ({ item }) => {
  const spriteRef = useRef<THREE.Sprite>(null);
  const matRef = useRef<THREE.SpriteMaterial>(null);
  const elapsedRef = useRef(0);

  const tex = useMemo(
    () => createFloatingNumberTexture(item.text, item.tone),
    [item.text, item.tone],
  );

  useEffect(() => {
    return () => tex.dispose();
  }, [tex]);

  const isLoss = item.tone === 'damage' || item.tone === 'stat_loss' || item.tone === 'boss_up';

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    elapsedRef.current += dt;
    const u = Math.min(1, elapsedRef.current / FLOAT_SEC);

    if (spriteRef.current) {
      // Punchy elastic pop-in (0.40 -> 1.28 overshoot -> 1.0 settled) with generous readable hang time
      let pop: number;
      if (u < 0.12) {
        const p = u / 0.12;
        pop = 0.4 + (1 - Math.pow(1 - p, 3)) * 0.88;
      } else if (u < 0.28) {
        const p = (u - 0.12) / 0.16;
        pop = 1.28 - Math.sin(p * Math.PI * 0.5) * 0.28;
      } else {
        pop = 1.0 - Math.max(0, (u - 0.74) / 0.26) * 0.08;
      }
      const yOffset = isLoss
        ? 0.3 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5) - Math.max(0, u - 0.48) * 0.36
        : (1 - Math.pow(1 - u, 2.2)) * 0.82;
      spriteRef.current.position.set(item.pos[0], item.pos[1] + yOffset, item.pos[2]);
      spriteRef.current.scale.set(2.26 * pop, 0.58 * pop, 1);
    }
    if (matRef.current) {
      matRef.current.opacity = u < 0.75 ? 1.0 : Math.max(0, (1 - u) / 0.25);
    }
  });

  return (
    <sprite ref={spriteRef} position={item.pos} scale={[2.05, 0.52, 1]} renderOrder={10}>
      <spriteMaterial
        ref={matRef}
        map={tex}
        transparent
        depthTest={false}
        depthWrite={false}
      />
    </sprite>
  );
};

function resolveDustColor(mode: DustBurstMode | undefined, fallbackColor?: string): string {
  if (fallbackColor) return fallbackColor;
  switch (mode) {
    case 'crimson_ink':
      return '#611411';
    case 'dark_ink':
      return '#221C19';
    case 'ash':
      return '#3F3834';
    case 'prussian_ink':
      return '#264E6E';
    case 'paper_dust':
    default:
      return '#C7B596';
  }
}

/** Runs `emit` once for every list entry whose id has not been seen since the last scene reset. */
function useEmitOnce<T extends { id: string }>(
  items: readonly T[],
  sceneResetKey: string | undefined,
  emit: (item: T) => void,
): void {
  const seenRef = useRef<Set<string>>(new Set());
  const emitRef = useRef(emit);
  emitRef.current = emit;

  useEffect(() => {
    seenRef.current.clear();
  }, [sceneResetKey]);

  useEffect(() => {
    if (seenRef.current.size > 96) seenRef.current = new Set(items.map((i) => i.id));
    for (const item of items) {
      if (seenRef.current.has(item.id)) continue;
      seenRef.current.add(item.id);
      emitRef.current(item);
    }
  }, [items]);
}

/** Paper flex for the flying card: the sheet arches along its width and springs flat. */
function createFlexCardMaterial(): { material: THREE.MeshStandardMaterial; bend: { value: number } } {
  const bend = { value: 0 };
  // A card face replaces this; having a picture from the start gives it its final shader
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    map: blank,
    transparent: true,
    roughness: 0.44,
    metalness: 0.04,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBend = bend;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBend;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.z += uBend * (position.x * position.x * 1.15 + position.y * position.y * 0.32
          + position.x * position.y * 0.22);`,
      );
  };
  material.customProgramCacheKey = () => 'ekon-flex-card';
  return { material, bend };
}

interface LandingPhysics {
  /** Height the card falls from */
  peak: number;
  /** Exponent of the fall: higher = later, harder acceleration */
  fall: number;
  bounce: number;
  /** Squash on contact */
  press: number;
  /** Paper flex on contact */
  flex: number;
  restScale: number;
}

const LANDING_PHYSICS: Record<CardLandingKind, LandingPhysics> = {
  unit: { peak: 1.28, fall: 4.2, bounce: 0.05, press: 0.05, flex: 0, restScale: 0.86 },
  regime: { peak: 0.86, fall: 3.1, bounce: 0.022, press: 0.028, flex: 0, restScale: 0.86 },
  instant: { peak: 0.62, fall: 1.7, bounce: 0.014, press: 0, flex: 0.3, restScale: 0.7 },
};

function landingKindForStyle(style: CardFlightStyle): CardLandingKind {
  return style === 'unit' ? 'unit' : style === 'regime' ? 'regime' : 'instant';
}

/**
 * Card-play effects. The only meshes left here are the flying card and the floating numbers;
 * dust, sparks, ripples, rings, streams and shreds are all emitted into the shared particle system.
 */
export const CardPlayFX3D: React.FC<CardPlayFX3DProps> = ({
  lang,
  practice,
  flight,
  cardExit = null,
  dustBurst,
  paperShatter,
  conduitArcs = [],
  shieldRipple = null,
  shieldFortify = null,
  cardActivations = [],
  particleBursts = [],
  floatingNumbers = [],
  reducedMotion = false,
  sceneResetKey,
  hitstopNonce = 0,
  hitstopDurationMs = 0,
}) => {
  const flightMeshRef = useRef<THREE.Mesh>(null);
  const hitstopTimerRef = useRef(0);
  const flex = useMemo(() => createFlexCardMaterial(), []);

  const flightState = useRef({
    active: false,
    elapsed: 0,
    duration: 0.55,
    impactSec: 0.34,
    landing: LANDING_PHYSICS.instant,
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
  });

  const flightGeom = useMemo(() => {
    const g = new THREE.PlaneGeometry(1.18, 1.77, 10, 14);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i, 1 - uv.getY(i));
    }
    uv.needsUpdate = true;
    return g;
  }, []);

  useEffect(() => {
    return () => {
      flightGeom.dispose();
      flex.material.dispose();
    };
  }, [flightGeom, flex]);

  useEffect(() => {
    if (!flight || flight.nonce === 0) {
      flightState.current.active = false;
      if (flightMeshRef.current) flightMeshRef.current.visible = false;
      return;
    }
    const f = flightState.current;
    const totalSec = Math.max(0.32, (flight.durationMs ?? 720) / 1000);
    f.active = true;
    f.elapsed = 0;
    f.duration = totalSec;
    f.impactSec = totalSec * THREE.MathUtils.clamp(flight.impactRatio ?? 0.56, 0.35, 0.85);
    f.landing = LANDING_PHYSICS[flight.landing ?? landingKindForStyle(flight.flightStyle ?? 'policy')];
    f.from.set(...flight.fromPos);
    f.to.set(...flight.toPos);

    flex.material.map = getOrCreateCardTexture({
      cardId: flight.cardId,
      practiceFace: practice?.faces[flight.cardId],
      lang,
    });
  }, [flight, lang, practice, flex]);

  useEffect(() => {
    if (cardExit && cardExit.nonce !== 0) getParticleSystem().cardExit(cardExit.pos, cardExit.mode);
  }, [cardExit]);

  useEffect(() => {
    if (!dustBurst || dustBurst.nonce === 0) return;
    const ps = getParticleSystem();
    const color = resolveDustColor(dustBurst.mode, dustBurst.color);
    ps.landingDust(dustBurst.pos, dustBurst.landing ?? 'medium', color);
    if (dustBurst.inkWave) ps.groundWave(dustBurst.pos, color);
  }, [dustBurst]);

  useEffect(() => {
    if (!paperShatter || paperShatter.nonce === 0) return;
    getParticleSystem().paperShatter(
      paperShatter.pos,
      Boolean(paperShatter.burning),
      Boolean(paperShatter.metallic),
    );
  }, [paperShatter]);

  useEffect(() => {
    if (!shieldRipple || shieldRipple.nonce === 0) return;
    getParticleSystem().shieldRipple(shieldRipple.pos, Boolean(shieldRipple.broken));
  }, [shieldRipple]);

  useEffect(() => {
    if (shieldFortify && shieldFortify.nonce !== 0) {
      getParticleSystem().shieldFortify(shieldFortify.pos);
    }
  }, [shieldFortify]);

  useEmitOnce(cardActivations, sceneResetKey, (act) => {
    const colors = resolveActivationColors(act.tone);
    getParticleSystem().activationRing(
      act.pos,
      colors.ring,
      colors.mote,
      Boolean(act.compact),
      act.intensity ?? 1,
      Math.max(0.28, (act.durationMs ?? (reducedMotion ? 320 : 620)) / 1000),
    );
  });

  useEmitOnce(conduitArcs, sceneResetKey, (arc) => {
    getParticleSystem().conduitStream(
      arc.from,
      arc.to,
      arc.colorA,
      arc.colorB,
      arc.durationMs,
      arc.style,
    );
  });

  useEmitOnce(particleBursts, sceneResetKey, (burst) => {
    const ps = getParticleSystem();
    const pos: Vec3Tuple = burst.pos;
    switch (burst.kind) {
      case 'hit':
        ps.hitSparks(pos, burst.color, burst.intensity ?? 1);
        break;
      case 'shield':
        ps.shieldRipple(pos, false, burst.color);
        break;
      case 'shield_break':
        ps.shieldRipple(pos, true, burst.color);
        break;
      case 'recover':
        ps.shieldFortify(pos, burst.color);
        break;
      case 'hologram':
        ps.hologramImpact(pos);
        break;
    }
  });

  useEffect(() => {
    if (hitstopNonce > 0 && hitstopDurationMs > 0) {
      hitstopTimerRef.current = Math.min(0.085, hitstopDurationMs / 1000);
    }
  }, [hitstopNonce, hitstopDurationMs]);

  useFrame((_, rawDelta) => {
    const mesh = flightMeshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.05);
    const inHitstop = hitstopTimerRef.current > 0;
    if (inHitstop) hitstopTimerRef.current = Math.max(0, hitstopTimerRef.current - dt);

    const f = flightState.current;
    if (!f.active) {
      mesh.visible = false;
      return;
    }
    f.elapsed += inHitstop ? dt * 0.1 : dt;
    const uImpact = Math.min(1, f.elapsed / Math.max(0.12, f.impactSec));
    const uAll = Math.min(1, f.elapsed / f.duration);
    const land = f.landing;
    mesh.visible = true;

    if (uImpact < 1) {
      // Carry the card over its slot, then let it drop under its own weight.
      const carryEnd = 0.56;
      const carry = Math.min(1, uImpact / carryEnd);
      const ease = 1 - Math.pow(1 - carry, 3);
      const drop = uImpact <= carryEnd ? 0 : Math.pow((uImpact - carryEnd) / (1 - carryEnd), land.fall);
      const hoverY = f.to.y + land.peak;
      mesh.position.lerpVectors(f.from, f.to, ease);
      mesh.position.y =
        THREE.MathUtils.lerp(f.from.y, hoverY, ease) + Math.sin(carry * Math.PI) * 0.16;
      mesh.position.y = THREE.MathUtils.lerp(mesh.position.y, f.to.y, drop);
      const tilt = THREE.MathUtils.lerp(-0.42, -1.32, ease);
      mesh.rotation.set(THREE.MathUtils.lerp(tilt, -Math.PI / 2, drop), 0, (1 - ease) * 0.1);
      mesh.scale.setScalar(THREE.MathUtils.lerp(1, land.restScale + 0.06, ease) - drop * 0.06);
      flex.bend.value = land.flex * 0.45 * drop;
    } else {
      const t = f.elapsed - f.impactSec;
      const decay = Math.exp(-13 * t);
      mesh.position.set(f.to.x, f.to.y + Math.abs(Math.sin(t * 24)) * land.bounce * decay, f.to.z);
      mesh.rotation.set(-Math.PI / 2, 0, 0);
      mesh.scale.setScalar(land.restScale * (1 + land.press * decay));
      flex.bend.value = reducedMotion ? 0 : land.flex * Math.cos(t * 26) * Math.exp(-8.5 * t);
    }

    flex.material.opacity = uAll > 0.88 ? Math.max(0, (1 - uAll) / 0.12) : 1;
    if (uAll >= 1) {
      f.active = false;
      mesh.visible = false;
    }
  });

  return (
    <group>
      <mesh
        ref={flightMeshRef}
        geometry={flightGeom}
        material={flex.material}
        visible={false}
        renderOrder={6}
      />

      {floatingNumbers.map((item) => (
        <FloatingNumberSprite key={item.id} item={item} />
      ))}
    </group>
  );
};
