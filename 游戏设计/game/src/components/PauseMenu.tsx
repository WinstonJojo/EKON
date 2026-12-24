import React, { useEffect, useRef, useState } from 'react';
import type { AudioMode } from '../audio/AudioDirector';
import { audioDirector } from '../audio/AudioDirector';
import type { LanguageMode } from '../engine/types';
import { Hung, Ring, useLinger } from './Held';

export interface PauseMenuProps {
  open: boolean;
  lang: LanguageMode;
  /** Where the player is: country and turn, a wide space, the years; or the lesson */
  place: string;
  audioTier: AudioMode;
  speed?: 1 | 2;
  inert?: boolean;
  onClose: () => void;
  onOpenBriefing?: () => void;
  briefingLabel?: string;
  onOpenCharts?: () => void;
  onReset?: () => void;
  onCycleAudio: () => void;
  onToggleLang: () => void;
  onToggleSpeed?: () => void;
  onOpenSettings: () => void;
  onReturnHome: () => void;
}

const CONFIRM_MS = 3500;

/**
 * Leaving a battle, or starting it over, takes two clicks on the same line: the first turns it into a question that
 * takes itself back after 3.5 s, on Esc, or on a click anywhere else.
 */
const ConfirmItem: React.FC<{
  label: string;
  question: string;
  testId: string;
  keyHint?: string;
  onConfirm: () => void;
}> = ({ label, question, testId, keyHint, onConfirm }) => {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!asking) return;
    const cancel = () => setAsking(false);
    const timer = window.setTimeout(cancel, CONFIRM_MS);
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !button.current?.contains(e.target)) cancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // This Esc only answers the question; the menu stays
      e.stopPropagation();
      cancel();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [asking]);
  return (
    <button
      ref={button}
      type="button"
      data-testid={testId}
      data-confirming={asking ? 'true' : undefined}
      onClick={() => {
        if (!asking) {
          setAsking(true);
          return;
        }
        setAsking(false);
        onConfirm();
      }}
    >
      <span aria-live="polite">
        <Ring />
        {asking ? question : label}
      </span>
      {keyHint && <kbd>{keyHint}</kbd>}
    </button>
  );
};

/** Everything that is not the game itself, one key away instead of always on the screen */
export const PauseMenu: React.FC<PauseMenuProps> = ({
  open,
  lang,
  place,
  audioTier,
  speed,
  inert = false,
  onClose,
  onOpenBriefing,
  briefingLabel,
  onOpenCharts,
  onReset,
  onCycleAudio,
  onToggleLang,
  onToggleSpeed,
  onOpenSettings,
  onReturnHome,
}) => {
  const leaving = useLinger(open);
  const dialog = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || inert) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      // Focus goes round inside the menu
      const items = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
      if (!items.length) return;
      e.preventDefault();
      e.stopPropagation();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
      items[(at + (back ? -1 : 1) + items.length) % items.length].focus();
    };
    // Before the table's own Esc handling
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, inert, onClose]);
  useEffect(() => {
    if (dialog.current) dialog.current.inert = !open;
    if (open) first.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open && !leaving) return null;
  const en = lang === 'en';
  const sound = audioTier === 'FULL' ? (en ? 'All' : '全部') : audioTier === 'TABLETOP' ? (en ? 'Table only' : '仅桌面') : en ? 'Off' : '关闭';
  const run = (act: () => void) => () => {
    onClose();
    act();
  };
  return (
    <div
      ref={dialog}
      role={open ? 'dialog' : undefined}
      aria-modal={open || undefined}
      aria-labelledby="pause-title"
      tabIndex={-1}
      className="pause-menu"
      hidden={inert}
      data-testid={open ? 'pause-menu' : undefined}
      data-leaving={leaving || undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Hung of="page" className="pause-sheet" body="pause-words">
        <h2 id="pause-title">{en ? 'Paused' : '暂停'}</h2>
        <p>
          {place.split('　').map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        {/* The pointer takes the pencil along: never two lines ringed */}
        <nav
          onPointerOver={(e) => {
            if (e.pointerType !== 'touch') (e.target as Element).closest('button')?.focus({ preventScroll: true });
          }}
        >
          <button ref={first} type="button" onClick={onClose} data-testid="btn-resume">
            <span>
              <Ring />
              {en ? 'Resume' : '继续'}
            </span>
            <kbd>Esc</kbd>
          </button>
          {onOpenBriefing && (
            <button type="button" onClick={run(onOpenBriefing)} data-testid="btn-open-briefing">
              <span>
                <Ring />
                {briefingLabel ?? (en ? 'Read the telegram' : '历史简报')}
              </span>
              <kbd>B</kbd>
            </button>
          )}
          {onOpenCharts && (
            <button type="button" onClick={run(onOpenCharts)} data-testid="btn-open-charts">
              <span>
                <Ring />
                {en ? 'Economic charts' : '经济图表'}
              </span>
              <kbd>C</kbd>
            </button>
          )}
          <button type="button" onClick={onCycleAudio} data-testid="btn-toggle-audio" data-sound="off">
            <span>
              <Ring />
              {en ? 'Sound' : '声音'}
            </span>
            <em>{sound}</em>
          </button>
          <button type="button" onClick={onToggleLang} data-testid="btn-toggle-lang">
            <span>
              <Ring />
              {en ? 'Language' : '语言'}
            </span>
            <em>{en ? 'English' : '中文'}</em>
          </button>
          {onToggleSpeed && (
            <button type="button" onClick={onToggleSpeed} data-testid="btn-toggle-speed">
              <span>
                <Ring />
                {en ? 'Animation speed' : '动画速度'}
              </span>
              <em>{speed}x</em>
            </button>
          )}
          <button type="button" onClick={onOpenSettings} data-testid="btn-open-settings">
            <span>
              <Ring />
              {en ? 'Graphics and settings' : '画面与设置'}
            </span>
          </button>
          {onReset && (
            <ConfirmItem
              testId="btn-reset-stage"
              label={en ? 'Restart this stage' : '重开本阶段'}
              question={en ? 'Click again to restart' : '再次点击重新开始'}
              onConfirm={run(onReset)}
            />
          )}
          <ConfirmItem
            testId="btn-return-home"
            label={en ? 'Main menu' : '返回主界面'}
            question={en ? 'Click again to leave' : '再次点击离开本局'}
            onConfirm={run(onReturnHome)}
          />
        </nav>
      </Hung>
    </div>
  );
};
