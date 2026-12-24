import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { GameEvent, LanguageMode } from '../engine/types';
import { HAND_LIMIT } from '../engine/reducer';
import { audioDirector } from '../audio/AudioDirector';
import { tableLabel } from '../components/tableLabel';
import { preloadDeskProps, useDeskProps } from './deskProps';
import { ANCHOR_POSITIONS } from './spatialAnchors';

export interface Shredder3DProps {
  lang: LanguageMode;
  handCount: number;
  handLimit?: number;
  /** True when the player is allowed to arm/use the shredder */
  canDiscard: boolean;
  /** True while armed and waiting for the player to pick a hand card to shred */
  discarding: boolean;
  /** Latest CARD_DISCARDED event; drives roller burst, beacon strobe & falling paper confetti */
  discarded?: GameEvent;
  /** Resets accumulated scrap-pile growth when a new stage or match starts */
  resetKey?: string;
  reducedMotion?: boolean;
  onToggleDiscard?: () => void;
}

const LABEL = 'card-shredder';
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

/** Shared transform & part pivots matching scripts/props_shredder.py and build_props.py shade() */
export const SHREDDER_ROT_Y = -0.26;
export const SHREDDER_SCALE = 1.02;
const ROLLER_FRONT: [number, number, number] = [0, 0.778, 0.088];
const ROLLER_BACK: [number, number, number] = [0, 0.778, -0.008];
const SCRAPS_ORIGIN: [number, number, number] = [0, 0.168, 0];
const BEACON_ORIGIN: [number, number, number] = [-0.468, 0.842, 0.285];

const STRIP_COUNT = 26;
const SHRED_DURATION = 0.76;

/** World-space position right above the shredder feed throat for card-into-shredder flight animations. */
export function getShredderThroatWorldPos(localY = 0.90): [number, number, number] {
  const [ax, ay, az] = ANCHOR_POSITIONS.shredder;
  const localZ = 0.04;
  const c = Math.cos(SHREDDER_ROT_Y);
  const s = Math.sin(SHREDDER_ROT_Y);
  return [
    ax + localZ * s * SHREDDER_SCALE,
    ay + localY * SHREDDER_SCALE,
    az + localZ * c * SHREDDER_SCALE,
  ];
}

