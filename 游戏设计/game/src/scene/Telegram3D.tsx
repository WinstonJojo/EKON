import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { LanguageMode } from '../engine/types';
import { audioDirector } from '../audio/AudioDirector';
import { tableLabel } from '../components/tableLabel';
import { bareOnSheet, drawStamps, drawWords, SHEET_SIZE, type TelegramText } from '../components/telegramFace';
import { ANCHOR_POSITIONS, TELEGRAM_SIZE, TELEGRAM_TURN } from './spatialAnchors';

const LABEL = 'telegram';
/** The photographed sheet, seen from straight above and without the light it was photographed in (scripts/cut_held_things.py) */
const PAPER_URLS = ['./assets/site/telegram.webp', './assets/site/telegram_bare.webp'];
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_RAYCAST: THREE.Object3D['raycast'] = THREE.Mesh.prototype.raycast;
const [WIDTH, DEPTH] = TELEGRAM_SIZE;
const W = 1024;
const H = 768;
const DELIVERY_SEC = 0.62;

function typeTelegram([paper, bare]: CanvasImageSource[], text: TelegramText, lang: LanguageMode): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const pen = canvas.getContext('2d');
  if (pen) {
    const [wide, high] = SHEET_SIZE;
    pen.setTransform(W / wide, 0, 0, H / high, W / 2, H / 2);
    pen.drawImage(paper, -wide / 2, -high / 2, wide, high);
    pen.save();
    pen.beginPath();
    for (const shape of bareOnSheet(text, lang)) {
      shape.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
      pen.closePath();
    }
    pen.clip();
    pen.drawImage(bare, -wide / 2, -high / 2, wide, high);
    pen.restore();
    pen.globalCompositeOperation = 'multiply';
    drawWords(pen, text, lang);
    pen.globalAlpha = 0.72;
    drawStamps(pen, text, lang);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** It has been folded in four, so it stands a little along the creases, and its corners do not lie down */
function foldedSheet(): THREE.BufferGeometry {
  const sheet = new THREE.PlaneGeometry(WIDTH, DEPTH, 28, 20);
  const at = sheet.attributes.position;
  // As in the photograph, from the far left corner round the sheet
  const corners = [0.55, 0.2, 0.34, 0.8];
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i) / WIDTH + 0.5;
    const v = 0.5 - at.getY(i) / DEPTH;
    const ridge = 0.009 * Math.max(0, 1 - Math.abs(u - 0.5) / 0.5) + 0.006 * Math.max(0, 1 - Math.abs(v - 0.5) / 0.5);
    const near = [Math.hypot(u, v), Math.hypot(1 - u, v), Math.hypot(1 - u, 1 - v), Math.hypot(u, 1 - v)];
    const lift = near.reduce((sum, d, k) => sum + corners[k] * Math.max(0, 1 - d / 0.42) ** 2, 0);
    at.setZ(i, ridge + 0.05 * lift);
  }
  sheet.computeVertexNormals();
  return sheet;
}

