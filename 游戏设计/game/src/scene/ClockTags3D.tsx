import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { LanguageMode } from '../engine/types';
import { useDeskProps } from './deskProps';

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

function tagTexture(word: string, value: string, paint: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 304;
  canvas.height = 190;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cfc6b0';
    ctx.fillRect(0, 0, 304, 190);
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, 304, 74);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#efe6d0';
    ctx.font = `800 56px ${FONT}`;
    ctx.fillText(word, 152, 40, 284);
    ctx.fillStyle = paint;
    ctx.font = `900 116px ${FONT}`;
    ctx.fillText(value, 152, 134, 284);
    // Chipped enamel along the edges
    let s = value.length * 977 + word.length * 31 + 5;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) {
      const side = next();
      const x = side < 0.5 ? next() * 304 : side < 0.75 ? next() * 9 : 304 - next() * 9;
      const y = side < 0.25 ? next() * 7 : side < 0.5 ? 190 - next() * 7 : next() * 190;
      ctx.globalAlpha = 0.25 + next() * 0.4;
      ctx.fillStyle = '#2a201a';
      ctx.fillRect(x, y, 1 + next() * 7, 1 + next() * 4);
    }
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

/** The two marks the pressure is measured against, clipped to the roof of the clock */
export const ClockTags3D: React.FC<{
  roofY: number;
  targetP: number;
  maxControlP: number;
  lang: LanguageMode;
}> = ({ roofY, targetP, maxControlP, lang }) => {
  const { material, part } = useDeskProps('console');
  const en = lang === 'en';
  const faces = useMemo(() => {
    const face = (word: string, value: string, paint: string) =>
      new THREE.MeshStandardMaterial({ map: tagTexture(word, value, paint), roughness: 0.55, metalness: 0.04 });
    return [
      face(en ? 'SAFE' : '化解', `≤${targetP}`, '#1f5a40'),
      face(en ? 'LOST' : '失控', `>${maxControlP}`, '#92221a'),
    ];
  }, [en, targetP, maxControlP]);
  useEffect(
    () => () => {
      for (const face of faces) {
        face.map?.dispose();
        face.dispose();
      }
    },
    [faces],
  );
  return (
    <group>
      {faces.map((face, i) => (
        <group key={i} position={[0.36 + i * 0.5, roofY, 0.06]} rotation={[-0.1, i ? -0.05 : 0.04, 0]} scale={1.2}>
          <mesh geometry={part('tag_body')} material={material} castShadow receiveShadow raycast={NOOP_RAYCAST} />
          <mesh geometry={part('tag_face')} material={face} receiveShadow raycast={NOOP_RAYCAST} />
        </group>
      ))}
    </group>
  );
};
