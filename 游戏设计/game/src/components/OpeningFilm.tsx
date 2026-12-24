import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageMode } from '../engine/types';
import type { AudioMode } from '../audio/AudioDirector';
import { audioDirector } from '../audio/AudioDirector';
import { BEAT } from '../audio/BgmEngine';
import { ARRIVAL, CARD, FILM, type FilmAct, type FilmScript } from '../data/openingFilm';
import { Photograph } from './Held';
import { TelegramSheet } from './TelegramSheet';
import type { TelegramText } from './telegramFace';
import './battleHud.css';
import './openingFilm.css';

export interface OpeningFilmProps {
  script: FilmScript;
  lang: LanguageMode;
  /** The table has been drawn since this act began. `card` and `holding` wait for that. */
  drawn: boolean;
  paused: boolean;
  audioMode: AudioMode;
  reducedMotion: boolean;
  /** No table in three dimensions to arrive at */
  flat: boolean;
  /** What the film's telegram says when it lies on the table */
  telegram: TelegramText;
  onAct: (act: FilmAct) => void;
  onGone: () => void;
}

/** A film that has not arrived by then is left out */
const VIDEO_LIMIT_SEC = 10;

/**
 * How near the film's camera is to the telegram when it stops, in units of the photograph (Held.tsx), which was taken from
 * 200.539 away. The film covers the window and the photograph is fitted into it, so their scales part with its shape.
 */
function nearness(): number {
  const shape = window.innerWidth / window.innerHeight;
  const scale = (5.26 * Math.max(1, (shape * 9) / 16)) / Math.min(1, 0.602 * shape);
  return 200.539 * (1 - 1 / scale);
}

/** Letters that appear one after the other. The compositor shows them, so they keep time while the table loads. */
const Typed: React.FC<{ text: string; from: number; step: number }> = ({ text, from, step }) => {
  let at = 0;
  return (
    <>
      {text.split(' ').map((word, w) => {
        const letters = [...word].map((letter, i) => (
          <b key={i} style={{ animationDelay: `${(from + at++ * step).toFixed(3)}s` }}>
            {letter}
          </b>
        ));
        at++;
        return (
          <React.Fragment key={w}>
            {w > 0 && ' '}
            <span className="opening-word">{letters}</span>
          </React.Fragment>
        );
      })}
    </>
  );
};

/**
 * The way into a stage. On black, the date is typed while the table is set behind it. Then the film: a coin turns into a
 * vault wheel, the wheel into a printing press, and the press throws a telegram over the lens
 * (scripts/build_opening_film.py); the table stands still meanwhile, so that nothing makes the film stutter. All that is seen
 * at the end is the word TELEGRAM. Under it lies the photograph of the same sheet, just as close: you draw back from it, read
 * it, and when the lamp drops out for a moment (scene/houseLights.ts) the table takes its place, seen from where the
 * photograph was taken. Then you look up.
 */
