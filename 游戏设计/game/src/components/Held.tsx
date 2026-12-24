import React, { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { audioDirector } from '../audio/AudioDirector';
import plan from '../data/heldPictures.json';
import { at, type Box } from './SiteBackdrop';
import './battleHud.css';
import './site.css';
import './held.css';

/**
 * Whatever has to be read or decided is a thing on your side of the table: a newspaper, a form, the open manual, a switch panel.
 * Each is one photograph (scripts/build_held_things.py), taken with nothing written on it. The words are set on the paper here:
 * every sheet in the picture has its own place in space and its own way of not lying flat, and the ink follows both.
 */
const PUT_DOWN_MS = 170;

type Triple = [number, number, number];
type Edges = [left: number, top: number, right: number, bottom: number];
/** A place that takes words: how large it is, where its middle is and how it is turned, and how much it is bent */
interface Surface {
  size: [number, number];
  move: Triple;
  turn: Triple;
  bend: number;
}
interface Photograph {
  box: Edges;
  states: Record<string, Edges>;
  prints: Record<string, Surface>;
  /** The outline of the thing: a click beside it puts it away */
  body: [number, number][];
  cuts?: Record<string, [number, number][]>;
}
const PHOTOGRAPHS = plan.pictures as unknown as Record<string, Photograph>;
export type HeldPicture = keyof typeof plan.pictures;

const picture = (name: string) => `./assets/site/held_${name}.webp`;
const still = () => document.documentElement.dataset.reducedMotion === 'true';
/** The picture that the words are on */
const Lying = createContext<string>('book');

/** Stays true while the thing is still on its way down */
export function useLinger(open: boolean): boolean {
  const [was, setWas] = useState(open);
  const [falling, setFalling] = useState(false);
  if (was !== open) {
    setWas(open);
    setFalling(!open && !still());
  }
  useEffect(() => {
    if (!falling) return;
    const timer = window.setTimeout(() => setFalling(false), PUT_DOWN_MS);
    return () => window.clearTimeout(timer);
  }, [falling]);
  return falling;
}

const CONTROLS = 'button, a[href], input, select, textarea, [tabindex="0"]';
const reachable = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(CONTROLS)).filter((el) => !el.matches(':disabled') && el.getClientRects().length > 0);

export interface HeldProps {
  open: boolean;
  /** What it is, for a screen reader */
  label: string;
  picture: HeldPicture;
  testId?: string;
  className?: string;
  /** Esc, the right button and a click beside the thing. Without it only what is written on the thing leads on. */
  onClose?: () => void;
  /** A click on the thing puts it away too: there is nothing on it to be clicked */
  anywhere?: boolean;
  /** Paper being picked up and put down */
  paper?: boolean;
  /** Another one lies on top of it */
  covered?: boolean;
  /** Keys that the table still hears */
  passes?: string;
  data?: Record<`data-${string}`, string | number | boolean | undefined>;
  children: React.ReactNode;
}

export const Held: React.FC<HeldProps> = ({ open, label, picture: name, testId, className = '', onClose, anywhere = false, paper = false, covered = false, passes = '', data, children }) => {
  const falling = useLinger(open);
  const root = useRef<HTMLDivElement>(null);
  // On its way down it still says what it said
  const last = useRef<{ children: React.ReactNode; className: string; data: HeldProps['data']; name: string }>();
  if (open) last.current = { children, className, data, name };
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (root.current) root.current.inert = !open;
  }, [open, falling]);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    const first = root.current?.querySelector<HTMLElement>('[data-first]') ?? root.current;
    first?.focus({ preventScroll: true });
    if (paper) audioDirector.playPaperSlide(true);
    return () => {
      if (paper) audioDirector.playPaperSlide(false);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open, paper]);

  useEffect(() => {
    if (!open || covered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Something enlarged in it goes back first
        if (e.defaultPrevented || root.current?.querySelector('[data-takes-esc]')) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) close.current?.();
        return;
      }
      if (e.key !== 'Tab' || !root.current) return;
      const items = reachable(root.current);
      const here = items.indexOf(document.activeElement as HTMLElement);
      if (items.length && here >= 0 && here < items.length - 1 && !e.shiftKey) return;
      if (here > 0 && e.shiftKey) return;
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0]?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, covered]);

  if ((!open && !falling) || !last.current) return null;
  const shown = last.current;
  const { body } = PHOTOGRAPHS[shown.name];
  return (
    <div
      ref={root}
      className={`held ${shown.className}`}
      role={open ? 'dialog' : undefined}
      aria-modal={open || undefined}
      aria-label={label}
      tabIndex={-1}
      hidden={covered}
      data-testid={open ? testId : undefined}
      data-leaving={falling || undefined}
      {...shown.data}
      onKeyDown={(e) => {
        if (!passes.includes(e.key.toLowerCase())) e.stopPropagation();
      }}
      onClick={(e) => {
        if (anywhere || e.target === e.currentTarget) onClose?.();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }}
    >
      <Lying.Provider value={shown.name}>
        <div className="held-table">
          <img className="held-photo" src={picture(shown.name)} alt="" draggable={false} />
          <i className="held-body" style={{ clipPath: polygon(body, -100, -50) }} aria-hidden="true" />
          {shown.children}
        </div>
      </Lying.Provider>
    </div>
  );
};