/** Soft radial glow sprite for the caged crimson warning beacon. */
function createBeaconGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 110, 72, 0.95)');
  grad.addColorStop(0.22, 'rgba(255, 42, 18, 0.48)');
  grad.addColorStop(0.55, 'rgba(220, 26, 12, 0.12)');
  grad.addColorStop(1, 'rgba(200, 20, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Draws the front mechanical rolling-drum readout (`06 / 10` — current hand count / max hand limit)
 * directly onto the live `shredder_counter` screen quad inside its machined-steel bezel.
 */
function drawHandLimitCounter(
  ctx: CanvasRenderingContext2D,
  displayCount: number,
  handLimit: number,
  hot: boolean,
): void {
  const { width: w, height: h } = ctx.canvas;

  // Recessed machined steel/charcoal panel background
  ctx.fillStyle = '#151412';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal metallic bezel hairline
  ctx.strokeStyle = 'rgba(180, 172, 152, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  const clampedLimit = Math.max(1, Math.min(99, Math.round(handLimit)));
  const clampedCount = Math.max(0, Math.min(99, displayCount));
  const intCount = Math.floor(clampedCount);
  const frac = clampedCount - intCount;

  const limitStr = String(clampedLimit).padStart(2, '0');
  const curStr = String(intCount).padStart(2, '0');
  const nextStr = String(Math.min(99, intCount + 1)).padStart(2, '0');

  // Four mechanical rolling numeral drums + central diagonal `/` divider
  const drumW = 58;
  const drumH = h - 14;
  const drumY = 7;
  const leftSlots = [12, 74] as const;
  const slashCenterX = 160;
  const rightSlots = [188, 250] as const;

  const drawDrum = (
    x: number,
    digit: string,
    nextDigit: string,
    rollFrac: number,
    isLeft: boolean,
  ) => {
    // Cylindrical drum shading (dark curved top/bottom edges, lit middle belly)
    const grad = ctx.createLinearGradient(0, drumY, 0, drumY + drumH);
    if (isLeft && hot) {
      grad.addColorStop(0, '#140806');
      grad.addColorStop(0.24, '#361812');
      grad.addColorStop(0.5, '#472118');
      grad.addColorStop(0.76, '#30140f');
      grad.addColorStop(1, '#140806');
    } else {
      grad.addColorStop(0, '#0a0908');
      grad.addColorStop(0.24, '#211f1b');
      grad.addColorStop(0.5, '#2d2a24');
      grad.addColorStop(0.76, '#1f1d19');
      grad.addColorStop(1, '#0a0908');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x, drumY, drumW, drumH);

    // Crisp recessed drum slot edge
    ctx.strokeStyle = '#070606';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, drumY, drumW, drumH);

    // Subtle mechanical wheel notch highlight on the left edge
    ctx.fillStyle = 'rgba(235, 224, 198, 0.08)';
    ctx.fillRect(x + 2, drumY + 2, 2, drumH - 4);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, drumY + 1, drumW - 2, drumH - 2);
    ctx.clip();

    ctx.font = 'bold 62px "Courier New", "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isLeft ? (hot ? '#ffd6b0' : '#f1e6c9') : '#cfc4a8';

    const cx = x + drumW * 0.5;
    const cy = drumY + drumH * 0.54;
    if (rollFrac > 0.001 && digit !== nextDigit) {
      ctx.fillText(digit, cx, cy - rollFrac * drumH);
      ctx.fillText(nextDigit, cx, cy + (1 - rollFrac) * drumH);
    } else {
      ctx.fillText(digit, cx, cy);
    }
    ctx.restore();
  };

  // Left pair: current hand count (tens rolls only when ones wraps 9->0)
  const tensRoll = curStr[0] !== nextStr[0] ? frac : 0;
  drawDrum(leftSlots[0], curStr[0], nextStr[0], tensRoll, true);
  drawDrum(leftSlots[1], curStr[1], nextStr[1], frac, true);

  // Center brushed-steel machined slash plate (`/`)
  ctx.fillStyle = '#383631';
  ctx.fillRect(138, 6, 44, h - 12);
  ctx.strokeStyle = 'rgba(210, 200, 178, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(139, 7, 42, h - 14);
  ctx.strokeStyle = '#d6ccb4';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(slashCenterX - 11, h - 18);
  ctx.lineTo(slashCenterX + 11, 18);
  ctx.stroke();

  // Right pair: fixed hand limit (e.g. `10`)
  drawDrum(rightSlots[0], limitStr[0], limitStr[0], 0, false);
  drawDrum(rightSlots[1], limitStr[1], limitStr[1], 0, false);
}

/**
 * V6.1 Irreversible Card Shredder (`props_shredder.*`) mounted on the player's right wing.
 * - Clicking toggles hand-shred mode (`discarding`, equivalent to `[D]`)
 * - Front rolling-drum window shows live `handCount / handLimit` (e.g. `06 / 10`)
 * - Armed mode illuminates the top-left caged crimson beacon and idles the twin serrated cutter rollers
 * - Shredding a card revs the rollers, shudders the chassis, bursts shredded card strips inside the wire basket,
 *   and bumps the internal scrap pile upward
 */
