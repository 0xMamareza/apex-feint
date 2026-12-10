// One arc-length parameterization feeds the mesh, cars, and broadcast map.
const KNOTS = [
  [-8, 29], [28, 29], [51, 20], [56, -4], [40, -26],
  [13, -32], [-8, -23], [-28, -29], [-53, -24], [-61, -4],
  [-53, 17], [-31, 28],
];
const wrap = p => ((p % 1) + 1) % 1;
function spline(t) {
  const u = wrap(t) * KNOTS.length, i = Math.floor(u), f = u - i;
  const k = n => KNOTS[(i + n + KNOTS.length) % KNOTS.length];
  const a = k(-1), b = k(0), c = k(1), d = k(2);
  return [0, 1].map(j => 0.5 * ((2 * b[j]) + (-a[j] + c[j]) * f +
    (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f +
    (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * f * f * f));
}
const samples = [{ point: spline(0), distance: 0 }];
for (let i = 1; i <= 2400; i++) {
  const point = spline(i / 2400), previous = samples[i - 1];
  samples.push({ point, distance: previous.distance + Math.hypot(point[0] - previous.point[0], point[1] - previous.point[1]) });
}
export const TRACK_LENGTH = samples.at(-1).distance;
export const TRACK_WIDTH = 10.4;
function center(progress) {
  const d = wrap(progress) * TRACK_LENGTH;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].distance < d) lo = mid; else hi = mid;
  }
  const a = samples[lo], b = samples[hi], f = (d - a.distance) / (b.distance - a.distance);
  return [a.point[0] + (b.point[0] - a.point[0]) * f, a.point[1] + (b.point[1] - a.point[1]) * f];
}
/** Lane is an offset in world metres, not an outcome-affecting simulation. */
export function trackPoint(progress, lane = 0) {
  const p = Number.isFinite(progress) ? progress : 0;
  const [x, z] = center(p), a = center(p - 0.0002), b = center(p + 0.0002);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length;
  return { x: x - tz * lane, z: z + tx * lane, tx, tz, heading: Math.atan2(-tz, tx) };
}
export function mapPoint(progress) {
  const { x, z } = trackPoint(progress);
  return [110 + x * 1.48, 73 + z * 1.48];
}
export const MAP_PATH = Array.from({ length: 321 }, (_, i) => {
  const [x, y] = mapPoint(i / 320);
  return `${i ? 'L' : 'M'}${x.toFixed(3)},${y.toFixed(3)}`;
}).join(' ') + ' Z';
