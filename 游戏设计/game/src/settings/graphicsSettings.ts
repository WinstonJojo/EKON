export type GraphicsQuality = 'low' | 'medium' | 'high';
export type FpsCap = 'unlimited' | 60 | 30;

export interface GraphicsSettings {
  quality: GraphicsQuality;
  fpsCap: FpsCap;
}

export interface QualityPresetConfig {
  quality: GraphicsQuality;
  dpr: [number, number];
  shadows: false | 'percentage' | 'soft';
  antialias: boolean;
  /** Ring-buffer size of the shared GPU particle system */
  particleCap: number;
  /** Per-emission particle count multiplier, matched to the cap so low tiers never overwrite live bursts */
  particleDensity: number;
  labelZh: string;
  labelEn: string;
  summaryZh: string;
  summaryEn: string;
}

export const GRAPHICS_SETTINGS_STORAGE_KEY = 'ekon_graphics_settings_v1';

/**
 * Default graphics settings:
 * - `fpsCap: 'unlimited'` (never forces an artificial frame-rate cap by default)
 * - `quality: 'medium'` (balanced preset; all tiers tuned for smooth 8GB M1 MacBook play)
 */
export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  quality: 'medium',
  fpsCap: 'unlimited',
};

const QUALITY_PRESETS: Record<GraphicsQuality, QualityPresetConfig> = {
  low: {
    quality: 'low',
    dpr: [1, 1],
    shadows: false,
    antialias: false,
    particleCap: 300,
    particleDensity: 0.42,
    labelZh: '低画质',
    labelEn: 'Low',
    summaryZh: '关闭阴影与抗锯齿，降低设备负载',
    summaryEn: 'Shadows and anti-aliasing off for lower GPU load',
  },
  medium: {
    quality: 'medium',
    dpr: [1, 1.25],
    shadows: 'percentage',
    antialias: true,
    particleCap: 650,
    particleDensity: 0.75,
    labelZh: '中画质',
    labelEn: 'Medium',
    summaryZh: '开启基础阴影与抗锯齿（默认推荐）',
    summaryEn: 'Standard shadows and anti-aliasing (default)',
  },
  high: {
    quality: 'high',
    dpr: [1, 1.5],
    shadows: 'soft',
    antialias: true,
    particleCap: 1100,
    particleDensity: 1,
    labelZh: '高画质',
    labelEn: 'High',
    summaryZh: '高分辨率与柔和阴影',
    summaryEn: 'Higher resolution and soft shadows',
  },
};

export function getQualityConfig(quality: GraphicsQuality): QualityPresetConfig {
  return QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.medium;
}

function isValidQuality(val: unknown): val is GraphicsQuality {
  return val === 'low' || val === 'medium' || val === 'high';
}

function isValidFpsCap(val: unknown): val is FpsCap {
  return val === 'unlimited' || val === 60 || val === 30;
}

export function loadGraphicsSettings(): GraphicsSettings {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(GRAPHICS_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GraphicsSettings> | null;
        if (parsed && typeof parsed === 'object') {
          return {
            quality: isValidQuality(parsed.quality)
              ? parsed.quality
              : DEFAULT_GRAPHICS_SETTINGS.quality,
            fpsCap: isValidFpsCap(parsed.fpsCap)
              ? parsed.fpsCap
              : DEFAULT_GRAPHICS_SETTINGS.fpsCap,
          };
        }
      }
    }
  } catch {
    // Safe fallback in headless, sandboxed, or private browsing environments
  }
  return { ...DEFAULT_GRAPHICS_SETTINGS };
}

export function saveGraphicsSettings(settings: GraphicsSettings): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const sanitized: GraphicsSettings = {
        quality: isValidQuality(settings.quality)
          ? settings.quality
          : DEFAULT_GRAPHICS_SETTINGS.quality,
        fpsCap: isValidFpsCap(settings.fpsCap)
          ? settings.fpsCap
          : DEFAULT_GRAPHICS_SETTINGS.fpsCap,
      };
      window.localStorage.setItem(GRAPHICS_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