/** A photograph and what is written on it, before anybody has looked down at it: the end of the opening film */
export const Photograph: React.FC<React.PropsWithChildren<{ of: HeldPicture; className?: string } & Pick<React.HTMLAttributes<HTMLDivElement>, 'onAnimationEnd'>>> = ({
  of,
  className = '',
  children,
  ...rest
}) => (
  <Lying.Provider value={of}>
    <div className={`held-table ${className}`} {...rest}>
      <img className="held-photo" src={picture(of)} alt="" draggable={false} />
      {children}
    </div>
  </Lying.Provider>
);

const units = (v: number) => `calc(var(--u) * ${Math.round(v * 1e4) / 1e4})`;
const polygon = (points: [number, number][], left: number, top: number) => `polygon(${points.map(([x, y]) => `${units(x - left)} ${units(y - top)}`).join(', ')})`;

/** A place on a sheet: left, top, width, height, from its middle, in hundredths of the window's height */
export const place = (...box: Box): React.CSSProperties => at(box);

/** An element of the size of `box`, laid into the plane of a surface; both are measured from its middle */
const laid = ({ size, move, turn }: Surface, box?: Box, lean = 0): React.CSSProperties => {
  const [x, y, w, h] = box ?? [-size[0] / 2, -size[1] / 2, ...size];
  return {
    '--w': w,
    '--h': h,
    transform:
      `perspective(${units(plan.focal)}) translate3d(${move.map(units).join(', ')}) rotateX(${turn[0]}deg) rotateY(${turn[1]}deg) rotateZ(${turn[2]}deg)` +
      (box ? ` translate(${units(x + w / 2)}, ${units(y + h / 2)})` : '') +
      (lean ? ` rotate(${lean}deg)` : ''),
  } as React.CSSProperties;
};

/** Other browsers are not sure what to do with a picture inside a filter: there the ink is even, and the lines are straight */
const PRESSES = /Chrom(e|ium)\//.test(navigator.userAgent);
/** The ink pictures repeat after this many units */
const TILE = 70;
const INK = {
  // [how far the edge of a letter wanders, how soft it is, how much of the ink the paper takes: slope and foot]
  press: [0.15, 0.035, 1, 0],
  archive: [0.095, 0.021, 0.55, 0.45],
  stamp: [0.42, 0.05, 3.1, -1.85],
  chalk: [0.5, 0.03, 4.2, -3.25],
  wax: [0.55, 0.04, 3.4, -2.3],
  flat: [0, 0, 1, 0],
} as const;

/** Something written on a sheet, or on the table itself. */
export const Print: React.FC<
  React.PropsWithChildren<{
    on: string;
    /** Only this part of the surface, from its middle */
    box?: Box;
    ink?: keyof typeof INK;
    className?: string;
    style?: React.CSSProperties;
    /** A rubber stamp is never quite straight */
    lean?: number;
    /** Not on the sheet any more: nothing holds it to the sheet's shape */
    loose?: boolean;
    lang?: string;
    'data-bad'?: boolean;
    'data-side'?: string;
    'aria-live'?: 'polite';
  }>
