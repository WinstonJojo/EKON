import * as THREE from 'three';

export interface CandleFlameUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uHealth: THREE.IUniform<number>;
  uCoreColor: THREE.IUniform<THREE.Color>;
  uMidColor: THREE.IUniform<THREE.Color>;
  uRimColor: THREE.IUniform<THREE.Color>;
  uBaseColor: THREE.IUniform<THREE.Color>;
}

export interface CandleFlameMaterialOptions {
  health?: number;
  coreColor?: THREE.ColorRepresentation;
  midColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  baseColor?: THREE.ColorRepresentation;
}

export const CANDLE_FLAME_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uHealth;

varying vec2 vUv;
varying float vFresnel;
varying float vFlicker;

void main() {
  vUv = uv;
  float health = clamp(uHealth, 0.0, 1.0);
  float lowStress = 1.0 - smoothstep(0.05, 0.38, health);

  // Multi-harmonic natural draft flicker + nervous rapid tremble when CT is critical
  float slowWave = sin(uTime * 5.4) * 0.55 + sin(uTime * 9.7 + 1.4) * 0.30;
  float fastDraft = sin(uTime * 19.3 + 0.6) * 0.45 + cos(uTime * 27.1) * 0.35;
  float tremble = mix(slowWave, slowWave * 0.6 + fastDraft * 1.45, lowStress);
  vFlicker = tremble;

  // Height along teardrop (0 at wick base, 1 at flame tip)
  float h = clamp(uv.y, 0.0, 1.0);
  float bendMask = pow(max(0.0001, h), 1.45);

  vec3 pos = position;

  // Scale flame size down gracefully as CT shrinks, preserving wick anchor at y=0
  float heightScale = mix(0.42, 1.06, smoothstep(0.0, 1.0, health));
  float widthScale = mix(0.58, 1.02, smoothstep(0.0, 1.0, health));
  float breath = 1.0 + sin(uTime * 7.8) * (0.045 + lowStress * 0.08);

  pos.x *= widthScale * (1.0 - 0.08 * sin(uTime * 12.2 + h * 4.0));
  pos.z *= widthScale * (1.0 + 0.08 * cos(uTime * 11.1 + h * 4.0));
  pos.y *= heightScale * breath;

  // Horizontal teardrop sway anchored cleanly at wick base
  float swayAmp = mix(0.018, 0.036, lowStress);
  pos.x += tremble * swayAmp * bendMask;
  pos.z += (cos(uTime * 6.8 + h * 3.1) * 0.6 + sin(uTime * 21.5) * 0.4 * lowStress) * swayAmp * 0.75 * bendMask;

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
  vec3 viewDir = normalize(cameraPosition - worldPosition.xyz);

  // Soft Fresnel so center reads white-hot and silhouette reads fiery orange-red
  vFresnel = clamp(1.0 - abs(dot(worldNormal, viewDir)), 0.0, 1.0);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const CANDLE_FLAME_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uHealth;
uniform vec3 uCoreColor;
uniform vec3 uMidColor;
uniform vec3 uRimColor;
uniform vec3 uBaseColor;

varying vec2 vUv;
varying float vFresnel;
varying float vFlicker;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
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
  float health = clamp(uHealth, 0.0, 1.0);
  float lowStress = 1.0 - smoothstep(0.05, 0.38, health);
  float h = clamp(vUv.y, 0.0, 1.0);

  // Rising luminous flame turbulence
  float n1 = valueNoise(vec2(vUv.x * 6.0, h * 5.0 - uTime * 7.5));
  float n2 = valueNoise(vec2(vUv.x * 11.0 + 3.1, h * 9.0 - uTime * 13.0));
  float flameNoise = n1 * 0.65 + n2 * 0.35;

  // Radial core factor (strongest in lower-center of teardrop, fades toward rim & tip)
  float centerStrength = pow(max(0.0001, 1.0 - vFresnel), 1.65);
  float coreBand =
    smoothstep(0.06, 0.24, h) *
    smoothstep(0.84, 0.26, h + (flameNoise - 0.5) * 0.18) *
    centerStrength;

  // Three-stop authentic candle temperature ramp: #FFF2B2 -> #FF9A2E -> #C93818
  float rimWeight = clamp(
    pow(max(0.0001, vFresnel), 1.35) * 0.78 + smoothstep(0.50, 0.98, h) * 0.62 + lowStress * 0.22,
    0.0,
    1.0
  );
  vec3 col = mix(uMidColor, uRimColor, rimWeight);
  col = mix(col, uCoreColor, clamp(coreBand * (1.08 - lowStress * 0.35), 0.0, 1.0));

  // Subtle hot blue-violet combustion collar right above the wick
  float blueBase = smoothstep(0.20, 0.03, h) * smoothstep(0.0, 0.06, h) * (0.45 + 0.55 * vFresnel);
  col = mix(col, uBaseColor, blueBase * 0.55);

  // Luminous intensity boost (tuned cleanly for ACESFilmic tone mapping)
  float pulseBrightness = 1.0 + vFlicker * (0.07 + lowStress * 0.16) + (flameNoise - 0.5) * 0.14;
  float healthLum = mix(0.78, 1.55, smoothstep(0.0, 0.75, health));
  col *= healthLum * pulseBrightness;

  // Soft teardrop fade at wick base and flickering tip
  float baseAlpha = smoothstep(0.0, 0.08, h);
  float tipCutoff = mix(0.82, 1.0, health) - (flameNoise - 0.5) * 0.12;
  float tipAlpha = smoothstep(tipCutoff, tipCutoff - 0.32, h);
  float rimSoftness = smoothstep(0.99, 0.42, vFresnel) * 0.38 + 0.62;
  float alpha = clamp(baseAlpha * tipAlpha * rimSoftness * (0.94 - lowStress * 0.12), 0.0, 1.0);

  if (alpha < 0.02) {
    discard;
  }

  gl_FragColor = vec4(col, alpha);
}
`;

export function createCandleFlameUniforms(
  options: CandleFlameMaterialOptions = {},
): CandleFlameUniforms {
  return {
    uTime: { value: 0 },
    uHealth: { value: options.health ?? 0.82 },
    uCoreColor: { value: new THREE.Color(options.coreColor ?? '#FFF2B2') },
    uMidColor: { value: new THREE.Color(options.midColor ?? '#FF9A2E') },
    uRimColor: { value: new THREE.Color(options.rimColor ?? '#C93818') },
    uBaseColor: { value: new THREE.Color(options.baseColor ?? '#3858A8') },
  };
}

export function createCandleFlameMaterial(
  options: CandleFlameMaterialOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: createCandleFlameUniforms(options),
    vertexShader: CANDLE_FLAME_VERTEX_SHADER,
    fragmentShader: CANDLE_FLAME_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}
