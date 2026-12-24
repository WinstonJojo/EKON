import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { LanguageMode } from '../engine/types';
import { Cut, Print } from './Held';
import { bareInPicture, drawStamps, drawWords, SHEET_SIZE, type TelegramText } from './telegramFace';

type Draw = (pen: CanvasRenderingContext2D) => void;

/** A whole sheet of ink, as sharp as the screen can show it */
const Ink: React.FC<{ draw: Draw }> = ({ draw }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let before = 0;
    const paint = () => {
      const unit = (parseFloat(getComputedStyle(el).width) / SHEET_SIZE[0]) * Math.min(2, window.devicePixelRatio || 1);
      if (!(unit > 0) || unit === before) return;
      before = unit;
      el.width = Math.round(SHEET_SIZE[0] * unit);
      el.height = Math.round(SHEET_SIZE[1] * unit);
      const pen = el.getContext('2d');
      if (!pen) return;
      pen.setTransform(unit, 0, 0, unit, el.width / 2, el.height / 2);
      draw(pen);
    };
    paint();
    const watch = new ResizeObserver(paint);
    watch.observe(el);
    return () => watch.disconnect();
  }, [draw]);
  return <canvas ref={canvas} className="wire-ink" aria-hidden="true" />;
};

/** This turn's message on the photograph of the telegram (`wire` in scripts/build_held_things.py). For eyes only: see TelegramWords. */
export const TelegramSheet: React.FC<{ text: TelegramText; lang: LanguageMode }> = ({ text, lang }) => {
  const words = useCallback<Draw>((pen) => drawWords(pen, text, lang), [text, lang]);
  const stamps = useCallback<Draw>((pen) => drawStamps(pen, text, lang), [text, lang]);
  const bare = useMemo(() => bareInPicture(text, lang), [text, lang]);
  return (
    <>
      {bare.map((shape, i) => (
        <Cut key={i} state="bare" shape={shape} />
      ))}
      <Print on="page">
        <Ink draw={words} />
      </Print>
      <Print on="page" ink="stamp">
        <Ink draw={stamps} />
      </Print>
    </>
  );
};

/** The same for whoever has it read out */
export const TelegramWords: React.FC<{ text: TelegramText }> = ({ text }) => (
  <div className="hud-sr">
    <p data-testid="briefing-era">{text.year}</p>
    <p data-testid="briefing-turn-index">{text.place}</p>
    <h2 data-testid="briefing-headline">{text.headline}</h2>
    <p data-testid="briefing-headline-en">{text.headlineEn}</p>
    <p data-testid="briefing-body-zh">{text.body}</p>
    <p data-testid="briefing-detail-en">{text.bodyEn}</p>
    <p>
      {text.threat} {text.marks}
    </p>
  </div>
);
