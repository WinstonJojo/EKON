import * as THREE from 'three';

export interface BlackMistUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uPulse: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uSeed: THREE.IUniform<number>;
  uNoiseTex: THREE.IUniform<THREE.DataTexture>;
  uCoreColor: THREE.IUniform<THREE.Color>;
  uEdgeColor: THREE.IUniform<THREE.Color>;
  uWispColor: THREE.IUniform<THREE.Color>;
  uAccentColor: THREE.IUniform<THREE.Color>;
}

export interface BlackMistMaterialOptions {
  intensity?: number;
  opacity?: number;
  seed?: number;
  coreColor?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  wispColor?: THREE.ColorRepresentation;
  accentColor?: THREE.ColorRepresentation;
}

export interface BlackMistParticleUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uPulse: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uNoiseTex: THREE.IUniform<THREE.DataTexture>;
  uCoreColor: THREE.IUniform<THREE.Color>;
  uRimColor: THREE.IUniform<THREE.Color>;
  uAccentColor: THREE.IUniform<THREE.Color>;
}

const NOISE_TEX_SIZE = 384;
let cachedMistNoiseTexture: THREE.DataTexture | null = null;

// 16 unit-circle gradient vectors for zero-trig periodic Perlin noise baking
const GRAD_X = new Float32Array(16);
const GRAD_Y = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  GRAD_X[i] = Math.cos(a);
  GRAD_Y[i] = Math.sin(a);
}

function hashGradIndex(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) & 15;
}

function periodicPerlin2D(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;

  const ix0 = x0 % period;
  const iy0 = y0 % period;
  const ix1 = ix0 + 1 === period ? 0 : ix0 + 1;
  const iy1 = iy0 + 1 === period ? 0 : iy0 + 1;

  const g00 = hashGradIndex(ix0, iy0, seed);
  const g10 = hashGradIndex(ix1, iy0, seed);
  const g01 = hashGradIndex(ix0, iy1, seed);
  const g11 = hashGradIndex(ix1, iy1, seed);

  const n00 = GRAD_X[g00] * fx + GRAD_Y[g00] * fy;
  const n10 = GRAD_X[g10] * (fx - 1) + GRAD_Y[g10] * fy;
  const n01 = GRAD_X[g01] * fx + GRAD_Y[g01] * (fy - 1);
  const n11 = GRAD_X[g11] * (fx - 1) + GRAD_Y[g11] * (fy - 1);

  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return (v * 255 + 0.5) | 0;
}

/**
 * Lazily bakes and caches a seamless tileable high-frequency RGBA multi-octave smoke texture:
 * - R: fine 4-octave fBm (primary curling density + domain warp X)
 * - G: decorrelated fine 4-octave fBm (secondary density + domain warp Y)
 * - B: sharp 3-octave ridged filament turbulence (delicate ink tendrils — Omen / Hollow Knight Shade style)
 * - A: crisp high-frequency wispy breakup (fine feathery erosion, zero coarse blobby fog)
 */
export function getOrCreateMistNoiseTexture(): THREE.DataTexture {
  if (cachedMistNoiseTexture) return cachedMistNoiseTexture;

  const size = NOISE_TEX_SIZE;
  const data = new Uint8Array(size * size * 4);
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;

      // R: higher-frequency fine fBm (starts at period 6 up to 48)
      const fbmR =
        periodicPerlin2D(u, v, 6, 11) * 0.48 +
        periodicPerlin2D(u, v, 12, 17) * 0.27 +
        periodicPerlin2D(u, v, 24, 23) * 0.16 +
        periodicPerlin2D(u, v, 48, 31) * 0.09;

      // G: decorrelated fine fBm
      const fbmG =
        periodicPerlin2D(u, v, 6, 47) * 0.48 +
        periodicPerlin2D(u, v, 12, 53) * 0.27 +
        periodicPerlin2D(u, v, 24, 59) * 0.16 +
        periodicPerlin2D(u, v, 48, 67) * 0.09;

      // B: razor-fine ridged filaments (cubic sharpened ridges for calligraphic smoke threads)
      const r0 = 1 - Math.min(1, Math.abs(periodicPerlin2D(u, v, 8, 83) * 1.65));
      const r1 = 1 - Math.min(1, Math.abs(periodicPerlin2D(u, v, 16, 89) * 1.65));
      const r2 = 1 - Math.min(1, Math.abs(periodicPerlin2D(u, v, 32, 97) * 1.65));
      const ridged = r0 * r0 * r0 * 0.54 + r1 * r1 * r1 * 0.30 + r2 * r2 * 0.16;

      // A: crisp micro-wisp edge erosion
      const wisps =
        periodicPerlin2D(u, v, 14, 131) * 0.50 +
        periodicPerlin2D(u, v, 28, 137) * 0.32 +
        periodicPerlin2D(u, v, 56, 149) * 0.18;

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(0.5 + fbmR * 0.96);
      data[idx + 1] = clampByte(0.5 + fbmG * 0.96);
      data[idx + 2] = clampByte(ridged * 1.12);
      data[idx + 3] = clampByte(0.5 + wisps * 0.98);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  cachedMistNoiseTexture = tex;
  return tex;
}