/** What little light gets under the paper */
function shadeUnder(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const pen = canvas.getContext('2d');
  if (pen) {
    // Drawn off the canvas; only its shadow falls on it
    pen.shadowColor = '#000';
    pen.shadowBlur = 15;
    pen.shadowOffsetX = 512;
    pen.fillRect(18 - 512, 18, 220, 156);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * This turn's telegram, what used to be a full-screen briefing. It lies whole on the near left corner of the playing mat; a
 * click leans over it (components/TelegramReader.tsx). The next one is thrown in from the left.
 */
export const Telegram3D: React.FC<{
  text: TelegramText;
  lang: LanguageMode;
  reducedMotion?: boolean;
  onPick?: () => void;
}> = ({ text, lang, reducedMotion = false, onPick }) => {
  const paper = useLoader(THREE.ImageLoader, PAPER_URLS);
  const typed = useMemo(() => typeTelegram(paper, text, lang), [paper, text, lang]);
  useEffect(() => () => typed.dispose(), [typed]);

  const made = useMemo(() => {
    const shade = shadeUnder();
    const bend = { value: 0 };
    const material = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
    material.emissive.set('#ffffff');
    material.emissiveIntensity = 0.03;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uBend = bend;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBend;').replace(
        '#include <begin_vertex>',
        // In the air it belly-flops like any sheet of paper
        `#include <begin_vertex>
        vec2 fold = uv - 0.5;
        transformed.z += uBend * (fold.x * fold.x * 1.3 - fold.y * 0.35 * sin(fold.x * 5.0));`,
      );
    };
    return {
      bend,
      material,
      shade,
      sheet: foldedSheet(),
      floor: new THREE.PlaneGeometry(WIDTH * 1.13, DEPTH * 1.17),
      dark: new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false, opacity: 0.62, toneMapped: false }),
    };
  }, []);
  useEffect(
    () => () => {
      for (const thing of [made.material, made.shade, made.sheet, made.floor, made.dark]) thing.dispose();
    },
    [made],
  );
  useLayoutEffect(() => {
    made.material.map = typed;
    made.material.emissiveMap = typed;
    made.material.needsUpdate = true;
  }, [made, typed]);

  const flying = useRef<THREE.Group>(null);
  const flight = useRef({ key: text.key, t: 1 });
  const hovered = useRef(false);
  const label = lang === 'en' ? 'Telegram: read' : '本回合电报';

  useLayoutEffect(() => {
    const f = flight.current;
    if (f.key === text.key) return;
    f.key = text.key;
    if (reducedMotion) return;
    f.t = 0;
    audioDirector.playTelegramLand(DELIVERY_SEC);
  }, [text.key, reducedMotion]);

  const poses = useMemo(
    () => ({
      from: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 0.35, 1.5)),
      lying: new THREE.Quaternion(),
      wobble: new THREE.Quaternion(),
      euler: new THREE.Euler(),
    }),
    [],
  );
  useFrame((_, rawDelta) => {
    made.material.emissiveIntensity = hovered.current ? 0.14 : 0.03;
    const g = flying.current;
    const f = flight.current;
    if (!g || (f.t >= 1 && g.position.lengthSq() === 0)) return;
    f.t = Math.min(1, f.t + Math.min(rawDelta, 0.1) / DELIVERY_SEC);
    const u = f.t;
    // Paper does not drop, it slides down the air and settles
    const left = Math.pow(1 - u, 2.4);
    const air = u < 1 ? Math.sin(Math.PI * Math.min(1, u * 1.02)) * (1 - u * 0.55) : 0;
    g.position.set(-5.5 * left, -1.25 * left, 0.75 * left + air * 0.28);
    g.quaternion.copy(poses.lying).slerp(poses.from, left);
    if (air > 0.001) {
      g.quaternion.multiply(poses.wobble.setFromEuler(poses.euler.set(0.42 * air * Math.sin(u * 8.5), 0.34 * air * Math.cos(u * 6.2), 0.12 * air)));
    }
    if (u >= 1) g.position.set(0, 0, 0);
    made.bend.value = air * 0.42;
    made.dark.opacity = 0.62 * (1 - left) ** 6;
  });

  const canPick = Boolean(onPick);
  useEffect(() => {
    if (canPick || !hovered.current) return;
    hovered.current = false;
    tableLabel.hide(LABEL);
    document.body.style.cursor = 'auto';
  }, [canPick]);
  useEffect(() => () => tableLabel.hide(LABEL), []);

  return (
    <group name="telegram" position={ANCHOR_POSITIONS.telegram} rotation={[-Math.PI / 2, 0, TELEGRAM_TURN]}>
      <mesh geometry={made.floor} material={made.dark} position={[-0.012, -0.012, -0.004]} renderOrder={3} raycast={NOOP_RAYCAST} />
      <group ref={flying}>
        <mesh
          geometry={made.sheet}
          material={made.material}
          castShadow
          receiveShadow
          raycast={canPick ? DEFAULT_RAYCAST : NOOP_RAYCAST}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            hovered.current = true;
            document.body.style.cursor = 'pointer';
            tableLabel.show(LABEL, label, lang === 'en' ? text.headlineEn : text.headline);
            audioDirector.playHover();
          }}
          onPointerOut={() => {
            hovered.current = false;
            document.body.style.cursor = 'auto';
            tableLabel.hide(LABEL);
          }}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.delta > 8) return;
            tableLabel.hide(LABEL);
            onPick?.();
          }}
        />
      </group>
    </group>
  );
};

useLoader.preload(THREE.ImageLoader, PAPER_URLS);
