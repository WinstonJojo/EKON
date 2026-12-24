import React from 'react';
import type { LanguageMode } from '../engine/types';
import type { AudioMode } from '../audio/AudioDirector';
import pictures from '../data/sitePictures.json';
import './battleHud.css';
import './site.css';

/**
 * The pages outside a match are photographs of real things (scripts/build_site_pictures.py). Everything on them is placed in
 * units of a hundredth of the picture's height, `--u`, from the middle of the window.
 */
export type PictureName = keyof typeof pictures;
export type Box = readonly [left: number, top: number, width: number, height: number];

export const at = ([x, y, w, h]: Box, turn = 0): React.CSSProperties =>
  ({
    '--x': x,
    '--y': y,
    '--w': w,
    '--h': h,
    ...(turn ? { transform: `rotate(${-turn}rad)` } : {}),
  }) as React.CSSProperties;

/** Something to take hold of. What lies in it is still placed from the middle of the window. */
export const hold = (box: Box): React.CSSProperties => ({ ...at(box), '--ox': box[0], '--oy': box[1] }) as React.CSSProperties;

/** A box round a point, for what is written on a thing */
export const around = (x: number, y: number, w: number, h: number, turn = 0): React.CSSProperties =>
  at([x - w / 2, y - h / 2, w, h], turn);

const url = (name: string) => `./assets/site/${name}.webp`;

export const Cutout: React.FC<{ name: PictureName; className?: string; alt?: string }> = ({ name, className = '', alt = '' }) => (
  <img
    className={`site-piece ${className}`}
    style={at(pictures[name].window as unknown as Box)}
    src={url(name)}
    alt={alt}
    draggable={false}
    decoding="async"
  />
);

/** The whole picture: 2.4 : 1, so there is something to see at the sides of any window */
export const Scene: React.FC<{ name: string; className?: string }> = ({ name, className = '' }) => (
  <img className={`site-piece site-scene ${className}`} style={at([-120, -50, 240, 100])} src={url(name)} alt="" draggable={false} decoding="async" />
);

export interface SiteBackdropProps {
  /** Before anybody has come in, only what glows by itself can be made out */
  lit: boolean;
  /** The lamp is just catching */
  striking: boolean;
  /** The camera's move, the same as that of the page in front */
  className: string;
}

/** The room behind the cover and the main menu. One element for both, so the light goes on without a cut. */
export const SiteBackdrop: React.FC<SiteBackdropProps> = ({ lit, striking, className }) => (
  <div className={`site site-page site-room ${className}`} aria-hidden="true">
    <div className="site-stage">
      <Scene name="room_dark" />
      <Scene name="room_lit" className={`site-lit ${striking ? 'site-strike' : ''} ${lit ? '' : 'site-off'}`} />
    </div>
  </div>
);

export interface SiteToolsProps {
  /** Start of the test ids */
  page: 'home' | 'country';
  lang: LanguageMode;
  audioMode: AudioMode;
  onToggleLang: () => void;
  onCycleAudio: () => void;
  onOpenSettings: () => void;
}

/** Plain words over the picture for everything that is not the game */
export const SiteTools: React.FC<React.PropsWithChildren<SiteToolsProps>> = ({
  page,
  lang,
  audioMode,
  onToggleLang,
  onCycleAudio,
  onOpenSettings,
  children,
}) => {
  const en = lang === 'en';
  const sound = audioMode === 'FULL' ? (en ? 'All' : '全部') : audioMode === 'TABLETOP' ? (en ? 'Table only' : '仅桌面') : en ? 'Off' : '关闭';
  return (
    <div className="site-tools">
      {children}
      <button type="button" className="site-word" onClick={onCycleAudio} data-testid={`${page}-toggle-audio`} data-sound="off">
        {en ? 'Sound' : '声音'} <em>{sound}</em>
      </button>
      <button
        type="button"
        className="site-word"
        onClick={onToggleLang}
        data-testid={`${page}-toggle-lang`}
        aria-label={en ? 'Switch language to Chinese' : 'Switch language to English'}
        lang={en ? 'zh-CN' : 'en'}
      >
        {en ? '中文' : 'English'}
      </button>
      <button type="button" className="site-word" onClick={onOpenSettings} data-testid={`${page}-btn-settings`}>
        {en ? 'Settings' : '设置'}
      </button>
    </div>
  );
};
