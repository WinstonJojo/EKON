import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { audioDirector } from '../audio/AudioDirector';
import { cardDealer, DEALER_POS, TOOTH } from './cardDealer';
import { beaconLight, preloadDeskProps, useDeskProps } from './deskProps';

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

/** Pivots of the parts, as in scripts/props_dealer.py */
const HEAD_Y = 0.165;
const AXLE_Y = 0.59;
const WHEEL_X = -0.64;
const ROLLER_Z = 0.405;
const ROLLERS_Y = [-0.035, 0.073] as const;
const LAMP: [number, number, number] = [0.545, 0.71, 0];
const PAWL: [number, number, number] = [-0.452, 0.19, 0.19];
/** The deck slides down along the leaning hopper */
const HOPPER_LEAN = THREE.MathUtils.degToRad(36);

/** How strongly the lamp lights the machine */
const BEACON_POWER = 0.2;
const LAMP_COLOR = { opponent: new THREE.Color('#ff2410'), player: new THREE.Color('#ff9a2e') } as const;

function drawCounter(ctx: CanvasRenderingContext2D, count: number) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = '#0a0807';
  ctx.fillRect(0, 0, w, h);
  ctx.font = `bold ${Math.round(h * 0.78)}px "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cell = w / 4;
  const digits = String(count % 10000).padStart(4, '0');
  for (let i = 0; i < 4; i++) {
    // Little drums, darker towards their upper and lower edge
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#0d0b09');
    shade.addColorStop(0.5, i === 3 ? '#7a2417' : '#2f2a22');
    shade.addColorStop(1, '#0d0b09');
    ctx.fillStyle = shade;
    ctx.fillRect(i * cell + 2, 2, cell - 4, h - 4);
    ctx.fillStyle = '#e6d8b4';
    ctx.fillText(digits[i], (i + 0.5) * cell, h * 0.53);
  }
}

/** Light in the dusty air around the lamp */
function drawGlow(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,0.9)');
  glow.addColorStop(0.16, 'rgba(255,255,255,0.34)');
  glow.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** The machine itself (`props_dealer.*`): turns tooth by tooth, tips its feeder, fires, and warns with its lamp. */
export const CardDealer3D: React.FC<{ reducedMotion?: boolean }> = ({ reducedMotion = false }) => {
  const { part, material } = useDeskProps('dealer');
  const card = useGLTF('./assets/models/card_entity_3d.glb') as unknown as { materials: Record<string, THREE.Material> };
  const headRef = useRef<THREE.Group>(null);
  const feederRef = useRef<THREE.Group>(null);
  const pawlRef = useRef<THREE.Mesh>(null);
  const wheelRef = useRef<THREE.Mesh>(null);
  const deckRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Sprite>(null);
  const rollerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const motion = useRef({
    tooth: cardDealer.tooth,
    step: 1,
    from: cardDealer.tooth,
    pitch: cardDealer.pitch,
    shots: cardDealer.shots,
    power: 0,
    wheel: 0,
    kick: 0,
    grab: 0,
  });

  const own = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 144;
    canvas.height = 50;
    const ctx = canvas.getContext('2d')!;
    drawCounter(ctx, cardDealer.shots);
    const digits = new THREE.CanvasTexture(canvas);
    digits.colorSpace = THREE.SRGBColorSpace;
    digits.flipY = false;
    return {
      ctx,
      digits,
      counter: new THREE.MeshStandardMaterial({ map: digits, emissiveMap: digits, emissive: '#ffdca8', emissiveIntensity: 0.25, roughness: 0.4 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#3a0f08', emissive: '#ff2410', emissiveIntensity: 0, roughness: 0.22 }),
      glow: new THREE.SpriteMaterial({ map: drawGlow(), blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false }),
    };
  }, []);

  useEffect(
    () => () => {
      own.digits.dispose();
      own.counter.dispose();
      own.lamp.dispose();
      own.glow.map?.dispose();
      own.glow.dispose();
      beaconLight.color.value.setScalar(0);
      audioDirector.stopDealerMotor();
    },
    [own],
  );

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const m = motion.current;
    const running = cardDealer.owner !== null;

    // Head: from tooth to tooth, each a short jerk and a rest
    if (m.step < 1) {
      m.step = Math.min(1, m.step + dt / (reducedMotion ? 0.02 : cardDealer.stepSec));
    }
    if (m.step >= 1 && m.tooth !== cardDealer.tooth) {
      m.from = m.tooth;
      m.tooth += Math.sign(cardDealer.tooth - m.tooth);
      m.step = 0;
      if (!reducedMotion) audioDirector.playDealerTick();
    }
    const jerk = Math.min(1, m.step / 0.6);
    const yaw = THREE.MathUtils.lerp(m.from, m.tooth, 1 - (1 - jerk) * (1 - jerk)) * TOOTH;
    if (pawlRef.current) pawlRef.current.rotation.y = -0.22 * Math.sin(Math.min(1, m.step / 0.7) * Math.PI);

    if (m.shots !== cardDealer.shots) {
      m.shots = cardDealer.shots;
      m.kick = reducedMotion ? 0 : 1;
      m.grab = 1;
      drawCounter(own.ctx, m.shots);
      own.digits.needsUpdate = true;
    }
    m.kick = m.kick < 0.002 ? 0 : m.kick * Math.exp(-13 * dt);
    m.grab = Math.max(0, m.grab - dt / 0.16);
    m.power = THREE.MathUtils.damp(m.power, running ? 1 : 0, running ? 7 : 3, dt);
    m.wheel = THREE.MathUtils.damp(m.wheel, running ? 9.5 : 0, running ? 3 : 1.1, dt);
    m.pitch = THREE.MathUtils.damp(m.pitch, cardDealer.pitch, 12, dt);

    if (headRef.current) {
      const shiver = reducedMotion ? 0 : Math.sin(clock.elapsedTime * 71) * 0.0022 * m.power;
      headRef.current.rotation.y = yaw;
      headRef.current.position.set(0, HEAD_Y + shiver, 0);
    }
    if (feederRef.current) {
      feederRef.current.rotation.x = -m.pitch - m.kick * 0.075;
      feederRef.current.position.z = -m.kick * 0.035;
    }
    if (wheelRef.current) wheelRef.current.rotation.x += m.wheel * dt;
    rollerRefs.current.forEach((roller, i) => {
      if (roller) roller.rotation.x += (i === 0 ? 1 : -1) * (7 * m.power + 34 * m.grab) * dt;
    });
    // The next card drops into the place of the one that has left
    if (deckRef.current) {
      const drop = m.grab > 0 ? (1 - m.grab) * 0.2 : 0;
      deckRef.current.position.set(0, -drop * Math.cos(HOPPER_LEAN), drop * Math.sin(HOPPER_LEAN));
    }

    const lamp = own.lamp;
    if (cardDealer.owner) lamp.emissive.copy(LAMP_COLOR[cardDealer.owner]);
    const beat = reducedMotion ? 1 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 13);
    lamp.emissiveIntensity = THREE.MathUtils.damp(lamp.emissiveIntensity, running ? 0.9 + 2.2 * beat : 0, 18, dt);
    beaconLight.color.value.copy(lamp.emissive).multiplyScalar(BEACON_POWER * lamp.emissiveIntensity);
    if (glowRef.current) {
      own.glow.color.copy(lamp.emissive);
      own.glow.opacity = Math.min(1, 0.4 * lamp.emissiveIntensity);
      glowRef.current.visible = own.glow.opacity > 0.01;
      glowRef.current.getWorldPosition(beaconLight.position.value);
    }
  });

  const cardBack = card.materials.mat_card_back;
  return (
    <group position={DEALER_POS}>
      <mesh geometry={part('dealer_base')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <mesh ref={pawlRef} geometry={part('dealer_pawl')} material={material} position={PAWL} raycast={NOOP_RAYCAST} />
      <group ref={headRef} position={[0, HEAD_Y, 0]} rotation={[0, cardDealer.tooth * TOOTH, 0]}>
        <mesh geometry={part('dealer_head')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
        <group position={[LAMP[0], LAMP[1] - HEAD_Y, LAMP[2]]}>
          <mesh geometry={part('dealer_lamp')} material={own.lamp} raycast={NOOP_RAYCAST} />
          <sprite ref={glowRef} material={own.glow} scale={1.6} position={[0, 0.06, 0.05]} visible={false} raycast={NOOP_RAYCAST} />
        </group>
        <group position={[0, AXLE_Y - HEAD_Y, 0]}>
          <mesh ref={wheelRef} geometry={part('dealer_wheel')} material={material} position={[WHEEL_X, 0, 0]} raycast={NOOP_RAYCAST} />
          <group ref={feederRef} rotation={[-cardDealer.pitch, 0, 0]}>
            <mesh geometry={part('dealer_feeder')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
            <mesh geometry={part('dealer_deck')} material={material} raycast={NOOP_RAYCAST} />
            <mesh ref={deckRef} geometry={part('dealer_deck_face')} material={cardBack} raycast={NOOP_RAYCAST} />
            <mesh geometry={part('dealer_counter')} material={own.counter} raycast={NOOP_RAYCAST} />
            {ROLLERS_Y.map((y, i) => (
              <mesh
                key={i}
                ref={(el) => {
                  rollerRefs.current[i] = el;
                }}
                geometry={part(i === 0 ? 'dealer_roller_low' : 'dealer_roller_top')}
                material={material}
                position={[0, y, ROLLER_Z]}
                raycast={NOOP_RAYCAST}
              />
            ))}
          </group>
        </group>
      </group>
    </group>
  );
};

preloadDeskProps('dealer');
