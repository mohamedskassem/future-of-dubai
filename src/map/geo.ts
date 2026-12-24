/** Small-area geometry. Dubai is flat and compact, so metres east and north of a nearby point are accurate enough. */
export type LngLat = [number, number];
type XY = [number, number];

const RAD = Math.PI / 180, EARTH = 40_075_016.686;

export const mercator = ([lng, lat]: LngLat): XY => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / Math.PI) / 2];
export const unmercator = ([x, y]: XY): LngLat => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD)];
export const metresPerPixel = (lat: number, zoom: number) => (EARTH * Math.cos(lat * RAD)) / (512 * 2 ** zoom);

/** Metres east and north of a centre. */
export function toLocal(center: LngLat, p: LngLat): XY {
  return [((p[0] - center[0]) * RAD * 6_378_137) * Math.cos(center[1] * RAD), (p[1] - center[1]) * RAD * 6_378_137];
}
export function toLngLat(center: LngLat, [x, y]: XY): LngLat {
  return [center[0] + x / (RAD * 6_378_137 * Math.cos(center[1] * RAD)), center[1] + y / (RAD * 6_378_137)];
}
export const metres = (a: LngLat, b: LngLat) => Math.hypot(...toLocal(a, b));

/** How far a place is from a path, in metres. */
export function distanceTo(path: LngLat[], p: LngLat) {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = toLocal(p, path[i - 1]!), [bx, by] = toLocal(p, path[i]!), dx = bx - ax, dy = by - ay;
    const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * u, ay + dy * u));
  }
  return best;
}

/** A smooth curve through every one of some places, in order. */
export function through(points: LngLat[], steps = 14): LngLat[] {
  const out: LngLat[] = [], p = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < steps; k++) {
    const t = k / steps, a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2);
    out.push([0, 1].map((j) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t * t + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t * t * t)) as LngLat);
  }
  out.push(points.at(-1)!);
  return out;
}

/** A bowed line from one place to another, as origin-and-destination maps draw a trip. */
export function arc(a: LngLat, b: LngLat, bow = 0.22, steps = 10): LngLat[] {
  const k = Math.cos(a[1] * RAD), dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  const c: LngLat = [(a[0] + b[0]) / 2 - (dy * bow) / k, (a[1] + b[1]) / 2 + dx * bow];
  return Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]] as LngLat; });
}

/** A path you can ask for the point any number of metres along it. */
export class Path {
  readonly at: number[] = [0];
  constructor(readonly points: LngLat[]) {
    for (let i = 1; i < points.length; i++) this.at.push(this.at[i - 1]! + metres(points[i - 1]!, points[i]!));
  }
  get length() { return this.at.at(-1)!; }
  point(m: number): LngLat {
    const { at, points } = this, d = Math.max(0, Math.min(this.length, m));
    let i = 1;
    while (i < at.length - 1 && at[i]! < d) i++;
    const a = points[i - 1]!, b = points[i]!, span = at[i]! - at[i - 1]! || 1, u = (d - at[i - 1]!) / span;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  }
  /** Compass bearing of travel at a point along the path. */
  bearing(m: number) {
    const [x, y] = toLocal(this.point(m - 30), this.point(m + 30));
    return (Math.atan2(x, y) / RAD + 360) % 360;
  }
  /** The first `m` metres of the path. */
  first(m: number): LngLat[] {
    const out: LngLat[] = [];
    for (let i = 0; i < this.points.length && this.at[i]! < m; i++) out.push(this.points[i]!);
    out.push(this.point(m));
    return out.length > 1 ? out : [this.points[0]!, this.points[0]!];
  }
}
