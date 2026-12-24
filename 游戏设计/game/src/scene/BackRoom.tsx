import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { houseLights } from './houseLights';
import { preloadPictures, usePictures } from './tablePictures';

export interface BackRoomProps {
  /** The banker lamp's pull chain; the vault sinks deeper into shadow when it is off */
  lampOn: boolean;
  /** Defeat drowns the vault in shadow and faintly reveals emergency red accent */
  dimmed?: boolean;
  reducedMotion?: boolean;
}

const MODEL_URL = './assets/models/back_room.glb';
/** One texture per baked pass: warm desk/bullion light, subtle emergency crimson, cool subterranean cove graze */
const LIGHT_URLS = [
  './assets/models/back_room_main.webp',
  './assets/models/back_room_red.webp',
  './assets/models/back_room_tube.webp',
];

/** Restrained pass weights so the distant vault stays dark and atmospheric behind the crisp tabletop. */
const MIX = { main: 1.15, red: 0.16, tube: 0.68 } as const;

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

/**
 * Displays the path-traced underground bank vault with depth-attenuated luminance and DoF alpha mask
 * consumed by FilmGrade's foreground-safe optical bokeh pass.
 */
function createRoomMaterial([main, red, tube]: THREE.Texture[]): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMainMap: { value: main },
      uRedMap: { value: red },
      uTubeMap: { value: tube },
      uMain: { value: MIX.main },
      uRed: { value: MIX.red },
      uTube: { value: MIX.tube },
      uViewport: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMainMap;
      uniform sampler2D uRedMap;
      uniform sampler2D uTubeMap;
      uniform float uMain;
      uniform float uRed;
      uniform float uTube;
      uniform vec2 uViewport;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      // Undoes the encoding in scripts/build_back_room.py (GAIN = 3)
      vec3 light(sampler2D map) {
        return -log(max(vec3(1.0) - texture2D(map, vUv).rgb, vec3(0.003))) / 3.0;
      }

      void main() {
        vec3 col = light(uMainMap) * uMain + light(uRedMap) * uRed + light(uTubeMap) * uTube;
        vec2 lens = gl_FragCoord.xy / uViewport - 0.5;
        col *= mix(0.68, 1.0, smoothstep(0.78, 0.24, length(lens * vec2(0.92, 1.05))));

        float viewDist = length(cameraPosition - vWorldPos);
        // Deep distance darkening hides rear wall seams smoothly while keeping bullion/door silhouettes legible
        float depthDark = mix(1.0, 0.36, smoothstep(13.0, 34.0, viewDist));
        float dofFactor = smoothstep(14.0, 31.0, viewDist);

        col = 1.0 - exp(-1.15 * col * col / (col + 0.010));
        col *= depthDark;

        // Encode background optical blur factor into alpha [0.02 .. 0.42] (all strictly < 0.48)
        gl_FragColor = vec4(col, mix(0.42, 0.02, dofFactor));
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Spacious darkened underground central-bank vault hall:
 * monolithic concrete shear walls, steel pilasters, distant recessed circular vault door,
 * barred bullion cage on the left, and parked steel bullion trolley + reserve safe on the right.
 */
export const BackRoom: React.FC<BackRoomProps> = ({ lampOn, dimmed = false, reducedMotion = false }) => {
  const { nodes } = useGLTF(MODEL_URL) as unknown as { nodes: Record<string, THREE.Mesh> };
  const maps = usePictures(LIGHT_URLS);
  const levels = useRef({ lamp: 1 });

  const material = useMemo(() => createRoomMaterial(maps), [maps]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock, gl }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const u = material.uniforms;
    const l = levels.current;
    gl.getDrawingBufferSize(u.uViewport.value);
    const house = houseLights.level;
    l.lamp = THREE.MathUtils.damp(l.lamp, (lampOn ? 1 : 0.72) * (dimmed ? 0.38 : 1), 5, dt);

    const redBoost = dimmed ? 1.85 : 1.0;
    if (reducedMotion) {
      u.uMain.value = MIX.main * l.lamp * house;
      u.uRed.value = MIX.red * l.lamp * redBoost;
      u.uTube.value = MIX.tube * l.lamp * house;
      return;
    }

    u.uMain.value = MIX.main * l.lamp * house;
    u.uTube.value = MIX.tube * l.lamp * house * (0.97 + 0.03 * Math.sin(t * 0.45));
    u.uRed.value = MIX.red * l.lamp * redBoost * (0.90 + 0.10 * Math.sin(t * 0.7));
  });

  return (
    <group name="back_room">
      <mesh geometry={nodes.back_room_shell.geometry} material={material} raycast={NOOP_RAYCAST} />
    </group>
  );
};

useGLTF.preload(MODEL_URL);
preloadPictures(LIGHT_URLS);
