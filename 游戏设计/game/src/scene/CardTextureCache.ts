import * as THREE from 'three';
import type {
  CardDef,
  CardFrameType,
  CardId,
  EnemyNextActionPreview,
  EnemyRole,
  LanguageMode,
  GameState,
  MinionInstance,
  OngoingInstance,
} from '../engine/types';
import { CARD_CATALOG, CORRALITO_GATE_TOKEN, getEnemyRoleShortLabel } from '../engine/cards';
import { getCardArtPath } from '../data/artManifest';

export interface CardTextureRequest {
  practiceFace?: CardDef;
  cardId: CardId;
  lang: LanguageMode;
  hp?: number;
  baseMaxHp?: number;
  stamped?: boolean;
  costDanger?: boolean;
  incapacitated?: boolean;
  historicalEvent?: boolean;
  minion?: MinionInstance;
  ongoing?: OngoingInstance;
}

function resolveEnemyRoleSealText(
  role: EnemyRole | undefined,
  def: CardDef | null,
  isTaunt: boolean,
  isEn: boolean,
): { main: string; sub: string } {
  const effectiveRole: EnemyRole | undefined =
    role ?? def?.enemyRole ?? def?.minionSpec?.enemyRole ?? (isTaunt ? 'guard' : undefined);
  const shortLabel = getEnemyRoleShortLabel(effectiveRole, isTaunt);
  return {
    main: isEn ? shortLabel.en : shortLabel.zh,
    sub: '',
  };
}

const V3_CARD_W = 640;
const V3_CARD_H = 960;
// Render GPU textures at 512×768 (-36% VRAM) while preserving 640×960 layout coordinates via ctx.scale
const TEX_CARD_W = 512;
const TEX_CARD_H = 768;
const MAX_TEXTURE_CACHE_ENTRIES = 64;
const CARD_TEX_ANISOTROPY = 4;

// Dignified Chinese archival serif & KaiTi + Times New Roman typography (Req #1)
const FONT_SONGTI =
  '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "FangSong", "Kaiti SC", Georgia, serif';
const FONT_KAITI =
  '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Times New Roman", Georgia, serif';
const FONT_TIMES = '"Times New Roman", Georgia, serif';

const imageCache = new Map<string, HTMLImageElement>();
const pendingLoads = new Map<string, Promise<HTMLImageElement | null>>();
const textureCache = new Map<string, THREE.CanvasTexture>();

let cachedParchmentTile: HTMLCanvasElement | null = null;
let cachedCurseParchmentTile: HTMLCanvasElement | null = null;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  const pending = pendingLoads.get(src);
  if (pending) return pending;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(src, img);
      pendingLoads.delete(src);
      resolve(img);
    };
    img.onerror = () => {
      pendingLoads.delete(src);
      resolve(null);
    };
    img.src = src;
  });

  pendingLoads.set(src, p);
  return p;
}

// Warm only the visible faces while the GLBs load. Later draws request their own art.
export async function warmOpeningCards(state: GameState): Promise<void> {
  const visible = [
    ...state.hand, ...state.playerMinions, ...state.enemyMinions,
    ...state.playerOngoing, ...state.enemyOngoing,
  ];
  const upcoming = state.enemyNextAction?.upcomingDropCard;
  const paths = new Set(visible.map(({ cardId }) => resolveCardMeta(cardId).artPath));
  if (upcoming) paths.add(resolveCardMeta(upcoming.cardId).artPath);
  for (const w of state.nextEnemyWavePreview ?? []) {
    paths.add(resolveCardMeta(w.cardId).artPath);
  }
  await Promise.all(Array.from(paths, async (path) => {
    const art = await loadImage(path);
    if (art?.decode) await art.decode().catch(() => {});
  }));
}

type V33CardDefCompat = CardDef & {
  effectLinesZh?: string[];
  effectLinesEn?: string[];
  artPath?: string;
};

interface ResolvedCardMeta {
  def: V33CardDefCompat | null;
  artPath: string;
  frameType: CardFrameType;
  nameEn: string;
  nameZh: string;
  typeLabelEn: string;
  typeLabelZh: string;
  effectLinesEn: string[];
  effectLinesZh: string[];
  historyEn: string;
  historyZh: string;
  costEntries: Array<[string, number]>;
  isShock: boolean;
  isMilestone: boolean;
  leftBadge?: string;
  defaultHp?: number;
  waxHexOverride?: string;
}

