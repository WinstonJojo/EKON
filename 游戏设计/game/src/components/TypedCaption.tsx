import React, { useEffect, useRef, useState } from 'react';
import { audioDirector } from '../audio/AudioDirector';

export interface CaptionLine {
  text: string;
  /** Seconds from the start of the caption */
  at?: number;
}

const PER_CHAR = 0.045;
const isWide = (c: string) => /[\u3000-\u9fff\uff00-\uffef]/.test(c);

/**
 * Lines typed one after another in the corner of the picture, the way a war film names a place and a date.
 * The number of characters follows the clock, not the frames, so it keeps time while the table is still loading.
 */
export const TypedCaption: React.FC<{
  lines: CaptionLine[];
  /** Seconds until it fades; leave out to stay */
  hold?: number;
  className?: string;
  instant?: boolean;
  silent?: boolean;
  testId?: string;
  onDone?: () => void;
}> = ({ lines, hold, className = '', instant = false, silent = false, testId, onDone }) => {
  const total = lines.reduce((n, l) => n + l.text.length, 0);
  const [typed, setTyped] = useState(instant ? total : 0);
  const [leaving, setLeaving] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const key = lines.map((l) => l.text).join('\n');

  useEffect(() => {
    setLeaving(false);
    if (instant) {
      setTyped(total);
      if (hold === undefined) return;
      const off = window.setTimeout(() => done.current?.(), hold * 1000);
      return () => window.clearTimeout(off);
    }
    // When each character is due, and where the carriage goes back
    const due: number[] = [];
    const starts = new Set<number>();
    let clock = 0;
    for (const line of lines) {
      if (due.length) starts.add(due.length + 1);
      clock = Math.max(clock + 0.18, line.at ?? 0);
      for (const c of line.text) {
        due.push(clock);
        clock += isWide(c) ? PER_CHAR * 1.45 : c === ' ' ? PER_CHAR * 0.4 : PER_CHAR;
      }
    }
    const t0 = performance.now();
    let shown = 0;
    let frame = 0;
    let fade: number | null = null;
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      let next = shown;
      while (next < due.length && due[next] <= t) next++;
      if (next !== shown) {
        if (!silent && starts.has(next)) audioDirector.playTypeReturn();
        else if (!silent && key.replace(/\n/g, '')[next - 1] !== ' ') audioDirector.playTypeKey();
        shown = next;
        setTyped(next);
      }
      if (next < due.length) {
        frame = requestAnimationFrame(step);
      } else if (hold !== undefined) {
        fade = window.setTimeout(() => {
          setLeaving(true);
          fade = window.setTimeout(() => done.current?.(), 420);
        }, hold * 1000);
      }
    };
    setTyped(0);
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      if (fade !== null) window.clearTimeout(fade);
    };
    // The words are the identity of the caption
  }, [key, hold, instant, silent]); // eslint-disable-line react-hooks/exhaustive-deps

  let left = typed;
  return (
    <div className={`hud-ui hud-typed ${className}`} data-leaving={leaving || undefined} data-testid={testId}>
      <span className="hud-sr">{lines.map((l) => l.text).join(' ')}</span>
      {lines.map((line, i) => {
        const n = Math.max(0, Math.min(line.text.length, left));
        left -= line.text.length;
        return (
          <p key={i} aria-hidden="true" data-line={i}>
            {line.text.slice(0, n)}
            {n > 0 && left < 0 && <i />}
            {/* Keeps the line's height before it is typed */}
            {n === 0 && '\u00a0'}
          </p>
        );
      })}
    </div>
  );
};