export const Shredder3D: React.FC<Shredder3DProps> = ({
  lang,
  handCount,
  handLimit = HAND_LIMIT,
  canDiscard,
  discarding,
  discarded,
  resetKey = '',
  reducedMotion = false,
  onToggleDiscard,
}) => {
  const { material, part } = useDeskProps('shredder');
  const en = lang === 'en';

  const bodyGroupRef = useRef<THREE.Group>(null);
  const frontRollerRef = useRef<THREE.Mesh>(null);
  const backRollerRef = useRef<THREE.Mesh>(null);
  const scrapsRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Sprite>(null);
  const stripsRef = useRef<THREE.InstancedMesh>(null);

  const latest = useRef({ canDiscard, discarding, handCount, handLimit, onToggleDiscard });
  latest.current = { canDiscard, discarding, handCount, handLimit, onToggleDiscard };

  const motion = useRef({
    hovered: false,
    hoverGlow: 0,
    shredTimer: 0,
    shredCount: 0,
    lastSeq: discarded?.seq ?? -1,
    displayCount: handCount,
    lastDrawnCount: -1,
    lastDrawnHot: false,
    lastDrawnLimit: -1,
    rollerSpeed: 0,
    lampIntensity: 0,
  });

  // Reset scrap-pile bump on stage/match reset
  useEffect(() => {
    motion.current.shredCount = 0;
    motion.current.shredTimer = 0;
    motion.current.displayCount = latest.current.handCount;
  }, [resetKey]);

  // Trigger active shred burst whenever a new CARD_DISCARDED event lands
  useEffect(() => {
    if (!discarded || discarded.seq === motion.current.lastSeq) return;
    motion.current.lastSeq = discarded.seq;
    motion.current.shredTimer = SHRED_DURATION;
    motion.current.shredCount = Math.min(8, motion.current.shredCount + 1);
  }, [discarded]);

  // Dedicated hoverable copy of the shared baked atlas material (matches SettleConsole3D hover warm-up)
  const bodyMaterial = useMemo(() => {
    const copy = material.clone();
    copy.emissive.set('#ffb070');
    copy.emissiveMap = copy.map;
    copy.emissiveIntensity = 0;
    return copy;
  }, [material]);
  useEffect(() => () => bodyMaterial.dispose(), [bodyMaterial]);

  // Live front counter canvas, beacon dome material, halo sprite, and falling confetti strips
  const live = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    drawHandLimitCounter(ctx, handCount, handLimit, false);
    const digits = new THREE.CanvasTexture(canvas);
    digits.colorSpace = THREE.SRGBColorSpace;
    digits.flipY = false;
    digits.anisotropy = 4;

    const stripGeo = new THREE.BoxGeometry(0.022, 0.11, 0.004);
    const stripMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.9,
      metalness: 0.02,
    });

    return {
      ctx,
      digits,
      counterMat: new THREE.MeshStandardMaterial({
        map: digits,
        emissiveMap: digits,
        emissive: '#ffe0b2',
        emissiveIntensity: 0.28,
        roughness: 0.36,
        metalness: 0.12,
      }),
      lampMat: new THREE.MeshStandardMaterial({
        color: '#3c0b07',
        emissive: '#ff2612',
        emissiveIntensity: 0.06,
        roughness: 0.2,
      }),
      glowMat: new THREE.SpriteMaterial({
        map: createBeaconGlowTexture(),
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
      stripGeo,
      stripMat,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      live.digits.dispose();
      live.counterMat.dispose();
      live.lampMat.dispose();
      live.glowMat.map?.dispose();
      live.glowMat.dispose();
      live.stripGeo.dispose();
      live.stripMat.dispose();
    },
    [live],
  );

  // Deterministic seed parameters for the 26 shredded paper strips falling inside the wire basket
  const stripSeeds = useMemo(() => {
    const palette = [
      new THREE.Color('#ded1b0'),
      new THREE.Color('#c8b893'),
      new THREE.Color('#e4d9be'),
      new THREE.Color('#7a231c'),
      new THREE.Color('#b6a580'),
    ];
    return Array.from({ length: STRIP_COUNT }, (_, i) => {
      const s1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const s2 = Math.sin(i * 78.233 + 4.56) * 43758.5453;
      const r2 = s2 - Math.floor(s2);
      const s3 = Math.sin(i * 39.425 + 7.89) * 43758.5453;
      const r3 = s3 - Math.floor(s3);
      return {
        x: -0.25 + (i / (STRIP_COUNT - 1)) * 0.5 + (r1 - 0.5) * 0.05,
        z: -0.05 + r2 * 0.16,
        delay: r3 * 0.24,
        speed: 0.55 + r1 * 0.35,
        spinX: (r2 - 0.5) * 11,
        spinZ: (r3 - 0.5) * 9,
        sway: (r1 - 0.5) * 0.08,
        color: palette[i % palette.length],
      };
    });
  }, []);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    const mesh = stripsRef.current;
    if (!mesh) return;
    stripSeeds.forEach((s, i) => {
      mesh.setColorAt(i, s.color);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [stripSeeds]);

  // Tabletop hover tooltip (mirrors SettleConsole3D)
  const labelText = useMemo(() => {
    if (discarding) {
      return {
        title: en ? 'Cancel shred  [Esc]' : '取消碎牌  [Esc]',
        note: en
          ? 'Click any hand card to shred permanently (no undo)'
          : '点击任意手牌送入碎纸机粉碎（不可撤回）',
      };
    }
    return {
      title: en ? 'Card shredder  [D]' : '手牌碎纸机  [D]',
      note: en
        ? `Shred unwanted hand cards · Irreversible (${handCount}/${handLimit})`
        : `粉碎多余手牌 · 不可撤回（当前手牌 ${handCount}/${handLimit}）`,
    };
  }, [en, discarding, handCount, handLimit]);

  useEffect(() => {
    if (!motion.current.hovered) return;
    if (canDiscard || discarding) {
      tableLabel.show(LABEL, labelText.title, labelText.note);
    } else {
      tableLabel.hide(LABEL);
    }
  }, [canDiscard, discarding, labelText]);

  useEffect(
    () => () => {
      tableLabel.hide(LABEL);
      if (document.body.style.cursor === 'pointer') {
        document.body.style.cursor = 'auto';
      }
    },
    [],
  );

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const m = motion.current;
    const now = latest.current;

    if (m.shredTimer > 0) {
      m.shredTimer = Math.max(0, m.shredTimer - dt);
    }

    // Hover warm-up glow on chassis
    const interactive = now.canDiscard || now.discarding;
    m.hoverGlow = THREE.MathUtils.damp(
      m.hoverGlow,
      m.hovered && interactive ? 1 : now.discarding ? 0.35 : 0,
      14,
      dt,
    );
    bodyMaterial.emissiveIntensity = 0.28 * m.hoverGlow;

    // Smooth rolling-wheel hand-count readout (`XX / 10`)
    const hot = now.discarding || m.shredTimer > 0 || now.handCount >= now.handLimit;
    if (reducedMotion) {
      m.displayCount = now.handCount;
    } else {
      const diff = now.handCount - m.displayCount;
      if (Math.abs(diff) < 0.015) {
        m.displayCount = now.handCount;
      } else {
        m.displayCount += Math.sign(diff) * Math.min(Math.abs(diff), dt * 6.5);
      }
    }
    if (
      Math.abs(m.displayCount - m.lastDrawnCount) > 0.008 ||
      hot !== m.lastDrawnHot ||
      now.handLimit !== m.lastDrawnLimit
    ) {
      drawHandLimitCounter(live.ctx, m.displayCount, now.handLimit, hot);
      live.digits.needsUpdate = true;
      m.lastDrawnCount = m.displayCount;
      m.lastDrawnHot = hot;
      m.lastDrawnLimit = now.handLimit;
    }

    // Twin counter-rotating serrated steel cutter rollers (pull inward & downward)
    const activeGrind = m.shredTimer > 0.08 && m.shredTimer < SHRED_DURATION - 0.14;
    const targetSpeed = reducedMotion
      ? 0
      : activeGrind
        ? 26
        : now.discarding
          ? 5.8
          : m.hovered && now.canDiscard
            ? 1.9
            : 0;
    m.rollerSpeed = THREE.MathUtils.damp(m.rollerSpeed, targetSpeed, targetSpeed > m.rollerSpeed ? 16 : 6, dt);
    if (frontRollerRef.current) frontRollerRef.current.rotation.x -= m.rollerSpeed * dt;
    if (backRollerRef.current) backRollerRef.current.rotation.x += m.rollerSpeed * dt;

    // Caged crimson warning beacon intensity + halo sprite
    const nearFull = now.handCount >= now.handLimit && now.canDiscard;
    let targetLamp = 0.08;
    if (m.shredTimer > 0) {
      targetLamp = reducedMotion ? 2.4 : 2.1 + 1.45 * Math.max(0, Math.sin(t * 26));
    } else if (now.discarding) {
      targetLamp = reducedMotion ? 1.8 : 1.05 + 1.35 * (0.5 + 0.5 * Math.sin(t * 7.6));
    } else if (m.hovered && now.canDiscard) {
      targetLamp = 0.95;
    } else if (nearFull) {
      targetLamp = reducedMotion ? 0.65 : 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3.8));
    }
    m.lampIntensity = THREE.MathUtils.damp(m.lampIntensity, targetLamp, 14, dt);
    live.lampMat.emissiveIntensity = m.lampIntensity;
    if (glowRef.current) {
      const op = Math.min(0.88, Math.max(0, (m.lampIntensity - 0.2) * 0.34));
      live.glowMat.opacity = op;
      glowRef.current.visible = op > 0.01;
    }

    // Tactile motor shudder while grinding + subtle scrap-pile jostle & level rise
    if (bodyGroupRef.current) {
      if (!reducedMotion && activeGrind) {
        const env = Math.sin(((m.shredTimer - 0.08) / (SHRED_DURATION - 0.22)) * Math.PI);
        bodyGroupRef.current.position.set(
          Math.sin(t * 88) * 0.005 * env,
          Math.abs(Math.cos(t * 72)) * 0.004 * env,
          Math.cos(t * 64) * 0.003 * env,
        );
      } else if (!reducedMotion && now.discarding) {
        bodyGroupRef.current.position.set(Math.sin(t * 58) * 0.0012, 0, 0);
      } else {
        bodyGroupRef.current.position.set(0, 0, 0);
      }
    }
    if (scrapsRef.current) {
      const targetRise = Math.min(0.085, m.shredCount * 0.012);
      const jostle = !reducedMotion && activeGrind ? Math.sin(t * 62) * 0.008 : 0;
      const curY = scrapsRef.current.position.y;
      scrapsRef.current.position.y = THREE.MathUtils.damp(curY, SCRAPS_ORIGIN[1] + targetRise + jostle, 8, dt);
    }

    // Falling shredded card strips inside the welded wire-mesh catch basket
    if (stripsRef.current) {
      const showStrips = !reducedMotion && m.shredTimer > 0 && m.shredTimer < SHRED_DURATION - 0.16;
      stripsRef.current.visible = showStrips;
      if (showStrips) {
        const elapsed = SHRED_DURATION - 0.16 - m.shredTimer;
        for (let i = 0; i < STRIP_COUNT; i++) {
          const s = stripSeeds[i];
          const localT = elapsed - s.delay;
          if (localT <= 0 || localT > 0.42) {
            dummy.scale.setScalar(0.0001);
            dummy.position.set(0, 0.3, 0);
          } else {
            const p = localT / 0.42;
            const y = 0.48 - p * p * 0.25 * s.speed;
            const x = s.x + Math.sin(p * Math.PI * 2 + i) * s.sway;
            const z = s.z + Math.cos(p * Math.PI * 1.5 + i) * 0.025;
            dummy.position.set(x, Math.max(0.21, y), z);
            dummy.rotation.set(s.spinX * localT, i * 0.7, s.spinZ * localT);
            const fade = p > 0.75 ? (1 - p) / 0.25 : 1;
            dummy.scale.set(1, fade, 1);
          }
          dummy.updateMatrix();
          stripsRef.current.setMatrixAt(i, dummy.matrix);
        }
        stripsRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    if (!latest.current.canDiscard && !latest.current.discarding) {
      audioDirector.playForbiddenBuzz();
      return;
    }
    audioDirector.unlock();
    latest.current.onToggleDiscard?.();
  };

  return (
    <group
      name="card_shredder"
      position={ANCHOR_POSITIONS.shredder}
      rotation={[0, SHREDDER_ROT_Y, 0]}
      scale={SHREDDER_SCALE}
    >
      <group ref={bodyGroupRef}>
        <mesh
          geometry={part('shredder_body')}
          material={bodyMaterial}
          castShadow
          receiveShadow
          raycast={NOOP_RAYCAST}
        />
        <mesh
          ref={frontRollerRef}
          geometry={part('shredder_roller_front')}
          material={material}
          position={ROLLER_FRONT}
          castShadow
          raycast={NOOP_RAYCAST}
        />
        <mesh
          ref={backRollerRef}
          geometry={part('shredder_roller_back')}
          material={material}
          position={ROLLER_BACK}
          castShadow
          raycast={NOOP_RAYCAST}
        />
        <mesh
          ref={scrapsRef}
          geometry={part('shredder_scraps')}
          material={material}
          position={SCRAPS_ORIGIN}
          receiveShadow
          raycast={NOOP_RAYCAST}
        />
        <group position={BEACON_ORIGIN}>
          <mesh
            geometry={part('shredder_lamp')}
            material={live.lampMat}
            raycast={NOOP_RAYCAST}
          />
          <sprite
            ref={glowRef}
            material={live.glowMat}
            position={[0, 0.08, 0.04]}
            scale={1.35}
            visible={false}
            raycast={NOOP_RAYCAST}
          />
        </group>
        <mesh
          geometry={part('shredder_counter')}
          material={live.counterMat}
          receiveShadow
          raycast={NOOP_RAYCAST}
        />
        <instancedMesh
          ref={stripsRef}
          args={[live.stripGeo, live.stripMat, STRIP_COUNT]}
          visible={false}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      </group>

      {/* Clean invisible raycast hitbox replacing the old adding_machine_button */}
      <mesh
        name="shredder_button"
        position={[0, 0.52, 0]}
        onClick={handleClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          motion.current.hovered = true;
          if (!latest.current.canDiscard && !latest.current.discarding) return;
          document.body.style.cursor = 'pointer';
          tableLabel.show(LABEL, labelText.title, labelText.note);
          audioDirector.playHover(0.76);
        }}
        onPointerOut={() => {
          motion.current.hovered = false;
          document.body.style.cursor = 'auto';
          tableLabel.hide(LABEL);
        }}
      >
        <boxGeometry args={[1.38, 1.06, 1.04]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
};

preloadDeskProps('shredder');
