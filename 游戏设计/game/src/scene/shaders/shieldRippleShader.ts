import * as THREE from 'three';

export interface ShieldRippleUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uProgress: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uShatter: THREE.IUniform<number>;
  uColorPrimary: THREE.IUniform<THREE.Color>;
  uColorRim: THREE.IUniform<THREE.Color>;
}

export interface ShieldRippleMaterialOptions {
  colorPrimary?: THREE.ColorRepresentation;
  colorRim?: THREE.ColorRepresentation;
  opacity?: number;
  shatter?: number;
}

/**
 * V3.4 Restrained Heraldic Cast-Brass & Wrought-Iron Guard Seal Shader:
 * Replaces neon sci-fi cyan honeycomb shields with an engraved architectural octagonal
 * brass/iron vault ward frame (NormalBlending, matte metallic tones, crisp mechanical cracks on break).
 */
export const SHIELD_RIPPLE_VERTEX_SHADER = /* glsl */ `
uniform float uProgress;

varying vec2 vUv;

void main() {
  vUv = uv;
  vec3 pos = position;

  // Restrained rigid plate recoil lift (0.045 max, NOT bouncy energy bubble)
  float prog = clamp(uProgress, 0.0, 1.0);
  float recoil = sin(prog * 3.14159265) * 0.045;
  pos.z += recoil;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

export const SHIELD_RIPPLE_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uOpacity;
uniform float uShatter;
uniform vec3 uColorPrimary;
uniform vec3 uColorRim;

varying vec2 vUv;

// Regular octagon signed distance for classical architectural vault heraldry
float sdOctagon(vec2 p, float r) {
  const vec3 k = vec3(-0.9238795325, 0.3826834323, 0.4142135623);
  p = abs(p);
  p -= 2.0 * min(dot(vec2(k.x, k.y), p), 0.0) * vec2(k.x, k.y);
  p -= 2.0 * min(dot(vec2(-k.x, k.y), p), 0.0) * vec2(-k.x, k.y);
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float dist = length(p);
  float oct = sdOctagon(p, 0.88);
  if (oct > 0.04) {
    discard;
  }

  float prog = clamp(uProgress, 0.0, 1.0);
  float shatter = clamp(uShatter, 0.0, 1.0);

  // Double-molded engraved octagonal cast-brass guard frame (outer bevel + inner fillet)
  float outerFrame = smoothstep(0.055, 0.012, abs(oct + 0.035));
  float innerFillet = smoothstep(0.026, 0.008, abs(oct + 0.145));

  // Fine architectural cardinal & diagonal compass hairlines inside the heraldic seal
  float angle = atan(p.y, p.x);
  float spokes = pow(abs(cos(angle * 4.0)), 28.0) * smoothstep(0.18, 0.30, dist) * smoothstep(0.84, 0.72, dist);
  float centerSeal = smoothstep(0.030, 0.008, abs(dist - 0.24));

  // Restrained mechanical deflection ripple expanding smoothly across the plate
  float waveR = prog * 0.92;
  float shockBand = exp(-pow((dist - waveR) / 0.11, 2.0)) * (1.0 - prog * 0.45);

  // Crisp jagged dark-iron fracture cracks when shield shatters (uShatter > 0)
  float crackPattern = pow(abs(sin(angle * 3.0 + dist * 4.8 + 0.4)), 22.0) * smoothstep(0.06, 0.86, dist);
  float fractureMask = crackPattern * shatter;

  // Matte brushed-metal inner plate body
  float plateFill = smoothstep(0.02, -0.04, oct) * 0.22;

  float lifeFade = smoothstep(0.0, 0.08, prog) * smoothstep(1.0, 0.65, prog);

  float lineWeight = clamp(
    outerFrame * 0.95 +
    innerFillet * 0.62 +
    centerSeal * 0.55 +
    spokes * 0.40 +
    shockBand * 0.42 +
    fractureMask * 0.90,
    0.0,
    1.0
  );

  // Solemn matte antique-brass / wrought-iron palette (restrained luminance, zero neon flash!)
  vec3 baseMetal = mix(uColorRim * 0.62, uColorPrimary * 0.88, clamp(outerFrame * 0.7 + shockBand * 0.45, 0.0, 1.0));
  vec3 col = mix(baseMetal, vec3(0.88, 0.80, 0.64), clamp((outerFrame + centerSeal) * 0.30 + shockBand * 0.18, 0.0, 0.45));
  // Darkened scorched fissure when shattered
  col = mix(col, vec3(0.48, 0.14, 0.11), fractureMask * 0.75);

  float alpha = clamp((plateFill + lineWeight * 0.84) * lifeFade * uOpacity, 0.0, 0.88);
  if (alpha < 0.02) {
    discard;
  }

  gl_FragColor = vec4(col, alpha);
}
`;

export function createShieldRippleUniforms(
  options: ShieldRippleMaterialOptions = {},
): ShieldRippleUniforms {
  return {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uOpacity: { value: options.opacity ?? 0.84 },
    uShatter: { value: options.shatter ?? 0.0 },
    uColorPrimary: { value: new THREE.Color(options.colorPrimary ?? '#9E814D') },
    uColorRim: { value: new THREE.Color(options.colorRim ?? '#58626B') },
  };
}

export function createShieldRippleMaterial(
  options: ShieldRippleMaterialOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: createShieldRippleUniforms(options),
    vertexShader: SHIELD_RIPPLE_VERTEX_SHADER,
    fragmentShader: SHIELD_RIPPLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}