export const BLACK_MIST_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSeed;

varying vec2 vUv;
varying vec3 vNormalDir;
varying vec3 vViewDir;

void main() {
  vUv = uv;

  vec3 pos = position;
  float speed = 0.52 + clamp(uIntensity, 0.3, 2.2) * 0.24;
  float t = uTime * speed + uSeed * 6.2831853;

  // Delicate silk-ribbon sway strongest along free trailing edge (anchored tightly to seam)
  float hang = smoothstep(0.05, 0.92, uv.y);
  float edgeCurl = abs(uv.x - 0.5) * 2.0;

  pos.x += sin(t * 1.05 + uv.y * 6.2 + uSeed * 4.7) * 0.022 * hang
         + cos(t * 1.65 - uv.y * 8.4 + uv.x * 3.8) * 0.011 * hang * edgeCurl;
  pos.z += cos(t * 0.85 + uv.x * 6.0 - uv.y * 5.1 + uSeed * 2.9) * 0.018 * hang;

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vNormalDir = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPosition.xyz);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const BLACK_MIST_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uPulse;
uniform float uOpacity;
uniform float uSeed;
uniform sampler2D uNoiseTex;
uniform vec3 uCoreColor;
uniform vec3 uEdgeColor;
uniform vec3 uWispColor;
uniform vec3 uAccentColor;

varying vec2 vUv;
varying vec3 vNormalDir;
varying vec3 vViewDir;

