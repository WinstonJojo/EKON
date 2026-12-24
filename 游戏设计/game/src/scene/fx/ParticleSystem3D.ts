import React, { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getQualityConfig, type GraphicsQuality } from '../../settings/graphicsSettings';

/**
 * Unified GPU particle engine shared by every tabletop effect.
 *
 * - One `<points>` draw call (none while idle) backed by one interleaved ring buffer.
 * - The CPU writes a particle once, when it is emitted. Motion, fading, colour shift and spin are
 *   closed-form functions of time in the vertex shader, so the frame loop only advances `uTime`.
 * - All memory is allocated in the constructor. Emitters reuse one scratch record.
 * - Premultiplied blending lets matte dust and glowing sparks share the same draw call:
 *   `glow = 0` blends like paint, `glow = 1` adds light.
 */

export type Vec3Tuple = [number, number, number];

export type LandingWeight = 'heavy' | 'medium' | 'light';

export type EnemyDissolveMode =
  | 'precision'
  | 'overkill'
  | 'chain_guard'
  | 'chain_booster'
  | 'chain_spawner'
  | 'multi_sweep'
  | 'boss_shatter';

export type ConduitParticleStyle =
  | 'card_link'
  | 'attack_beam'
  | 'golden_surge'
  | 'lightning'
  | 'hq_conduit'
  | string;

const MAX_PARTICLES = 1100;
/** origin(3) velocity/target(3) life(4) colorA(4) colorB(4) physics(4) misc(4) */
const STRIDE = 26;

const SPRITE_SOFT = 0;
const SPRITE_SPARK = 1;
const SPRITE_SCRAP = 2;
const SPRITE_ASH = 3;

const MODE_BALLISTIC = 0;
const MODE_ARC = 1;

const TAU = Math.PI * 2;
const FELT_Y = 0.03;

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aMotion;
  attribute vec4 aLife;
  attribute vec4 aColorA;
  attribute vec4 aColorB;
  attribute vec4 aPhysics;
  attribute vec4 aMisc;

  uniform float uTime;
  uniform float uViewportH;
  uniform float uMaxPoint;

  varying vec4 vColor;
  varying float vGlow;
  varying float vSprite;
  varying vec2 vSpin;

  vec3 particleAt(float t, float u) {
    float seed = aMisc.z;
    if (aPhysics.w > 0.5) {
      // Arc: origin -> target with a sine lift, a per-particle lateral lane and eased travel.
      float e = u * u * (3.0 - 2.0 * u);
      float bow = sin(e * 3.14159265);
      vec3 p = mix(position, aMotion, e);
      vec3 dir = normalize(aMotion - position + vec3(1e-4, 0.0, 0.0));
      vec3 side = normalize(vec3(-dir.z, 0.0, dir.x) + vec3(0.0, 0.0, 1e-5));
      float lane = (fract(seed * 7.31) - 0.5) * 2.0;
      float jag = aPhysics.y * sin(e * 37.0 + seed * 40.0);
      p += side * (lane * aColorB.w + jag) * bow;
      p.y += bow * (aPhysics.x + lane * 0.05);
      return p;
    }
    float drag = max(aPhysics.y, 0.001);
    float travel = (1.0 - exp(-drag * t)) / drag;
    vec3 p = position + aMotion * travel;
    p.y -= 0.5 * aPhysics.x * t * t;
    float sway = aColorB.w * min(1.0, t * 2.2);
    p.x += sin(t * 4.1 + seed * 19.0) * sway;
    p.z += cos(t * 3.3 + seed * 27.0) * sway * 0.6;
    p.y = max(p.y, aPhysics.z);
    return p;
  }

  void main() {
    float t = uTime - aLife.x;
    float u = t / max(aLife.y, 0.001);
    if (t < 0.0 || u >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vColor = vec4(0.0);
      vGlow = 0.0;
      vSprite = 0.0;
      vSpin = vec2(1.0, 0.0);
      return;
    }

    vec3 p = particleAt(t, u);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float grow = mix(1.0, aMisc.w, 1.0 - (1.0 - u) * (1.0 - u));
    float size = aLife.z * grow;
    gl_PointSize = clamp(
      size * projectionMatrix[1][1] * uViewportH * 0.5 / max(0.05, -mv.z), 0.0, uMaxPoint
    );

    float fade = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.5, 1.0, u));
    vColor = vec4(mix(aColorA.rgb, aColorB.rgb, smoothstep(0.08, 0.85, u)), aColorA.a * fade);
    vGlow = aMisc.x;
    vSprite = aLife.w;

    float angle = aMisc.z * 6.2831853 + aMisc.y * t;
    if (aLife.w > 0.5 && aLife.w < 1.5) {
      // Sparks point along their on-screen direction of travel.
      float t2 = t + 0.02;
      vec4 ahead = projectionMatrix * modelViewMatrix * vec4(particleAt(t2, min(1.0, t2 / aLife.y)), 1.0);
      vec2 d = ahead.xy / ahead.w - gl_Position.xy / gl_Position.w;
      angle = length(d) > 1e-5 ? -atan(d.y, d.x) : 0.0;
    }
    vSpin = vec2(cos(angle), sin(angle));
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec4 vColor;
  varying float vGlow;
  varying float vSprite;
  varying vec2 vSpin;

  void main() {
    if (vColor.a <= 0.003) discard;
    vec2 c = gl_PointCoord - 0.5;
    c = vec2(c.x * vSpin.x - c.y * vSpin.y, c.x * vSpin.y + c.y * vSpin.x);
    if (abs(c.x) > 0.48 || abs(c.y) > 0.48) discard;
    vec4 tex = texture2D(uAtlas, vec2((vSprite + 0.5 + c.x) * 0.25, 0.5 - c.y));
    float a = tex.a * vColor.a;
    if (a <= 0.004) discard;
    gl_FragColor = vec4(vColor.rgb * tex.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vGlow));
  }
