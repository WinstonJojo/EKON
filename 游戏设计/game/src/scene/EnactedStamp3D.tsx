import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useDeskProps } from './deskProps';
import { ANCHOR_POSITIONS } from './spatialAnchors';
import type { StampTrigger } from '../sequencer/types';

export type { StampTrigger };

export interface EnactedStamp3DProps {
  trigger: StampTrigger | null;
  onImpact?: () => void;
}

const REST_POS = new THREE.Vector3(...ANCHOR_POSITIONS.stampRest);
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

/**
 * The ENACTED stamp (`stamp` in scripts/props_desk.py): wood on iron, resting in its ink tin.
 * - Consumes sequencer-computed `durationMs`, `impactRatio`, and `speed` directly
 *   so the downward slam lands on the EXACT single frame as `beat.onImpact` audio/shake
 *   at both 1x and 2x (P0-1: zero double-stamp!).
 * - Snaps cleanly back to `REST_POS` whenever `trigger` clears (zero replay/ghosting).
 */
export const EnactedStamp3D: React.FC<EnactedStamp3DProps> = ({ trigger, onImpact }) => {
  const { material, part } = useDeskProps('desk');

  const groupRef = useRef<THREE.Group>(null);
  const inkRingRef = useRef<THREE.Mesh>(null);
  const animRef = useRef({
    active: false,
    elapsed: 0,
    totalSec: 0.85,
    impactSec: 0.48,
    dwellEndSec: 0.64,
    impacted: false,
    isIntl: false,
    target: new THREE.Vector3(0, 0.12, 0.5),
  });
  const onImpactRef = useRef(onImpact);
  onImpactRef.current = onImpact;

  useEffect(() => {
    if (!trigger || trigger.nonce === 0) {
      animRef.current.active = false;
      animRef.current.elapsed = 0;
      animRef.current.impacted = false;
      if (groupRef.current) {
        groupRef.current.position.copy(REST_POS);
        groupRef.current.rotation.set(0, -0.25, 0);
        groupRef.current.scale.setScalar(0.85);
      }
      if (inkRingRef.current) {
        inkRingRef.current.visible = false;
      }
      return;
    }

    const totalSec = Math.max(0.32, (trigger.durationMs ?? 820) / 1000);
    const impactRatio = THREE.MathUtils.clamp(trigger.impactRatio ?? 0.56, 0.35, 0.72);
    const impactSec = totalSec * impactRatio;
    const speedDiv = trigger.speed ?? 1;
    const dwellEndSec = Math.min(totalSec * 0.82, impactSec + 0.15 / speedDiv);

    animRef.current.active = true;
    animRef.current.elapsed = 0;
    animRef.current.totalSec = totalSec;
    animRef.current.impactSec = impactSec;
    animRef.current.dwellEndSec = dwellEndSec;
    animRef.current.impacted = false;
    animRef.current.isIntl = Boolean(trigger.isIntl);
    animRef.current.target.set(...trigger.targetPos);
  }, [trigger]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const grp = groupRef.current;
    if (!grp) return;

    const anim = animRef.current;
    if (!anim.active) {
      grp.position.lerp(REST_POS, 1 - Math.exp(-12 * dt));
      grp.rotation.set(0, -0.25, 0);
      grp.scale.setScalar(0.85);
      if (inkRingRef.current) inkRingRef.current.visible = false;
      return;
    }

    anim.elapsed += dt;
    const t = anim.elapsed;
    const liftEnd = anim.impactSec * 0.66;

    if (t < liftEnd) {
      const u = t / Math.max(0.04, liftEnd);
      const ease = 1 - Math.pow(1 - u, 3);
      grp.position.lerpVectors(REST_POS, anim.target, ease);
      grp.position.y = Math.sin(u * Math.PI * 0.62) * 1.48 + 0.54;
      grp.rotation.set(0.18 * (1 - u), -0.25 + 0.14 * u, -0.18 * (1 - u));
      grp.scale.setScalar(0.85);
    } else if (t < anim.impactSec) {
      const u = (t - liftEnd) / Math.max(0.035, anim.impactSec - liftEnd);
      const slam = u * u * u * u;
      grp.position.set(
        anim.target.x,
        THREE.MathUtils.lerp(1.42, anim.target.y + 0.035, slam),
        anim.target.z,
      );
      grp.rotation.set(0, -0.11, 0);
      // Slight vertical stretch right before desk contact
      const stretch = slam * 0.05;
      grp.scale.set(0.85 * (1 - stretch * 0.4), 0.85 * (1 + stretch), 0.85 * (1 - stretch * 0.4));
    } else if (t < anim.dwellEndSec) {
      if (!anim.impacted) {
        anim.impacted = true;
        onImpactRef.current?.();
      }
      const dwellU = (t - anim.impactSec) / Math.max(0.04, anim.dwellEndSec - anim.impactSec);
      const squash = Math.exp(-dwellU * 5.2);
      grp.position.set(anim.target.x, anim.target.y + 0.025, anim.target.z);
      grp.rotation.set(0, -0.11, 0);
      grp.scale.set(
        0.85 * (1 + squash * 0.085),
        0.85 * (1 - squash * 0.14),
        0.85 * (1 + squash * 0.085),
      );
    } else if (t < anim.totalSec) {
      const u = (t - anim.dwellEndSec) / Math.max(0.07, anim.totalSec - anim.dwellEndSec);
      const ease = 1 - Math.pow(1 - u, 2.6);
      grp.position.lerpVectors(anim.target, REST_POS, ease);
      grp.position.y += Math.sin(u * Math.PI) * 0.48;
      grp.rotation.set(0, THREE.MathUtils.lerp(-0.11, -0.25, ease), 0);
      grp.scale.setScalar(0.85);
    } else {
      anim.active = false;
      grp.position.copy(REST_POS);
      grp.rotation.set(0, -0.25, 0);
      grp.scale.setScalar(0.85);
    }

    // Crisp matte ink imprint ring right under the stamp face upon impact (crimson or INTL Prussian blue!)
    if (inkRingRef.current) {
      if (t >= anim.impactSec && t < anim.totalSec) {
        const u = Math.min(1, (t - anim.impactSec) / Math.max(0.12, anim.totalSec - anim.impactSec));
        const easeOut = 1 - Math.pow(1 - u, 2.4);
        inkRingRef.current.visible = true;
        inkRingRef.current.position.set(anim.target.x, anim.target.y + 0.015, anim.target.z);
        inkRingRef.current.scale.setScalar(0.78 + easeOut * 0.68);
        const mat = inkRingRef.current.material as THREE.MeshBasicMaterial;
        mat.color.set(anim.isIntl ? '#234C70' : '#851B16');
        mat.opacity = (1 - u) * 0.72;
      } else {
        inkRingRef.current.visible = false;
      }
    }
  });

  return (
    <group>
      <group
        ref={groupRef}
        position={[REST_POS.x, REST_POS.y, REST_POS.z]}
        rotation={[0, -0.25, 0]}
        scale={0.85}
      >
        <mesh geometry={part('stamp')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
      </group>

      {/* Matte Archival Ink Imprint Ring (Crimson domestic / Prussian Blue INTL) */}
      <mesh
        ref={inkRingRef}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
        renderOrder={7}
        raycast={NOOP_RAYCAST}
      >
        <ringGeometry args={[0.26, 0.34, 28]} />
        <meshBasicMaterial
          color="#7B1D19"
          transparent
          opacity={0.55}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};
