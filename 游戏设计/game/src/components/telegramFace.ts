import type { LanguageMode } from '../engine/types';
import plan from '../data/heldPictures.json';
import { CJK, FACE, measure, wrap, type Face } from './typesetting';

/**
 * What the wire room does with this turn's telegram: a printed form, its boxes filled in with the typewriter, the message on
 * strips of paper that are glued across it, and the stamps. One hand draws it for the sheet on the table (scene/Telegram3D.tsx),
 * for the photograph you read it in (TelegramSheet.tsx) and for the last picture of the opening film, so all three are the same
 * sheet. Everything is measured in units of the photograph from the middle of the sheet, which is 104 wide and 78 high.
 */
export interface TelegramText {
  /** Changes with every new telegram */
  key: string;
  year: string;
  /** Country and turn, for the menu */
  place: string;
  /** Office of origin, and its town for the postmark */
  from: string;
  town: string;
  /** Number of the turn, of so many */
  turn: string;
  headline: string;
  headlineEn: string;
  body: string;
  bodyEn: string;
  /** The opponent, and what the pressure on him has to stay under */
  threat: string;
  marks: string;
}

/** A strip as it was photographed: where it lies, and the middle of the gap above it and below it in the picture */
interface Row {
  box: [left: number, middle: number, right: number, high: number];
  lean: number;
  steps: [first: number, step: number];
  above: [number, number][];
  below: [number, number][];
}
const SHEET = plan.pictures.wire;
export const SHEET_SIZE = SHEET.prints.page.size as [number, number];
const ROWS = SHEET.rows as unknown as Row[];

export interface Strip {
  row: number;
  text: string;
  size: number;
  /** Torn off here; without it the strip goes all the way */
  end: number | null;
}
interface Setting {
  strips: Strip[];
  /** Below the last strip */
  foot: number;
}

type Pen = CanvasRenderingContext2D;
const INK = { print: '#231710', typed: '#191c2b', mark: '#2a2833', red: '#96211a' } as const;

/** How far the first letter is from the end of a strip */
const PAD = 1.7;
const PRINTED_LEFT = -47;
/** The word TELEGRAM: the opening film ends close to it, so it stands in the same place in both languages */
const WORD_LEFT = -27.3;

const settings = new WeakMap<TelegramText, Partial<Record<LanguageMode, Setting>>>();

/** Which words come on which strip */
export function setTelegram(text: TelegramText, lang: LanguageMode): Setting {
  const known = settings.get(text) ?? {};
  settings.set(text, known);
  if (known[lang]) return known[lang];
  const en = lang === 'en';
  const room = (row: number) => ROWS[row].box[2] - ROWS[row].box[0] - 2 * PAD;
  const torn = (row: number, width: number) => {
    const end = ROWS[row].box[0] + PAD + width + 1.5;
    return end > ROWS[row].box[2] - 5 ? null : end;
  };
  const headline = en ? text.headlineEn.toUpperCase() : text.headline;
  const face: Face = en ? 'typed' : 'headline';
  const gap = en ? 0 : 0.1;
  const large = Math.min(en ? 4.7 : 5.1, (room(0) / Math.max(1, measure(headline, face, 1, gap))) * 0.99);
  const strips: Strip[] = [{ row: 0, text: headline, size: large, end: torn(0, measure(headline, face, large, gap)) }];

  const body = en ? text.bodyEn.toUpperCase() : text.body;
  const most = ROWS.length - 1;
  let size = 0;
  let lines: string[] = [];
  for (size of en ? [3.15, 3, 2.85, 2.7, 2.55] : [3.7, 3.55, 3.4, 3.2, 3]) {
    lines = wrap(body, 'typed', size, Math.min(...ROWS.slice(1).map((_, i) => room(i + 1))));
    if (lines.length <= most - (en ? 0 : 1)) break;
  }
  lines.slice(0, most).forEach((line, i) =>
    strips.push({ row: i + 1, text: line, size, end: i === lines.length - 1 ? torn(i + 1, measure(line, 'typed', size)) : null }),
  );
  const [, middle, , high] = ROWS[strips.length - 1].box;
  return (known[lang] = { strips, foot: middle + high / 2 });
}