`;

/** 4 x 1 sprite sheet: soft disc, spark streak, torn paper scrap, ash flake. */
function createSpriteAtlas(): THREE.Texture {
  const cell = 64;
  const canvas = document.createElement('canvas');
  canvas.width = cell * 4;
  canvas.height = cell;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const mid = cell / 2;

    const soft = ctx.createRadialGradient(mid, mid, 0, mid, mid, cell * 0.46);
    soft.addColorStop(0, 'rgba(255,255,255,0.95)');
    soft.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    soft.addColorStop(0.72, 'rgba(255,255,255,0.14)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, cell, cell);

    ctx.save();
    ctx.translate(cell + mid, mid);
    ctx.scale(1, 0.2);
    const streak = ctx.createRadialGradient(cell * 0.1, 0, 0, 0, 0, cell * 0.45);
    streak.addColorStop(0, 'rgba(255,255,255,1)');
    streak.addColorStop(0.32, 'rgba(255,255,255,0.8)');
    streak.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = streak;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.46, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    const scrap: ReadonlyArray<readonly [number, number]> = [
      [0.2, 0.3], [0.44, 0.22], [0.6, 0.29], [0.8, 0.24],
      [0.77, 0.5], [0.83, 0.68], [0.58, 0.78], [0.4, 0.72], [0.22, 0.76], [0.26, 0.52],
    ];
    scrap.forEach(([x, y], i) => {
      const px = cell * 2 + x * cell;
      const py = y * cell;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(150,150,150,0.45)';
    ctx.fillRect(cell * 2 + cell * 0.3, cell * 0.44, cell * 0.4, 2);
    ctx.fillRect(cell * 2 + cell * 0.34, cell * 0.56, cell * 0.28, 2);

    for (let i = 0; i < 9; i++) {
      const a = i * 2.399963;
      const r = cell * 0.19 * Math.sqrt(i / 9);
      const x = cell * 3 + mid + Math.cos(a) * r;
      const y = mid + Math.sin(a) * r * 0.8;
      const rad = cell * (0.1 + (i % 3) * 0.035);
      const puff = ctx.createRadialGradient(x, y, 0, x, y, rad);
      puff.addColorStop(0, 'rgba(255,255,255,0.6)');
      puff.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = puff;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface ParticleRecord {
  x: number; y: number; z: number;
  mx: number; my: number; mz: number;
  delay: number; life: number; size: number; sprite: number;
  alpha: number; sway: number;
  gravity: number; drag: number; floor: number; mode: number;
  glow: number; spin: number; grow: number;
  colorA: THREE.Color; colorB: THREE.Color;
}

export class ParticleSystem3D {
  readonly points: THREE.Points;

  private readonly data = new Float32Array(MAX_PARTICLES * STRIDE);
  private readonly buffer: THREE.InterleavedBuffer;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private readonly palette = new Map<string, THREE.Color>();
  private readonly rec: ParticleRecord;

  private capacity = 650;
  private density = 0.8;
  private cursor = 0;
  private now = 0;
  private lastDeath = 0;
  private seed = 1;
  private dirty = false;
  private reducedMotion = false;

  constructor() {
    this.buffer = new THREE.InterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry = new THREE.BufferGeometry();
    const attr = (name: string, size: number, offset: number): void => {
      this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
    };
    attr('position', 3, 0);
    attr('aMotion', 3, 3);
    attr('aLife', 4, 6);
    attr('aColorA', 4, 10);
    attr('aColorB', 4, 14);
    attr('aPhysics', 4, 18);
    attr('aMisc', 4, 22);
    this.geometry.setDrawRange(0, this.capacity);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uViewportH: { value: 720 },
        uMaxPoint: { value: 128 },
        uAtlas: { value: createSpriteAtlas() },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'shared_gpu_particles';
    this.points.frustumCulled = false;
    this.points.renderOrder = 21;
    this.points.visible = false;
    this.points.raycast = () => {};

    const white = new THREE.Color('#FFFFFF');
    this.rec = {
      x: 0, y: 0, z: 0, mx: 0, my: 0, mz: 0,
      delay: 0, life: 1, size: 0.1, sprite: SPRITE_SOFT,
      alpha: 1, sway: 0,
      gravity: 0, drag: 0, floor: FELT_Y, mode: MODE_BALLISTIC,
      glow: 0, spin: 0, grow: 1,
      colorA: white, colorB: white,
    };
    this.clear();
  }

  configure(quality: GraphicsQuality, reducedMotion: boolean): void {
    const cfg = getQualityConfig(quality);
    this.reducedMotion = reducedMotion;
    this.density = cfg.particleDensity;
    const next = Math.min(MAX_PARTICLES, cfg.particleCap);
    if (next === this.capacity) return;
    this.capacity = next;
    this.geometry.setDrawRange(0, next);
    this.clear();
  }

  /** Kills every live particle (stage reset, skip). */
  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.data[i * STRIDE + 6] = -1e3;
      this.data[i * STRIDE + 7] = 0.001;
    }
    this.cursor = 0;
    this.now = 0;
    this.lastDeath = 0;
    this.buffer.needsUpdate = true;
    this.dirty = false;
    this.points.visible = false;
  }

  /** Frame step. Allocates nothing. */
  tick(dt: number, viewportHeight: number, pixelRatio: number): void {
    if (this.dirty) {
      this.buffer.needsUpdate = true;
      this.dirty = false;
      this.points.visible = true;
    }
    if (!this.points.visible) return;
    this.now += dt;
    if (this.now > this.lastDeath) {
      // Idle: hide the draw call and rewind the clock so `uTime` never loses float precision.
      this.clear();
      return;
    }
    const u = this.material.uniforms;
    u.uTime.value = this.now;
    u.uViewportH.value = viewportHeight;
    u.uMaxPoint.value = 150 * pixelRatio;
  }

  // ---------------------------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------------------------

  private color(hex: string): THREE.Color {
    let c = this.palette.get(hex);
    if (!c) {
      c = new THREE.Color(hex);
      this.palette.set(hex, c);
    }
    return c;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private spread(amount: number): number {
    return (this.rand() - 0.5) * 2 * amount;
  }

  private count(base: number): number {
    const scaled = base * this.density * (this.reducedMotion ? 0.35 : 1);
    return Math.max(2, Math.round(scaled));
  }

  private begin(sprite: number, colorA: string, colorB: string = colorA): ParticleRecord {
    const r = this.rec;
    r.mx = 0; r.my = 0; r.mz = 0;
    r.delay = 0; r.life = 0.6; r.size = 0.08; r.sprite = sprite;
    r.alpha = 1; r.sway = 0;
    r.gravity = 0; r.drag = 0; r.floor = FELT_Y; r.mode = MODE_BALLISTIC;
    r.glow = 0; r.spin = 0; r.grow = 1;
    r.colorA = this.color(colorA);
    r.colorB = this.color(colorB);
    return r;
  }

  private push(): void {
    const r = this.rec;
    const d = this.data;
    const o = this.cursor * STRIDE;
    this.cursor = (this.cursor + 1) % this.capacity;
    const birth = this.now + r.delay;
    d[o] = r.x; d[o + 1] = r.y; d[o + 2] = r.z;
    d[o + 3] = r.mx; d[o + 4] = r.my; d[o + 5] = r.mz;
    d[o + 6] = birth; d[o + 7] = r.life; d[o + 8] = r.size; d[o + 9] = r.sprite;
    d[o + 10] = r.colorA.r; d[o + 11] = r.colorA.g; d[o + 12] = r.colorA.b; d[o + 13] = r.alpha;
    d[o + 14] = r.colorB.r; d[o + 15] = r.colorB.g; d[o + 16] = r.colorB.b; d[o + 17] = r.sway;
    d[o + 18] = r.gravity; d[o + 19] = r.drag; d[o + 20] = r.floor; d[o + 21] = r.mode;
    d[o + 22] = r.glow; d[o + 23] = r.spin; d[o + 24] = this.rand(); d[o + 25] = r.grow;
    if (birth + r.life > this.lastDeath) this.lastDeath = birth + r.life;
    this.dirty = true;
  }

  // ---------------------------------------------------------------------------------------------
  // Emission primitives
  // ---------------------------------------------------------------------------------------------

  /** Low ring of felt dust pushed out from under a landing card. */
  landingDust(pos: Vec3Tuple, weight: LandingWeight, hex = '#C7B596'): void {
    const heavy = weight === 'heavy';
    const light = weight === 'light';
    const n = this.count(heavy ? 34 : light ? 14 : 22);
    const speed = heavy ? 2.3 : light ? 1.05 : 1.6;
    // Cards are 1.04 x 1.54: start on the card's outline, not at its centre.
    const hw = light ? 0.34 : 0.48;
    const hh = light ? 0.52 : 0.72;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.spread(0.12);
      const cx = Math.cos(a);
      const sz = Math.sin(a);
      const p = this.begin(i % 3 === 0 ? SPRITE_ASH : SPRITE_SOFT, hex, '#8B7B62');
      p.x = pos[0] + cx * hw;
      p.y = FELT_Y + 0.02;
      p.z = pos[2] + sz * hh;
      const v = speed * (0.7 + this.rand() * 0.55);
      p.mx = cx * v;
      p.my = (heavy ? 0.42 : 0.24) * (0.4 + this.rand());
      p.mz = sz * v;
      p.drag = heavy ? 5.2 : 6;
      p.gravity = 0.35;
      p.life = (heavy ? 0.62 : light ? 0.42 : 0.52) * (0.8 + this.rand() * 0.4);
      p.size = (heavy ? 0.19 : light ? 0.11 : 0.15) * (0.7 + this.rand() * 0.6);
      p.grow = heavy ? 2.1 : 1.7;
      p.alpha = heavy ? 0.42 : light ? 0.3 : 0.36;
      p.spin = this.spread(1.4);
      this.push();
    }
    if (!heavy || this.reducedMotion) return;
    // A few grains of grit so a building-weight card reads heavier than a statute.
    for (let i = 0, m = this.count(8); i < m; i++) {
      const a = this.rand() * TAU;
      const p = this.begin(SPRITE_SCRAP, '#A8946F', '#6C5D46');
      p.x = pos[0] + Math.cos(a) * hw;
      p.y = FELT_Y + 0.03;
      p.z = pos[2] + Math.sin(a) * hh;
      p.mx = Math.cos(a) * (0.7 + this.rand());
      p.my = 0.9 + this.rand() * 0.6;
      p.mz = Math.sin(a) * (0.7 + this.rand());
      p.gravity = 5.4;
      p.drag = 1.2;
      p.life = 0.46;
      p.size = 0.035 + this.rand() * 0.02;
      p.alpha = 0.8;
      p.spin = this.spread(9);
      this.push();
    }
  }

  /** Radial spark burst at an impact point. */
  hitSparks(pos: Vec3Tuple, hex = '#F0C764', intensity = 1): void {
    const n = this.count(22 * intensity);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * TAU;
      const v = (1.5 + this.rand() * 1.9) * Math.min(1.3, intensity);
      const p = this.begin(SPRITE_SPARK, '#FFF1CC', hex);
      p.x = pos[0]; p.y = pos[1] + 0.06; p.z = pos[2];
      p.mx = Math.cos(a) * v;
      p.my = 1.1 + this.rand() * 1.8;
      p.mz = Math.sin(a) * v;
      p.gravity = 6.2;
      p.drag = 2.2;
      p.life = 0.3 + this.rand() * 0.24;
      p.size = 0.13 + this.rand() * 0.09;
      p.glow = 0.9;
      p.grow = 0.5;
      this.push();
    }
    const flash = this.begin(SPRITE_SOFT, '#FFF1CC', hex);
    flash.x = pos[0]; flash.y = pos[1] + 0.1; flash.z = pos[2];
    flash.life = 0.2;
    flash.size = 0.5 * Math.min(1.3, intensity);
    flash.grow = 1.8;
    flash.alpha = this.reducedMotion ? 0.2 : 0.55;
    flash.glow = 0.85;
    this.push();
  }

  /** Expanding ink/dust shock ring on the felt. */
  groundWave(pos: Vec3Tuple, hex: string, radius = 1): void {
    const n = this.count(40);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const p = this.begin(SPRITE_SOFT, hex);
      p.x = pos[0] + Math.cos(a) * 0.2; p.y = FELT_Y + 0.02; p.z = pos[2] + Math.sin(a) * 0.2;
      p.mx = Math.cos(a) * 4.4 * radius;
      p.mz = Math.sin(a) * 4.4 * radius;
      p.drag = 3.4;
      p.life = 0.56;
      p.size = 0.15;
      p.grow = 1.9;
      p.alpha = 0.5;
      this.push();
    }
  }

  /** Dome of guard particles rippling off a shield; `broken` adds the collapse. */
  shieldRipple(pos: Vec3Tuple, broken: boolean, hex = '#8FB4CF'): void {
    const tone = broken ? '#C4543F' : hex;
    const n = this.count(30);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const lift = i % 2;
      const p = this.begin(SPRITE_SOFT, '#F2E3BE', tone);
      p.x = pos[0] + Math.cos(a) * 0.3; p.y = pos[1] + 0.12 + lift * 0.16; p.z = pos[2] + Math.sin(a) * 0.3;
      p.mx = Math.cos(a) * 3.1;
      p.my = 0.35 + lift * 0.7;
      p.mz = Math.sin(a) * 3.1;
      p.drag = 5.4;
      p.delay = lift * 0.05;
      p.life = 0.4;
      p.size = 0.1;
      p.grow = 1.5;
      p.glow = 0.65;
      p.alpha = 0.85;
      this.push();
    }
    if (!broken) return;
    for (let i = 0, m = this.count(26); i < m; i++) {
      const a = this.rand() * TAU;
      const p = this.begin(SPRITE_SCRAP, '#B79A62', '#5A4630');
      p.x = pos[0] + this.spread(0.42); p.y = pos[1] + 0.14; p.z = pos[2] + this.spread(0.62);
      p.mx = Math.cos(a) * (0.8 + this.rand() * 1.4);
      p.my = 1.4 + this.rand() * 1.5;
      p.mz = Math.sin(a) * (0.8 + this.rand() * 1.4);
      p.gravity = 5.6;
      p.drag = 1;
      p.life = 0.62 + this.rand() * 0.22;
      p.size = 0.07 + this.rand() * 0.06;
      p.spin = this.spread(10);
      this.push();
    }
  }

  /** Four rails of motes closing in on a fortified card. */
  shieldFortify(pos: Vec3Tuple, hex = '#C9A762'): void {
    const n = this.count(28);
    for (let i = 0; i < n; i++) {
      const side = i % 4;
      const f = (Math.floor(i / 4) + 0.5) / Math.ceil(n / 4) - 0.5;
      const p = this.begin(SPRITE_SOFT, '#FFF0C6', hex);
      p.x = pos[0] + (side < 2 ? f * 1.04 : side === 2 ? -0.54 : 0.54);
      p.z = pos[2] + (side < 2 ? (side === 0 ? -0.78 : 0.78) : f * 1.5);
      p.y = pos[1] + 0.02;
      p.my = 0.95 + this.rand() * 0.3;
      p.drag = 3;
      p.life = 0.5;
      p.size = 0.075;
      p.glow = 0.7;
      this.push();
    }
  }

  /** Flowing light ring that rises off an activated card. */
  activationRing(
    pos: Vec3Tuple,
    ringHex: string,
    moteHex: string,
    compact: boolean,
    intensity: number,
    durationSec: number,
  ): void {
    const k = Math.min(1.35, Math.max(0.7, intensity));
    const n = this.count((compact ? 18 : 30) * k);
    const rx = compact ? 0.34 : 0.52;
    const rz = compact ? 0.5 : 0.76;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const p = this.begin(SPRITE_SOFT, moteHex, ringHex);
      p.x = pos[0] + Math.cos(a) * rx; p.y = pos[1] + 0.03; p.z = pos[2] + Math.sin(a) * rz;
      // Tangential drift makes the ring read as flowing instead of exploding.
      p.mx = Math.cos(a) * 0.55 * k - Math.sin(a) * 0.5;
      p.mz = Math.sin(a) * 0.55 * k + Math.cos(a) * 0.5;
      p.my = 0.08;
      p.drag = 2.6;
      p.delay = (i / n) * durationSec * 0.28;
      p.life = durationSec * 0.72;
      p.size = compact ? 0.065 : 0.085;
      p.grow = 1.3;
      p.glow = 0.85;
      p.alpha = 0.9;
      this.push();
    }
    for (let i = 0, m = this.count((compact ? 6 : 12) * k); i < m; i++) {
      const a = this.rand() * TAU;
      const p = this.begin(SPRITE_SOFT, moteHex);
      p.x = pos[0] + Math.cos(a) * rx * this.rand(); p.y = pos[1] + 0.04; p.z = pos[2] + Math.sin(a) * rz * this.rand();
      p.my = 0.85 + this.rand() * 0.7;
      p.drag = 1.4;
      p.sway = 0.05;
      p.delay = this.rand() * 0.14;
      p.life = durationSec * (0.6 + this.rand() * 0.3);
      p.size = 0.04 + this.rand() * 0.035;
      p.glow = 1;
      this.push();
    }
  }

  /** Bundle of particles flying a causality arc from one entity to another. */
  conduitStream(
    from: Vec3Tuple,
    to: Vec3Tuple,
    colorA: string,
    colorB: string,
    durationMs: number,
    style: ConduitParticleStyle = 'card_link',
  ): void {
    const dur = Math.max(0.16, durationMs / 1000);
    const lightning = style === 'lightning';
    const surge = style === 'golden_surge';
    const n = this.count(surge ? 44 : lightning ? 34 : 30);
    const lift = style === 'hq_conduit' ? 0.62 : surge ? 0.96 : lightning ? 0.8 : 0.68;
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const lead = i < 3;
      const p = this.begin(lead ? SPRITE_SOFT : i % 3 === 0 ? SPRITE_SPARK : SPRITE_SOFT, colorA, colorB);
      p.x = from[0]; p.y = from[1] + 0.05; p.z = from[2];
      p.mx = to[0]; p.my = to[1] + 0.05; p.mz = to[2];
      p.mode = MODE_ARC;
      p.gravity = lift;
      p.drag = lightning ? 0.13 : 0.012;
      p.sway = surge ? 0.13 : 0.08;
      // The head lands on the beat's impact; the tail follows inside the same beat.
      p.delay = f * dur * 0.5;
      p.life = dur * 0.86;
      p.size = lead ? 0.2 : 0.075 + this.rand() * 0.06;
      p.glow = 0.72;
      p.alpha = lead ? 0.95 : 0.8;
      this.push();
    }
  }

  /** Scraps thrown up when paper or metal gives way. */
  paperShatter(pos: Vec3Tuple, burning: boolean, metallic: boolean): void {
    const a0 = metallic ? '#8B8379' : burning ? '#E08A4A' : '#D8C6A4';
    const a1 = metallic ? '#3B3733' : burning ? '#3A2219' : '#8E7F64';
    for (let i = 0, n = this.count(30); i < n; i++) {
      const a = this.rand() * TAU;
      const v = 0.8 + this.rand() * 1.6;
      const p = this.begin(SPRITE_SCRAP, a0, a1);
      p.x = pos[0] + this.spread(0.3); p.y = pos[1] + 0.08; p.z = pos[2] + this.spread(0.44);
      p.mx = Math.cos(a) * v; p.my = 1.9 + this.rand() * 1.5; p.mz = Math.sin(a) * v;
      p.gravity = 6.4;
      p.drag = 0.9;
      p.life = 0.6 + this.rand() * 0.3;
      p.size = 0.09 + this.rand() * 0.08;
      p.spin = this.spread(11);
      p.glow = burning ? 0.25 : 0;
      this.push();
    }
  }

  /** A replaced statute leaving its slot. */
  cardExit(pos: Vec3Tuple, mode: string): void {
    const orderly = mode === 'orderly_retract';
    const violent = mode === 'violent_unchain';
    const hexA = orderly ? '#7FB0D6' : violent ? '#8D857D' : '#A5473B';
    const hexB = orderly ? '#264E6E' : violent ? '#2F2A27' : '#4A1814';
    for (let i = 0, n = this.count(40); i < n; i++) {
      const col = (i % 8) / 7 - 0.5;
      const row = Math.floor(i / 8) / Math.max(1, Math.ceil(n / 8) - 1) - 0.5;
      const p = this.begin(orderly ? SPRITE_SOFT : SPRITE_SCRAP, hexA, hexB);
      p.x = pos[0] + col * 0.98; p.y = pos[1] + 0.05; p.z = pos[2] + row * 1.42;
      if (orderly) {
        p.mx = 1.6; p.my = 0.18; p.drag = 1.6; p.delay = (0.5 - col) * 0.14;
        p.glow = 0.4;
      } else {
        p.mx = col * (violent ? 4.2 : 1.1) + this.spread(0.3);
        p.my = violent ? 1.7 + this.rand() * 1.4 : 0.5 + this.rand() * 0.5;
        p.mz = row * (violent ? 2.4 : 0.8) + this.spread(0.3);
        p.gravity = violent ? 6 : 2.4;
        p.drag = 1.1;
      }
      p.life = 0.46 + this.rand() * 0.18;
      p.size = 0.09 + this.rand() * 0.06;
      p.spin = this.spread(8);
      this.push();
    }
  }

  /** Embers lifting off a staged policy as it dissolves; spread over `durationMs`. */
  stagedEmbers(pos: Vec3Tuple, scale: number, tone: 'gold' | 'prussian' | 'undo', durationMs: number, delayMs = 0): void {
    const hexA = tone === 'prussian' ? '#C2E3FA' : '#FFEFC4';
    const hexB = tone === 'prussian' ? '#4F93C6' : tone === 'undo' ? '#C9A768' : '#D99A3A';
    const dur = durationMs / 1000;
    for (let i = 0, n = this.count(26); i < n; i++) {
      const v = this.rand();
      const p = this.begin(i % 4 === 0 ? SPRITE_SCRAP : SPRITE_SOFT, hexA, hexB);
      p.x = pos[0] + this.spread(0.56 * scale);
      p.y = pos[1] + 0.05;
      p.z = pos[2] + (v - 0.5) * 1.7 * scale;
      p.mx = this.spread(0.22);
      p.my = 0.55 + this.rand() * 0.75;
      p.mz = this.spread(0.18);
      p.drag = 1.1;
      p.sway = 0.06;
      // Follows the card shader's dissolve, which eats from the top edge down.
      p.delay = delayMs / 1000 + dur * (0.18 + v * 0.42);
      p.life = dur * 0.5 + this.rand() * 0.24;
      p.size = i % 4 === 0 ? 0.05 : 0.045 + this.rand() * 0.04;
      p.glow = i % 4 === 0 ? 0.2 : 0.85;
      p.spin = this.spread(4);
      this.push();
    }
  }

  /**
   * Enemy card dissolution. Each cause of death keeps its own palette and burst shape.
   * `spanMs` is the time from impact to the end of the physical destruction.
   */
  enemyDissolve(pos: Vec3Tuple, mode: EnemyDissolveMode, spanMs: number, sweepLevel = 0): void {
    const span = Math.max(0.22, spanMs / 1000);
    switch (mode) {
      case 'precision':
        this.slashSeam(pos, '#F7E7BE', '#B98E48', 1, 0);
        this.cardAsh(pos, '#CDBB97', '#5E5344', span, 34, 0.55);
        break;
      case 'overkill':
        this.hitSparks(pos, '#FF7A2E', 1.7);
        this.groundWave(pos, '#7A1E12', 1.15);
        this.cardAsh(pos, '#FF9A46', '#26130D', span, 62, 1.7);
        break;
      case 'chain_guard':
        // Iron barrier bolts shear outward first, then the exposed card gives way.
        for (let i = 0, n = this.count(28); i < n; i++) {
          const side = i % 2 === 0 ? -1 : 1;
          const p = this.begin(SPRITE_SCRAP, '#A79C90', '#2C2725');
          p.x = pos[0] + this.spread(0.5); p.y = pos[1] + 0.14; p.z = pos[2] + 0.72;
          p.mx = side * (1.6 + this.rand() * 1.8); p.my = 1.2 + this.rand() * 1.3; p.mz = 0.4 + this.rand() * 1.1;
          p.gravity = 6.6; p.drag = 0.8;
          p.life = 0.62; p.size = 0.09 + this.rand() * 0.07; p.spin = this.spread(13);
          this.push();
        }
        this.hitSparks([pos[0], pos[1] + 0.06, pos[2] + 0.72], '#E7B565', 0.9);
        this.cardAsh(pos, '#A9998A', '#322C28', span, 34, 0.6, span * 0.18);
        break;
      case 'chain_booster':
        // The bronze aura ring contracts, then pops.
        for (let i = 0, n = this.count(40); i < n; i++) {
          const a = (i / n) * TAU;
          const p = this.begin(SPRITE_SOFT, '#F0A66A', '#B84336');
          p.x = pos[0] + Math.cos(a) * 0.95; p.y = pos[1] + 0.06; p.z = pos[2] + Math.sin(a) * 0.95;
          p.mx = pos[0] + Math.cos(a + 1.3) * 0.08; p.my = pos[1] + 0.2; p.mz = pos[2] + Math.sin(a + 1.3) * 0.08;
          p.mode = MODE_ARC; p.gravity = 0.1; p.sway = 0.03;
          p.life = span * 0.42; p.size = 0.1; p.glow = 0.75;
          this.push();
        }
        this.radialPop(pos, '#FFC58A', '#A2382C', 30, 2.8, span * 0.4);
        this.cardAsh(pos, '#D08A5E', '#3C1A14', span, 26, 0.7, span * 0.2);
        break;
      case 'chain_spawner':
        // Everything is dragged into the collapsing core on a spiral.
        for (let i = 0, n = this.count(54); i < n; i++) {
          const a = this.rand() * TAU;
          const r = 0.5 + this.rand() * 0.75;
          const p = this.begin(i % 3 === 0 ? SPRITE_SCRAP : SPRITE_ASH, '#B06A8A', '#1C1018');
          p.x = pos[0] + Math.cos(a) * r; p.y = pos[1] + 0.05; p.z = pos[2] + Math.sin(a) * r;
          p.mx = pos[0]; p.my = pos[1] - 0.02; p.mz = pos[2];
          p.mode = MODE_ARC; p.gravity = 0.26; p.sway = 0.62;
          p.delay = this.rand() * span * 0.4;
          p.life = span * (0.4 + this.rand() * 0.2); p.size = 0.1 + this.rand() * 0.06; p.grow = 0.35;
          p.spin = this.spread(7);
          this.push();
        }
        this.radialPop(pos, '#D88AA8', '#2A1420', 20, 1.7, span * 0.74);
        break;
      case 'multi_sweep': {
        const k = 1 + Math.min(3, sweepLevel) * 0.16;
        for (let i = 0, n = this.count(44 * k); i < n; i++) {
          const f = i / n;
          const p = this.begin(i % 2 === 0 ? SPRITE_SPARK : SPRITE_SOFT, '#FFF0BE', '#E0A83E');
          // One golden blade crossing the card left to right.
          p.x = pos[0] - 0.85 + f * 1.7; p.y = pos[1] + 0.16; p.z = pos[2] + Math.sin(f * Math.PI) * 0.34 - 0.17;
          p.mx = 2.4 * k; p.my = 0.4 + this.rand() * 0.5; p.mz = this.spread(0.7);
          p.gravity = 2.2; p.drag = 3;
          p.delay = f * 0.11; p.life = 0.34 + this.rand() * 0.16; p.size = 0.12 * k; p.glow = 0.9; p.grow = 0.6;
          this.push();
        }
        this.cardAsh(pos, '#E5CB8C', '#6B5228', span, 30, 0.9, 0.06);
        break;
      }
      case 'boss_shatter':
        this.hitSparks(pos, '#FFD873', 1.6);
        this.radialPop(pos, '#FFF6D8', '#E2A93C', 46, 4.2, 0);
        for (let i = 0, n = this.count(28); i < n; i++) {
          const a = this.rand() * TAU;
          const p = this.begin(SPRITE_SCRAP, '#FFE9AE', '#B8862E');
          p.x = pos[0] + this.spread(0.4); p.y = pos[1] + 0.1; p.z = pos[2] + this.spread(0.6);
          p.mx = Math.cos(a) * 1.6; p.my = 2.2 + this.rand() * 1.6; p.mz = Math.sin(a) * 1.6;
          p.gravity = 4.8; p.drag = 0.7; p.life = span * 0.9; p.size = 0.11 + this.rand() * 0.07;
          p.spin = this.spread(10); p.glow = 0.45;
          this.push();
        }
        break;
    }
  }

  private slashSeam(pos: Vec3Tuple, hexA: string, hexB: string, scale: number, delay: number): void {
    for (let i = 0, n = this.count(30); i < n; i++) {
      const f = i / n - 0.5;
      const p = this.begin(SPRITE_SPARK, hexA, hexB);
      p.x = pos[0] + f * 1.24 * scale; p.y = pos[1] + 0.07; p.z = pos[2] + f * 1.7 * scale;
      const side = i % 2 === 0 ? 1 : -1;
      p.mx = 0.81 * side * (0.5 + this.rand()); p.my = 0.5 + this.rand() * 0.8; p.mz = -0.59 * side * (0.5 + this.rand());
      p.gravity = 3.2; p.drag = 2.4;
      p.delay = delay + (f + 0.5) * 0.09; p.life = 0.3 + this.rand() * 0.16; p.size = 0.13; p.glow = 0.85; p.grow = 0.5;
      this.push();
    }
  }

  private radialPop(pos: Vec3Tuple, hexA: string, hexB: string, base: number, speed: number, delay: number): void {
    for (let i = 0, n = this.count(base); i < n; i++) {
      const a = (i / n) * TAU;
      const p = this.begin(SPRITE_SPARK, hexA, hexB);
      p.x = pos[0]; p.y = pos[1] + 0.14; p.z = pos[2];
      p.mx = Math.cos(a) * speed; p.my = 0.35 + this.rand() * 0.5; p.mz = Math.sin(a) * speed;
      p.drag = 3.2; p.gravity = 1; p.delay = delay; p.life = 0.42; p.size = 0.16; p.glow = 0.9; p.grow = 0.6;
      this.push();
    }
  }

  /** The card's own surface breaking into flakes. */
  private cardAsh(
    pos: Vec3Tuple, hexA: string, hexB: string, span: number, base: number, lift: number, delay = 0,
  ): void {
    for (let i = 0, n = this.count(base); i < n; i++) {
      const p = this.begin(i % 3 === 0 ? SPRITE_SCRAP : SPRITE_ASH, hexA, hexB);
      p.x = pos[0] + this.spread(0.48); p.y = pos[1] + 0.05; p.z = pos[2] + this.spread(0.72);
      p.mx = this.spread(0.5) * (1 + lift); p.my = (0.5 + this.rand() * 0.9) * (0.6 + lift); p.mz = this.spread(0.5) * (1 + lift);
      p.drag = 1.5; p.gravity = lift > 1 ? 2.2 : 0.7; p.sway = 0.05;
      p.delay = delay + this.rand() * span * 0.45;
      p.life = span * (0.5 + this.rand() * 0.35); p.size = 0.08 + this.rand() * 0.08; p.alpha = 0.9;
      p.spin = this.spread(5);
      this.push();
    }
  }

  /**
   * A curse burning where it sits in the hand: ember line + rising ash, timed to the paper shader's
   * burn front (bottom edge to top edge over `durationMs`).
   */
  curseIncinerate(
    pos: Vec3Tuple, width: number, height: number, durationMs: number, delayMs: number, ashOnly: boolean,
  ): void {
    const dur = durationMs / 1000;
    const start = delayMs / 1000;
    for (let i = 0, n = this.count(96); i < n; i++) {
      const v = this.rand();
      const ember = !ashOnly && i % 5 < 3;
      const p = ember
        ? this.begin(i % 2 === 0 ? SPRITE_SPARK : SPRITE_SOFT, '#FFB152', '#8E1F0A')
        : this.begin(SPRITE_ASH, ashOnly ? '#A79C8C' : '#5A5049', '#221D1A');
      p.x = pos[0] + this.spread(width * 0.5);
      p.y = pos[1] + (v - 0.5) * height * 0.93;
      p.z = pos[2] + 0.06 - (v - 0.5) * height * 0.32;
      p.mx = this.spread(ember ? 0.45 : 0.26);
      p.my = ember ? 0.85 + this.rand() * 1.1 : 0.4 + this.rand() * 0.55;
      p.mz = this.spread(0.12);
      p.drag = 1;
      p.sway = ember ? 0.05 : 0.09;
      p.floor = -10;
      p.delay = start + dur * v * 0.86;
      p.life = ember ? 0.42 + this.rand() * 0.34 : 0.7 + this.rand() * 0.5;
      p.size = ember ? 0.05 + this.rand() * 0.05 : 0.11 + this.rand() * 0.11;
      p.grow = ember ? 0.5 : 1.7;
      p.glow = ember ? 0.95 : 0;
      p.alpha = ember ? 1 : 0.5;
      p.spin = this.spread(2);
      this.push();
    }
  }

  /** Dark red mist breathing around a curse during its entry close-up. */
  curseMist(pos: Vec3Tuple, durationMs: number, delayMs = 0): void {
    const dur = durationMs / 1000;
    for (let i = 0, n = this.count(40); i < n; i++) {
      const a = (i / n) * TAU + this.spread(0.2);
      const pulse = i % 2;
      const p = this.begin(i % 3 === 0 ? SPRITE_ASH : SPRITE_SOFT, '#A32A22', '#2A0B0C');
      p.x = pos[0] + Math.cos(a) * 0.55; p.y = pos[1] + Math.sin(a) * 0.86; p.z = pos[2] - 0.08;
      p.mx = Math.cos(a) * 0.9; p.my = Math.sin(a) * 0.7 + 0.12; p.mz = this.spread(0.1);
      p.drag = 2.4; p.sway = 0.06; p.floor = -10;
      p.delay = delayMs / 1000 + pulse * dur * 0.4 + this.rand() * 0.06;
      p.life = dur * 0.62; p.size = 0.3 + this.rand() * 0.18; p.grow = 1.6; p.alpha = 0.42; p.glow = 0.12;
      p.spin = this.spread(0.8);
      this.push();
    }
  }

  /** Gold scatter when the holographic total drops into the Crisis clock. */
  hologramImpact(pos: Vec3Tuple): void {
    for (let i = 0, n = this.count(46); i < n; i++) {
      const a = (i / n) * TAU + this.spread(0.1);
      const v = 0.8 + this.rand() * 1.5;
      const p = this.begin(i % 3 === 0 ? SPRITE_SPARK : SPRITE_SOFT, '#FFC65C', '#C9771A');
      p.x = pos[0] + this.spread(0.3); p.y = pos[1]; p.z = pos[2] + 0.12;
      p.mx = Math.cos(a) * v; p.my = 0.5 + this.rand() * 1.5; p.mz = 0.25 + Math.abs(Math.sin(a)) * v * 0.6;
      p.gravity = 3.1; p.drag = 1.7;
      p.life = 0.5 + this.rand() * 0.4; p.size = 0.06 + this.rand() * 0.06; p.glow = 0.95; p.grow = 0.5;
      this.push();
    }
  }
}

let shared: ParticleSystem3D | null = null;

/** The one particle system every scene component emits into. */
export function getParticleSystem(): ParticleSystem3D {
  if (!shared) shared = new ParticleSystem3D();
  return shared;
}

export interface ParticleLayerProps {
  quality: GraphicsQuality;
  reducedMotion: boolean;
  /** Changing this key kills all live particles. */
  sceneResetKey?: string;
}

/** Mount once per canvas. */
export const ParticleLayer: React.FC<ParticleLayerProps> = ({ quality, reducedMotion, sceneResetKey }) => {
  const system = useMemo(() => getParticleSystem(), []);

  useEffect(() => {
    system.configure(quality, reducedMotion);
  }, [system, quality, reducedMotion]);

  useEffect(() => {
    system.clear();
    return () => system.clear();
  }, [system, sceneResetKey]);

  useFrame(({ gl }, delta) => {
    system.tick(Math.min(delta, 0.05), gl.domElement.height, gl.getPixelRatio());
  });

  return React.createElement('primitive', { object: system.points, dispose: null });
};