export const OpeningFilm: React.FC<OpeningFilmProps> = ({
  script,
  lang,
  drawn,
  paused,
  audioMode,
  reducedMotion,
  flat,
  telegram,
  onAct,
  onGone,
}) => {
  const en = lang === 'en';
  const video = useRef<HTMLVideoElement>(null);
  const [act, setAct] = useState<FilmAct>('card');
  const [slow, setSlow] = useState(false);
  /** The date has been typed and has stood long enough */
  const [read, setRead] = useState(false);
  const [hurried, setHurried] = useState(false);
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no');
  const [dated, setDated] = useState(true);
  const [words, setWords] = useState('');
  const [near, setNear] = useState(nearness);
  useEffect(() => {
    const resized = () => setNear(nearness());
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  const calls = useRef({ onAct, onGone });
  calls.current = { onAct, onGone };
  /** When the first beat of the score falls */
  const downbeat = useRef<number | null>(null);

  const year = en ? script.year.en : script.year.zh;
  const place = en ? script.place.en : script.place.zh;
  const step = en ? CARD.key.en : CARD.key.zh;
  const placeAt = CARD.wait + year.length * step + CARD.pause;
  const typedAt = placeAt + place.length * step;

  useEffect(() => calls.current.onAct(act), [act]);

  useEffect(() => {
    if (hurried || reducedMotion) return;
    const struck = (text: string, from: number) => [...text].flatMap((letter, i) => (letter === ' ' ? [] : [from + i * step]));
    return audioDirector.playTypedLine([...struck(year, CARD.wait), ...struck(place, placeAt)]);
    // The line is typed once, in the language it began in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hurried]);

  // On black: until the date has been read, the table has been drawn and the film is there
  useEffect(() => {
    if (act !== 'card' || paused || read) return;
    const timer = window.setTimeout(() => setRead(true), (typedAt + CARD.read) * 1000);
    return () => window.clearTimeout(timer);
  }, [act, paused, read, typedAt]);
  useEffect(() => {
    if (act !== 'card' || paused || !drawn || !(read || hurried)) return;
    if (reducedMotion) setAct('table');
    else if (loaded === 'yes') setAct('playing');
    else if (loaded === 'failed' || hurried) setAct('holding');
    else {
      const timer = window.setTimeout(() => setLoaded('failed'), VIDEO_LIMIT_SEC * 1000);
      return () => window.clearTimeout(timer);
    }
  }, [act, paused, drawn, read, hurried, loaded, reducedMotion]);

  // Whatever is late says so
  const waiting = !drawn && ((act === 'card' && (read || hurried)) || act === 'holding');
  useEffect(() => {
    setSlow(false);
    if (!waiting || paused) return;
    const timer = window.setTimeout(() => setSlow(true), hurried ? 150 : 700);
    return () => window.clearTimeout(timer);
  }, [waiting, paused, hurried]);

  // The picture runs on its own; only the words follow its clock
  useEffect(() => {
    if (act !== 'playing') return;
    const lines = script.lines.map((l) => ({ at: l.at, text: en ? l.text.en : l.text.zh }));
    const perChar = en ? 0.036 : 0.075;
    let frame = 0;
    let before = '';
    const tick = () => {
      const t = video.current?.currentTime ?? 0;
      if (downbeat.current === null && t > FILM.end - 0.2) {
        downbeat.current = performance.now() + (FILM.end - t) * 1000;
        audioDirector.playFilmEnd(FILM.end - t);
      }
      setDated(t < script.from + CARD.linger);
      const now = t < FILM.paper ? lines.filter((l) => t >= l.at).at(-1) : undefined;
      const next = now ? now.text.slice(0, Math.floor((t - now.at) / perChar)) : '';
      if (next !== before) {
        if (next.length > before.length) audioDirector.playTypeKey();
        before = next;
        setWords(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [act, script, en]);

  useEffect(() => {
    const el = video.current;
    if (!el || act !== 'playing') return;
    el.muted = audioMode === 'MUTE';
    el.volume = 0.9;
    if (paused) {
      el.pause();
      return;
    }
    // Refused with sound (no gesture yet): play it silent. Refused altogether: go on without it.
    el.play().catch(() => {
      el.muted = true;
      el.play().catch(() => setAct('holding'));
    });
  }, [act, paused, audioMode]);

  useEffect(() => {
    if (act === 'holding' && !paused && drawn) setAct(flat ? 'table' : 'telegram');
  }, [act, drawn, paused, flat]);

  // Each step waits for the next beat of the score. A pause starts the step again: whoever looked away reads it from the start.
  useEffect(() => {
    if (paused || (act !== 'telegram' && act !== 'table')) return;
    // Without the film nobody has called the score yet
    if (downbeat.current === null) {
      downbeat.current = performance.now();
      audioDirector.playFilmEnd(0);
    }
    const since = (performance.now() - downbeat.current) / 1000;
    const least = act === 'table' ? ARRIVAL.rise + ARRIVAL.breath : hurried ? ARRIVAL.fade + ARRIVAL.quick : ARRIVAL.fade + ARRIVAL.back + ARRIVAL.read;
    const onBeat = Math.ceil((since + least) / BEAT) * BEAT - since;
    const timer = window.setTimeout(() => (act === 'telegram' ? setAct('table') : calls.current.onGone()), onBeat * 1000);
    return () => window.clearTimeout(timer);
  }, [act, paused, hurried]);

  /** Skipping still goes through the telegram, so there is one way in and never a cut. Skipping again cuts that short too. */
  const skip = useCallback(() => {
    const el = video.current;
    setHurried(true);
    if (act === 'telegram') setAct('table');
    else if (el && (act === 'playing' || act === 'card')) {
      el.currentTime = act === 'playing' && el.currentTime >= FILM.skip ? FILM.end - 0.12 : FILM.skip;
    }
  }, [act]);

  const skippable = act === 'card' || act === 'playing' || act === 'telegram';
  useEffect(() => {
    if (!skippable || paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      skip();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [skippable, paused, skip]);

  return (
    <div
      className="opening-film"
      data-phase={act}
      data-testid="opening-film"
      style={{ '--film-fade': `${ARRIVAL.fade}s`, '--draw-back': `${hurried ? ARRIVAL.quick : ARRIVAL.back}s`, '--near': near.toFixed(2) } as React.CSSProperties}
      onClick={skip}
    >
      {!flat && !reducedMotion && (
        <div className="opening-sheet" aria-hidden="true">
          <Photograph of="wire">
            <TelegramSheet text={telegram} lang={lang} />
          </Photograph>
          <i className="opening-heat" />
        </div>
      )}
      <div className="opening-picture">
        {!reducedMotion && (
          <video
            ref={video}
            playsInline
            preload="auto"
            disablePictureInPicture
            onLoadedMetadata={(e) => {
              if (e.currentTarget.currentTime < script.from) e.currentTarget.currentTime = script.from;
            }}
            onCanPlay={() => setLoaded((l) => (l === 'no' ? 'yes' : l))}
            onEnded={() => setAct((a) => (a === 'playing' ? 'holding' : a))}
            onError={() => {
              setLoaded('failed');
              setAct((a) => (a === 'playing' ? 'holding' : a));
            }}
          >
            <source src="./assets/film/opening.mp4" type="video/mp4" />
            <source src="./assets/film/opening.webm" type="video/webm" />
          </video>
        )}
      </div>
      <div className="opening-bar" data-side="top" aria-hidden="true" />
      <div className="opening-bar" data-side="bottom" aria-hidden="true" />
      <div className="hud-ui opening-words" aria-hidden="true">
        <div className="opening-date" data-gone={dated && (act === 'card' || act === 'playing') ? undefined : 'true'}>
          <strong>
            <Typed text={year} from={CARD.wait} step={step} />
          </strong>
          <span>
            <Typed text={place} from={placeAt} step={step} />
            <i style={{ animationDelay: `${typedAt.toFixed(3)}s` }} />
          </span>
        </div>
        <p>
          {words}
          {words && <i />}
        </p>
      </div>
      <p className="hud-sr" role="status">
        {year} {place} {script.lines.map((l) => (en ? l.text.en : l.text.zh)).join(' ')}
        {act === 'telegram' && ` ${en ? `${telegram.headlineEn}. ${telegram.bodyEn}` : `${telegram.headline}。${telegram.body}`}`}
      </p>
      {skippable && (
        <button type="button" className="hud-ui opening-skip" data-testid="briefing-dismiss-btn" data-sound="off">
          <kbd>{en ? 'Space' : '空格'}</kbd> {en ? 'Skip' : '跳过'}
        </button>
      )}
      {slow && waiting && (
        <p className="hud-ui opening-wait" data-testid="battle-loading-curtain">
          {en ? 'Setting the table' : '正在布置牌桌'}
        </p>
      )}
    </div>
  );
};