/** The same strokes every time */
function dice(seed: number) {
  let state = (seed * 7919 + 13) >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

interface Hand {
  face: Face;
  size: number;
  gap?: number;
  align?: 'left' | 'center' | 'right';
  /** Struck letter by letter: none sits or prints quite like the one before */
  struck?: boolean;
}

/** One line of letters; `y` is the middle of a capital */
function write(pen: Pen, text: string, x: number, y: number, { face, size, gap = 0, align = 'left', struck = false }: Hand): void {
  pen.save();
  pen.translate(x, y);
  pen.scale(size / 100, size / 100);
  pen.font = FACE[face];
  pen.textBaseline = 'alphabetic';
  const foot = CJK.test(text) ? 37 : 33;
  if (!struck && !gap) {
    pen.textAlign = align;
    pen.fillText(text, 0, foot);
  } else {
    pen.textAlign = 'left';
    const wide = measure(text, face, 100, gap) - gap * 100;
    let at = align === 'left' ? 0 : align === 'center' ? -wide / 2 : -wide;
    const roll = struck ? dice(hash(text)) : null;
    const plain = pen.globalAlpha;
    for (const letter of text) {
      const down = roll ? (roll() - 0.5) * 4.4 : 0;
      if (roll) pen.globalAlpha = plain * (0.8 + 0.2 * roll());
      if (letter !== ' ') pen.fillText(letter, at + (roll ? (roll() - 0.5) * 2 : 0), foot + down);
      at += pen.measureText(letter).width + gap * 100;
    }
  }
  pen.restore();
}

/** The post office's device: a flash in a ring */
function drawDevice(pen: Pen, x: number, y: number): void {
  pen.save();
  pen.translate(x, y);
  for (const [radius, line] of [
    [4.1, 0.34],
    [3.45, 0.13],
  ]) {
    pen.lineWidth = line;
    pen.beginPath();
    pen.arc(0, 0, radius, 0, Math.PI * 2);
    pen.stroke();
  }
  pen.beginPath();
  for (const [px, py] of [[1.1, -2.9], [-1.5, 0.35], [-0.1, 0.35], [-1.2, 2.9], [1.5, -0.5], [0.1, -0.5]]) pen.lineTo(px, py);
  pen.closePath();
  pen.fill();
  pen.restore();
}

/** Large enough for its box, and no larger than `size` */
const fit = (text: string, face: Face, size: number, room: number) => Math.min(size, room / Math.max(0.01, measure(text, face, 1)));

/** The form, what is typed into it, and the message. `pen` measures in units from the sheet's middle. */
export function drawWords(pen: Pen, text: TelegramText, lang: LanguageMode): void {
  const en = lang === 'en';
  pen.save();
  pen.fillStyle = INK.print;
  pen.strokeStyle = INK.print;

  // Printed
  if (en) {
    drawDevice(pen, PRINTED_LEFT + 4.4, -33.4);
    write(pen, 'POST', PRINTED_LEFT + 10, -34.5, { face: 'print', size: 1.75, gap: 0.08 });
    write(pen, 'OFFICE', PRINTED_LEFT + 10, -31.9, { face: 'print', size: 1.75, gap: 0.08 });
  } else write(pen, '电报', PRINTED_LEFT, -33.2, { face: 'headline', size: 7.8, gap: 0.16 });
  write(pen, 'TELEGRAM', WORD_LEFT, -31.7, { face: 'heavy', size: 4.4, gap: 0.12 });
  const after = WORD_LEFT + measure('TELEGRAM', 'heavy', 4.4, 0.12) + 2.4;
  pen.fillRect(after - 0.6, -36.6, 0.14, 6.6);
  if (en) {
    write(pen, 'CENTRAL BANK', after + 1, -34.9, { face: 'print', size: 2.1, gap: 0.06 });
    write(pen, 'WIRE ROOM', after + 1, -31.8, { face: 'print', size: 2.1, gap: 0.06 });
  } else {
    write(pen, '中央银行电报室', after + 1, -34.9, { face: 'headline', size: 2.4, gap: 0.06 });
    write(pen, 'CENTRAL BANK WIRE ROOM', after + 1, -31.6, { face: 'print', size: 1.7, gap: 0.03 });
  }
  pen.fillRect(-48, -28.9, 96, 0.55);
  pen.fillRect(-48, -28, 96, 0.14);
  pen.fillRect(-48, -19.5, 96, 0.18);
  const columns = [-48, -28.5, 4, 16.5, 48];
  for (const x of columns.slice(1, -1)) pen.fillRect(x - 0.07, -28, 0.14, 8.5);
  const labels = en ? ['FROM', 'PERIOD', 'TURN', 'ALERT'] : ['发自', '时期', '回合', '警情'];
  const latin = ['From', 'Period', 'Turn', 'Alert'];
  labels.forEach((label, i) => {
    const x = columns[i] + 1;
    if (en) return write(pen, label, x, -26.5, { face: 'print', size: 1.75, gap: 0.08 });
    write(pen, label, x, -26.3, { face: 'headline', size: 2, gap: 0.06 });
    write(pen, latin[i], x + 5, -26.1, { face: 'print', size: 1.7 });
  });

  // Typed into the boxes
  pen.fillStyle = INK.typed;
  const typed = (value: string, i: number, y: number, size: number, room = columns[i + 1] - columns[i] - 2.4) =>
    write(pen, value, columns[i] + 1.4, y, { face: 'typed', size: fit(value, 'typed', size, room), struck: true });
  typed(text.from, 0, -22.1, 3.5);
  typed(text.year, 1, -22.1, 3.5);
  typed(text.turn, 2, -22.1, 3.7);
  typed(text.threat, 3, -23.8, 2.7);
  typed(text.marks, 3, -20.9, 2.35);

  // The message, on its strips
  const { strips, foot } = setTelegram(text, lang);
  for (const strip of strips) {
    const { box, lean } = ROWS[strip.row];
    pen.save();
    pen.rotate((lean * Math.PI) / 180);
    const headline = strip.row === 0 && !en;
    write(pen, strip.text, box[0] + PAD, box[1], { face: headline ? 'headline' : 'typed', size: strip.size, gap: headline ? 0.1 : 0, struck: true });
    pen.restore();
  }

  // The original below it, straight onto the form
  if (!en) {
    const size = 1.9;
    pen.globalAlpha = 0.86;
    wrap(`${text.headlineEn}. ${text.bodyEn}`, 'typed', size, 70)
      .slice(0, 6)
      .forEach((line, i) => write(pen, line, PRINTED_LEFT, foot + 3.4 + i * 2.55, { face: 'typed', size, struck: true }));
  }
  pen.restore();
}

/** Letters along an arc around the point (0, 0), their middle at the top or, read from outside in, at the bottom */
function writeRound(pen: Pen, text: string, radius: number, hand: Hand, bottom = false): void {
  const { face, size, gap = 0 } = hand;
  const wide = measure(text, face, size, gap) - gap * size;
  let at = -wide / 2;
  for (const letter of text) {
    const step = measure(letter, face, size);
    const turn = ((at + step / 2) / radius) * (bottom ? -1 : 1);
    pen.save();
    pen.rotate(turn);
    write(pen, letter, 0, bottom ? radius : -radius, { ...hand, gap: 0, align: 'center' });
    pen.restore();
    at += step + gap * size;
  }
}

/** The rubber stamps: the wire room's own, and somebody's opinion. On the photograph they get an ink of their own. */
export function drawStamps(pen: Pen, text: TelegramText, lang: LanguageMode): void {
  const en = lang === 'en';
  pen.save();
  pen.translate(38.6, -29.6);
  pen.rotate(0.16);
  pen.strokeStyle = pen.fillStyle = INK.mark;
  for (const [radius, line] of [
    [7.2, 0.42],
    [4.6, 0.24],
  ]) {
    pen.lineWidth = line;
    pen.beginPath();
    pen.arc(0, 0, radius, 0, Math.PI * 2);
    pen.stroke();
  }
  writeRound(pen, text.town.toUpperCase(), 5.9, { face: 'print', size: 1.75, gap: 0.1 });
  writeRound(pen, 'WIRE ROOM', 5.9, { face: 'print', size: 1.55, gap: 0.1 }, true);
  write(pen, text.year.match(/\d{4}/)?.[0] ?? 'EKON', 0, 0, { face: 'heavy', size: 3.4, align: 'center' });
  pen.restore();

  pen.save();
  pen.translate(35.6, 31.4);
  pen.rotate(-0.115);
  pen.strokeStyle = pen.fillStyle = INK.red;
  pen.lineWidth = 0.75;
  pen.strokeRect(-11.4, -4.9, 22.8, 9.8);
  pen.lineWidth = 0.26;
  pen.strokeRect(-10.4, -3.9, 20.8, 7.8);
  if (en) write(pen, 'URGENT', 0, 0, { face: 'heavy', size: 4.1, gap: 0.06, align: 'center' });
  else write(pen, '急电', 0, 0, { face: 'headline', size: 6.2, gap: 0.24, align: 'center' });
  pen.restore();
}

type Points = [number, number][];
/** How ragged a strip is where it was torn: from its upper edge to the lower */
const TEAR = [0.1, -0.16, 0.28, 0.02, 0.24, -0.22, 0.12, 0.3, -0.06];

/** Everything of the photographed strips that this telegram has no words for */
interface Rest {
  from: number;
  to: number;
  /** Where the first of them has been torn */
  end: number | null;
}
function rests(strips: Strip[]): Rest[] {
  const list: Rest[] = strips.flatMap(({ row, end }) => (end === null ? [] : [{ from: row, to: row, end }]));
  if (strips.length < ROWS.length) list.push({ from: strips.length, to: ROWS.length - 1, end: null });
  return list;
}

const along = ({ steps: [first, step] }: Row, line: Points, x: number): [number, number] => {
  const at = Math.min(line.length - 1.001, Math.max(0, (x - first) / step));
  const i = Math.floor(at);
  const [a, b] = [line[i], line[i + 1]];
  return [a[0] + (b[0] - a[0]) * (at - i), a[1] + (b[1] - a[1]) * (at - i)];
};

/** Their outlines in the photograph: there the same sheet without strips shows (`held_wire_bare`) */
export function bareInPicture(text: TelegramText, lang: LanguageMode): Points[] {
  return rests(setTelegram(text, lang).strips).map(({ from, to, end }) => {
    const [first, last] = [ROWS[from], ROWS[to]];
    if (end === null) return [...first.above, ...[...last.below].reverse()];
    const [a, b] = [along(first, first.above, end), along(first, first.below, end)];
    const edge = TEAR.map((out, i): [number, number] => {
      const t = i / (TEAR.length - 1);
      return [a[0] + (b[0] - a[0]) * t + out, a[1] + (b[1] - a[1]) * t];
    });
    const beyond = (line: Points) => line.filter((_, i) => first.steps[0] + i * first.steps[1] > end + 0.4);
    return [...edge, ...beyond(first.below), ...beyond(first.above).reverse()];
  });
}

/** The same on the sheet itself, from its middle */
export function bareOnSheet(text: TelegramText, lang: LanguageMode): Points[] {
  const down = ({ box, lean }: Row, x: number, side: -1 | 1) => box[1] + side * (box[3] / 2 + 0.4) + Math.tan((lean * Math.PI) / 180) * x;
  return rests(setTelegram(text, lang).strips).map(({ from, to, end }) => {
    const [first, last] = [ROWS[from], ROWS[to]];
    const right = 50;
    const left = end === null ? [[-50, down(first, -50, -1)], [-50, down(last, -50, 1)]] : TEAR.map((out, i) => [end + out, down(first, end, -1) + ((down(first, end, 1) - down(first, end, -1)) * i) / (TEAR.length - 1)]);
    return [...left, [right, down(last, right, 1)], [right, down(first, right, -1)]] as Points;
  });
}
