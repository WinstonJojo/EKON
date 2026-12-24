import { useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const noPick = () => {};
const radius = 7.3;
const rise = 2.84;
const spring = 3.35;

function buildWindow() {
  const wood: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const stone: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const arc = (rx: number, ry: number, width: number, z: number) => {
    const points = Array.from({ length: 65 }, (_, i) => {
      const a = (i * Math.PI) / 64;
      return new THREE.Vector3(rx * Math.cos(a), spring + ry * Math.sin(a), z);
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 80, width, 10);
  };
  const outline = new THREE.Shape();
  outline.moveTo(-radius, 0);
  outline.lineTo(radius, 0);
  outline.lineTo(radius, spring);
  outline.absellipse(0, spring, radius, rise, 0, Math.PI, false, 0);
  outline.closePath();
  const glass = new THREE.ShapeGeometry(outline, 64);
  const uv = glass.getAttribute('uv');
  const fullHeight = spring + rise;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) + radius) / (radius * 2), uv.getY(i) / fullHeight);
  }
  uv.needsUpdate = true;

  wood.push(
    arc(radius, rise, 0.14, 0.12),
    arc(radius - 0.32, rise - 0.25, 0.043, 0.1),
    box(14.9, 0.18, 0.24, 0, spring, 0.13),
    box(14.9, 0.086, 0.14, 0, 1.58, 0.1),
  );
  stone.push(
    arc(radius + 0.34, rise + 0.32, 0.226, 0.07),
    box(16.6, 0.27, 0.58, 0, -0.1, 0.1),
    box(16.15, 0.17, 0.48, 0, -0.32, 0.1),
    box(16, 0.56, 0.45, 0, -0.67, 0.1),
  );
  trim.push(
    arc(radius + 0.1, rise + 0.12, 0.04, 0.26),
    arc(radius * 0.31, rise * 0.6, 0.055, 0.17),
    box(15, 0.035, 0.04, 0, spring + 0.065, 0.265),
    box(16.44, 0.06, 0.07, 0, -0.22, 0.405),
  );
  for (let i = -5; i <= 5; i++) {
    const a = (i * Math.PI) / 12;
    const x = radius * Math.sin(a);
    const y = rise * Math.cos(a);
    const inner = 1 / Math.hypot(Math.sin(a) / 0.31, Math.cos(a) / 0.6);
    const len = Math.hypot(x, y) * (1 - inner);
    wood.push(
      new THREE.BoxGeometry(0.071, len, 0.127)
        .rotateZ(-Math.atan2(x, y))
        .translate((x * (1 + inner)) / 2, spring + (y * (1 + inner)) / 2, 0.115),
    );
  }
  wood.push(box(30, 2.75, 0.15, 0, -1.4, -0.15), box(30, 8, 0.12, 0, 3.8, -0.34));
  for (let i = -4; i <= 4; i++) {
    const x = (i * radius) / 5;
    wood.push(box(i % 2 ? 0.089 : 0.137, spring, 0.23, x, spring / 2, 0.12));
    if (i % 2 === 0) trim.push(box(0.021, spring, 0.033, x, spring / 2, 0.244));
  }
  for (const side of [-1, 1]) {
    const x = side * (radius + 0.35);
    wood.push(
      box(0.29, spring, 0.28, side * radius, spring / 2, 0.13),
      box(0.075, spring, 0.15, side * (radius - 0.32), spring / 2, 0.105),
    );
    stone.push(
      box(0.56, spring, 0.39, x, spring / 2, 0.105),
      box(0.95, 0.31, 0.65, x, 0.2, 0.16),
      box(0.84, 0.125, 0.55, x, 0.42, 0.16),
      box(0.95, 0.17, 0.56, x, spring, 0.14),
      box(0.81, 0.13, 0.53, x, spring - 0.14, 0.11),
    );
    for (let k = -2; k <= 2; k++) {
      stone.push(
        new THREE.CylinderGeometry(0.047, 0.047, spring - 0.68, 12).translate(
          x + 0.1 * k,
          spring / 2 + 0.15,
          0.3,
        ),
      );
    }
    trim.push(
      box(0.91, 0.052, 0.58, x, 0.365, 0.17),
      box(0.87, 0.046, 0.57, x, spring - 0.07, 0.18),
    );
    // Full-height dark walnut wainscoting receding into atmospheric shadow
    wood.push(box(6.6, 9, 0.18, side * 11.16, 3, -0.19));
    for (let j = 0; j < 4; j++) {
      const px = side * (8.05 + 1.68 * j);
      wood.push(
        box(0.18, 7, 0.25, px, 3, -0.04),
        box(1.5, 0.15, 0.24, px + side * 0.84, 1.23, -0.04),
        box(1.5, 0.15, 0.24, px + side * 0.84, 5.32, -0.04),
      );
      trim.push(box(0.024, 6.2, 0.036, px, 3, 0.1));
    }
  }
  stone.push(
    new THREE.CylinderGeometry(0.33, 0.19, 0.83, 4, 1, false, Math.PI / 4)
      .scale(1.3, 1, 1.7)
      .translate(0, spring + rise + 0.28, 0.17),
  );
  return {
    wood: mergeGeometries(wood),
    trim: mergeGeometries(trim),
    stone: mergeGeometries(stone),
    glass,
  };
}

function buildNightSkyTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep nocturnal obsidian-slate gradient (canvas y=0 -> arch crown v=1, y=H -> lower sill v=0)
    // Strictly non-glowing dark night sky (#12171F descending into obsidian shadow)
    const vert = ctx.createLinearGradient(0, 0, 0, H);
    vert.addColorStop(0.0, '#12171F');
    vert.addColorStop(0.55, '#0C1017');
    vert.addColorStop(1.0, '#07090D');
    ctx.fillStyle = vert;
    ctx.fillRect(0, 0, W, H);

    // Lower-center shadow pool behind the Boss (zero bright interior bloom)
    const lowerShadow = ctx.createRadialGradient(W * 0.5, H * 0.9, 4, W * 0.5, H * 0.9, W * 0.48);
    lowerShadow.addColorStop(0.0, 'rgba(3, 5, 8, 0.58)');
    lowerShadow.addColorStop(1.0, 'rgba(3, 5, 8, 0.0)');
    ctx.fillStyle = lowerShadow;
    ctx.fillRect(0, 0, W, H);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Deep obsidian Central Bank arched fanlight backdrop:
 * - Strictly dark, non-glowing nocturnal glass (#12171F gradient, zero interior glare or bright reflection).
 * - Restrained high-roughness hazy lift on wood frame, radiating mullions, stone arch, and muted aged trim
 *   so the distant architectural silhouette reads softly through atmospheric gloom without hard sharp edges.
 */
export function BankWindow() {
  const parts = useMemo(buildWindow, []);
  const nightSkyTex = useMemo(buildNightSkyTexture, []);
  useEffect(
    () => () => {
      Object.values(parts).forEach((part) => part.dispose());
      nightSkyTex.dispose();
    },
    [parts, nightSkyTex],
  );

  return (
    <group name="bank_fanlight" position={[-0.1, 0.38, -11.68]} scale={[0.98, 0.925, 1]}>
      <mesh geometry={parts.glass} raycast={noPick}>
        <meshStandardMaterial
          color="#06080D"
          emissive="#FFFFFF"
          emissiveMap={nightSkyTex}
          emissiveIntensity={0.13}
          roughness={0.94}
          metalness={0.0}
          envMapIntensity={0.01}
        />
      </mesh>
      <mesh geometry={parts.wood} raycast={noPick}>
        <meshStandardMaterial
          color="#463B34"
          emissive="#4E4239"
          emissiveIntensity={0.18}
          roughness={0.94}
          metalness={0.01}
          envMapIntensity={0.05}
        />
      </mesh>
      <mesh geometry={parts.trim} raycast={noPick}>
        <meshStandardMaterial
          color="#645746"
          emissive="#5B4F40"
          emissiveIntensity={0.18}
          roughness={0.92}
          metalness={0.18}
          envMapIntensity={0.07}
        />
      </mesh>
      <mesh geometry={parts.stone} raycast={noPick}>
        <meshStandardMaterial
          color="#5B534B"
          emissive="#5E564E"
          emissiveIntensity={0.20}
          roughness={0.95}
          metalness={0.01}
          envMapIntensity={0.055}
        />
      </mesh>
    </group>
  );
}