> = ({ on, box, ink = 'press', className = '', style, lean = 0, loose = false, children, ...rest }) => {
  const name = useContext(Lying);
  const surface = PHOTOGRAPHS[name].prints[on];
  const [w, h] = box ? [box[2], box[3]] : surface.size;
  const id = `ink${useId().replace(/\W/g, '')}`;
  const sheet = useRef<HTMLDivElement>(null);
  const [unit, setUnit] = useState(0);
  const plain = !PRESSES || loose || (ink === 'flat' && !surface.bend);
  useLayoutEffect(() => {
    if (plain || !sheet.current) return;
    const el = sheet.current;
    const measure = () => setUnit(parseFloat(getComputedStyle(el).width) / w);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [plain, w]);
  const [wander, soft, slope, foot] = INK[name === 'file' && ink === 'press' ? 'archive' : ink];
  const px = (v: number) => Math.round(v * unit * 100) / 100;
  return (
    <div ref={sheet} className={`print ${className}`} data-ink={ink} style={{ ...laid(surface, box, lean), ...style }} {...rest}>
      {!plain && unit > 0 && (
        <svg width="0" height="0" aria-hidden="true">
          <filter id={id} x="0" y="0" width={px(w)} height={px(h)} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            {surface.bend > 0 && (
              <>
                <feImage
                  href={`./assets/site/bend_${name}_${on}.png`}
                  x={px(box ? -surface.size[0] / 2 - box[0] : 0)}
                  y={px(box ? -surface.size[1] / 2 - box[1] : 0)}
                  width={px(surface.size[0])}
                  height={px(surface.size[1])}
                  preserveAspectRatio="none"
                  result="bent"
                />
                <feDisplacementMap in="SourceGraphic" in2="bent" scale={px(surface.bend)} xChannelSelector="R" yChannelSelector="G" result="lying" />
              </>
            )}
            {wander > 0 && (
              <>
                <feImage href="./assets/site/ink_edge.webp" x="0" y="0" width={px(TILE)} height={px(TILE)} preserveAspectRatio="none" result="edge" />
                <feTile in="edge" result="edges" />
                <feDisplacementMap in={surface.bend ? 'lying' : 'SourceGraphic'} in2="edges" scale={px(wander)} xChannelSelector="R" yChannelSelector="G" result="rough" />
                <feGaussianBlur in="rough" stdDeviation={px(soft)} result="ink" />
                <feImage href="./assets/site/ink_take.webp" x="0" y="0" width={px(TILE)} height={px(TILE)} preserveAspectRatio="none" result="grain" />
                <feTile in="grain" result={foot ? 'grains' : 'taken'} />
                {foot !== 0 && (
                  <feComponentTransfer in="grains" result="taken">
                    <feFuncA type="linear" slope={slope} intercept={foot} />
                  </feComponentTransfer>
                )}
                <feComposite in="ink" in2="taken" operator="in" />
              </>
            )}
          </filter>
        </svg>
      )}
      <div className="print-ink" style={!plain && unit > 0 ? { filter: `url(#${id})` } : undefined}>
        {children}
      </div>
    </div>
  );
};

/** Another photograph of one part of the thing, laid over the first: the button when it is down */
export const Other: React.FC<{ state: string; className?: string }> = ({ state, className = '' }) => {
  const name = useContext(Lying);
  const [x0, y0, x1, y1] = PHOTOGRAPHS[name].states[state];
  return <img className={`held-part ${className}`} style={at([x0, y0, x1 - x0, y1 - y0])} src={picture(`${name}_${state}`)} alt="" draggable={false} />;
};

/** The same, but only what lies inside a shape: one key out of the picture in which all of them are down */
export const Cut: React.FC<{ state: string; shape: string | [number, number][]; className?: string }> = ({ state, shape, className = '' }) => {
  const name = useContext(Lying);
  const { states, cuts } = PHOTOGRAPHS[name];
  const [x0, y0, x1, y1] = states[state];
  return (
    <img
      className={`held-part ${className}`}
      style={{ ...at([x0, y0, x1 - x0, y1 - y0]), clipPath: polygon(typeof shape === 'string' ? cuts![shape] : shape, x0, y0) }}
      src={picture(`${name}_${state}`)}
      alt=""
      draggable={false}
    />
  );
};

/** Where the corners of a surface are seen, each moved out a little so that its shadow is inside too */
function outline({ size, move, turn }: Surface, grow: number): [number, number][] {
  const [a, b, c] = turn.map((deg) => (deg * Math.PI) / 180);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const px = sx * (size[0] / 2 + grow);
    const py = sy * (size[1] / 2 + grow);
    const x = px * Math.cos(c) - py * Math.sin(c);
    const y = px * Math.sin(c) + py * Math.cos(c);
    const across = x * Math.cos(b) + move[0];
    const depth = -x * Math.sin(b);
    const down = y * Math.cos(a) - depth * Math.sin(a) + move[1];
    const near = y * Math.sin(a) + depth * Math.cos(a) + move[2];
    const scale = plan.focal / (plan.focal - near);
    return [across * scale, down * scale];
  });
}

