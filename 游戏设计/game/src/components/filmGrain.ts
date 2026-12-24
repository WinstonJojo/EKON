const SIZE = 192;
const pictures: Partial<Record<1 | 2, string>> = {};

/**
 * The grain of the table's film look (scene/fx/FilmGrade.tsx) as a tile for CSS: `url(...)`. Two pixels wide as on the table, or
 * one where there is small print under it.
 */
export function filmGrain(wide: 1 | 2 = 2): string {
  const made = pictures[wide];
  if (made !== undefined) return made;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return (pictures[wide] = '');
  const grains = ctx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y += wide) {
    for (let x = 0; x < SIZE; x += wide) {
      const v = Math.random();
      for (let at = 0; at < wide * wide; at++) {
        const i = ((y + Math.floor(at / wide)) * SIZE + x + (at % wide)) * 4;
        grains.data[i] = grains.data[i + 1] = grains.data[i + 2] = v < 0.5 ? 0 : 255;
        grains.data[i + 3] = Math.abs(v - 0.5) * 46;
      }
    }
  }
  ctx.putImageData(grains, 0, 0);
  return (pictures[wide] = `url(${canvas.toDataURL()})`);
}

const TOOTH = 256;
let rough: string | undefined;

/** Where chalk catches on the rough table and where it skips, as a mask for CSS: `url(...)` */
export function chalkTooth(): string {
  if (rough !== undefined) return rough;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TOOTH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return (rough = '');
  // Pressed harder here and softer there
  const CELLS = 16;
  const press = Array.from({ length: CELLS * CELLS }, Math.random);
  const pressed = (x: number, y: number) => press[(y % CELLS) * CELLS + (x % CELLS)];
  const step = TOOTH / CELLS;
  const tile = ctx.createImageData(TOOTH, TOOTH);
  for (let y = 0; y < TOOTH; y++) {
    for (let x = 0; x < TOOTH; x++) {
      const cx = Math.floor(x / step);
      const cy = Math.floor(y / step);
      const fx = (x % step) / step;
      const fy = (y % step) / step;
      const soft =
        (pressed(cx, cy) * (1 - fx) + pressed(cx + 1, cy) * fx) * (1 - fy) + (pressed(cx, cy + 1) * (1 - fx) + pressed(cx + 1, cy + 1) * fx) * fy;
      const skips = Math.random() < 0.1 + soft * 0.3;
      tile.data[(y * TOOTH + x) * 4 + 3] = skips ? 70 + Math.random() * 90 : 215 + Math.random() * 40;
    }
  }
  ctx.putImageData(tile, 0, 0);
  return (rough = `url(${canvas.toDataURL()})`);
}
