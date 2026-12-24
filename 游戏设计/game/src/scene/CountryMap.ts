import * as THREE from 'three';
import { plates, type DeskMapId } from './CountryMapData';

const WIDTH = 1480;
const HEIGHT = 1080;
const CHALK = '#f1ebda';
const RED_CHALK = '#dc6152';

type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };

function layer(width = WIDTH, height = HEIGHT): Layer {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/** A small deterministic speckle tile, so the full sheet never has to be read back. */
function speckle(seed: number, tone: (value: number) => [number, number, number, number]): HTMLCanvasElement {
  const { canvas, ctx } = layer(256, 256);
  const pixels = ctx.createImageData(256, 256);
  const rng = random(seed);
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set(tone(rng()), i);
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

function tileOver(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement, scale = 1) {
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, WIDTH / scale, HEIGHT / scale);
  ctx.restore();
}

/** Card-table baize that has been spilled on, burned and never washed */
function baize(ctx: CanvasRenderingContext2D) {
  const rng = random(8123);
  ctx.fillStyle = '#7f8c60';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const blot = (x: number, y: number, r: number, rgb: string, alpha: number) => {
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(0.6, `rgba(${rgb},${alpha * 0.55})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const tones = ['142,84,96', '112,66,78', '158,156,112', '74,92,54', '128,90,92', '50,40,40'];
  for (let i = 0; i < 190; i++) {
    blot(rng() * WIDTH, rng() * HEIGHT, 30 + rng() * 190, tones[Math.floor(rng() * tones.length)], 0.065 + rng() * 0.14);
  }
  // Glass rings and cigarette burns
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = `rgba(28,18,14,${0.095 + rng() * 0.13})`;
    ctx.lineWidth = 2 + rng() * 5;
    ctx.beginPath();
    const from = rng() * 6;
    ctx.arc(rng() * WIDTH, rng() * HEIGHT, 34 + rng() * 18, from, from + 2.4 + rng() * 3.6);
    ctx.stroke();
  }
  for (let i = 0; i < 26; i++) blot(rng() * WIDTH, rng() * HEIGHT, 3 + rng() * 8, '14,9,7', 0.57);
  const edge = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.42, WIDTH / 2, HEIGHT / 2, WIDTH * 0.64);
  edge.addColorStop(0, 'rgba(16,11,9,0)');
  edge.addColorStop(1, 'rgba(16,11,9,.42)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  tileOver(ctx, speckle(571, (v) => (v > 0.5 ? [176, 168, 138, v * 46] : [12, 10, 8, (1 - v) * 74])));
}

/** Rubs a layer of drawing down until it looks like chalk on cloth */
function rubbed({ canvas, ctx }: Layer): HTMLCanvasElement {
  ctx.globalCompositeOperation = 'destination-out';
  tileOver(ctx, speckle(919, (v) => [0, 0, 0, v > 0.44 ? 60 + v * 150 : 0]), 1.6);
  const rng = random(3307);
  for (let i = 0; i < 46; i++) {
    const x = rng() * WIDTH;
    const y = rng() * HEIGHT;
    const r = 26 + rng() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.35 + rng() * 0.5})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return canvas;
}

/** The playing field itself: a border, a halfway line and corner boxes, ruled by hand */
function field(ctx: CanvasRenderingContext2D) {
  const rng = random(60013);
  const line = (x0: number, y0: number, x1: number, y1: number, width = 5) => {
    for (let pass = 0; pass < 2; pass++) {
      const j = () => (rng() - 0.5) * 3.4;
      ctx.lineWidth = width * (0.65 + rng() * 0.5);
      ctx.beginPath();
      ctx.moveTo(x0 + j(), y0 + j());
      ctx.quadraticCurveTo((x0 + x1) / 2 + j() * 1.4, (y0 + y1) / 2 + j() * 1.4, x1 + j(), y1 + j());
      ctx.stroke();
    }
  };
  ctx.strokeStyle = CHALK;
  ctx.globalAlpha = 0.95;
  const [l, t, r, b] = [30, 30, WIDTH - 30, HEIGHT - 30];
  line(l - 8, t, r + 8, t);
  line(l - 6, b, r + 10, b);
  line(l, t - 8, l, b + 6);
  line(r, t - 6, r, b + 8);
  ctx.globalAlpha = 0.6;
  for (const [x, y, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]] as const) {
    line(x + sx * 92, y, x + sx * 92, y + sy * 92, 3);
    line(x, y + sy * 92, x + sx * 92, y + sy * 92, 3);
  }
  ctx.globalAlpha = 1;
}

/** Hand-drawn Tolkien-style miniature chalk mountain peak with subtle eastern ridge shading */
function drawChalkPeak(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.beginPath();
  ctx.moveTo(x - w * 0.56, y + h * 0.35);
  ctx.lineTo(x, y - h * 0.65);
  ctx.lineTo(x + w * 0.58, y + h * 0.35);
  ctx.stroke();

  // Eastern slope hatch ridge
  ctx.beginPath();
  ctx.moveTo(x, y - h * 0.65);
  ctx.lineTo(x + w * 0.08, y + h * 0.25);
  ctx.moveTo(x + w * 0.12, y - h * 0.22);
  ctx.lineTo(x + w * 0.32, y + h * 0.28);
  ctx.stroke();
}

/** Draws chalk mountain ranges, solitary peaks, woodlands & compass rose for fantasy-atlas plates (e.g. Ekon Land) */
function drawAtlasFeatures(
  ctx: CanvasRenderingContext2D,
  plate: (typeof plates)[DeskMapId],
) {
  const rng = random(202604);

  // Subtle woodland canopy stipple clusters (Mirkwood, Fangorn, Lothlorien)
  if (plate.forests && plate.forests.length > 0) {
    ctx.save();
    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.26;
    for (const [cx, cy, radius] of plate.forests) {
      const count = Math.max(8, Math.round(radius * 0.42));
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng()) * radius;
        const tx = cx + Math.cos(a) * d;
        const ty = cy + Math.sin(a) * d * 0.85;
        const tr = 4.2 + rng() * 3.4;
        ctx.beginPath();
        ctx.arc(tx, ty, tr, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Shaded Tolkien-style miniature mountain ranges along spine polylines
  if (plate.mountains && plate.mountains.length > 0) {
    ctx.save();
    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 2.0;
    ctx.globalAlpha = 0.62;
    for (const chain of plate.mountains) {
      for (let i = 0; i < chain.length - 1; i++) {
        const [x0, y0] = chain[i];
        const [x1, y1] = chain[i + 1];
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(2, Math.round(dist / 22));
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.35) / steps;
          const jx = (rng() - 0.5) * 8;
          const jy = (rng() - 0.5) * 6;
          const px = x0 + (x1 - x0) * t + jx;
          const py = y0 + (y1 - y0) * t + jy;
          const sz = 11 + rng() * 6;
          drawChalkPeak(ctx, px, py, sz * 1.45, sz * 1.1);
        }
      }
    }
    ctx.restore();
  }

  // Iconic standalone peaks (Erebor, Mount Doom)
  if (plate.soloPeaks && plate.soloPeaks.length > 0) {
    ctx.save();
    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.78;
    for (const [px, py, sz] of plate.soloPeaks) {
      drawChalkPeak(ctx, px, py, sz * 1.75, sz * 1.35);
      drawChalkPeak(ctx, px - sz * 0.75, py + sz * 0.25, sz * 1.05, sz * 0.8);
      drawChalkPeak(ctx, px + sz * 0.75, py + sz * 0.22, sz * 1.05, sz * 0.8);
    }
    ctx.restore();
  }

  // Hand-drawn chalk compass rose in the southwest sea
  if (plate.compass) {
    const [cx, cy] = plate.compass;
    ctx.save();
    ctx.strokeStyle = CHALK;
    ctx.fillStyle = CHALK;
    ctx.globalAlpha = 0.52;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.stroke();

    // 4-point main star + 4 diagonal ticks
    const arms: Array<[number, number, number]> = [
      [0, -48, 8],
      [44, 0, 7],
      [0, 44, 7],
      [-44, 0, 7],
    ];
    for (const [dx, dy, half] of arms) {
      const nx = -dy / Math.hypot(dx, dy);
      const ny = dx / Math.hypot(dx, dy);
      ctx.beginPath();
      ctx.moveTo(cx + dx, cy + dy);
      ctx.lineTo(cx + nx * half, cy + ny * half);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx - nx * half, cy - ny * half);
      ctx.closePath();
      ctx.stroke();
    }
    for (const [dx, dy] of [
      [24, -24],
      [24, 24],
      [-24, 24],
      [-24, -24],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx, cy + dy);
      ctx.stroke();
    }
    ctx.font = 'bold 18px "DIN Condensed", "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - 60);
    ctx.fillText('S', cx, cy + 56);
    ctx.fillText('E', cx + 56, cy);
    ctx.fillText('W', cx - 56, cy);
    ctx.restore();
  }
}

/** One offline sheet per game: the country or world chalked onto the table. The desk mesh owns orientation and disposal. */
export function createCountryMap(mapId: DeskMapId): THREE.CanvasTexture {
  const sheet = layer();
  const chalk = layer();
  const plate = plates[mapId];
  baize(sheet.ctx);

  const ctx = chalk.ctx;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const trace = (path: Path2D, color: string, width: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  };
  const territory = new Path2D(plate.land);
  field(ctx);
  trace(new Path2D(plate.neighbors), CHALK, 1.8, 0.24);
  trace(new Path2D(plate.lakes), CHALK, 1.8, 0.38);
  ctx.save();
  ctx.clip(territory, 'evenodd');
  // Quick diagonal hatching marks the ground being played for
  ctx.strokeStyle = CHALK;
  ctx.globalAlpha = 0.085;
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let x = -HEIGHT; x < WIDTH; x += 19) {
    ctx.moveTo(x, HEIGHT);
    ctx.lineTo(x + HEIGHT * 0.8, 0);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (plate.mountains && plate.rivers) {
    trace(new Path2D(plate.rivers), CHALK, 2.2, 0.44);
  }
  trace(new Path2D(plate.provinces), CHALK, 1.4, 0.24);
  ctx.restore();
  if (plate.mountains || plate.forests || plate.compass) {
    drawAtlasFeatures(ctx, plate);
  }
  trace(territory, CHALK, 9, 0.12);
  trace(territory, CHALK, 3.6, 0.86);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const hand = '"DIN Condensed", "Arial Narrow", "Roboto Condensed", sans-serif';
  for (const [i, [name, x, y]] of plate.nations.entries()) {
    ctx.font = i === 0 ? `bold 40px ${hand}` : `22px ${hand}`;
    ctx.globalAlpha = i === 0 ? 0.92 : 0.34;
    ctx.fillStyle = CHALK;
    ctx.fillText([...name].join(' '), x, y);
  }
  for (const [i, [name, x, y, side]] of plate.cities.entries()) {
    const capital = i === 0;
    ctx.globalAlpha = capital ? 1 : 0.6;
    ctx.strokeStyle = ctx.fillStyle = capital ? RED_CHALK : CHALK;
    ctx.lineWidth = capital ? 4 : 2.4;
    const arm = capital ? 10 : 5;
    ctx.beginPath();
    ctx.moveTo(x - arm, y - arm);
    ctx.lineTo(x + arm, y + arm);
    ctx.moveTo(x + arm, y - arm);
    ctx.lineTo(x - arm, y + arm);
    ctx.stroke();
    ctx.fillStyle = CHALK;
    ctx.font = capital ? `bold 29px ${hand}` : `22px ${hand}`;
    ctx.textAlign = side > 0 ? 'left' : 'right';
    ctx.fillText(name, x + side * (arm + 9), y);
  }
  ctx.globalAlpha = 1;

  sheet.ctx.drawImage(rubbed(chalk), 0, 0);

  const texture = new THREE.CanvasTexture(sheet.canvas);
  texture.name = `desk-map-${mapId}`;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