/** The same table without this one sheet on it */
export const Gone: React.FC<{ on: string }> = ({ on }) => {
  const name = useContext(Lying);
  return <img className="held-part" style={{ ...at([-100, -50, 200, 100]), clipPath: polygon(outline(PHOTOGRAPHS[name].prints[on], 2), -100, -50) }} src={picture(`${name}_bare`)} alt="" draggable={false} />;
};

/** Somebody went round it with the red pencil */
export const Ring: React.FC = () => (
  <svg className="red-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
    <path d="M13 26C3 12 38 2 63 3.500C92 5 101 17 94 26C86 38 38 39.500 18 34C5 30 3 21 11 14C19 8 34 5 50 5.500" />
  </svg>
);

/** The whole push button box, and the red cap on it, in the plane of its enamel plate */
const BUTTON_BOX: Box = [-12, -6.5, 33, 13];
const BUTTON_CAP: Box = [5.8, -12.5, 20, 20];

/** The red push button that means "this and no other" */
export const PushButton: React.FC<{
  onPush: () => void;
  testId: string;
  first?: boolean;
  disabled?: boolean;
  /** It stays down */
  down?: boolean;
  hold?: React.Ref<HTMLButtonElement>;
  children: string;
}> = ({ onPush, testId, first, disabled, down, hold, children }) => {
  const surface = PHOTOGRAPHS[useContext(Lying)].prints.button;
  return (
    <>
      <button
        ref={hold}
        type="button"
        className="held-push print"
        style={laid(surface, BUTTON_BOX)}
        aria-label={children}
        data-testid={testId}
        data-first={first || undefined}
        data-down={down || undefined}
        data-sound="off"
        disabled={disabled}
        onClick={() => {
          audioDirector.playStartButton();
          onPush();
        }}
      />
      <Other state="push" className="held-pushed" />
      <i className="held-glow print" style={laid(surface, BUTTON_CAP)} aria-hidden="true" />
      <Print on="button" className="held-plate">
        <span aria-hidden="true" data-long={children.length > (/[a-z]/i.test(children) ? 11 : 5) || undefined}>
          {children}
        </span>
      </Print>
    </>
  );
};

/** A sheet that hangs on a cord over the table: a leaf of the manual, a slip, the pause */
export const Hung: React.FC<React.PropsWithChildren<{ of: 'page' | 'slip'; body?: string } & React.HTMLAttributes<HTMLElement>>> = ({
  of,
  body = '',
  className = '',
  children,
  ...rest
}) => {
  const { box, prints } = PHOTOGRAPHS[of];
  return (
    <aside className={`hung ${className}`} style={{ '--w': prints.page.size[0], '--h': prints.page.size[1] } as React.CSSProperties} {...rest}>
      <Lying.Provider value={of}>
        <img className="held-part" style={at([box[0], box[1], box[2] - box[0], box[3] - box[1]])} src={picture(of)} alt="" draggable={false} />
        <Print on="page" className={body}>
          {children}
        </Print>
      </Lying.Provider>
    </aside>
  );
};

const kept: HTMLImageElement[] = [];

const get = (files: string[]) => {
  for (const file of files) {
    const image = new Image();
    image.src = `./assets/site/${file}`;
    kept.push(image);
  }
};
const filesOf = (name: string): string[] => {
  const { prints, states } = PHOTOGRAPHS[name];
  return [
    `held_${name}.webp`,
    ...Object.keys(states).map((state) => `held_${name}_${state}.webp`),
    ...Object.keys(prints).filter((on) => prints[on].bend > 0).map((on) => `bend_${name}_${on}.png`),
  ];
};

/**
 * There before the first of them is put down: the case files at once, for they are behind the first click of the main menu, and the
 * others when there is time. What a filter uses has to stay in memory, or the words would be late.
 */
export function fetchHeldPictures(): void {
  if (kept.length) return;
  get(['ink_edge.webp', 'ink_take.webp', ...filesOf('file')]);
  const others = Object.keys(PHOTOGRAPHS).filter((name) => name !== 'file').flatMap(filesOf);
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => get(others), { timeout: 4000 });
  else setTimeout(() => get(others), 1500);
}
