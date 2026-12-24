import { vitalColor } from './vitalColor';

for (const [score, expected] of [
  [0, '#FF675C'], [10, '#FF675C'],
  [11, '#F6C958'], [30, '#F6C958'],
  [31, '#5DD9A2'], [50, '#5DD9A2'],
  [51, '#63B4FF'], [100, '#63B4FF'],
] as const) {
  if (vitalColor(score) !== expected) throw new Error(`Unexpected vital color at ${score}`);
}
console.log('OK — 8 vital color boundaries');
