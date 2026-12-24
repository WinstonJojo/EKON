/** Sets type before it is printed: how wide words are, where lines break, and how large the letters can be. */
type Pen = CanvasRenderingContext2D;
const SERIF = '"Times New Roman", Times, "Songti SC", STSong, SimSun, serif';
const SONG = '"Songti SC", STSong, SimSun, "Noto Serif SC", serif';
const TYPED = '"Courier New", Courier, STFangsong, FangSong, "Songti SC", serif';
export const FACE = {
  typed: `bold 100px ${TYPED}`,
  headline: `900 100px ${SONG}`,
  print: `bold 100px ${SERIF}`,
  heavy: `900 100px ${SERIF}`,
} as const;
export type Face = keyof typeof FACE;
export const CJK = /[\u4e00-\u9fff]/;

let probe: Pen | null = null;
export function measure(text: string, face: Face, size: number, gap = 0): number {
  probe ??= document.createElement('canvas').getContext('2d');
  if (!probe) return text.length * size * 0.6;
  probe.font = FACE[face];
  return (probe.measureText(text).width / 100) * size + gap * size * [...text].length;
}

/** Breaks Chinese anywhere except before punctuation, English between words. */
export function wrap(text: string, face: Face, size: number, room: number): string[] {
  const chinese = CJK.test(text);
  const pieces = chinese ? (text.match(/[A-Za-z0-9.,%–-]+|[^A-Za-z0-9]/g) ?? []) : text.split(/(?<= )/);
  // Its punctuation may still follow the last letter
  const width = chinese ? room - size : room;
  const lines: string[] = [];
  let line = '';
  for (const piece of pieces) {
    if (line && measure((line + piece).trimEnd(), face, size) > width && !/^[，。、；：！？”》）]$/.test(piece)) {
      lines.push(line.trimEnd());
      line = piece.trimStart();
    } else line += piece;
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

export interface Column {
  wide: number;
  high: number;
  /** Line height, in letters */
  lead: number;
}
const fits = (text: string, size: number, { wide, high, lead }: Column) => wrap(text, 'print', size, wide).length * lead * size <= high;

/** The largest letters, between the two sizes, with which all of the text stays in its column */
export function sizeFor(texts: string[], column: Column, most: number, least: number): number {
  for (let size = most; size > least; size -= 0.05) if (texts.every((text) => fits(text, size, column))) return size;
  return least;
}

const SENTENCE = /[^。！？.!?]+(?:[.!?](?=\S)[^。！？.!?]*)*[。！？.!?”’)]*\s*/g;
export const sentences = (text: string): string[] => text.match(SENTENCE) ?? [text];

/** As much of a report as its column takes, and never half a sentence */
export function cutToFit(text: string, size: number, column: Column): string {
  const [first, ...rest] = sentences(text);
  let out = first;
  for (const next of rest) {
    if (!fits((out + next).trimEnd(), size, column)) break;
    out += next;
  }
  return out.trim();
}