void main() {
  float intensity = clamp(uIntensity, 0.35, 2.6);
  float pulse = clamp(uPulse, 0.0, 1.5);
  float t = uTime * (0.19 + intensity * 0.08) + uSeed * 13.7;

  // Tight local ribbon coordinate: x in [-1, 1], y in [0, 1] (0 = anchored seam, 1 = dissolving tip)
  vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);

  // Subtle upward curl drift so wisps rise like fine incense / obsidian shadow threads
  float curlX = sin(p.y * 9.5 - t * 2.3 + uSeed * 6.283) * 0.16 * smoothstep(0.08, 0.85, p.y);
  vec2 qCoord = vec2(p.x + curlX, p.y);

  vec2 seedOff = vec2(uSeed * 0.41, uSeed * 0.67);
  vec4 sWarp = texture2D(uNoiseTex, qCoord * vec2(0.85, 0.92) + vec2(0.0, -t * 0.22) + seedOff);
  vec2 warp1 = (sWarp.rg - 0.5) * (0.78 + intensity * 0.14);

  vec4 sMain = texture2D(
    uNoiseTex,
    qCoord * vec2(1.25, 1.18) + warp1 * 0.28 + vec2(uSeed * 0.53 + t * 0.03, -t * 0.34)
  );
  vec4 sFine = texture2D(
    uNoiseTex,
    qCoord * vec2(2.35, 2.15) - warp1 * 0.32 + vec2(-uSeed * 0.71 - t * 0.05, -t * 0.52)
  );

  float bodySmoke = mix(sMain.r, sFine.g, 0.40);
  float filaments = mix(sMain.b, sFine.b, 0.58);
  float microEdge = mix(sMain.a, sFine.a, 0.60);

  // Narrow tapered silhouette: fuller right at the seam, tapering into wispy calligraphic threads
  float halfWidth = mix(0.62, 0.20, smoothstep(0.15, 0.95, p.y));
  float xDist = abs(p.x + warp1.x * 0.36 + (bodySmoke - 0.5) * 0.26);
  float horizMask = smoothstep(halfWidth + 0.34 * filaments, max(0.04, halfWidth * 0.18), xDist);

  float seamIn = smoothstep(0.0, 0.22, p.y);
  float tipOut = smoothstep(1.0, 0.26, p.y + (filaments - 0.45) * 0.34 + (microEdge - 0.5) * 0.18);
  float edgeSoft = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);

  float envelope = horizMask * seamIn * tipOut * edgeSoft;

  // Fine layered filament + soft shadow veil (NO chunky opaque blob!)
  float veilDensity = envelope * (0.38 * bodySmoke + 0.68 * filaments + 0.30 * microEdge);
  float threadAlpha = smoothstep(0.24, 0.74, veilDensity) * uOpacity;
  float crispFilaments = smoothstep(0.46, 0.84, filaments) * smoothstep(0.06, 0.36, envelope) * uOpacity * 0.52;

  float alpha = clamp(max(threadAlpha, crispFilaments), 0.0, 0.86);
  if (alpha < 0.015) discard;

  float ridge = smoothstep(0.30, 0.82, filaments);
  vec3 col = mix(uEdgeColor, uCoreColor, clamp(veilDensity * 0.92, 0.0, 1.0));
  col = mix(col, uWispColor, ridge * 0.78);

  // Restrained crimson crisis glow strictly along inner threads during boss attack/pulse
  float veinMask = smoothstep(0.52, 0.86, filaments) * smoothstep(0.16, 0.60, veilDensity);
  col += uAccentColor * veinMask * (pulse * 0.78 + max(0.0, intensity - 1.55) * 0.16);

  // Subtle cool moonlit rim lift so fine dark smoke threads read clearly against the pitch-black hall
  float ndotv = clamp(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 0.0, 1.0);
  float rim = pow(1.0 - ndotv, 2.2);
  col = mix(col, uWispColor * 1.35, rim * 0.24 + (1.0 - smoothstep(0.0, 0.45, veilDensity)) * 0.14);

  gl_FragColor = vec4(col, alpha);
}
`;

export function createBlackMistUniforms(
  options: BlackMistMaterialOptions = {},
): BlackMistUniforms {
  return {
    uTime: { value: 0 },
    uIntensity: { value: options.intensity ?? 1.0 },
    uPulse: { value: 0 },
    uOpacity: { value: options.opacity ?? 0.68 },
    uSeed: { value: options.seed ?? 0.0 },
    uNoiseTex: { value: getOrCreateMistNoiseTexture() },
    uCoreColor: { value: new THREE.Color(options.coreColor ?? '#090B0E') },
    uEdgeColor: { value: new THREE.Color(options.edgeColor ?? '#1C212A') },
    uWispColor: { value: new THREE.Color(options.wispColor ?? '#4E5869') },
    uAccentColor: { value: new THREE.Color(options.accentColor ?? '#6E1418') },
  };
}

export function createBlackMistMaterial(
  options: BlackMistMaterialOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: createBlackMistUniforms(options),
    vertexShader: BLACK_MIST_VERTEX_SHADER,
    fragmentShader: BLACK_MIST_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Fine GPU Micro-Smoke & Ink-Wisp Particle Shader (Valorant Omen / Hollow Knight Shade / Reaper inspired):
 * Each point sprite samples scrolling high-frequency filament noise with smooth radial & lifetime fading,
 * producing delicate rising charcoal wisps and micro-motes tightly anchored to head, collar, and glove seams.
 *
 * Attributes expected on BufferGeometry:
 * - position: local spawn origin (x, y, z)
 * - aSeed: vec4(phase[0..1], speed, sizePx, kind[0=fine wisp, 1=micro ink mote])
 * - aDrift: vec3(dirX, riseY, dirZ) — zone-specific travel vector
 */
export function createBlackMistParticleMaterial(
  options: {
    coreColor?: THREE.ColorRepresentation;
    rimColor?: THREE.ColorRepresentation;
    accentColor?: THREE.ColorRepresentation;
  } = {},
): THREE.ShaderMaterial {
  const uniforms: BlackMistParticleUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 1.0 },
    uPulse: { value: 0 },
    uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    uNoiseTex: { value: getOrCreateMistNoiseTexture() },
    uCoreColor: { value: new THREE.Color(options.coreColor ?? '#050608') },
    uRimColor: { value: new THREE.Color(options.rimColor ?? '#282C35') },
    uAccentColor: { value: new THREE.Color(options.accentColor ?? '#7A1A1E') },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uPixelRatio;

      attribute vec4 aSeed;
      attribute vec3 aDrift;

      varying float vLife;
      varying float vPhase;
      varying float vKind;
      varying float vRot;

      void main() {
        float phase = aSeed.x;
        float speed = aSeed.y * (0.85 + clamp(uIntensity, 0.5, 2.0) * 0.18);
        float baseSize = aSeed.z;
        float kind = aSeed.w;

        float life = fract(uTime * speed + phase);
        vLife = life;
        vPhase = phase;
        vKind = kind;
        vRot = phase * 6.2831853 + life * (kind > 0.5 ? 2.4 : 1.15) * (phase > 0.5 ? 1.0 : -1.0);

        // Smooth organic curl-like vortex trajectory anchored strictly near emitter seam
        float curlFreq = 4.5 + phase * 3.5;
        float swirlAmp = mix(0.022, 0.045, life) * (kind > 0.5 ? 1.35 : 0.9);
        vec3 curl = vec3(
          sin(life * curlFreq + phase * 19.3) * swirlAmp,
          0.0,
          cos(life * curlFreq * 0.85 + phase * 11.7) * swirlAmp * 0.7
        );

        vec3 displaced = position + aDrift * pow(life, 0.88) + curl;
        vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        // Subtle expansion then delicate taper-out (small refined scale — never coarse blobs)
        float grow = mix(0.55, 1.28, smoothstep(0.0, 0.65, life)) * (1.0 - 0.35 * smoothstep(0.68, 1.0, life));
        float distScale = 22.0 / max(1.5, -mvPosition.z);
        gl_PointSize = clamp(baseSize * grow * distScale * uPixelRatio, 1.5, 36.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      uniform sampler2D uNoiseTex;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform vec3 uAccentColor;

      varying float vLife;
      varying float vPhase;
      varying float vKind;
      varying float vRot;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float dist = length(uv);
        if (dist > 0.5) discard;

        // Rotate internal UV so every particle has an organic curling wisp silhouette
        float c = cos(vRot);
        float s = sin(vRot);
        vec2 ruv = mat2(c, -s, s, c) * uv + 0.5;

        // Smooth fade-in and feathered dissolve-out over particle lifecycle
        float lifeEnv = smoothstep(0.0, 0.18, vLife) * (1.0 - smoothstep(0.46, 1.0, vLife));

        if (vKind > 0.5) {
          // Tier 2B: Tiny dark ink-ash micro-motes (Hollow Knight Shade style fine drifting specks)
          float core = 1.0 - smoothstep(0.08, 0.45, dist);
          float alpha = core * lifeEnv * 0.84;
          if (alpha < 0.02) discard;
          vec3 col = mix(uCoreColor * 1.35, uRimColor * 1.18, 0.68) + uAccentColor * (uPulse * 0.55);
          gl_FragColor = vec4(col, alpha);
          return;
        }

        // Tier 2A: Fine curling wispy micro-smoke puff (obsidian core + moonlit ash edge highlight)
        vec2 nUv = ruv * 0.88 + vec2(vPhase * 1.73, vPhase * 2.41 - vLife * 0.25);
        vec4 n = texture2D(uNoiseTex, nUv);
        float radial = 1.0 - smoothstep(0.06, 0.48, dist + (n.r - 0.5) * 0.22);
        float wisp = mix(n.r, n.b, 0.58) * n.a;
        float alpha = radial * smoothstep(0.08, 0.56, wisp) * lifeEnv * 0.68;
        if (alpha < 0.015) discard;

        float edgeHighlight = smoothstep(0.20, 0.76, n.b) * (1.0 - radial * 0.32);
        vec3 col = mix(uCoreColor, uRimColor, 0.28 + edgeHighlight * 0.72);
        col += uAccentColor * (uPulse * 0.48 * edgeHighlight);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
