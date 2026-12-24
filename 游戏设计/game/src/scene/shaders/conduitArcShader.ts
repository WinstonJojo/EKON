import * as THREE from 'three';

export interface ConduitArcUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uProgress: THREE.IUniform<number>;
  uAlpha: THREE.IUniform<number>;
  uTailLength: THREE.IUniform<number>;
  uTurbulence: THREE.IUniform<number>;
  uColorA: THREE.IUniform<THREE.Color>;
  uColorB: THREE.IUniform<THREE.Color>;
}

export interface ConduitArcMaterialOptions {
  colorA?: THREE.ColorRepresentation;
  colorB?: THREE.ColorRepresentation;
  alpha?: number;
  tailLength?: number;
  turbulence?: number;
}

/**
 * V3.4 Restrained KARDS x Inscryption Causality Conduit Shader:
 * Replaces neon dual-helix plasma with a dignified, low-saturation archival ink stream
 * and spun antique-bronze filament thread (NormalBlending, zero blown-out white bloom).
 * Three solemn semantic palettes are supplied by callers:
 * - Dark Crimson Ink (crisis damage)
 * - Matte Antique Gold (fiscal / regime buff)
 * - Prussian Steel Blue (liquidity / international reform)
 */
export const CONDUIT_ARC_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uTurbulence;

varying vec2 vUv;

void main() {
  vUv = uv;
  vec3 pos = position;

  // Ultra-subtle taut-thread breathing ripple anchored strictly to zero at endpoints
  float endMask = sin(clamp(uv.x, 0.0, 1.0) * 3.14159265);
  float tremor =
    sin(uv.x * 14.0 - uTime * 9.5) * 0.0045 +
    cos(uv.x * 23.0 + uTime * 12.0) * 0.0022;
  pos += normal * tremor * endMask * clamp(uTurbulence, 0.0, 1.5);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

export const CONDUIT_ARC_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uAlpha;
uniform float uTailLength;
uniform float uTurbulence;
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  float s = vUv.x;
  float radial = abs(vUv.y - 0.5) * 2.0; // 0 at center of filament, 1 at outer rim

  // Traveling calligraphic ink/metal pulse: head advances smoothly beyond 1.0 so tail clears cleanly
  float tailLen = clamp(uTailLength, 0.14, 0.95);
  float head = uProgress * (1.0 + tailLen);
  float tail = head - tailLen;

  float headMask = smoothstep(head + 0.025, head - 0.020, s);
  float tailMask = smoothstep(tail, tail + tailLen * 0.62, s);
  float travelMask = headMask * tailMask;

  if (travelMask < 0.01) {
    discard;
  }

  // Fine archival ink-paper grain flowing steadily along the thread (NO high-freq neon plasma!)
  float flow = s * 7.5 - uTime * 4.2;
  float n1 = valueNoise(vec2(flow, vUv.y * 4.0 + uTime * 0.45));
  float n2 = valueNoise(vec2(flow * 2.2 + 5.1, vUv.y * 8.0 - uTime * 0.7));
  float inkGrain = n1 * 0.65 + n2 * 0.35;

  // Clean single-thread braided brass/ink core with restrained matte ink feathering
  float fineCore = exp(-radial * radial * 8.5);
  float ribbonBody = smoothstep(0.92, 0.18, radial);

  // Subtle metallic/ink leading bead (restrained — never white-hot sci-fi laser!)
  float tipBead = exp(-pow((s - (head - 0.022)) / 0.055, 2.0));

  float toneMix = clamp(fineCore * 0.55 + inkGrain * 0.35 + tipBead * 0.25, 0.0, 1.0);
  vec3 col = mix(uColorB, uColorA, toneMix);
  // Warm parchment-ivory specular accent strictly on the finest inner thread & leading bead
  col = mix(col, vec3(0.90, 0.85, 0.74), clamp(fineCore * tipBead * 0.42 + fineCore * 0.14, 0.0, 0.48));
  col *= 0.84 + 0.22 * inkGrain + tipBead * 0.18;

  // Clean endpoint taper so thread seats crisply into HQ / cards / statues
  float endSoft = smoothstep(0.0, 0.045, s) * smoothstep(1.0, 0.955, s);
  float alpha = travelMask * (ribbonBody * (0.48 + 0.36 * inkGrain) + fineCore * 0.42 + tipBead * 0.18);
  alpha = clamp(alpha * endSoft * uAlpha * 0.88, 0.0, 0.90);

  if (alpha < 0.02) {
    discard;
  }

  gl_FragColor = vec4(col, alpha);
}
`;

export function createConduitArcUniforms(
  options: ConduitArcMaterialOptions = {},
): ConduitArcUniforms {
  return {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uAlpha: { value: options.alpha ?? 0.86 },
    uTailLength: { value: options.tailLength ?? 0.46 },
    uTurbulence: { value: options.turbulence ?? 0.65 },
    uColorA: { value: new THREE.Color(options.colorA ?? '#A6864C') },
    uColorB: { value: new THREE.Color(options.colorB ?? '#7E1E1A') },
  };
}

export function createConduitArcMaterial(
  options: ConduitArcMaterialOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: createConduitArcUniforms(options),
    vertexShader: CONDUIT_ARC_VERTEX_SHADER,
    fragmentShader: CONDUIT_ARC_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}
