import React, { useEffect, useRef } from 'react';
import type { LanguageMode } from '../engine/types';
import { Held, Print } from './Held';
import { TelegramSheet, TelegramWords } from './TelegramSheet';
import type { TelegramText } from './telegramFace';

/**
 * This turn's telegram, read where it lies. The camera of the table leans over it (TELEGRAM_LEAN in scene/spatialAnchors.ts)
 * to the very place from which the photograph was taken, and the photograph takes over there.
 */
export const TelegramReader: React.FC<{
  open: boolean;
  text: TelegramText;
  lang: LanguageMode;
  /** There is no table in three dimensions that somebody has leant over */
  flat: boolean;
  onPutDown: () => void;
}> = ({ open, text, lang, flat, onPutDown }) => {
  const en = lang === 'en';
  const down = useRef(onPutDown);
  down.current = onPutDown;

  // The key that brought you here takes you back
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'b') return;
      e.preventDefault();
      e.stopPropagation();
      down.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <Held
      open={open}
      label={en ? 'Telegram of this turn' : '本回合电报'}
      picture="wire"
      testId="subturn-briefing-modal"
      className={flat ? 'telegram-reader' : 'telegram-reader telegram-there'}
      anywhere
      onClose={onPutDown}
    >
      <TelegramSheet text={text} lang={lang} />
      <TelegramWords text={text} />
      <Print on="table" ink="chalk" box={[58, 23, 24, 9]}>
        <button type="button" className="chalk-word" data-first data-testid="briefing-dismiss-btn" data-sound="off">
          {en ? 'Done' : '放下'} <kbd>Esc</kbd>
        </button>
      </Print>
    </Held>
  );
};
