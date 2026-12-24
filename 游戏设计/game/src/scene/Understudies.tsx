import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createVanishCardShaderMaterial } from './BattlefieldSlots';
import { createCurseSamples } from './CurseExit3D';
import { createDissolveMaterial } from './EnemyExit3D';

/**
 * Cards that burn, dissolve or vanish join the scene only when it happens, and their shaders with them. A hidden example
 * of each is there from the start, so that the game never stops to compile one (CompileFirst in BankerDeskScene.tsx).
 */
export const Understudies: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
  const group = useMemo(() => {
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    blank.needsUpdate = true;
    const sheet = new THREE.PlaneGeometry(0.01, 0.01);
    const all = new THREE.Group();
    all.visible = false;
    for (const material of [
      ...createCurseSamples(blank),
      createDissolveMaterial(blank, 'precision', reducedMotion),
      createVanishCardShaderMaterial(blank, false, false, reducedMotion),
    ]) {
      all.add(new THREE.Mesh(sheet, material));
    }
    return all;
  }, [reducedMotion]);

  useEffect(
    () => () => {
      for (const { geometry, material } of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
        geometry.dispose();
        material.dispose();
      }
    },
    [group],
  );

  return <primitive object={group} />;
};
