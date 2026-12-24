import * as THREE from 'three';
import { vitalColor, VITAL_THRESHOLDS } from '../data/vitalColor';
import type { StatKey } from '../engine/types';

export interface PedestalDisplayParams {
  stat: StatKey;
  /** Continuous animated float value [0..100] driving both analog needle & cylindrical drum wheels */
  value: number;
  costPreview: number; // positive number if hovered card costs this stat
  isDanger: boolean;
  incomingDamage?: number;
  /** Instantaneous roll velocity (digits/sec) for subtle vertical drum motion sheen */
  rollVelocity?: number;
  /** Directional bezel highlight [-1..+1] (+ antique gold on gain, - archival crimson on loss) */
  rollTone?: number;
}

/** Stencil and drum lettering; every system the game runs on has one of these */
const PLATE_FONT = '"DIN Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const LABEL_FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Heiti SC", sans-serif';

function drawMechanicalDrumColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  wheelPos: number,
  enamelHex: string,
  inkHex: string,
  fontPx: number,
  motionBlurIntensity: number,
): void {
  const safePos = Math.max(0, wheelPos);
  const baseInt = Math.floor(safePos);
  const frac = safePos - baseInt;
  const centerY = y + h * 0.5;
  const digitPitch = h * 0.78;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Base enameled cylinder surface
  ctx.fillStyle = enamelHex;
  ctx.fillRect(x, y, w, h);

  // Ratchet teeth along both rims of the drum
  const tickStep = digitPitch * 0.25;
  const tickOffset = (frac * digitPitch) % tickStep;
  for (let ty = y - tickStep; ty <= y + h + tickStep; ty += tickStep) {
    const yy = ty - tickOffset;
    ctx.fillStyle = 'rgba(14, 12, 9, 0.62)';
    ctx.fillRect(x + 1, yy, 6, 3);
    ctx.fillRect(x + w - 7, yy, 6, 3);
    ctx.fillStyle = 'rgba(214, 206, 184, 0.26)';
    ctx.fillRect(x + 1, yy - 1, 6, 1.2);
    ctx.fillRect(x + w - 7, yy - 1, 6, 1.2);
  }

  // Render adjacent drum digits (-1, 0, +1, +2) with cylindrical cosine foreshortening
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${fontPx}px ${PLATE_FONT}`;

  for (let offset = -1; offset <= 2; offset++) {
    const digit = (((baseInt + offset) % 10) + 10) % 10;
    const dy = (offset - frac) * digitPitch;
    const drawY = centerY + dy;
    const norm = dy / (h * 0.58);
    if (Math.abs(norm) > 1.25) continue;

    const clampedNorm = Math.max(-1, Math.min(1, norm));
    const scaleY = Math.max(0.24, Math.cos(clampedNorm * 1.18));
    const alpha = Math.max(0.12, Math.min(1, 1 - clampedNorm * clampedNorm * 0.72));

    ctx.save();
    ctx.translate(x + w * 0.5, drawY);
    ctx.scale(1, scaleY);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = inkHex;
    ctx.fillText(String(digit), 0, 2);
    ctx.restore();
  }

  // Subtle vertical motion-sheen pass while drum spins rapidly
  if (motionBlurIntensity > 0.04) {
    ctx.fillStyle = `rgba(255, 246, 224, ${(motionBlurIntensity * 0.16).toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  }

  // Curved away above and below, and rubbed clean along the middle
  const cylGrad = ctx.createLinearGradient(0, y, 0, y + h);
  cylGrad.addColorStop(0.0, 'rgba(6, 5, 4, 0.92)');
  cylGrad.addColorStop(0.2, 'rgba(12, 10, 7, 0.42)');
  cylGrad.addColorStop(0.42, 'rgba(255, 246, 220, 0.10)');
  cylGrad.addColorStop(0.54, 'rgba(255, 246, 220, 0.12)');
  cylGrad.addColorStop(0.80, 'rgba(12, 10, 7, 0.46)');
  cylGrad.addColorStop(1.0, 'rgba(6, 5, 4, 0.94)');
  ctx.fillStyle = cylGrad;
  ctx.fillRect(x, y, w, h);

  // Pointers at the middle of the window
  ctx.fillStyle = '#B4361F';
  ctx.strokeStyle = '#120E0A';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, centerY - 5);
  ctx.lineTo(x + 6, centerY);
  ctx.lineTo(x, centerY + 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + w, centerY - 5);
  ctx.lineTo(x + w - 6, centerY);
  ctx.lineTo(x + w, centerY + 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

const W = 512;
const H = 160;
const INK = '#17130D';
const LABEL: Record<StatKey, string> = { CT: '通胀控制', FS: '金融稳定', RO: '实体产出' };
/** Where the needle turns */
const PIVOT = { x: 243, y: 130 };
const needleAngle = (p: number) => -Math.PI / 2 + (p / 100 - 0.5) * 2.62;

/** The gauge colours after thirty years behind smoky glass */
function aged(hex: string, dirt = 0.30): string {
  const c = new THREE.Color(hex).convertLinearToSRGB();
  const old = new THREE.Color('#7d6f4d').convertLinearToSRGB();
  c.lerp(old, dirt).multiplyScalar(0.94);
  return `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})`;
}

const layer = (paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  return canvas;
};

/** Specks, smears and scratches, the same on every visit */
function grime(ctx: CanvasRenderingContext2D, seed: number, x: number, y: number, w: number, h: number, strength: number) {
  let n = seed;
  const next = () => (n = (n * 16807) % 2147483647) / 2147483647;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let i = 0; i < 26; i++) {
    const cx = x + next() * w;
    const cy = y + next() * h;
    const r = 6 + next() * 34;
    const spot = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    spot.addColorStop(0, `rgba(46, 27, 10, ${0.105 * strength * next()})`);
    spot.addColorStop(1, 'rgba(46, 27, 10, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  for (let i = 0; i < 170; i++) {
    ctx.fillStyle = `rgba(20, 13, 7, ${0.27 * strength * next()})`;
    const size = 0.6 + next() * next() * 2.6;
    ctx.fillRect(x + next() * w, y + next() * h, size, size);
  }
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = `rgba(20, 13, 7, ${0.24 * strength * next()})`;
    ctx.lineWidth = 0.7;
    const sx = x + next() * w;
    const sy = y + next() * h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (next() - 0.5) * 70, sy + (next() - 0.5) * 26);
    ctx.stroke();
  }
  ctx.restore();
}

