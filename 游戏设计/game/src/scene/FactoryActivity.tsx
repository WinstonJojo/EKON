import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const noPick: THREE.Object3D['raycast'] = () => {};

export const WINDOW_COUNT = 13;

/** Twelve windows and the roof glass in one draw. Each has its own lamp, its own dirt and its own machines. */
export function createFactoryWindows(part: (name: string) => THREE.BufferGeometry) {
  const names = Array.from({ length: 12 }, (_, i) => `window_group_${String(i + 1).padStart(2, '0')}`);
  const panes = [...names, 'factory_skylight_glass'].map((name, i) => {
    const pane = new THREE.BufferGeometry();
    const source = part(name);
    pane.setIndex(source.getIndex());
    pane.setAttribute('position', source.getAttribute('position'));
    pane.setAttribute('uv', source.getAttribute('uv'));
    pane.setAttribute('pane', new THREE.BufferAttribute(new Float32Array(source.getAttribute('position').count).fill(i), 1));
    return pane;
  });
  const geometry = mergeGeometries(panes);
  const material = new THREE.ShaderMaterial({
    uniforms: { uLevel: { value: new Array<number>(WINDOW_COUNT).fill(0) }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float pane;
      uniform float uLevel[${WINDOW_COUNT}];
      varying vec2 vUv;
      varying float vPane;
      varying float vLevel;
      void main() {
        vUv = uv;
        vPane = pane;
        vLevel = uLevel[int(pane + 0.5)];
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vPane;
      varying float vLevel;
      float hash(float n) { return fract(sin(n * 91.17) * 4373.13); }
      void main() {
        float own = hash(floor(vPane + 0.5) + 1.0);
        vec2 lamp = (vUv - vec2(0.3 + 0.4 * own, 0.78)) * vec2(1.0, 1.35);
        float near = exp(-4.2 * dot(lamp, lamp));
        // Benches and machines stand against the lower panes
        float line = 0.16 + 0.14 * own + 0.05 * sin(vUv.x * (7.0 + 9.0 * own) + own * 31.0) + 0.05 * step(0.6, fract(vUv.x * 2.0 + own * 5.0));
        float open = smoothstep(line, line + 0.06, vUv.y);
        float dirt = 0.88 + 0.12 * sin(vUv.x * 19.0 + own * 40.0) * sin(vUv.y * 13.0 - own * 17.0);
        // One tube in the building is on its way out
        float beat = step(0.86, own) * step(0.55, hash(floor(uTime * 9.0))) * step(0.80, hash(floor(uTime * 0.7) + 9.0));
        vec3 light = mix(vec3(0.92, 0.33, 0.07), vec3(1.0, 0.66, 0.28), near) * (0.34 + 1.05 * near) * mix(0.22, 1.0, open) * dirt;
        vec3 glass = vec3(0.011, 0.013, 0.015) * (0.7 + 0.9 * vUv.y);
        gl_FragColor = vec4(glass + light * vLevel * (1.0 - 0.7 * beat), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { geometry, material };
}

export function Flywheel({ geometry, material, speed, still }: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  speed: number;
  still: boolean;
}) {
  const wheel = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (wheel.current && !still && speed > 0) {
      wheel.current.rotation.z -= Math.min(dt, .05) * (.28 + 4.25 * speed);
    }
  });
  return <mesh ref={wheel} geometry={geometry} material={material} position={[.402, .724, .175]} castShadow receiveShadow raycast={noPick} />;
}

// Both stacks emit soft, independently drifting particles in one draw call.
export function createSteam() {
  const count = 96;
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1,1);
  geometry.setIndex(quad.index);
  geometry.setAttribute('position',quad.getAttribute('position'));
  geometry.setAttribute('uv',quad.getAttribute('uv'));
  geometry.instanceCount = count;
  const seeds = Float32Array.from({ length:count },(_,i)=>i);
  geometry.setAttribute('seed',new THREE.InstancedBufferAttribute(seeds,1));
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms: { flow:{value:0}, outputLevel:{value:0}, pulse:{value:0} },
    vertexShader:`
      attribute float seed;
      uniform float flow, outputLevel, pulse;
      varying vec2 coord;
      varying float alpha;
      void main() {
        float id = floor(seed*.5);
        float right = mod(seed,2.);
        float age = fract(flow + id/48. + right*.418);
        float strength = clamp(outputLevel + abs(pulse)*.22,0.,1.);
        float width = age*(.038+.096*strength);
        float theta = seed*2.4+age*3.5;
        vec3 source = vec3(-.37+.2*right,1.673,-.24);
        source.x += age*age*.22 + width*(sin(theta)+.52*sin(flow*7.+age*5.));
        source.y += age*(.36+.67*strength);
        source.z += width*cos(theta) - .06*age;
        vec4 center = modelViewMatrix * vec4(source,1.);
        float span = (.114 + age*(.26+.19*strength)) * (.68+.43*strength);
        center.xy += position.xy * span * length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
        coord = mat2(cos(theta),sin(theta),-sin(theta),cos(theta))*(uv-.5)*2.;
        alpha = smoothstep(0.,.09,age)*(1.-smoothstep(.34,1.,age))
              * (.024+.125*strength) * (1.-right*(1.-smoothstep(.10,.55,outputLevel)));
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying float alpha;
      uniform float pulse;
      void main() {
        vec2 q = coord + .09*sin(coord.yx*6.);
        float coverage = max(0.,1.-dot(q,q));
        vec3 smoke = mix(vec3(.29,.27,.245), vec3(.065,.056,.05), max(0.,-pulse));
        smoke += vec3(.18)*max(0.,pulse);
        gl_FragColor = vec4(smoke, alpha*coverage*coverage);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return {geometry,material};
}
