import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Stats, StatKey } from '../engine/types';
import { createCandleFlameMaterial } from './shaders';
import { computeDialRollDurationMs, computeSilentDialRollDurationMs } from './dialRoll';
import { createPedestalPanelTexture, drawPedestalPanelCanvas } from './PedestalCanvasTexture';
import { Flywheel, WINDOW_COUNT, createFactoryWindows, createSteam } from './FactoryActivity';
import { candleLight, litByCandle, preloadDeskProps, useDeskProps } from './deskProps';
import { STATUE_LAYOUT } from './spatialAnchors';
import { VITAL_THRESHOLDS } from '../data/vitalColor';
import { audioDirector } from '../audio/AudioDirector';
import type { SequencerSpeed, StatuePulsesMap, StatuePulseTrigger } from '../sequencer/types';

export type VitalDialMode = 'silent_quick' | 'ceremonial';

export interface VitalPedestalsProps {
  stats: Stats;
  visibleStats?: readonly StatKey[];
  costPreview: Partial<Stats>;
  dangerStats: StatKey[];
  statuePulse?: StatuePulseTrigger | null;
  statuePulses?: StatuePulsesMap | null;
  projectedTurnEndNetDamage?: Stats;
  reducedMotion?: boolean;
  sequencerSpeed?: SequencerSpeed;
  /** 'silent_quick': fast smooth silent drum update (play/undo); 'ceremonial': full mechanical ratchet + latch roll */
  dialMode?: VitalDialMode;
  /** True while already inspecting the dedicated statues close-up view (enables 3-click inspection & prevents exit) */
  isStatuesView?: boolean;
  /** True during loading/initialization screens: directly sets values with zero roll animation or sound */
  silentInit?: boolean;
  /** Changes on stage/mode/attract reset or pre-settlement baseline align so wheels snap silently */
  silentResetKey?: string;
  /** Fires when user clicks any 3D statue pedestal to inspect in dedicated Statue Close-Up */
  onClickStatue?: (stat: StatKey) => void;
}

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST: THREE.Object3D['raycast'] = THREE.Mesh.prototype.raycast;

const BARS_PER_TIER = 10;
const INGOT_COUNT = 100;
const barCount = (fs: number) => THREE.MathUtils.clamp(Math.round(fs), 0, INGOT_COUNT);
const CANDLE_ASH_COUNT = 8;
/** Where the shaft of the candle starts above its dish, and how long it is at 100 */
const WAX_FOOT = 0.34;
const WAX_LENGTH = 1.12;
const CANDLE_POWER = 0.9;
const PEDESTAL_SCALE = 0.68;
const DIAL_GLOW = 0.16;

/** Teardrop around the wick; the flame shader reads its height from uv.y */
const flameGeometry = new THREE.LatheGeometry(
  [[0.0001, 0], [0.034, 0.010], [0.068, 0.036], [0.094, 0.080], [0.104, 0.128], [0.098, 0.182], [0.078, 0.246], [0.050, 0.318], [0.024, 0.388], [0.0001, 0.45]]
    .map(([x, y]) => new THREE.Vector2(x, y)),
  28,
);