/** Everything behind the needle: painted panel, stencilled plate and the paper of the dial */
function paintPlate(ctx: CanvasRenderingContext2D, stat: StatKey) {
  const seed = 101 + stat.charCodeAt(0) * 7;
  ctx.fillStyle = '#12110E';
  ctx.fillRect(0, 0, W, H);
  grime(ctx, seed, 0, 0, W, H, 1.2);

  // Name plate: worn cream paint on steel
  ctx.fillStyle = '#A3946C';
  ctx.fillRect(11, 11, 107, 138);
  const shade = ctx.createLinearGradient(11, 11, 118, 149);
  shade.addColorStop(0, 'rgba(255, 240, 200, 0.16)');
  shade.addColorStop(0.55, 'rgba(30, 20, 8, 0.10)');
  shade.addColorStop(1, 'rgba(20, 13, 5, 0.52)');
  ctx.fillStyle = shade;
  ctx.fillRect(11, 11, 107, 138);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 66px ${PLATE_FONT}`;
  ctx.fillText(stat, 64.5, 66, 88);
  ctx.font = `bold 21px ${LABEL_FONT}`;
  ctx.fillText(LABEL[stat], 64.5, 119, 94);
  ctx.fillRect(22, 99, 85, 2);
  for (const x of [20, 109]) {
    for (const y of [20, 140]) {
      ctx.fillStyle = '#4B463A';
      ctx.beginPath();
      ctx.arc(x, y, 4.6, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = '#16130E';
      ctx.fillRect(x - 3.4, y - 0.8, 6.8, 1.6);
    }
  }
  grime(ctx, seed + 5, 11, 11, 107, 138, 1.5);

  // Dial: paper gone brown, a little lighter where the bulb sits behind it
  ctx.fillStyle = '#C2AD79';
  ctx.fillRect(122, 11, 241, 138);
  const bulb = ctx.createRadialGradient(PIVOT.x, 122, 12, PIVOT.x, 96, 150);
  bulb.addColorStop(0, 'rgba(255, 232, 176, 0.62)');
  bulb.addColorStop(0.45, 'rgba(226, 194, 130, 0.20)');
  bulb.addColorStop(1, 'rgba(56, 34, 12, 0.66)');
  ctx.fillStyle = bulb;
  ctx.fillRect(122, 11, 241, 138);
  ctx.save();
  ctx.beginPath();
  ctx.rect(122, 11, 241, 138);
  ctx.clip();
  ctx.translate(PIVOT.x, PIVOT.y);
  let start = 0;
  for (const end of [...Object.values(VITAL_THRESHOLDS), 100]) {
    ctx.beginPath();
    ctx.arc(0, 0, 105, needleAngle(start), needleAngle(end));
    ctx.lineWidth = 12;
    ctx.strokeStyle = aged(vitalColor(end), 0.34);
    ctx.stroke();
    start = end;
  }
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 97, needleAngle(0), needleAngle(100));
  ctx.stroke();
  ctx.font = `bold 20px ${PLATE_FONT}`;
  for (let p = 0; p <= 100; p += 5) {
    const x = Math.cos(needleAngle(p));
    const y = Math.sin(needleAngle(p));
    const major = p % 10 === 0;
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo((major ? 84 : 91) * x, (major ? 84 : 91) * y);
    ctx.lineTo(98 * x, 98 * y);
    ctx.stroke();
    if (p % 50 === 0) ctx.fillText(String(p), 66 * x, 67 * y);
  }
  ctx.restore();
  grime(ctx, seed + 11, 122, 11, 241, 138, 1.7);

  // Housing of the drums
  ctx.fillStyle = '#080706';
  ctx.fillRect(367, 11, 134, 138);
}

/** In front of the needle: dust along the frame, a tired reflection, and one crack for luck */
function paintGlass(ctx: CanvasRenderingContext2D, stat: StatKey) {
  ctx.fillStyle = 'rgba(255, 244, 214, 0.085)';
  ctx.beginPath();
  ctx.moveTo(150, 11);
  ctx.lineTo(214, 11);
  ctx.lineTo(166, 149);
  ctx.lineTo(122, 149);
  ctx.lineTo(122, 92);
  ctx.fill();
  if (stat === 'FS') {
    ctx.strokeStyle = 'rgba(255, 248, 226, 0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(363, 40);
    ctx.lineTo(336, 52);
    ctx.lineTo(327, 71);
    ctx.lineTo(301, 82);
    ctx.moveTo(336, 52);
    ctx.lineTo(318, 45);
    ctx.stroke();
  }
  for (const [x, w] of [[122, 241], [367, 134]] as const) {
    for (const [x0, y0, x1, y1] of [[x, 11, x, 27], [x, 149, x, 131], [x, 11, x + 14, 11], [x + w, 11, x + w - 14, 11]]) {
      const edge = ctx.createLinearGradient(x0, y0, x1, y1);
      edge.addColorStop(0, 'rgba(7, 5, 3, 0.74)');
      edge.addColorStop(1, 'rgba(7, 5, 3, 0)');
      ctx.fillStyle = edge;
      ctx.fillRect(x, 11, w, 138);
    }
  }
}

const layers = new Map<StatKey, { plate: HTMLCanvasElement; glass: HTMLCanvasElement }>();

// One instrument dial per gauge, 512 × 160. The plate and the glass are painted once; needle and drums follow the value.
export function drawPedestalPanelCanvas(
  canvas: HTMLCanvasElement,
  params: PedestalDisplayParams,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { stat } = params;
  let still = layers.get(stat);
  if (!still) {
    still = { plate: layer((c) => paintPlate(c, stat)), glass: layer((c) => paintGlass(c, stat)) };
    layers.set(stat, still);
  }
  const rawVal = Math.max(0, Math.min(100, params.value));
  const cost = Math.max(0, Math.round(params.costPreview));
  const preview = cost || Math.max(0, Math.round(params.incomingDamage ?? 0));
  const enamel = aged(vitalColor(Math.round(rawVal)), 0.26);
  const rollTone = Math.max(-1, Math.min(1, params.rollTone ?? 0));
  const motionBlur = Math.max(0, Math.min(1, (Math.abs(params.rollVelocity ?? 0) - 6) / 22));
  ctx.drawImage(still.plate, 0, 0);

  ctx.save();
  ctx.translate(PIVOT.x, PIVOT.y);
  const needle = (reading: number, width: number, paint: string, lift: number) => {
    for (const [dy, fill] of [[lift, 'rgba(30, 18, 6, 0.34)'], [0, paint]] as const) {
      ctx.save();
      ctx.translate(0, dy);
      ctx.rotate(needleAngle(reading));
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-14, -width);
      ctx.lineTo(103, -1.1);
      ctx.lineTo(103, 1.1);
      ctx.lineTo(-14, width);
      ctx.fill();
      ctx.restore();
    }
  };
  if (preview) needle(Math.max(0, rawVal - preview), 3.6, '#A32A17', 2);
  needle(rawVal, 5.4, INK, 4);
  ctx.fillStyle = '#26221B';
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = '#6D675A';
  ctx.beginPath();
  ctx.arc(-1.5, -2, 5, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();

  // Geneva drive: a wheel moves on only while the one to its right passes nine
  const decade = Math.floor(rawVal / 10);
  const tensPos = decade + Math.max(0, rawVal - decade * 10 - 9);
  const innerX = 373;
  const innerY = 17;
  const innerW = 122;
  const innerH = preview ? 82 : 126;
  const gap = 4;
  const wheels: Array<[number, number]> = rawVal >= 99.05
    ? [[Math.max(0, rawVal - 99), 0.5], [tensPos, 0.7], [rawVal, 1]]
    : [[tensPos, 0.55], [rawVal, 1]];
  const colW = (innerW - gap * (wheels.length - 1)) / wheels.length;
  const fontPx = wheels.length === 3 ? (preview ? 50 : 58) : preview ? 68 : 84;
  wheels.forEach(([turn, blur], i) => {
    drawMechanicalDrumColumn(ctx, innerX + i * (colW + gap), innerY, colW, innerH, turn, enamel, INK, fontPx, motionBlur * blur);
  });

  if (Math.abs(rollTone) > 0.02) {
    ctx.strokeStyle = rollTone > 0
      ? `rgba(242, 206, 118, ${(rollTone * 0.92).toFixed(3)})`
      : `rgba(226, 58, 40, ${(-rollTone * 0.95).toFixed(3)})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(innerX - 1, innerY - 1, innerW + 2, innerH + 2);
  }

  // What a card would cost, punched into a strip of label tape
  if (preview) {
    ctx.fillStyle = params.isDanger ? '#9C1F12' : '#2B2822';
    ctx.fillRect(371, 104, 126, 42);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(371, 104, 126, 3);
    ctx.fillStyle = '#F0E6CC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 34px ${PLATE_FONT}`;
    ctx.fillText((cost ? '−' : '↓') + preview, 434, 127);
  }
  ctx.drawImage(still.glass, 0, 0);
}

export function createPedestalPanelTexture(params: PedestalDisplayParams): {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  drawPedestalPanelCanvas(canvas, params);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return { canvas, texture };
}