function splitFallbackLines(text: string): string[] {
  const byNewline = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (byNewline.length > 1) return byNewline;
  return text
    .split(/[；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolveCardMeta(cardId: CardId, practiceFace?: CardDef): ResolvedCardMeta {
  if (cardId === 'ar2_corralito_gate') {
    const tokenCompat = CORRALITO_GATE_TOKEN as typeof CORRALITO_GATE_TOKEN & {
      effectLinesZh?: string[];
      effectLinesEn?: string[];
      artPath?: string;
    };
    return {
      def: null,
      artPath: tokenCompat.artPath ?? getCardArtPath(cardId),
      frameType: 'unit',
      nameEn: CORRALITO_GATE_TOKEN.name.en,
      nameZh: CORRALITO_GATE_TOKEN.name.zh,
      typeLabelEn: 'UNIT',
      typeLabelZh: '机构',
      effectLinesEn: tokenCompat.effectLinesEn ?? [
        '18 HP shield guarding Financial Stability (FS)',
        'Active this turn only; removed at the start of next turn',
      ],
      effectLinesZh: tokenCompat.effectLinesZh ?? [
        '18 点 FS 护盾，优先抵挡 FS 伤害',
        '仅本回合生效，下回合开始时移除',
      ],
      historyEn: 'In December 2001, Argentina froze bank cash withdrawals at 250 pesos per week to halt the bank run.',
      historyZh: '2001 年 12 月，阿根廷将每周银行提现上限设定为 250 比索，以行政手段阻断储户挤兑。',
      costEntries: [],
      isShock: false,
      isMilestone: false,
      leftBadge: 'FS',
      defaultHp: CORRALITO_GATE_TOKEN.hp,
    };
  }

  const def = practiceFace ?? CARD_CATALOG[cardId];
  const costEntries = Object.entries(def.cost).filter(
    (kv): kv is [string, number] => typeof kv[1] === 'number' && kv[1] > 0,
  );

  let leftBadge = def.socketPreview?.leftBadge;
  if (!leftBadge && def.minionSpec?.tauntBoss) leftBadge = 'TAUNT';
  else if (!leftBadge && def.minionSpec?.guardStat) leftBadge = def.minionSpec.guardStat;

  let waxHexOverride: string | undefined;
  if (def.origin.startsWith('intl_')) {
    waxHexOverride = '#1F4E75';
  }

  return {
    def,
    artPath: def.artPath ?? getCardArtPath(cardId),
    frameType: def.frameType,
    nameEn: def.name.en,
    nameZh: def.name.zh,
    typeLabelEn: def.typeLabel.en,
    typeLabelZh: def.typeLabel.zh,
    effectLinesEn:
      def.effectLinesEn && def.effectLinesEn.length > 0
        ? def.effectLinesEn
        : splitFallbackLines(def.effectSummary.en),
    effectLinesZh:
      def.effectLinesZh && def.effectLinesZh.length > 0
        ? def.effectLinesZh
        : splitFallbackLines(def.effectSummary.zh),
    historyEn: def.historyNote.en,
    historyZh: def.historyNote.zh,
    costEntries,
    isShock: Boolean(def.isShock),
    isMilestone: Boolean(def.isMilestone),
    leftBadge,
    defaultHp: def.socketPreview?.rightHp ?? def.minionSpec?.hp,
    waxHexOverride,
  };
}

/**
 * Generates a cached solemn archival sovereign-bond parchment bottom layer
 * with muted bronze guilloché watermark, weathered vellum patina, and feathered paper edge.
 */
function getParchmentLayer(isCurse: boolean): HTMLCanvasElement {
  if (!isCurse && cachedParchmentTile) return cachedParchmentTile;
  if (isCurse && cachedCurseParchmentTile) return cachedCurseParchmentTile;

  const canvas = document.createElement('canvas');
  canvas.width = V3_CARD_W;
  canvas.height = V3_CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const W = V3_CARD_W;
  const H = V3_CARD_H;
  const startY = Math.round(H * 0.54);

  // Solemn desaturated archival vellum gradient (dignified central-bank bond paper, zero flashy yellow!)
  const radGrad = ctx.createRadialGradient(
    W * 0.5,
    H * 0.77,
    W * 0.08,
    W * 0.5,
    H * 0.79,
    W * 0.78,
  );
  if (isCurse) {
    radGrad.addColorStop(0, '#2B201E');
    radGrad.addColorStop(0.55, '#1D1514');
    radGrad.addColorStop(0.88, '#130E0D');
    radGrad.addColorStop(1, '#0C0808');
  } else {
    radGrad.addColorStop(0, '#EAE1CE');
    radGrad.addColorStop(0.48, '#DCD0B8');
    radGrad.addColorStop(0.8, '#C3B192');
    radGrad.addColorStop(1, '#9A8565');
  }
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, startY, W, H - startY);

  let seed = isCurse ? 9127 : 4813;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 40; i++) {
    const bx = rand() * W;
    const by = startY + rand() * (H - startY);
    const br = 24 + rand() * 72;
    const blotch = ctx.createRadialGradient(bx, by, 2, bx, by, br);
    if (isCurse) {
      blotch.addColorStop(0, 'rgba(116, 26, 22, 0.065)');
      blotch.addColorStop(1, 'rgba(116, 26, 22, 0)');
    } else {
      blotch.addColorStop(0, i % 3 === 0 ? 'rgba(104, 78, 48, 0.055)' : 'rgba(248, 243, 232, 0.05)');
      blotch.addColorStop(1, 'rgba(104, 78, 48, 0)');
    }
    ctx.fillStyle = blotch;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle sovereign-bond guilloché watermark
  ctx.save();
  ctx.strokeStyle = isCurse ? 'rgba(182, 120, 108, 0.08)' : 'rgba(98, 76, 48, 0.11)';
  ctx.lineWidth = 1.05;
  for (let r = 46; r <= 136; r += 18) {
    ctx.beginPath();
    ctx.arc(16, H - 14, r, -Math.PI * 0.48, 0.05);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W - 16, H - 14, r, Math.PI - 0.05, Math.PI * 1.48);
    ctx.stroke();
  }
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    for (let x = 24; x <= W - 24; x += 4) {
      const y = H - 26 + Math.sin(x * 0.042 + k * 1.6) * 5.0;
      if (x === 24) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  for (let i = 0; i < 420; i++) {
    const fx = rand() * W;
    const fy = startY + rand() * (H - startY);
    const alpha = 0.03 + rand() * 0.05;
    ctx.fillStyle = isCurse
      ? `rgba(205, 180, 168, ${alpha})`
      : `rgba(70, 52, 30, ${alpha})`;
    ctx.fillRect(fx, fy, 1.5 + rand() * 2.5, 1);
  }

  // Organic feathered ragged top edge mask around y = 0.605 * H (more vertical breathing room for multi-line effects!)
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = W;
  maskCanvas.height = H;
  const mctx = maskCanvas.getContext('2d');
  if (mctx) {
    const baseEdgeY = H * 0.605;
    const passes = [
      { dy: -26, alpha: 0.12 },
      { dy: -16, alpha: 0.22 },
      { dy: -7, alpha: 0.36 },
      { dy: 2, alpha: 0.62 },
      { dy: 12, alpha: 1.0 },
    ];
    for (const p of passes) {
      mctx.beginPath();
      mctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) {
        const wave =
          Math.sin(x * 0.022 + 0.7) * 8.5 +
          Math.sin(x * 0.067 + 2.1) * 5.0 +
          Math.cos(x * 0.13 + 0.4) * 2.8;
        mctx.lineTo(x, baseEdgeY + p.dy + wave);
      }
      mctx.lineTo(W, H);
      mctx.closePath();
      mctx.fillStyle = `rgba(0, 0, 0, ${p.alpha})`;
      mctx.fill();
    }
    ctx.drawImage(maskCanvas, 0, 0);
  }
  ctx.restore();

  if (isCurse) cachedCurseParchmentTile = canvas;
  else cachedParchmentTile = canvas;
  return canvas;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const ir = img.naturalWidth / Math.max(1, img.naturalHeight);
  const tr = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (ir > tr) {
    sw = img.naturalHeight * tr;
    sx = (img.naturalWidth - sw) * 0.5;
  } else {
    sh = img.naturalWidth / tr;
    sy = (img.naturalHeight - sh) * 0.5;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const isCJK = /[\u4e00-\u9fff]/.test(text);
  const tokens = isCJK ? Array.from(text) : text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const sep = isCJK || current.length === 0 ? '' : ' ';
    const candidate = current + sep + tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = tok;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && tokens.length > 0) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 6) {
      lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
    }
  }
  return lines;
}

function fitSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize: number,
  fontFamily: string,
  weight = 'bold',
): number {
  let fz = baseSize;
  ctx.font = `${weight} ${fz}px ${fontFamily}`;
  while (fz > minSize && ctx.measureText(text).width > maxWidth) {
    fz -= 1;
    ctx.font = `${weight} ${fz}px ${fontFamily}`;
  }
  return fz;
}

function drawArtDecoTypeBadge(
  ctx: CanvasRenderingContext2D,
  label: string,
  frameType: CardFrameType,
  isShock: boolean,
  isEn: boolean,
  muted = false,
): void {
  const x = 34;
  const w = isEn ? 92 : 82;
  const h = isEn ? 138 : 158;
  const tipH = 24;

  let fillTop = '#182C42';
  let fillBot = '#0E1B2B';
  if (muted) {
    fillTop = '#2D3034';
    fillBot = '#1A1C1F';
  } else if (isShock) {
    fillTop = '#741816';
    fillBot = '#420B0A';
  } else if (frameType === 'policy') {
    fillTop = '#1C3534';
    fillBot = '#0F1F1F';
  } else if (frameType === 'unit') {
    fillTop = '#1E334B';
    fillBot = '#101D2D';
  } else if (frameType === 'enemy_unit' || frameType === 'enemy_crisis') {
    fillTop = '#641516';
    fillBot = '#35090A';
  } else if (frameType === 'curse') {
    fillTop = '#2A1822';
    fillBot = '#150B11';
  }

  const drawShieldPath = (inset: number) => {
    const lx = x + inset;
    const rx = x + w - inset;
    const topY = -2;
    const shoulderY = h - tipH - inset * 0.7;
    const botY = h - inset * 1.1;
    const cx = x + w * 0.5;
    ctx.beginPath();
    ctx.moveTo(lx, topY);
    ctx.lineTo(rx, topY);
    ctx.lineTo(rx, shoulderY);
    ctx.lineTo(cx, botY);
    ctx.lineTo(lx, shoulderY);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 6;
  const grad = ctx.createLinearGradient(x, 0, x, h);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBot);
  drawShieldPath(0);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Patinated bronze Art-Deco trim (or muted matte pewter when disabled)
  ctx.save();
  drawShieldPath(1.5);
  ctx.strokeStyle = muted ? '#666B71' : '#AD9264';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  drawShieldPath(8);
  ctx.strokeStyle = muted ? 'rgba(156, 162, 168, 0.34)' : 'rgba(196, 172, 128, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = muted ? '#B4B9BF' : '#EFE7D6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 4;

  const cx = x + w * 0.5;
  if (!isEn && /[\u4e00-\u9fff]/.test(label)) {
    const chars = Array.from(label).slice(0, 2);
    if (chars.length === 2) {
      ctx.font = `bold 38px ${FONT_SONGTI}`;
      ctx.fillText(chars[0], cx, 44);
      ctx.fillText(chars[1], cx, 94);
    } else {
      ctx.font = `bold 40px ${FONT_SONGTI}`;
      ctx.fillText(label, cx, 70);
    }
  } else {
    const upper = label.toUpperCase();
    fitSingleLine(ctx, upper, w - 16, 18, 12, FONT_TIMES);
    ctx.fillText(upper, cx, 60);
  }
  ctx.restore();
}

function drawOctagonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  const cut = r * 0.42;
  ctx.beginPath();
  ctx.moveTo(cx - cut, cy - r);
  ctx.lineTo(cx + cut, cy - r);
  ctx.lineTo(cx + r, cy - cut);
  ctx.lineTo(cx + r, cy + cut);
  ctx.lineTo(cx + cut, cy + r);
  ctx.lineTo(cx - cut, cy + r);
  ctx.lineTo(cx - r, cy + cut);
  ctx.lineTo(cx - r, cy - cut);
  ctx.closePath();
}

function drawArtDecoOctagonSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  topText: string,
  bottomText: string,
  options: {
    fillTop: string;
    fillBot: string;
    valueColor?: string;
    subColor?: string;
    highlightDanger?: boolean;
    muted?: boolean;
  },
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 6;

  // Patinated antique-bronze side diamond ears (or muted matte pewter when disabled)
  ctx.fillStyle = options.muted ? '#575C62' : '#9B8052';
  const ear = radius + 10;
  ctx.beginPath();
  ctx.moveTo(cx - ear, cy);
  ctx.lineTo(cx - radius + 4, cy - 11);
  ctx.lineTo(cx - radius + 4, cy + 11);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + ear, cy);
  ctx.lineTo(cx + radius - 4, cy - 11);
  ctx.lineTo(cx + radius - 4, cy + 11);
  ctx.closePath();
  ctx.fill();

  // Outer stepped patinated-bronze octagon (or muted matte slate-gray when disabled)
  const bronzeGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  if (options.muted) {
    bronzeGrad.addColorStop(0, '#787E85');
    bronzeGrad.addColorStop(0.5, '#555A60');
    bronzeGrad.addColorStop(1, '#34383D');
  } else {
    bronzeGrad.addColorStop(0, '#C5AE82');
    bronzeGrad.addColorStop(0.5, '#967A50');
    bronzeGrad.addColorStop(1, '#5D482A');
  }
  drawOctagonPath(ctx, cx, cy, radius);
  ctx.fillStyle = bronzeGrad;
  ctx.fill();
  ctx.restore();

  const innerR = radius - 7.5;
  const enamelGrad = ctx.createLinearGradient(cx, cy - innerR, cx, cy + innerR);
  enamelGrad.addColorStop(0, options.highlightDanger ? '#B5201A' : options.fillTop);
  enamelGrad.addColorStop(1, options.highlightDanger ? '#640D0A' : options.fillBot);
  drawOctagonPath(ctx, cx, cy, innerR);
  ctx.fillStyle = enamelGrad;
  ctx.fill();

  drawOctagonPath(ctx, cx, cy, innerR - 4);
  ctx.strokeStyle = options.muted ? 'rgba(162, 168, 174, 0.38)' : 'rgba(218, 198, 162, 0.62)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 4;

  const valSize = topText.length >= 5
    ? Math.round(radius * 0.44)
    : topText.length >= 4
      ? Math.round(radius * 0.54)
      : /[\u4e00-\u9fff]/.test(topText) && topText.length >= 2
        ? Math.round(radius * 0.66)
        : Math.round(radius * 0.76);
  ctx.fillStyle = options.valueColor ?? '#F5EFE2';
  ctx.font = `bold ${valSize}px ${/[\u4e00-\u9fff]/.test(topText) ? FONT_SONGTI : FONT_TIMES}`;
  ctx.fillText(topText, cx, bottomText ? cy - radius * 0.16 : cy + 2);

  if (bottomText) {
    const subSize = bottomText.length > 3 ? Math.round(radius * 0.28) : Math.round(radius * 0.36);
    ctx.fillStyle = options.subColor ?? '#D8C8AB';
    ctx.font = `bold ${subSize}px ${FONT_TIMES}`;
    ctx.fillText(bottomText, cx, cy + radius * 0.42);
  }
  ctx.restore();
}

// The library uses the desk renderer without allocating a WebGL texture.
export function loadCardFaceArt(req: CardTextureRequest) {
  return loadImage(resolveCardMeta(req.cardId, req.practiceFace).artPath);
}

/**
 * Renders the V3.3 Dignified Borderless Archival Card onto any 2:3 HTMLCanvasElement:
 * - Unique full-bleed archival oil art per card (Req #6)
 * - Solemn Songti / KaiTi + Times New Roman typography & patinated bronze palette (Req #1)
 * - Structured multi-line effects — strictly ONE effect per line with `中文名称（缩写）` (Req #9)
 */