const PedestalBase: React.FC<{
  stat: StatKey;
  value: number;
  cost: number;
  isDanger: boolean;
  incomingDamage: number;
  pulseNonce: number;
  pulseDelta: number;
  reducedMotion?: boolean;
  sequencerSpeed?: SequencerSpeed;
  dialMode?: VitalDialMode;
  isStatuesView?: boolean;
  silentInit?: boolean;
  silentResetKey?: string;
  position: [number, number, number];
  riserHeight: number;
  rotationY: number;
  onClickStatue?: (stat: StatKey) => void;
  children: React.ReactNode;
}> = ({
  stat,
  value,
  cost,
  isDanger,
  incomingDamage,
  pulseNonce,
  pulseDelta,
  reducedMotion = false,
  sequencerSpeed = 1,
  dialMode = 'ceremonial',
  isStatuesView = false,
  silentInit = false,
  silentResetKey = '',
  position,
  riserHeight,
  rotationY,
  onClickStatue,
  children,
}) => {
  const { part, material } = useDeskProps('statues');
  const rootRef = useRef<THREE.Group>(null);
  const pulseTimer = useRef(0);
  const lastPulseDelta = useRef(0);
  const lastPulseNonceRef = useRef(pulseNonce);
  const inspectShakeTimer = useRef(0);
  const tapNudgeTimer = useRef(0);
  const inspectClicksRef = useRef({ count: 0, lastAtMs: -Infinity, cooldownUntilMs: -Infinity });
  const lastSilentKeyRef = useRef(silentResetKey);
  const metaRef = useRef({ cost, incomingDamage, isDanger });
  metaRef.current = { cost, incomingDamage, isDanger };

  useEffect(() => {
    if (!isStatuesView) {
      inspectClicksRef.current = { count: 0, lastAtMs: -Infinity, cooldownUntilMs: -Infinity };
    }
  }, [isStatuesView]);

  // Mechanical rolling-wheel animation state (supports both 'silent_quick' and full 'ceremonial' modes)
  const rollRef = useRef({
    startVal: value,
    targetVal: value,
    currentVal: value,
    prevVal: value,
    elapsed: 0,
    duration: 0,
    rolling: false,
    isSilent: false,
    direction: 1 as 1 | -1,
    totalSteps: 0,
    stepsCrossed: 0,
    lastIntCrossed: Math.round(value),
    glowTimer: 0,
    glowDuration: 0.4,
    glowSign: 0,
    ratchetKick: 0,
  });

  const panelTexBundle = useMemo(
    () =>
      createPedestalPanelTexture({
        stat,
        value,
        costPreview: cost,
        isDanger,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stat],
  );

  // A tired bulb behind the paper keeps the dial readable in the dark
  const dialMaterial = useMemo(() => {
    const map = panelTexBundle.texture;
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffdca8', emissiveIntensity: DIAL_GLOW, roughness: 0.34 });
  }, [panelTexBundle]);
  const alarmMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#4a0d08', emissive: '#ff2410', emissiveIntensity: 0, roughness: 0.22 }),
    [],
  );
  useEffect(() => () => alarmMaterial.dispose(), [alarmMaterial]);
  useEffect(() => {
    return () => {
      panelTexBundle.texture.dispose();
      dialMaterial.dispose();
    };
  }, [panelTexBundle, dialMaterial]);

  useEffect(() => {
    if (pulseNonce === lastPulseNonceRef.current) return;
    lastPulseNonceRef.current = pulseNonce;
    if (pulseNonce > 0 && dialMode !== 'silent_quick') {
      pulseTimer.current = 0.58;
      lastPulseDelta.current = pulseDelta;
      // Also trigger a crisp directional bezel flash even when wheel value stays deferred!
      const r = rollRef.current;
      if (!r.rolling && pulseDelta !== 0) {
        r.glowDuration = 0.48;
        r.glowTimer = 0.48;
        r.glowSign = pulseDelta > 0 ? 1 : -1;
      }
    }
  }, [pulseNonce, pulseDelta, dialMode]);

  // Trigger magnitude-scaled mechanical wheel roll when stat value changes (direct silent .set() on loading/init/reset!)
  useEffect(() => {
    const r = rollRef.current;
    const clampedNext = THREE.MathUtils.clamp(value, 0, 100);

    if (silentInit || lastSilentKeyRef.current !== silentResetKey) {
      lastSilentKeyRef.current = silentResetKey;
      r.startVal = clampedNext;
      r.targetVal = clampedNext;
      r.currentVal = clampedNext;
      r.prevVal = clampedNext;
      r.elapsed = 0;
      r.duration = 0;
      r.rolling = false;
      r.isSilent = true;
      r.glowTimer = 0;
      r.glowSign = 0;
      r.ratchetKick = 0;
      r.lastIntCrossed = Math.round(clampedNext);
      drawPedestalPanelCanvas(panelTexBundle.canvas, {
        stat,
        value: clampedNext,
        costPreview: cost,
        incomingDamage,
        isDanger,
        rollVelocity: 0,
        rollTone: 0,
      });
      panelTexBundle.texture.needsUpdate = true;
      return;
    }

    if (Math.abs(clampedNext - r.targetVal) < 0.01) {
      // Static metadata update (costPreview / incomingDamage / isDanger) without changing wheel value
      if (!r.rolling) {
        drawPedestalPanelCanvas(panelTexBundle.canvas, {
          stat,
          value: r.currentVal,
          costPreview: cost,
          incomingDamage,
          isDanger,
        });
        panelTexBundle.texture.needsUpdate = true;
      }
      return;
    }

    const delta = clampedNext - r.currentVal;
    const absDelta = Math.abs(delta);
    const dir: 1 | -1 = delta >= 0 ? 1 : -1;
    const totalSteps = Math.max(1, Math.round(absDelta));
    const isSilent = dialMode === 'silent_quick';

    if (reducedMotion) {
      r.startVal = clampedNext;
      r.targetVal = clampedNext;
      r.currentVal = clampedNext;
      r.prevVal = clampedNext;
      r.rolling = false;
      r.isSilent = isSilent;
      r.glowTimer = 0;
      r.ratchetKick = 0;
      r.lastIntCrossed = Math.round(clampedNext);
      drawPedestalPanelCanvas(panelTexBundle.canvas, {
        stat,
        value: clampedNext,
        costPreview: cost,
        incomingDamage,
        isDanger,
      });
      panelTexBundle.texture.needsUpdate = true;
      if (!isSilent) {
        audioDirector.playDialLatch({
          stat,
          delta: dir * totalSteps,
          finalValue: Math.round(clampedNext),
        });
      }
      return;
    }

    // Magnitude-adaptive spin duration synced with sequencerSpeed (1x / 2x)
    const speedDiv = sequencerSpeed === 2 ? 2 : 1;
    const duration = isSilent
      ? computeSilentDialRollDurationMs(absDelta) / (1000 * speedDiv)
      : computeDialRollDurationMs(absDelta) / (1000 * speedDiv);

    r.startVal = r.currentVal;
    r.targetVal = clampedNext;
    r.elapsed = 0;
    r.duration = duration;
    r.rolling = true;
    r.isSilent = isSilent;
    r.direction = dir;
    r.totalSteps = totalSteps;
    r.stepsCrossed = 0;
    r.lastIntCrossed = dir > 0 ? Math.floor(r.currentVal) : Math.ceil(r.currentVal);
    r.glowDuration = duration + (isSilent ? 0.14 : 0.36) / speedDiv;
    r.glowTimer = r.glowDuration;
    r.glowSign = dir;
    if (isSilent) {
      r.ratchetKick = 0;
    } else {
      // Clear any lingering overview hit-pulse so close-up dial settlement is purely numerical
      pulseTimer.current = 0;
    }
  }, [
    panelTexBundle,
    stat,
    value,
    cost,
    incomingDamage,
    isDanger,
    reducedMotion,
    sequencerSpeed,
    dialMode,
    silentInit,
    silentResetKey,
  ]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    const speedMult = sequencerSpeed === 2 ? 2 : 1;
    if (pulseTimer.current > 0) {
      pulseTimer.current = Math.max(0, pulseTimer.current - dt * speedMult);
    }
    if (inspectShakeTimer.current > 0) {
      inspectShakeTimer.current = Math.max(0, inspectShakeTimer.current - dt);
    }
    if (tapNudgeTimer.current > 0) {
      tapNudgeTimer.current = Math.max(0, tapNudgeTimer.current - dt);
    }

    // The caged lamp warns of a card this gauge cannot pay for, and of a gauge that is nearly empty
    const alarm = metaRef.current.isDanger || rollRef.current.targetVal <= VITAL_THRESHOLDS.red;
    const alarmGlow = !alarm ? 0 : reducedMotion ? 1.5 : 1.35 + 0.85 * Math.sin(t * 5.2);
    alarmMaterial.emissiveIntensity = THREE.MathUtils.damp(alarmMaterial.emissiveIntensity, alarmGlow, 14, dt);

    // Drive continuous 3D rolling-wheel counter canvas + progressive ratchet ticks (ceremonial only)
    const r = rollRef.current;
    if (r.rolling) {
      r.elapsed += dt;
      const u = Math.min(1, r.elapsed / Math.max(0.06, r.duration));
      const prevVal = r.currentVal;
      const targetInt = Math.round(r.targetVal);
      let nextVal: number;

      if (r.isSilent) {
        // Silent quick glide during player card play / undo: zero audio ticks, zero latch, zero violent kick
        const easeOut = 1 - Math.pow(1 - u, 3);
        nextVal = u >= 1 ? r.targetVal : r.startVal + (r.targetVal - r.startVal) * easeOut;
        r.ratchetKick = 0;
      } else {
        if (u < 0.93) {
          // Weighted mechanical flywheel S-curve: deliberate SLOW startup -> brisk FAST mid-spin -> weighty SLOW wind-down
          const p = u / 0.93;
          const easeCubic = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          const easeQuint = p < 0.5 ? 16 * Math.pow(p, 5) : 1 - Math.pow(-2 * p + 2, 5) / 2;
          const easeSlowFastSlow = easeCubic * 0.35 + easeQuint * 0.65;
          const smoothVal = r.startVal + (r.targetVal - r.startVal) * easeSlowFastSlow;

          // Mechanical Ratchet-Tooth Engagement (棘轮啮合步进感)
          const slowEngagement = 1 - Math.sin(p * Math.PI) * 0.68;
          const toothMod = 0.088 * slowEngagement;
          const rawStepped = smoothVal - Math.sin(smoothVal * Math.PI * 2) * toothMod;
          nextVal =
            r.direction > 0
              ? Math.min(r.targetVal, Math.max(r.startVal, rawStepped))
              : Math.max(r.targetVal, Math.min(r.startVal, rawStepped));
        } else if (u < 1) {
          // Crisp mechanical pawl detent lock-in (tiny overshoot then solid snap into resting notch)
          const p = (u - 0.93) / 0.07;
          const overshootAmt = Math.min(0.14, 0.06 + r.totalSteps * 0.005);
          nextVal = THREE.MathUtils.clamp(
            r.targetVal + Math.sin(p * Math.PI) * overshootAmt * r.direction,
            0,
            100,
          );
        } else {
          nextVal = r.targetVal;
        }

        // Detect every integer digit crossed along the drum -> fire mechanical ratchet click + pedestal micro-kick!
        if (r.direction > 0) {
          const crossed = Math.floor(nextVal + 0.0001);
          if (crossed > r.lastIntCrossed && crossed < targetInt) {
            r.stepsCrossed += crossed - r.lastIntCrossed;
            r.lastIntCrossed = crossed;
            r.ratchetKick = 1.0;
            audioDirector.playDialTick({
              stat,
              stepIndex: r.stepsCrossed,
              totalSteps: r.totalSteps,
              direction: 1,
              currentValue: nextVal,
            });
          }
        } else {
          const crossed = Math.ceil(nextVal - 0.0001);
          if (crossed < r.lastIntCrossed && crossed > targetInt) {
            r.stepsCrossed += r.lastIntCrossed - crossed;
            r.lastIntCrossed = crossed;
            r.ratchetKick = 1.0;
            audioDirector.playDialTick({
              stat,
              stepIndex: r.stepsCrossed,
              totalSteps: r.totalSteps,
              direction: -1,
              currentValue: nextVal,
            });
          }
        }

        if (r.ratchetKick > 0) {
          r.ratchetKick = Math.max(0, r.ratchetKick - dt * 15);
        }
      }

      const velocity = (nextVal - prevVal) / Math.max(0.004, dt);
      r.prevVal = prevVal;
      r.currentVal = nextVal;

      if (r.glowTimer > 0) {
        r.glowTimer = Math.max(0, r.glowTimer - dt);
      }
      const glowStrength = r.glowDuration > 0 ? r.glowTimer / r.glowDuration : 0;

      if (u >= 1) {
        r.rolling = false;
        r.currentVal = r.targetVal;
        r.lastIntCrossed = targetInt;
        if (!r.isSilent) {
          r.ratchetKick = 1.35;
          audioDirector.playDialLatch({
            stat,
            delta: r.direction * r.totalSteps,
            finalValue: targetInt,
          });
        }
      }

      const meta = metaRef.current;
      drawPedestalPanelCanvas(panelTexBundle.canvas, {
        stat,
        value: r.currentVal,
        costPreview: meta.cost,
        incomingDamage: meta.incomingDamage,
        isDanger: meta.isDanger,
        rollVelocity: u >= 1 ? 0 : velocity,
        rollTone: r.glowSign * glowStrength * (r.isSilent ? 0.45 : 1),
      });
      panelTexBundle.texture.needsUpdate = true;
    } else if (r.glowTimer > 0) {
      r.glowTimer = Math.max(0, r.glowTimer - dt);
      const glowStrength = r.glowDuration > 0 ? r.glowTimer / r.glowDuration : 0;
      const meta = metaRef.current;
      drawPedestalPanelCanvas(panelTexBundle.canvas, {
        stat,
        value: r.currentVal,
        costPreview: meta.cost,
        incomingDamage: meta.incomingDamage,
        isDanger: meta.isDanger,
        rollVelocity: 0,
        rollTone: r.glowSign * glowStrength,
      });
      panelTexBundle.texture.needsUpdate = true;
    }

    // Decay per-tooth mechanical ratchet kick cleanly even right after final latch
    if (!r.rolling && r.ratchetKick > 0) {
      r.ratchetKick = Math.max(0, r.ratchetKick - dt * 14);
    }

    // Physical pedestal vibration + rocking tremor on damage/cost, proud hydraulic pulse on gains,
    // plus crisp per-tooth mechanical ratchet micro-jolt & 3-click close-up inspection tremor!
    if (rootRef.current) {
      const kickY = !reducedMotion && r.ratchetKick > 0 ? r.ratchetKick * 0.011 * r.direction : 0;
      const kickRotX = !reducedMotion && r.ratchetKick > 0 ? r.ratchetKick * 0.012 * -r.direction : 0;

      // Subtle tactile elastic tremor when triggered via 3 rapid clicks in Statues Close-Up view
      let inspectX = 0;
      let inspectY = 0;
      let inspectZ = 0;
      let inspectRotZ = 0;
      let inspectRotX = 0;
      if (!reducedMotion && inspectShakeTimer.current > 0) {
        const u = inspectShakeTimer.current / 0.42;
        const env = u * u;
        inspectX = Math.sin(t * 72) * 0.018 * env;
        inspectY = Math.sin((1 - u) * Math.PI) * 0.016 * u;
        inspectZ = Math.cos(t * 58) * 0.011 * env;
        inspectRotZ = Math.sin(t * 64) * 0.024 * env;
        inspectRotX = Math.cos(t * 52) * 0.014 * env;
      } else if (!reducedMotion && tapNudgeTimer.current > 0) {
        const u = tapNudgeTimer.current / 0.12;
        inspectY = -Math.sin(u * Math.PI) * 0.008;
        inspectRotZ = Math.sin(u * Math.PI * 2) * 0.006;
      }

      if (!reducedMotion && pulseTimer.current > 0 && lastPulseDelta.current < 0) {
        const u = pulseTimer.current / 0.58;
        const magScale = Math.min(1.5, 0.85 + Math.abs(lastPulseDelta.current) * 0.045);
        const joltX = Math.sin(t * 82) * 0.056 * u * u * magScale;
        const joltZ = Math.cos(t * 67) * 0.032 * u * u * magScale;
        const rockZ = Math.sin(t * 54) * 0.045 * u * u * magScale;
        rootRef.current.position.set(position[0] + joltX + inspectX, position[1] + kickY + inspectY, position[2] + joltZ + inspectZ);
        rootRef.current.rotation.set(kickRotX + inspectRotX, rotationY, rockZ + inspectRotZ);
      } else if (!reducedMotion && pulseTimer.current > 0 && lastPulseDelta.current > 0) {
        const u = 1 - pulseTimer.current / 0.58;
        const lift = Math.sin(u * Math.PI) * 0.042 * (1 - u * 0.5);
        const microThrum = Math.sin(t * 48) * 0.008 * (1 - u);
        rootRef.current.position.set(position[0] + microThrum + inspectX, position[1] + lift + kickY + inspectY, position[2] + inspectZ);
        rootRef.current.rotation.set(kickRotX + inspectRotX, rotationY, inspectRotZ);
      } else {
        rootRef.current.position.set(position[0] + inspectX, position[1] + kickY + inspectY, position[2] + inspectZ);
        rootRef.current.rotation.set(kickRotX + inspectRotX, rotationY, inspectRotZ);
      }
    }

  });

  // A full-height box around the factory also intercepted the vault behind its roof.
  const hitbox = useMemo(() => {
    const deck = riserHeight + .5;
    const regions = [new THREE.BoxGeometry(1.43, deck, 1.04).translate(0,deck/2,0)];
    if(stat==='RO') {
      regions.push(new THREE.BoxGeometry(1.01,.62,.52).translate(0,deck+.31,-.03),
        new THREE.BoxGeometry(.34,.59,.33).translate(-.23,deck+.86,-.14));
    } else if(stat==='FS') {
      regions.push(new THREE.BoxGeometry(1.0,.76,.68).translate(0,deck+.38,-.05));
    } else {
      regions.push(new THREE.BoxGeometry(.78,.98,.57).translate(.05,deck+.49,-.04));
    }
    return mergeGeometries(regions);
  },[stat,riserHeight]);
  useEffect(()=>()=>hitbox.dispose(),[hitbox]);

  return (
    <group>
      <mesh geometry={hitbox}
        position={[position[0], 0, position[2]]}
        rotation={[0, rotationY, 0]}
        visible={Boolean(onClickStatue)}
        raycast={onClickStatue ? DEFAULT_MESH_RAYCAST : NOOP_RAYCAST}
        onClick={(e) => {
          if (!onClickStatue) return;
          e.stopPropagation();
          if (isStatuesView) {
            // Statue inspection SFX + subtle tremor allowed ONLY in Statues Close-Up via 3 rapid clicks
            const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const tracker = inspectClicksRef.current;
            if (nowMs < tracker.cooldownUntilMs) return;
            if (nowMs - tracker.lastAtMs > 1200) {
              tracker.count = 0;
            }
            tracker.count += 1;
            tracker.lastAtMs = nowMs;
            if (tracker.count < 3) {
              tapNudgeTimer.current = 0.12;
              audioDirector.playStatueTap(stat, tracker.count);
            } else {
              tracker.count = 0;
              tracker.cooldownUntilMs = nowMs + 600;
              inspectShakeTimer.current = 0.42;
              audioDirector.playStatueStory(stat);
            }
            return;
          }
          onClickStatue(stat);
        }}
        onPointerOver={(e) => {
          if (!onClickStatue) return;
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          if (!onClickStatue) return;
          document.body.style.cursor = 'auto';
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>

      {/* The candle stands on a card cabinet, the strongbox on its shipping crate, the works on the table itself */}
      {riserHeight > 0.02 && (
        <mesh geometry={part(stat === 'CT' ? 'riser_ct' : 'riser_fs')} material={material}
          position={[position[0], 0, position[2]]} rotation={[0, rotationY, 0]}
          castShadow receiveShadow raycast={NOOP_RAYCAST} />
      )}

      <group
        ref={rootRef}
        position={position}
        rotation={[0, rotationY, 0]}
        scale={PEDESTAL_SCALE}
      >
        <mesh geometry={part('box_body')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
        <mesh geometry={part('box_screen')} material={dialMaterial} receiveShadow raycast={NOOP_RAYCAST} />
        <mesh geometry={part('box_bulb')} material={alarmMaterial} raycast={NOOP_RAYCAST} />
        {/* Mount each vital prop flush on top deck at local [0, 0.72, -0.07] */}
        <group position={[0, 0.72, -0.07]}>{children}</group>
      </group>
    </group>
  );
};

/**
 * Vital 01: CT. A tallow candle beside a steel rule. The wax burns down with the value, and a red wire on the rule
 * marks what a card would leave.
 */
const CTCandleProp: React.FC<{
  value: number;
  cost: number;
  pulseNonce: number;
  pulseDelta: number;
  sequencerSpeed?: SequencerSpeed;
  silentInit?: boolean;
  silentResetKey?: string;
}> = ({ value, cost, pulseNonce, pulseDelta, sequencerSpeed = 1, silentInit = false, silentResetKey = '' }) => {
  const { part, material } = useDeskProps('statues');
  const waxMaterial = useMemo(() => litByCandle(material.clone(), 1), [material]);
  useEffect(() => () => waxMaterial.dispose(), [waxMaterial]);

  const candleBodyRef = useRef<THREE.Mesh>(null);
  const candleTopRef = useRef<THREE.Mesh>(null);
  const flameMeshRef = useRef<THREE.Mesh>(null);
  const cutRingRef = useRef<THREE.Mesh>(null);
  const ashRef = useRef<THREE.InstancedMesh>(null);
  const currentScaleY = useRef(Math.max(0.08, value / 100));
  const lastSilentKeyRef = useRef(silentResetKey);
  const prevValueRef = useRef(value);
  const lastPulseNonceRef = useRef(pulseNonce);
  const meltTimer = useRef(0);
  const lastDelta = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    if (silentInit || lastSilentKeyRef.current !== silentResetKey) {
      lastSilentKeyRef.current = silentResetKey;
      prevValueRef.current = value;
      currentScaleY.current = THREE.MathUtils.clamp(value / 100, 0.08, 1.0);
      meltTimer.current = 0;
      return;
    }
    if (value !== prevValueRef.current) {
      prevValueRef.current = value;
      // Clear residual overview hit-flutter when numerical settlement begins
      meltTimer.current = 0;
    }
  }, [value, silentInit, silentResetKey]);

  const flameMat = useMemo(
    () => createCandleFlameMaterial({ health: 0.74, coreColor: '#F4D6A1', midColor: '#E19D51', rimColor: '#A45D25', baseColor: '#756252' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const ashSeeds = useMemo(
    () =>
      Array.from({ length: CANDLE_ASH_COUNT }, (_, i) => ({
        ang: (i / CANDLE_ASH_COUNT) * Math.PI * 2,
        rad: 0.06 + (i % 3) * 0.04,
        spd: 0.65 + (i % 4) * 0.16,
      })),
    [],
  );

  useEffect(() => {
    return () => flameMat.dispose();
  }, [flameMat]);

  useEffect(() => {
    if (pulseNonce === lastPulseNonceRef.current) return;
    lastPulseNonceRef.current = pulseNonce;
    if (pulseNonce > 0) {
      meltTimer.current = 0.56;
      lastDelta.current = pulseDelta;
    }
  }, [pulseNonce, pulseDelta]);

  // A light that stays behind when the candle is gone would shine on the other gauges
  useEffect(() => () => { candleLight.power.value = 0; }, []);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    const speedMult = sequencerSpeed === 2 ? 2 : 1;
    if (meltTimer.current > 0) meltTimer.current = Math.max(0, meltTimer.current - dt * speedMult);

    const targetScale = THREE.MathUtils.clamp(value / 100, 0.08, 1.0);
    currentScaleY.current = THREE.MathUtils.lerp(
      currentScaleY.current,
      targetScale,
      1 - Math.exp(-8 * dt),
    );

    if (candleBodyRef.current) {
      candleBodyRef.current.scale.y = currentScaleY.current;
    }

    const waxTop = WAX_FOOT + WAX_LENGTH * currentScaleY.current;
    if (candleTopRef.current) candleTopRef.current.position.y = waxTop;
    const flameY = waxTop + 0.048;
    if (flameMeshRef.current) {
      flameMeshRef.current.position.y = flameY;
      flameMeshRef.current.visible = value > 0;
      const flutter =
        meltTimer.current > 0 && lastDelta.current < 0
          ? Math.sin(t * 52) * 0.16 * (meltTimer.current / 0.56)
          : 0;
      const surge =
        meltTimer.current > 0
          ? lastDelta.current > 0
            ? 1 + Math.sin((meltTimer.current / 0.56) * Math.PI) * 0.62
            : 1 - Math.sin((meltTimer.current / 0.56) * Math.PI) * 0.45 + flutter
          : 1;
      const widthScale =
        meltTimer.current > 0 && lastDelta.current > 0
          ? 1 + Math.sin((meltTimer.current / 0.56) * Math.PI) * 0.24
          : 1;
      flameMeshRef.current.scale.set(widthScale, Math.max(0.32, surge), widthScale);
      flameMeshRef.current.getWorldPosition(candleLight.position.value);
      candleLight.position.value.y += 0.10;
      const flicker = 1 + 0.07 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 12.7 + 1.9) + 0.03 * Math.sin(t * 23.1);
      candleLight.power.value = value > 0 ? CANDLE_POWER * flicker * (0.55 + 0.45 * currentScaleY.current) * Math.max(0.4, surge) : 0;
    }

    flameMat.uniforms.uTime.value = t;
    if (ashRef.current) {
      const showAsh = (meltTimer.current > 0 && lastDelta.current < 0) || value <= 0;
      ashRef.current.visible = showAsh;
      if (showAsh) {
        const prog = value <= 0 ? (t * 0.6) % 1 : 1 - meltTimer.current / 0.56;
        for (let i = 0; i < CANDLE_ASH_COUNT; i++) {
          const s = ashSeeds[i];
          const p = (prog + i * 0.08) % 1;
          dummy.position.set(
            Math.cos(s.ang + t * 1.4) * (s.rad + p * 0.16),
            flameY + p * 0.85 * s.spd,
            Math.sin(s.ang + t * 1.4) * (s.rad + p * 0.16),
          );
          dummy.scale.setScalar(Math.max(0.001, Math.sin(p * Math.PI) * 0.075));
          dummy.updateMatrix();
          ashRef.current.setMatrixAt(i, dummy.matrix);
        }
        ashRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    if (cutRingRef.current) {
      const showRing = cost > 0;
      cutRingRef.current.visible = showRing;
      if (showRing) {
        const afterRatio = THREE.MathUtils.clamp((value - cost) / 100, 0.08, 1.0);
        cutRingRef.current.position.y = WAX_FOOT + WAX_LENGTH * afterRatio;
      }
    }
  });

  return (
    <group scale={0.94}>
      <mesh geometry={part('candle_holder')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <mesh ref={candleBodyRef} geometry={part('candle_body')} material={waxMaterial} position={[0, WAX_FOOT, 0]}
        castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <mesh ref={candleTopRef} geometry={part('candle_top')} material={waxMaterial} receiveShadow raycast={NOOP_RAYCAST} />
      <mesh ref={cutRingRef} geometry={part('cut_preview_ring')} material={material} visible={false} raycast={NOOP_RAYCAST} />
      <mesh ref={flameMeshRef} geometry={flameGeometry} material={flameMat} position={[0.022, 0, 0.005]} raycast={NOOP_RAYCAST} />
      <instancedMesh
        ref={ashRef}
        args={[undefined, undefined, CANDLE_ASH_COUNT]}
        visible={false}
        raycast={NOOP_RAYCAST}
      >
        <sphereGeometry args={[1, 6, 5]} />
        <meshStandardMaterial color="#3A3532" transparent opacity={0.55} roughness={1} depthWrite={false} />
      </instancedMesh>
    </group>
  );
};

const BAR_HEIGHT = .06;

function createAssayStamp() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,256,256);
  ctx.textAlign = 'center';
  ctx.font = 'bold 44px Georgia, serif';
  ctx.lineWidth = 4;
  ctx.strokeStyle = ctx.fillStyle = '#686868';
  ctx.strokeRect(44,94,168,68);
  ctx.fillText('999.9',128,143);
  return new THREE.CanvasTexture(canvas);
}


// Eight-degree draft with narrow planar bevels and flat stacking faces.
function createBullionBar() {
  const vertices: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const ring = (y: number, inset: number) => {
    const x = .047 - inset, z = .244 - inset, c = .003;
    return [[-x+c,y,-z], [x-c,y,-z], [x,y,-z+c], [x,y,z-c],
            [x-c,y,z], [-x+c,y,z], [-x,y,z-c], [-x,y,-z+c]];
  };
  const bands = [ring(0,.003), ring(.003,0), ring(BAR_HEIGHT-.004,.0075), ring(BAR_HEIGHT,.011)];
  function triangle(...points: number[][]) {
    const top = points.every(p => p[1] === BAR_HEIGHT);
    for (const point of points) {
      vertices.push(...point);
      const [x,y,z] = point;
      if (top) uv.push(.5+z*2.05, .5-x*5.5);
      else uv.push(.5+(z+x)*1.45, .02+y*2.5);
      const shade = .55 + .45 * y / BAR_HEIGHT;
      colors.push(shade, shade, shade);
    }
  }
  for (let i = 0; i < 8; i++) {
    const j = (i+1)%8;
    for (let k = 0; k < 3; k++) {
      const lower = bands[k], upper = bands[k+1];
      triangle(lower[i], upper[i], upper[j]);
      triangle(lower[i], upper[j], lower[j]);
    }
    triangle([0,0,0], bands[0][i], bands[0][j]);
    triangle([0,BAR_HEIGHT,0], bands[3][j], bands[3][i]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  // A slight crown on each cast face varies reflections without rounding the silhouette.
  const normals = geometry.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    n.fromBufferAttribute(normals, i);
    n.x += vertices[i*3] * 1.25;
    n.y += (vertices[i*3+1] - BAR_HEIGHT/2) * 2.1;
    n.z += vertices[i*3+2] * .48;
    n.normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

/** Vital 02: FS. A cash cage with one bar of gold for every point, ten courses laid crosswise in turn. */
const FSVaultProp: React.FC<{
  value: number;
  cost: number;
  pulseNonce: number;
  pulseDelta: number;
  sequencerSpeed?: SequencerSpeed;
  silentInit?: boolean;
  silentResetKey?: string;
}> = ({ value, cost, pulseNonce, pulseDelta, sequencerSpeed = 1, silentInit = false, silentResetKey = '' }) => {
  const { part, material } = useDeskProps('statues');

  const instRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  // Per-bar falling / drop-in physical animation timers + tactile pulse rattle/gleam + dirty flag
  const prevActiveBarsRef = useRef(barCount(value));
  const lastSilentKeyRef = useRef(silentResetKey);
  const lastPulseNonceRef = useRef(pulseNonce);
  const barDropTimersRef = useRef<Float32Array>(new Float32Array(INGOT_COUNT));
  const barFallTimersRef = useRef<Float32Array>(new Float32Array(INGOT_COUNT));
  const pulseTimerRef = useRef(0);
  const pulseDeltaRef = useRef(0);
  const dirtyRef = useRef(true);

  useEffect(() => {
    if (pulseNonce === lastPulseNonceRef.current) return;
    lastPulseNonceRef.current = pulseNonce;
    if (pulseNonce > 0) {
      pulseTimerRef.current = 0.54;
      pulseDeltaRef.current = pulseDelta;
      dirtyRef.current = true;
    }
  }, [pulseNonce, pulseDelta]);

  const { ingotGeom, ingotMat } = useMemo(() => ({
    ingotGeom: createBullionBar(),
    ingotMat: new THREE.MeshStandardMaterial({
      color: '#ecb850', metalness: .92, roughness: .36, envMapIntensity: 2.3,
      map: createAssayStamp(),
      vertexColors: true,
    }),
  }), []);

  useEffect(() => {
    return () => {
      ingotGeom.dispose();
      ingotMat.map?.dispose();
      ingotMat.dispose();
    };
  }, [ingotGeom, ingotMat]);

  // Two stacks of five across, then ten lengthwise. Both cover the same tray.
  const barSlots = useMemo(() => Array.from({ length: INGOT_COUNT }, (_, i) => {
    const tier = Math.floor(i / BARS_PER_TIER);
    const slot = i % BARS_PER_TIER;
    const crosswise = tier % 2 === 0;
    return {
      x: crosswise ? (slot % 2 ? .248 : -.248) : (slot % 2 ? 1 : -1) * (.5 + Math.floor(slot/2)) * .099,
      z: crosswise ? [0, .099, -.099, .198, -.198][Math.floor(slot/2)] : 0,
      y: tier * BAR_HEIGHT,
      angle: crosswise ? Math.PI / 2 : 0,
    };
  }), []);

  useEffect(() => {
    const nextBars = barCount(value);
    if (silentInit || lastSilentKeyRef.current !== silentResetKey) {
      lastSilentKeyRef.current = silentResetKey;
      barDropTimersRef.current.fill(0);
      barFallTimersRef.current.fill(0);
      prevActiveBarsRef.current = nextBars;
      dirtyRef.current = true;
      return;
    }
    const prevBars = prevActiveBarsRef.current;
    if (nextBars !== prevBars) {
      // Clear any lingering overview hit-clatter when numerical bar settlement updates
      pulseTimerRef.current = 0;
    }
    const stagger = Math.min(.022, .32 / Math.max(1, Math.abs(nextBars - prevBars)));
    if (nextBars < prevBars) {
      for (let i = nextBars; i < prevBars; i++) {
        // Empty each tier from the top, never suspending bars above an empty shelf.
        barFallTimersRef.current[i] = 0.46 + (prevBars - 1 - i) * stagger;
        barDropTimersRef.current[i] = 0;
      }
    } else if (nextBars > prevBars) {
      for (let i = prevBars; i < nextBars; i++) {
        barDropTimersRef.current[i] = 0.34 + (i - prevBars) * stagger;
        barFallTimersRef.current[i] = 0;
      }
    }
    prevActiveBarsRef.current = nextBars;
    dirtyRef.current = true;
  }, [value, silentInit, silentResetKey]);

  useEffect(() => {
    dirtyRef.current = true;
  }, [cost]);

  // No two bars were cast from quite the same melt
  useEffect(() => {
    const tone = new THREE.Color();
    for (let i = 0; i < INGOT_COUNT; i++) {
      const v = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      instRef.current?.setColorAt(i, tone.setRGB(0.72 + 0.36 * v, 0.70 + 0.34 * v, 0.62 + 0.30 * v));
    }
    if (instRef.current?.instanceColor) instRef.current.instanceColor.needsUpdate = true;
  }, []);

  useFrame(({ clock }, rawDelta) => {
    if (!instRef.current) return;

    let hasActiveTimer = false;
    for (let i = 0; i < INGOT_COUNT; i++) {
      if (barFallTimersRef.current[i] > 0 || barDropTimersRef.current[i] > 0) {
        hasActiveTimer = true;
        break;
      }
    }
    if (!dirtyRef.current && cost === 0 && !hasActiveTimer && pulseTimerRef.current <= 0) {
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    const activeBars = barCount(value);
    const afterBars = barCount(value - cost);
    const pulse = cost > 0 ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 8.0) : 0;

    const speedMult = sequencerSpeed === 2 ? 2 : 1;
    if (pulseTimerRef.current > 0) {
      pulseTimerRef.current = Math.max(0, pulseTimerRef.current - dt * speedMult);
    }
    const pFrac = pulseTimerRef.current / 0.54;
    const isGainPulse = pulseDeltaRef.current > 0;
    // Brief warm golden shimmer on gold bars during gain feedback
    if (pulseTimerRef.current > 0 && isGainPulse) {
      ingotMat.emissive.set('#b59e73');
      ingotMat.emissiveIntensity = Math.sin(pFrac * Math.PI) * 0.26;
    } else if (ingotMat.emissiveIntensity > 0.001) {
      ingotMat.emissiveIntensity = 0;
    }

    for (let i = 0; i < INGOT_COUNT; i++) {
      const slot = barSlots[i];
      if (barFallTimersRef.current[i] > 0) {
        barFallTimersRef.current[i] = Math.max(0, barFallTimersRef.current[i] - dt);
      }
      if (barDropTimersRef.current[i] > 0) {
        barDropTimersRef.current[i] = Math.max(0, barDropTimersRef.current[i] - dt);
      }

      if (i < activeBars) {
        const dropT = barDropTimersRef.current[i];
        const progress = THREE.MathUtils.clamp(1 - dropT / 0.34, 0, 1);
        const dropY = Math.min(.28, .75-slot.y) * (1 - progress ** 2);
        const isSacrificed = cost > 0 && i >= afterBars;
        const bob = isSacrificed ? .008 + pulse * .006 : 0;
        let reactY = 0;
        let reactRotX = 0;
        let reactRotZ = 0;
        if (pFrac > 0) {
          const tier = Math.floor(i / BARS_PER_TIER);
          if (isGainPulse) {
            // Tier-by-tier rising golden resonance wave
            const wavePhase = THREE.MathUtils.clamp((1 - pFrac) * 2.2 - tier * 0.112, 0, 1);
            reactY = Math.sin(wavePhase * Math.PI) * 0.034;
          } else {
            // Tactile gold-bar clatter & jitter inside vault cage on cost/hit
            const rattle = pFrac * pFrac;
            reactY = Math.abs(Math.sin(clock.elapsedTime * 56 + i * 1.7)) * 0.024 * rattle;
            reactRotX = Math.sin(clock.elapsedTime * 64 + i * 2.1) * 0.075 * rattle;
            reactRotZ = Math.cos(clock.elapsedTime * 58 + i * 1.3) * 0.065 * rattle;
          }
        }
        dummy.position.set(slot.x, slot.y + bob + dropY + reactY, slot.z);
        dummy.rotation.set(reactRotX, slot.angle, reactRotZ);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        instRef.current.setMatrixAt(i, dummy.matrix);
      } else if (barFallTimersRef.current[i] > 0) {
        const rem = barFallTimersRef.current[i];
        const prog = THREE.MathUtils.clamp(1 - rem / 0.46, 0, 1);
        const fallY = slot.y + 0.14 * prog - 1.45 * prog * prog;
        const fwdZ = slot.z + prog * 0.68;
        const sc = Math.max(0.01, 1 - Math.max(0, prog - 0.65) / 0.35);
        dummy.position.set(slot.x + (i % 2 === 0 ? 0.08 : -0.08) * prog, fallY, fwdZ);
        dummy.rotation.set(prog * 3.2, slot.angle + prog * 1.4, prog * 2.1);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        instRef.current.setMatrixAt(i, dummy.matrix);
      } else {
        dummy.position.set(0, -10, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        instRef.current.setMatrixAt(i, dummy.matrix);
      }
    }

    instRef.current.instanceMatrix.needsUpdate = true;
    dirtyRef.current = false;
  });

  return (
    <group scale={1.0}>
      <mesh geometry={part('vault_cage')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <group position={[0, 0.109, 0]}>
        <instancedMesh
          ref={instRef}
          args={[ingotGeom, ingotMat, INGOT_COUNT]}
          castShadow receiveShadow
          raycast={NOOP_RAYCAST}
          frustumCulled={false}
        />
      </group>
    </group>
  );
};

/** The output that lights each window, left to right along each row; the last one is the glass in the roof */
const WINDOW_THRESHOLDS = [76, 88, 96, 36, 52, 67, 1, 17, 10, 25, 44, 60, 80];

/** Vital 03: RO. Output lights the windows one by one, turns the flywheel and feeds the two stacks. */
const ROFactoryProp: React.FC<{
  value: number;
  pulseNonce: number;
  pulseDelta: number;
  sequencerSpeed?: SequencerSpeed;
  reducedMotion: boolean;
}> = ({ value, pulseNonce, pulseDelta, sequencerSpeed = 1, reducedMotion }) => {
  const { part, material } = useDeskProps('statues');

  const factoryGrpRef = useRef<THREE.Group>(null);
  const steam = useMemo(createSteam, []);
  const activity = THREE.MathUtils.clamp(value / 100, 0, 1);
  const prevValueRef = useRef(value);
  const lastPulseNonceRef = useRef(pulseNonce);
  const pulseTimerRef = useRef(0);
  const pulseDeltaRef = useRef(0);
  const windows = useMemo(() => createFactoryWindows(part), [part]);
  useEffect(() => () => { windows.geometry.dispose(); windows.material.dispose(); }, [windows]);
  useEffect(() => () => { steam.geometry.dispose(); steam.material.dispose(); }, [steam]);
  useEffect(() => {
    if (value !== prevValueRef.current) {
      prevValueRef.current = value;
      pulseTimerRef.current = 0;
    }
  }, [value]);

  useEffect(() => {
    if (pulseNonce === lastPulseNonceRef.current) return;
    lastPulseNonceRef.current = pulseNonce;
    if (pulseNonce > 0) {
      pulseTimerRef.current = 0.58;
      pulseDeltaRef.current = pulseDelta;
    }
  }, [pulseNonce, pulseDelta]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    const speedMult = sequencerSpeed === 2 ? 2 : 1;
    if (pulseTimerRef.current > 0) {
      pulseTimerRef.current = Math.max(0, pulseTimerRef.current - dt * speedMult);
    }
    const pFrac = reducedMotion ? 0 : pulseTimerRef.current / 0.58;
    const isGain = pulseDeltaRef.current > 0;

    // Physical factory vibration (shudder on cost/hit, energetic piston chug on gain)
    if (factoryGrpRef.current) {
      if (pFrac > 0) {
        if (isGain) {
          const chugY = Math.abs(Math.sin(t * 28)) * 0.036 * pFrac;
          factoryGrpRef.current.position.set(0, chugY, 0);
          factoryGrpRef.current.scale.set(1.02 * (1 + chugY * 0.4), 1.02 * (1 + chugY * 1.1), 1.02 * (1 + chugY * 0.4));
        } else {
          const shudder = pFrac * pFrac;
          factoryGrpRef.current.position.set(
            Math.sin(t * 76) * 0.038 * shudder,
            0,
            Math.cos(t * 62) * 0.022 * shudder,
          );
          factoryGrpRef.current.scale.setScalar(1.02);
        }
      } else {
        factoryGrpRef.current.position.set(0, 0, 0);
        factoryGrpRef.current.scale.setScalar(1.02);
      }
    }

    const surge = Math.sin(pFrac * Math.PI) * (isGain ? 1 : -1);
    const { uLevel, uTime } = windows.material.uniforms;
    if (!reducedMotion) uTime.value = t;
    for (let i = 0; i < WINDOW_COUNT; i++) {
      const target = value >= WINDOW_THRESHOLDS[i] ? 0.62 + activity * 0.38 + surge * 0.18 : 0;
      uLevel.value[i] = reducedMotion || value === 0 ? target : THREE.MathUtils.damp(uLevel.value[i], target, 10, dt);
    }
    const {flow, outputLevel, pulse} = steam.material.uniforms;
    if (!reducedMotion) flow.value += dt * (.32 + activity*.47 + Math.abs(surge)*.18);
    outputLevel.value = activity;
    pulse.value = surge;
  });

  return (
    <group ref={factoryGrpRef} scale={1.02}>
      <mesh geometry={part('factory_body')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      <mesh geometry={windows.geometry} material={windows.material} raycast={NOOP_RAYCAST} />
      <Flywheel geometry={part('flywheel')} material={material} speed={activity} still={reducedMotion} />
      <mesh visible={activity > 0} geometry={steam.geometry} material={steam.material}
        raycast={NOOP_RAYCAST} frustumCulled={false} />
    </group>
  );
};

/**
 * V3 Left Desk Wing — 3 Prominently Scaled Status Statues (`CT`, `FS`, `RO`):
 * 100% unobstructed by bottom hand cards in BOTH Overview & Tabletop views,
 * with independent hitboxes and instrument dials.
 */
export const VitalPedestals: React.FC<VitalPedestalsProps> = ({
  stats,
  visibleStats,
  costPreview,
  dangerStats,
  statuePulse = null,
  statuePulses = null,
  projectedTurnEndNetDamage,
  reducedMotion = false,
  sequencerSpeed = 1,
  dialMode = 'ceremonial',
  isStatuesView = false,
  silentInit = false,
  silentResetKey = '',
  onClickStatue,
}) => {
  const ctPulseNonce = statuePulses?.CT.nonce || (statuePulse?.stat === 'CT' ? statuePulse.nonce : 0);
  const ctPulseDelta = statuePulses?.CT.nonce ? statuePulses.CT.delta : statuePulse?.stat === 'CT' ? statuePulse.delta : 0;
  const fsPulseNonce = statuePulses?.FS.nonce || (statuePulse?.stat === 'FS' ? statuePulse.nonce : 0);
  const fsPulseDelta = statuePulses?.FS.nonce ? statuePulses.FS.delta : statuePulse?.stat === 'FS' ? statuePulse.delta : 0;
  const roPulseNonce = statuePulses?.RO.nonce || (statuePulse?.stat === 'RO' ? statuePulse.nonce : 0);
  const roPulseDelta = statuePulses?.RO.nonce ? statuePulses.RO.delta : statuePulse?.stat === 'RO' ? statuePulse.delta : 0;

  return (
    <group>
      {(!visibleStats || visibleStats.includes('CT')) && (
        <PedestalBase
          stat="CT"
          value={stats.CT}
          cost={costPreview.CT ?? 0}
          isDanger={dangerStats.includes('CT')}
          incomingDamage={projectedTurnEndNetDamage?.CT ?? 0}
          pulseNonce={ctPulseNonce}
          pulseDelta={ctPulseDelta}
          reducedMotion={reducedMotion}
          sequencerSpeed={sequencerSpeed}
          dialMode={dialMode}
          isStatuesView={isStatuesView}
          silentInit={silentInit}
          silentResetKey={silentResetKey}
          position={STATUE_LAYOUT.CT.basePos}
          riserHeight={STATUE_LAYOUT.CT.riserHeight}
          rotationY={STATUE_LAYOUT.CT.rotY}
          onClickStatue={onClickStatue}
        >
          <CTCandleProp
            value={stats.CT}
            cost={costPreview.CT ?? 0}
            pulseNonce={ctPulseNonce}
            pulseDelta={ctPulseDelta}
            sequencerSpeed={sequencerSpeed}
            silentInit={silentInit}
            silentResetKey={silentResetKey}
          />
        </PedestalBase>
      )}

      {(!visibleStats || visibleStats.includes('FS')) && (
        <PedestalBase
          stat="FS"
          value={stats.FS}
          cost={costPreview.FS ?? 0}
          isDanger={dangerStats.includes('FS')}
          incomingDamage={projectedTurnEndNetDamage?.FS ?? 0}
          pulseNonce={fsPulseNonce}
          pulseDelta={fsPulseDelta}
          reducedMotion={reducedMotion}
          sequencerSpeed={sequencerSpeed}
          dialMode={dialMode}
          isStatuesView={isStatuesView}
          silentInit={silentInit}
          silentResetKey={silentResetKey}
          position={STATUE_LAYOUT.FS.basePos}
          riserHeight={STATUE_LAYOUT.FS.riserHeight}
          rotationY={STATUE_LAYOUT.FS.rotY}
          onClickStatue={onClickStatue}
        >
          <FSVaultProp
            value={stats.FS}
            cost={costPreview.FS ?? 0}
            pulseNonce={fsPulseNonce}
            pulseDelta={fsPulseDelta}
            sequencerSpeed={sequencerSpeed}
            silentInit={silentInit}
            silentResetKey={silentResetKey}
          />
        </PedestalBase>
      )}

      {(!visibleStats || visibleStats.includes('RO')) && (
        <PedestalBase
          stat="RO"
          value={stats.RO}
          cost={costPreview.RO ?? 0}
          isDanger={dangerStats.includes('RO')}
          incomingDamage={projectedTurnEndNetDamage?.RO ?? 0}
          pulseNonce={roPulseNonce}
          pulseDelta={roPulseDelta}
          reducedMotion={reducedMotion}
          sequencerSpeed={sequencerSpeed}
          dialMode={dialMode}
          isStatuesView={isStatuesView}
          silentInit={silentInit}
          silentResetKey={silentResetKey}
          position={STATUE_LAYOUT.RO.basePos}
          riserHeight={STATUE_LAYOUT.RO.riserHeight}
          rotationY={STATUE_LAYOUT.RO.rotY}
          onClickStatue={onClickStatue}
        >
          <ROFactoryProp
            reducedMotion={reducedMotion}
            value={stats.RO}
            pulseNonce={roPulseNonce}
            pulseDelta={roPulseDelta}
            sequencerSpeed={sequencerSpeed}
          />
        </PedestalBase>
      )}
    </group>
  );
};

preloadDeskProps('statues');
