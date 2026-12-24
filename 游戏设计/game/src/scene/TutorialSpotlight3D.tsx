import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ANCHOR_POSITIONS,
  STATUE_LAYOUT,
  type TutorialFocusTarget,
} from './spatialAnchors';

export interface TutorialSpotlight3DProps {
  focusTarget?: TutorialFocusTarget | null;
}

interface SpotlightZoneSpec {
  ringPos: [number, number, number];
  ringRadius: number;
  color: string;
}

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

function getZoneSpec(target: TutorialFocusTarget): SpotlightZoneSpec {
  switch (target) {
    case 'enemy':
      return {
        ringPos: [ANCHOR_POSITIONS.enemyHq[0], 0.08, ANCHOR_POSITIONS.enemyHq[2] - 0.72],
        ringRadius: 2.15,
        color: '#D8B376',
      };
    case 'statues':
      return {
        ringPos: [STATUE_LAYOUT.FS.basePos[0] + 0.04, 0.08, STATUE_LAYOUT.FS.basePos[2]],
        ringRadius: 2.65,
        color: '#D8B67A',
      };
    case 'hand_hq':
      return {
        ringPos: [ANCHOR_POSITIONS.playerHq[0], 0.08, ANCHOR_POSITIONS.playerHq[2] + 0.12],
        ringRadius: 1.55,
        color: '#DEC08A',
      };
    case 'tabletop_ongoing':
      return {
        ringPos: [1.15, 0.08, 0.1],
        ringRadius: 2.8,
        color: '#D8B67A',
      };
  }
}

/**
 * Camera-Guided Immersive 3D Tutorial Focus Ring:
 * Smoothly glides a dignified slow-turning patinated-bronze double tabletop ring onto
 * whichever physical zone the tutorial is explaining (zero extra pointLights!).
 */
export const TutorialSpotlight3D: React.FC<TutorialSpotlight3DProps> = ({
  focusTarget = null,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const outerRingRef = useRef<THREE.Mesh>(null);
  const innerRingRef = useRef<THREE.Mesh>(null);

  const curRingPos = useRef(new THREE.Vector3(0, 0.08, 0));
  const targetRingPos = useRef(new THREE.Vector3(0, 0.08, 0));
  const curRadius = useRef(1.6);
  const curOpacity = useRef(0);

  const outerMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#D8B67A',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const innerMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#F2E4C6',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      outerMat.dispose();
      innerMat.dispose();
    };
  }, [outerMat, innerMat]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const k = 1 - Math.exp(-7.5 * dt);

    const active = Boolean(focusTarget);
    if (focusTarget) {
      const spec = getZoneSpec(focusTarget);
      targetRingPos.current.set(...spec.ringPos);
      curRadius.current = THREE.MathUtils.lerp(curRadius.current, spec.ringRadius, k);
      outerMat.color.set(spec.color);
    }

    curRingPos.current.lerp(targetRingPos.current, k);
    curOpacity.current = THREE.MathUtils.lerp(curOpacity.current, active ? 1 : 0, k);

    const visible = curOpacity.current > 0.015;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.0);

    if (groupRef.current) {
      groupRef.current.visible = visible;
      groupRef.current.position.copy(curRingPos.current);
    }
    if (outerRingRef.current) {
      outerRingRef.current.rotation.z = t * 0.28;
      outerRingRef.current.scale.setScalar(curRadius.current * (1 + pulse * 0.04));
      outerMat.opacity = curOpacity.current * (0.20 + pulse * 0.12);
    }
    if (innerRingRef.current) {
      innerRingRef.current.rotation.z = -t * 0.42;
      innerRingRef.current.scale.setScalar(curRadius.current * 0.88);
      innerMat.opacity = curOpacity.current * (0.10 + pulse * 0.06);
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh
        ref={outerRingRef}
        rotation={[-Math.PI / 2, 0, 0]}
        material={outerMat}
        raycast={NOOP_RAYCAST}
        renderOrder={7}
      >
        <ringGeometry args={[0.972, 1.0, 72]} />
      </mesh>
      <mesh
        ref={innerRingRef}
        rotation={[-Math.PI / 2, 0, 0]}
        material={innerMat}
        raycast={NOOP_RAYCAST}
        renderOrder={7}
      >
        <ringGeometry args={[0.982, 0.994, 72]} />
      </mesh>
    </group>
  );
};