export function renderV3CardToCanvas(
  canvas: HTMLCanvasElement,
  req: CardTextureRequest,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const sx = W / V3_CARD_W;
  const sy = H / V3_CARD_H;

  ctx.save();
  ctx.scale(sx, sy);

  const meta = resolveCardMeta(req.cardId, req.practiceFace);
  const isCurse = meta.frameType === 'curse';
  const isEnemy = meta.frameType === 'enemy_unit' || meta.frameType === 'enemy_crisis';
  const isEn = req.lang === 'en';

  const artImg = imageCache.get(meta.artPath);

  ctx.clearRect(0, 0, V3_CARD_W, V3_CARD_H);

  ctx.fillStyle = isCurse ? '#120E0E' : '#18120D';
  ctx.fillRect(0, 0, V3_CARD_W, V3_CARD_H);

  // =========================================================================
  // LAYER 1: 100% Full-Bleed Dramatic Oil Painting extending behind header
  // =========================================================================
  const artH = Math.round(V3_CARD_H * 0.69);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, V3_CARD_W, artH);
  ctx.clip();
  if (artImg && artImg.complete && artImg.naturalWidth > 0) {
    drawCoverImage(ctx, artImg, 0, 0, V3_CARD_W, artH);
  } else {
    const fallbackGrad = ctx.createLinearGradient(0, 0, V3_CARD_W, artH);
    fallbackGrad.addColorStop(0, '#251D17');
    fallbackGrad.addColorStop(0.5, '#3A2E24');
    fallbackGrad.addColorStop(1, '#140F0C');
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(0, 0, V3_CARD_W, artH);
  }
  ctx.restore();

  // Deep archival header shadow vignette so Songti ivory title pops cleanly
  const topVignette = ctx.createLinearGradient(0, 0, 0, V3_CARD_H * 0.28);
  topVignette.addColorStop(0, 'rgba(9, 8, 7, 0.92)');
  topVignette.addColorStop(0.45, 'rgba(12, 10, 8, 0.7)');
  topVignette.addColorStop(0.8, 'rgba(14, 11, 9, 0.24)');
  topVignette.addColorStop(1, 'rgba(14, 11, 9, 0.0)');
  ctx.fillStyle = topVignette;
  ctx.fillRect(0, 0, V3_CARD_W, V3_CARD_H * 0.29);

  if (isCurse) {
    ctx.fillStyle = 'rgba(26, 9, 12, 0.36)';
    ctx.fillRect(0, 0, V3_CARD_W, artH);
  } else if (isEnemy) {
    const redTint = ctx.createLinearGradient(0, 0, 0, artH);
    redTint.addColorStop(0, 'rgba(54, 10, 10, 0.34)');
    redTint.addColorStop(0.6, 'rgba(34, 8, 8, 0.08)');
    redTint.addColorStop(1, 'rgba(24, 7, 7, 0.22)');
    ctx.fillStyle = redTint;
    ctx.fillRect(0, 0, V3_CARD_W, artH);
  }

  // =========================================================================
  // LAYER 2: Organic Feathered Transition into Dignified Bond Parchment
  // =========================================================================
  const parchmentLayer = getParchmentLayer(isCurse);
  ctx.drawImage(parchmentLayer, 0, 0);

  const leftEdge = ctx.createLinearGradient(0, 0, 38, 0);
  leftEdge.addColorStop(0, 'rgba(12, 9, 6, 0.44)');
  leftEdge.addColorStop(1, 'rgba(12, 9, 6, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 38, V3_CARD_H);

  const rightEdge = ctx.createLinearGradient(V3_CARD_W - 38, 0, V3_CARD_W, 0);
  rightEdge.addColorStop(0, 'rgba(12, 9, 6, 0)');
  rightEdge.addColorStop(1, 'rgba(12, 9, 6, 0.44)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(V3_CARD_W - 38, 0, 38, V3_CARD_H);

  const botEdge = ctx.createLinearGradient(0, V3_CARD_H - 42, 0, V3_CARD_H);
  botEdge.addColorStop(0, 'rgba(16, 11, 7, 0)');
  botEdge.addColorStop(1, 'rgba(16, 11, 7, 0.46)');
  ctx.fillStyle = botEdge;
  ctx.fillRect(0, V3_CARD_H - 42, V3_CARD_W, 42);

  // =========================================================================
  // LAYER 3: Top-Left Sleek Art-Deco Type Badge
  // =========================================================================
  drawArtDecoTypeBadge(
    ctx,
    isEn ? meta.typeLabelEn : meta.typeLabelZh,
    meta.frameType,
    meta.isShock,
    isEn,
  );

  // =========================================================================
  // LAYER 4: Dignified Monumental Songti Ivory Title (<=7 chars) + Times Subtitle
  // =========================================================================
  const headerCenterX = 372;
  const headerMaxW = 472;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(5, 4, 3, 0.95)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;

  if (isEn) {
    const titleUpper = meta.nameEn.toUpperCase();
    fitSingleLine(ctx, titleUpper, headerMaxW, 44, 24, FONT_TIMES);
    ctx.fillStyle = '#F2EBDC';
    ctx.fillText(titleUpper, headerCenterX, 72);

    const subText = (meta.def?.subtitle.en ?? meta.typeLabelEn).toUpperCase();
    fitSingleLine(ctx, subText, headerMaxW - 54, 18, 12, FONT_TIMES, '600');
    const subW = ctx.measureText(subText).width;
    ctx.fillStyle = '#C9BC9F';
    ctx.fillText(subText, headerCenterX, 122);

    const ruleHalf = Math.min(headerMaxW * 0.47, subW * 0.5 + 46);
    if (ruleHalf - subW * 0.5 > 12) {
      ctx.strokeStyle = 'rgba(176, 150, 108, 0.68)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(headerCenterX - ruleHalf, 122);
      ctx.lineTo(headerCenterX - subW * 0.5 - 12, 122);
      ctx.moveTo(headerCenterX + subW * 0.5 + 12, 122);
      ctx.lineTo(headerCenterX + ruleHalf, 122);
      ctx.stroke();
    }
  } else {
    const zhLen = Array.from(meta.nameZh).length;
    const baseZhSize = zhLen >= 7 ? 42 : zhLen === 6 ? 48 : zhLen === 5 ? 54 : 60;
    fitSingleLine(ctx, meta.nameZh, headerMaxW, baseZhSize, 32, FONT_SONGTI);
    const zhW = ctx.measureText(meta.nameZh).width;
    ctx.fillStyle = '#F2EBDC';
    ctx.fillText(meta.nameZh, headerCenterX, 74);

    const enUpper = meta.nameEn.toUpperCase();
    fitSingleLine(ctx, enUpper, Math.max(zhW + 30, 320), 22, 14, FONT_TIMES, '600');
    const enW = ctx.measureText(enUpper).width;
    ctx.fillStyle = '#CBBFA5';
    ctx.fillText(enUpper, headerCenterX, 126);

    const span = Math.max(zhW, enW) * 0.5 + 40;
    const clampedSpan = Math.min(headerMaxW * 0.48, span);
    if (clampedSpan - enW * 0.5 > 10) {
      ctx.strokeStyle = 'rgba(176, 150, 108, 0.68)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(headerCenterX - clampedSpan, 126);
      ctx.lineTo(headerCenterX - enW * 0.5 - 12, 126);
      ctx.moveTo(headerCenterX + enW * 0.5 + 12, 126);
      ctx.lineTo(headerCenterX + clampedSpan, 126);
      ctx.stroke();
    }
  }
  ctx.restore();

  // =========================================================================
  // LAYER 5: Mid-Left Cost Octagonal Seal + Mid-Right Minion HP Seal
  // =========================================================================
  const waistY = 574;
  if (meta.costEntries.length > 0) {
    const [stat1, amt1] = meta.costEntries[0];
    drawArtDecoOctagonSeal(ctx, 100, waistY, 62, `-${amt1}`, stat1, {
      fillTop: '#7B1A17',
      fillBot: '#460B0A',
      highlightDanger: req.costDanger,
    });
    meta.costEntries.slice(1).forEach(([stat, amount], i) => {
      drawArtDecoOctagonSeal(ctx, 214 + i * 97, waistY + 12, 44, `-${amount}`, stat, {
        fillTop: '#7B1A17',
        fillBot: '#460B0A',
        highlightDanger: req.costDanger,
      });
    });
  } else if (isEnemy) {
    const isTaunt = Boolean(req.minion?.tauntBoss || meta.leftBadge === 'TAUNT');
    const roleSeal = resolveEnemyRoleSealText(req.minion?.enemyRole, meta.def, isTaunt, isEn);
    drawArtDecoOctagonSeal(
      ctx,
      100,
      waistY,
      56,
      roleSeal.main,
      roleSeal.sub,
      {
        fillTop: isTaunt ? '#6E1616' : '#581619',
        fillBot: '#2D0708',
        valueColor: '#F6DDD6',
      },
    );
  } else {
    drawArtDecoOctagonSeal(ctx, 100, waistY, 52, '0', isEn ? 'FREE' : '无费', {
      fillTop: '#214234',
      fillBot: '#11251D',
      valueColor: '#E5EFE2',
    });
  }

  const isIncapacitated = Boolean(req.incapacitated || req.minion?.incapacitated);
  const liveHp = isIncapacitated ? 0 : (req.hp ?? req.minion?.hp ?? meta.defaultHp);
  const maxHp = req.baseMaxHp ?? req.minion?.baseMaxHp ?? meta.defaultHp ?? 0;
  const projectTarget = req.ongoing?.projectTarget ?? meta.def?.projectSpec?.targetSteps ?? 0;
  const projectProgress = req.ongoing?.projectProgress ?? 0;
  const projectCompleted = Boolean(req.ongoing?.projectCompleted);
  const projectStalled = Boolean(req.ongoing?.projectStalled);

  if (typeof liveHp === 'number' && (liveHp > 0 || isIncapacitated)) {
    const rawGuard =
      req.minion?.guardStat ??
      (meta.leftBadge && meta.leftBadge !== 'TAUNT' ? meta.leftBadge : 'HP');
    const guardLabel = rawGuard === 'ALL' ? (isEn ? 'ALL' : '全属') : rawGuard;
    const hpColor = isIncapacitated
      ? '#C2C4C8'
      : liveHp > maxHp
        ? '#9DEAB8'
        : liveHp < maxHp
          ? '#FF8778'
          : '#F4EEE0';
    drawArtDecoOctagonSeal(ctx, V3_CARD_W - 94, waistY, 58, String(liveHp), guardLabel, {
      fillTop: isIncapacitated ? '#35373A' : isEnemy ? '#5B1416' : '#1B344F',
      fillBot: isIncapacitated ? '#191B1D' : isEnemy ? '#2C0809' : '#0E1C2D',
      valueColor: hpColor,
      subColor: isIncapacitated ? '#8E9298' : undefined,
    });
  } else if (req.ongoing?.isRateScaling && typeof req.ongoing.rateValue === 'number') {
    const rateVal = req.ongoing.rateValue;
    drawArtDecoOctagonSeal(
      ctx,
      V3_CARD_W - 94,
      waistY,
      58,
      `${isEnemy ? '-' : '+'}${rateVal}`,
      isEn ? 'x1.5/T' : '×1.5/回',
      {
        fillTop: isEnemy ? '#5B1416' : '#1F4B3B',
        fillBot: isEnemy ? '#2C0809' : '#0D261D',
        valueColor: isEnemy ? '#FFB0A4' : '#B8F2C8',
        subColor: '#D6C29B',
      },
    );
  } else if (!isEnemy && projectTarget > 0) {
    const valStr = projectCompleted
      ? isEn
        ? 'DONE'
        : '完成'
      : projectStalled
        ? isEn
          ? 'HOLD'
          : '暂停'
        : `${projectProgress}/${projectTarget}`;
    const subStr = projectCompleted
      ? isEn
        ? 'DONE'
        : '已完成'
      : projectStalled
        ? isEn
          ? 'PAUSED'
          : '已暂停'
        : isEn
          ? 'STEP'
          : '进度';
    const isNearReady = !projectCompleted && !projectStalled && projectProgress >= projectTarget - 1;
    drawArtDecoOctagonSeal(ctx, V3_CARD_W - 94, waistY, 58, valStr, subStr, {
      fillTop: projectStalled ? '#5E241C' : isNearReady || projectCompleted ? '#6A4E1F' : '#1B384A',
      fillBot: projectStalled ? '#2C0F0B' : isNearReady || projectCompleted ? '#3B280D' : '#0E1F2A',
      valueColor: projectStalled ? '#F5BDB4' : isNearReady || projectCompleted ? '#FFF0C2' : '#E8DEC8',
      subColor: '#D6C29B',
    });
  }

  // Compact archival live-status pill centered at waist (escalation/aura buff on enemies; reflect/end-turn on institutions)
  const centerStatusTags: string[] = [];
  if (isEnemy && !isIncapacitated) {
    if ((req.minion?.escalatedBonus ?? 0) > 0) {
      centerStatusTags.push(
        isEn ? `GROWS +${req.minion!.escalatedBonus}` : `递增 +${req.minion!.escalatedBonus}`,
      );
    }
    if ((req.minion?.auraBuffBonus ?? 0) > 0) {
      centerStatusTags.push(
        isEn ? `BUFF +${req.minion!.auraBuffBonus}` : `增益 +${req.minion!.auraBuffBonus}`,
      );
    }
    if ((req.ongoing?.roCostIncrease ?? 0) > 0) {
      centerStatusTags.push(
        isEn ? `RO +${req.ongoing!.roCostIncrease} COST` : `RO 牌 +${req.ongoing!.roCostIncrease} 费`,
      );
    }
    if (req.ongoing?.halvesShieldGains) {
      centerStatusTags.push(isEn ? 'SHIELD ÷2' : '护盾增量减半');
    }
  } else if (!isEnemy) {
    const retDmg = req.minion?.retaliateDamage ?? meta.def?.minionSpec?.retaliateDamage ?? 0;
    const autoDmg = meta.def?.minionSpec?.turnEnd?.autoStrikeLowestEnemy ?? 0;
    if (retDmg > 0) {
      centerStatusTags.push(isEn ? `REFLECT ${retDmg}` : `反伤 ${retDmg}`);
    } else if (autoDmg > 0) {
      centerStatusTags.push(isEn ? `TURN END ${autoDmg}` : `每回伤 ${autoDmg}`);
    }
  }

  if (centerStatusTags.length > 0) {
    const pillText = centerStatusTags.join(' · ');
    ctx.save();
    ctx.font = `bold ${isEn ? 21 : 23}px ${isEn ? FONT_TIMES : FONT_SONGTI}`;
    const pillW = Math.min(276, ctx.measureText(pillText).width + 30);
    const pillH = 38;
    const px = V3_CARD_W * 0.5 - pillW * 0.5;
    const py = waistY - pillH * 0.5;
    ctx.fillStyle = isEnemy ? 'rgba(62, 16, 15, 0.92)' : 'rgba(18, 36, 48, 0.92)';
    ctx.fillRect(px, py, pillW, pillH);
    ctx.strokeStyle = '#C9A86A';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(px, py, pillW, pillH);
    ctx.fillStyle = '#F7ECD2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, V3_CARD_W * 0.5, waistY + 1, pillW - 14);
    ctx.restore();
  }

  // =========================================================================
  // LAYER 6: Structured One-Effect-Per-Line Details (Req #9: 中文名称（缩写）)
  // =========================================================================
  const rawLines = isEn ? meta.effectLinesEn : meta.effectLinesZh;
  const historyText = isEn ? meta.historyEn : meta.historyZh;
  const textMaxW = V3_CARD_W - 74;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = isCurse ? '#EFE6D8' : '#19130E';

  // Pick a crisp uniform font size across all lines so every effect sits cleanly on its own line!
  const baseLineSize = rawLines.length >= 4 ? (isEn ? 21 : 25) : rawLines.length === 3 ? (isEn ? 23 : 28) : isEn ? 26 : 31;
  let uniformFz = baseLineSize;
  for (const line of rawLines) {
    const fitted = fitSingleLine(ctx, line, textMaxW, uniformFz, isEn ? 17 : 20, FONT_KAITI, 'bold');
    uniformFz = Math.min(uniformFz, fitted);
  }
  ctx.font = `bold ${uniformFz}px ${FONT_KAITI}`;

  const lineH = Math.round(uniformFz * 1.42);
  const blockH = rawLines.length * lineH;
  const effectZoneTop = 642;
  const effectZoneBot = 824;
  const effectStartY = Math.max(
    effectZoneTop,
    Math.round((effectZoneTop + effectZoneBot - blockH) * 0.5),
  );

  rawLines.forEach((line, idx) => {
    ctx.fillText(line, V3_CARD_W * 0.5, effectStartY + idx * lineH, textMaxW);
  });

  // Tapered patinated-bronze divider with center lozenge diamond
  const divY = Math.min(846, Math.max(826, effectStartY + blockH + 10));
  const divGrad = ctx.createLinearGradient(88, divY, V3_CARD_W - 88, divY);
  divGrad.addColorStop(0, 'rgba(138, 111, 70, 0)');
  divGrad.addColorStop(0.2, isCurse ? 'rgba(176, 146, 102, 0.65)' : 'rgba(124, 98, 62, 0.78)');
  divGrad.addColorStop(0.5, isCurse ? 'rgba(196, 166, 118, 0.85)' : 'rgba(140, 110, 68, 0.9)');
  divGrad.addColorStop(0.8, isCurse ? 'rgba(176, 146, 102, 0.65)' : 'rgba(124, 98, 62, 0.78)');
  divGrad.addColorStop(1, 'rgba(138, 111, 70, 0)');
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(88, divY);
  ctx.lineTo(V3_CARD_W * 0.5 - 12, divY);
  ctx.moveTo(V3_CARD_W * 0.5 + 12, divY);
  ctx.lineTo(V3_CARD_W - 88, divY);
  ctx.stroke();

  ctx.strokeStyle = isCurse ? '#B89A68' : '#856940';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(V3_CARD_W * 0.5, divY - 6);
  ctx.lineTo(V3_CARD_W * 0.5 + 8, divY);
  ctx.lineTo(V3_CARD_W * 0.5, divY + 6);
  ctx.lineTo(V3_CARD_W * 0.5 - 8, divY);
  ctx.closePath();
  ctx.stroke();

  // Muted sepia-slate historical note
  const histFz = isEn ? 18 : 21;
  ctx.font = `600 ${histFz}px ${FONT_KAITI}`;
  ctx.fillStyle = isCurse ? '#B3A496' : '#4E3F31';
  const histLines = wrapTextLines(ctx, historyText, textMaxW - 8, 2);
  const histLineH = Math.round(histFz * 1.3);
  const histStartY = divY + 14;
  histLines.forEach((line, idx) => {
    ctx.fillText(line, V3_CARD_W * 0.5, histStartY + idx * histLineH);
  });
  ctx.restore();

  // Subtle physical cardstock edge sheen
  ctx.strokeStyle = isCurse ? 'rgba(148, 64, 56, 0.34)' : 'rgba(182, 158, 116, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, V3_CARD_W - 2, V3_CARD_H - 2);

  // Subtle archival antique-gold perimeter trim for verified historical events (Historical Mode)
  if (req.historicalEvent && !isIncapacitated) {
    ctx.save();
    ctx.shadowColor = 'rgba(232, 194, 108, 0.52)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(236, 200, 118, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, V3_CARD_W - 6, V3_CARD_H - 6);

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(248, 226, 168, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(11, 11, V3_CARD_W - 22, V3_CARD_H - 22);

    // Restrained Art-Deco corner filigree ticks
    const tick = 22;
    const inset = 11;
    ctx.strokeStyle = 'rgba(246, 218, 146, 0.76)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(inset, inset + tick);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + tick, inset);
    // Top-right
    ctx.moveTo(V3_CARD_W - inset - tick, inset);
    ctx.lineTo(V3_CARD_W - inset, inset);
    ctx.lineTo(V3_CARD_W - inset, inset + tick);
    // Bottom-left
    ctx.moveTo(inset, V3_CARD_H - inset - tick);
    ctx.lineTo(inset, V3_CARD_H - inset);
    ctx.lineTo(inset + tick, V3_CARD_H - inset);
    // Bottom-right
    ctx.moveTo(V3_CARD_W - inset - tick, V3_CARD_H - inset);
    ctx.lineTo(V3_CARD_W - inset, V3_CARD_H - inset);
    ctx.lineTo(V3_CARD_W - inset, V3_CARD_H - inset - tick);
    ctx.stroke();

    // Small archival diamond provenance pip at bottom center edge
    const cx = V3_CARD_W * 0.5;
    const cy = V3_CARD_H - 11;
    ctx.fillStyle = 'rgba(244, 214, 138, 0.78)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy + 5);
    ctx.lineTo(cx - 5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // LAYER 7: Tilted Sovereign ENACTED Stamp (Crimson domestic / Prussian Blue INTL)
  // =========================================================================
  if (req.stamped) {
    const isIntl = Boolean(meta.def?.origin?.startsWith('intl_'));
    const inkColor = isIntl ? 'rgba(28, 72, 112, 0.94)' : 'rgba(146, 26, 20, 0.94)';
    ctx.save();
    ctx.translate(V3_CARD_W * 0.5, V3_CARD_H * 0.45);
    ctx.rotate(-0.22);
    ctx.fillStyle = 'rgba(238, 229, 210, 0.72)';
    ctx.fillRect(-162, -38, 324, 76);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 7;
    ctx.strokeRect(-162, -38, 324, 76);
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-152, -28, 304, 56);
    ctx.fillStyle = inkColor;
    ctx.font = `900 46px ${FONT_TIMES}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ENACTED', 0, 2);
    ctx.restore();
  }

  // =========================================================================
  // LAYER 8: Incapacitated Enemy Overlay (Full Desaturation + Cracks + Seal)
  // =========================================================================
  if (isIncapacitated) {
    // True chroma removal -> solemn ash-gray monochrome
    ctx.save();
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, V3_CARD_W, V3_CARD_H);
    ctx.restore();

    // Dim lifeless slate veil
    ctx.fillStyle = 'rgba(18, 20, 23, 0.38)';
    ctx.fillRect(0, 0, V3_CARD_W, V3_CARD_H);

    // Subtle diagonal fracture cracks across the card face
    ctx.save();
    const cracks: ReadonlyArray<ReadonlyArray<[number, number]>> = [
      [
        [92, 198],
        [218, 312],
        [308, 396],
        [456, 488],
        [564, 578],
      ],
      [
        [308, 396],
        [244, 512],
        [176, 624],
      ],
      [
        [488, 214],
        [388, 326],
        [308, 396],
      ],
    ];
    for (const path of cracks) {
      // Pale ash rim
      ctx.beginPath();
      path.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px + 2, py + 2);
        else ctx.lineTo(px + 2, py + 2);
      });
      ctx.strokeStyle = 'rgba(210, 214, 218, 0.24)';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Dark fissure core
      ctx.beginPath();
      path.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(12, 13, 15, 0.82)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    ctx.restore();

    // Tilted weathered iron-gray INCAPACITATED / 失能 seal
    ctx.save();
    ctx.translate(V3_CARD_W * 0.5, V3_CARD_H * 0.44);
    ctx.rotate(-0.2);
    ctx.fillStyle = 'rgba(26, 28, 32, 0.86)';
    ctx.fillRect(-178, -46, 356, 92);
    ctx.strokeStyle = 'rgba(176, 180, 188, 0.82)';
    ctx.lineWidth = 5;
    ctx.strokeRect(-178, -46, 356, 92);
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-168, -36, 336, 72);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#D5D8DD';
    if (isEn) {
      ctx.font = `900 36px ${FONT_TIMES}`;
      ctx.fillText('INCAPACITATED', 0, 2);
    } else {
      ctx.font = `900 48px ${FONT_SONGTI}`;
      ctx.fillText('失 能', 0, -4);
      ctx.font = `700 18px ${FONT_TIMES}`;
      ctx.fillStyle = '#9EA4AE';
      ctx.fillText('INCAPACITATED · 结算离场', 0, 26);
    }
    ctx.restore();

    // Repaint crisp 0 HP octagon badge over the desaturated layer so HP 0 reads unmistakably
    drawArtDecoOctagonSeal(ctx, V3_CARD_W - 94, waistY, 58, '0', 'HP', {
      fillTop: '#2F3236',
      fillBot: '#151719',
      valueColor: '#D8DCE2',
      subColor: '#989EA8',
    });
  }

  ctx.restore();
}

function touchCachedTexture(key: string): THREE.CanvasTexture | undefined {
  const existing = textureCache.get(key);
  if (!existing) return undefined;
  textureCache.delete(key);
  textureCache.set(key, existing);
  return existing;
}

function setCachedTexture(key: string, tex: THREE.CanvasTexture): void {
  const prev = textureCache.get(key);
  if (prev && prev !== tex) {
    prev.dispose();
  }
  textureCache.delete(key);
  textureCache.set(key, tex);

  while (textureCache.size > MAX_TEXTURE_CACHE_ENTRIES) {
    const oldestKey = textureCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestTex = textureCache.get(oldestKey);
    textureCache.delete(oldestKey);
    oldestTex?.dispose();
  }
}

/**
 * Returns a cached, bounded-LRU anisotropy=4 SRGB 512×768 CanvasTexture for any 3D card entity.
 * Uses glTF flipY=false convention and automatically repaints once unique WebP oil art decodes.
 */
export function getOrCreateCardTexture(req: CardTextureRequest): THREE.CanvasTexture {
  const meta = resolveCardMeta(req.cardId, req.practiceFace);
  const key = [
    req.practiceFace?.effectSummary.zh ?? 'v34',
    req.cardId,
    req.lang,
    req.hp ?? 'n',
    req.baseMaxHp ?? 'm',
    req.stamped ? '1' : '0',
    req.costDanger ? '1' : '0',
    req.historicalEvent ? 'h1' : 'h0',
    req.incapacitated || req.minion?.incapacitated ? '1' : '0',
    req.minion?.guardStat ?? 'g',
    req.minion?.escalatedBonus ?? 0,
    req.minion?.auraBuffBonus ?? 0,
    req.ongoing?.projectProgress ?? 'n',
    req.ongoing?.projectTarget ?? 'n',
    req.ongoing?.projectCompleted ? '1' : '0',
    req.ongoing?.projectStalled ? '1' : '0',
    req.ongoing?.rateValue ?? 'r',
  ].join('|');

  const existing = touchCachedTexture(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_CARD_W;
  canvas.height = TEX_CARD_H;
  renderV3CardToCanvas(canvas, req);

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = CARD_TEX_ANISOTROPY;
  tex.needsUpdate = true;
  setCachedTexture(key, tex);

  if (!imageCache.has(meta.artPath)) {
    void loadImage(meta.artPath).then(() => {
      if (textureCache.get(key) !== tex) return;
      renderV3CardToCanvas(canvas, req);
      tex.needsUpdate = true;
    });
  }

  return tex;
}

/**
 * Renders the last turn's Crimson Wax-Sealed "FINAL RECKONING" card texture
 * displayed on the Shadow Enemy's right when `upcomingDropCard === null`.
 * Uses zero-context self-explanatory wording (`危机压力`, `安全化解阈值`, `失控崩溃红线`).
 */
export function getOrCreateFinalReckoningTexture(
  crisisThreshold: EnemyNextActionPreview['crisisThreshold'],
  bossAttack: EnemyNextActionPreview['bossAttack'],
  lang: LanguageMode,
): THREE.CanvasTexture {
  const key = [
    'reckoning_v33',
    lang,
    crisisThreshold.currentP,
    crisisThreshold.targetP,
    crisisThreshold.maxControlP,
    crisisThreshold.status,
    bossAttack.targetStat,
    bossAttack.netStatueDamage,
  ].join('|');

  const existing = touchCachedTexture(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_CARD_W;
  canvas.height = TEX_CARD_H;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const W = V3_CARD_W;
    const H = V3_CARD_H;
    const isEn = lang === 'en';

    ctx.save();
    ctx.scale(TEX_CARD_W / V3_CARD_W, TEX_CARD_H / V3_CARD_H);

    const bg = ctx.createRadialGradient(W * 0.5, H * 0.42, 40, W * 0.5, H * 0.5, H * 0.68);
    bg.addColorStop(0, '#461212');
    bg.addColorStop(0.55, '#220809');
    bg.addColorStop(1, '#0E0405');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#9E8254';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, W - 40, H - 40);
    ctx.strokeStyle = 'rgba(182, 152, 104, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(32, 32, W - 64, H - 64);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F2E9D8';
    ctx.font = `bold 52px ${FONT_SONGTI}`;
    ctx.fillText(isEn ? 'LAST TURN' : '最后一回合', W * 0.5, 116);

    ctx.fillStyle = '#C99B8A';
    ctx.font = `600 22px ${FONT_TIMES}`;
    ctx.fillText(isEn ? 'FINAL RECKONING' : 'FINAL RECKONING · 终局结算', W * 0.5, 170);

    const statusColor =
      crisisThreshold.status === 'contained'
        ? '#58B980'
        : crisisThreshold.status === 'strained'
          ? '#D8A657'
          : '#E85347';
    drawArtDecoOctagonSeal(
      ctx,
      W * 0.5,
      376,
      126,
      String(crisisThreshold.currentP),
      isEn ? 'PRESSURE' : '危机压力',
      {
        fillTop: '#7A1816',
        fillBot: '#3A0808',
        valueColor: statusColor,
        subColor: '#E8D8BC',
      },
    );

    const statLabel =
      bossAttack.targetStat === 'CT'
        ? isEn
          ? 'Inflation Control (CT)'
          : '通胀控制（CT）'
        : bossAttack.targetStat === 'FS'
          ? isEn
            ? 'Financial Stability (FS)'
            : '金融稳定（FS）'
          : isEn
            ? 'Real Output (RO)'
            : '实体产出（RO）';

    ctx.fillStyle = '#EFE6D5';
    ctx.font = `bold 30px ${FONT_KAITI}`;
    ctx.fillText(
      isEn
        ? `Containment: Pressure ≤ ${crisisThreshold.targetP}`
        : `化解阈值：压力 ≤ ${crisisThreshold.targetP}`,
      W * 0.5,
      592,
    );

    ctx.fillStyle = '#F2867A';
    ctx.font = `bold 30px ${FONT_KAITI}`;
    ctx.fillText(
      isEn
        ? `Collapse Limit: Pressure > ${crisisThreshold.maxControlP}`
        : `失控红线：压力 > ${crisisThreshold.maxControlP}`,
      W * 0.5,
      652,
    );

    ctx.fillStyle = '#DEC8A4';
    ctx.font = `bold 27px ${FONT_KAITI}`;
    ctx.fillText(
      isEn
        ? `Turn-End Loss: -${bossAttack.netStatueDamage} ${statLabel}`
        : `回合末扣减：${statLabel} -${bossAttack.netStatueDamage}`,
      W * 0.5,
      740,
    );

    const pillLabel =
      crisisThreshold.status === 'contained'
        ? isEn
          ? 'STATUS: CONTAINED'
          : '当前状态：已达化解阈值'
        : crisisThreshold.status === 'strained'
          ? isEn
            ? 'STATUS: BELOW LIMIT'
            : '当前状态：低于失控红线'
          : isEn
            ? 'STATUS: EXCEEDS LIMIT'
            : '当前状态：超过失控红线';
    ctx.fillStyle = statusColor;
    ctx.font = `bold 32px ${FONT_SONGTI}`;
    ctx.fillText(pillLabel, W * 0.5, 842);

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = CARD_TEX_ANISOTROPY;
  tex.needsUpdate = true;
  setCachedTexture(key, tex);
  return tex;
}

/**
 * Renders the permanent rightmost "撤回 / UNDO" archival card texture for HandArc3D.
 * Deep ink-emerald & patinated-bronze sovereign ledger aesthetic with live undoable count badge.
 */
export function getOrCreateUndoCardTexture(
  undoableCount: number,
  lang: LanguageMode,
): THREE.CanvasTexture {
  const safeCount = Math.max(0, Math.floor(undoableCount));
  const key = ['undo_card_v3', lang, safeCount].join('|');
  const existing = touchCachedTexture(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_CARD_W;
  canvas.height = TEX_CARD_H;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const W = V3_CARD_W;
    const H = V3_CARD_H;
    const isEn = lang === 'en';
    const enabled = safeCount > 0;

    ctx.save();
    ctx.scale(TEX_CARD_W / V3_CARD_W, TEX_CARD_H / V3_CARD_H);

    // Layer 1: Deep archival ink-emerald / bronze background (same plate when unavailable, toned down at the end)
    const artH = Math.round(H * 0.69);
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.34, 34, W * 0.5, H * 0.36, H * 0.54);
    bgGrad.addColorStop(0, '#1F4A40');
    bgGrad.addColorStop(0.5, '#122E28');
    bgGrad.addColorStop(1, '#081412');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Guilloché concentric clock-rewind rings in upper artwork area
    const emblemX = W * 0.5;
    const emblemY = 362;
    ctx.save();
    ctx.strokeStyle = 'rgba(198, 168, 108, 0.22)';
    ctx.lineWidth = 1.6;
    for (const rad of [175, 148, 118, 86]) {
      ctx.beginPath();
      ctx.arc(emblemX, emblemY, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Fine radial compass ticks
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r1 = i % 3 === 0 ? 136 : 142;
      const r2 = 152;
      ctx.beginPath();
      ctx.moveTo(emblemX + Math.cos(a) * r1, emblemY + Math.sin(a) * r1);
      ctx.lineTo(emblemX + Math.cos(a) * r2, emblemY + Math.sin(a) * r2);
      ctx.stroke();
    }

    // Center counter-clockwise archival Undo arrow emblem
    const arrowR = 98;
    ctx.strokeStyle = '#DFC17E';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(emblemX, emblemY, arrowR, -Math.PI * 0.72, Math.PI * 0.78, false);
    ctx.stroke();

    // Arrowhead pointing counter-clockwise at top-left
    const tipAngle = -Math.PI * 0.72;
    const tipX = emblemX + Math.cos(tipAngle) * arrowR;
    const tipY = emblemY + Math.sin(tipAngle) * arrowR;
    ctx.fillStyle = '#DFC17E';
    ctx.beginPath();
    ctx.moveTo(tipX - 30, tipY + 12);
    ctx.lineTo(tipX + 20, tipY - 26);
    ctx.lineTo(tipX + 24, tipY + 26);
    ctx.closePath();
    ctx.fill();

    // Inner antique-bronze decorative seal center
    ctx.strokeStyle = 'rgba(218, 188, 128, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(emblemX, emblemY, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Top dark header vignette
    const topVig = ctx.createLinearGradient(0, 0, 0, artH * 0.42);
    topVig.addColorStop(0, 'rgba(6, 10, 9, 0.88)');
    topVig.addColorStop(0.55, 'rgba(8, 14, 12, 0.48)');
    topVig.addColorStop(1, 'rgba(8, 14, 12, 0)');
    ctx.fillStyle = topVig;
    ctx.fillRect(0, 0, W, artH * 0.45);

    // Layer 2: Signature feathered archival bond-parchment lower band
    const parchmentLayer = getParchmentLayer(false);
    ctx.drawImage(parchmentLayer, 0, 0);

    // Subtle outer border frame
    ctx.strokeStyle = '#C5A464';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = 'rgba(214, 186, 126, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Layer 3: Top-Left Art-Deco Type Badge
    drawArtDecoTypeBadge(ctx, isEn ? 'UNDO' : '撤回', 'policy', false, isEn);

    // Layer 4: Monumental Header Title ("撤回" / "UNDO")
    const headerCenterX = 372;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(4, 6, 5, 0.92)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#F6EED9';
    if (isEn) {
      ctx.font = `bold 58px ${FONT_TIMES}`;
      ctx.fillText('UNDO', headerCenterX, 74);
      ctx.fillStyle = '#CFB98A';
      ctx.font = `600 21px ${FONT_TIMES}`;
      ctx.fillText('RETRACT POLICY', headerCenterX, 126);
    } else {
      ctx.font = `bold 64px ${FONT_SONGTI}`;
      ctx.fillText('撤 回', headerCenterX, 74);
      ctx.fillStyle = '#CFB98A';
      ctx.font = `600 22px ${FONT_TIMES}`;
      ctx.fillText('UNDO POLICY', headerCenterX, 126);
    }
    ctx.restore();

    // Layer 5: Mid-Right Undoable Count Octagon Badge
    const waistY = 574;
    drawArtDecoOctagonSeal(
      ctx,
      W - 94,
      waistY,
      62,
      String(safeCount),
      isEn ? 'ABLE' : '可撤',
      {
        fillTop: '#214F3D',
        fillBot: '#0E291F',
        valueColor: '#F7E7B8',
        subColor: '#C9DFC8',
      },
    );

    // Layer 6: Lower Parchment Guidance Copy
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#1A1510';
    ctx.font = `bold ${isEn ? 32 : 36}px ${FONT_SONGTI}`;
    ctx.fillText(isEn ? 'Retract Played Policy' : '撤回已出政策', W * 0.5, 658);

    ctx.font = `bold ${isEn ? 23 : 26}px ${FONT_KAITI}`;
    ctx.fillStyle = '#2C2318';
    const bodyLine = enabled
      ? isEn
        ? 'Click or drag up to pick a stamped policy'
        : '点击或上拖，将已盖章政策牌退回手牌'
      : isEn
        ? 'No policy cards played this turn yet'
        : '本回合尚未打出可撤回的政策牌';
    ctx.fillText(bodyLine, W * 0.5, 722, W - 84);

    // Subtle divider + archival footer
    ctx.strokeStyle = 'rgba(130, 102, 58, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(104, 804);
    ctx.lineTo(W - 104, 804);
    ctx.stroke();

    ctx.font = `600 ${isEn ? 20 : 22}px ${FONT_KAITI}`;
    ctx.fillStyle = '#4B3E2E';
    ctx.fillText(
      isEn
        ? `${safeCount} played ${safeCount === 1 ? 'policy' : 'policies'} available`
        : safeCount > 0
          ? `当前可撤回 ${safeCount} 张本回合政策牌`
          : '出牌后可随时撤回并还原指标与敌方牌',
      W * 0.5,
      834,
      W - 84,
    );
    ctx.restore();

    // Nothing to take back: 40% less saturation plus a thin slate veil. The rest of the dimming is done by
    // Card3D's `disabled` material, so title, icon and copy keep their full contrast.
    if (!enabled) {
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      ctx.fillStyle = 'rgba(58, 64, 70, 0.10)';
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = CARD_TEX_ANISOTROPY;
  tex.needsUpdate = true;
  setCachedTexture(key, tex);
  return tex;
}
