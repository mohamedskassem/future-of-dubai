import { mercator, metresPerPixel, toLocal, unmercator, type LngLat } from './geo';
import type { Padding, Pose, Stage } from './stage';

const smooth = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** Zoom at which a width and height in metres fit the free part of the screen, seen from above. */
export function zoomToFit(lat: number, metres: [number, number], view: [number, number], pad: Padding) {
  const px = [Math.max(80, view[0] - pad.left - pad.right), Math.max(80, view[1] - pad.top - pad.bottom)];
  const mpp = Math.max(metres[0] / px[0]!, metres[1] / px[1]!);
  return Math.log2(metresPerPixel(lat, 0) / mpp);
}

/** A view from above that holds every one of some places in the free part of the screen. */
export function frameOf(points: LngLat[], view: [number, number], pad: Padding, tightest = 15.5): Pose {
  const lng = points.map((p) => p[0]), lat = points.map((p) => p[1]);
  const sw: LngLat = [Math.min(...lng), Math.min(...lat)], ne: LngLat = [Math.max(...lng), Math.max(...lat)];
  const center: LngLat = [(sw[0] + ne[0]) / 2, (sw[1] + ne[1]) / 2], [w, h] = toLocal(sw, ne);
  return { center, zoom: Math.min(tightest, zoomToFit(center[1], [w * 1.12, h * 1.12], view, pad)), pitch: 0, bearing: 0 };
}

/** A flight between two poses that rises just enough to keep the ground speed comfortable. */
export function flight(a: Pose, b: Pose) {
  const p = mercator(a.center), q = mercator(b.center);
  const low = Math.min(a.zoom, b.zoom);
  const screens = (Math.hypot(q[0] - p[0], q[1] - p[1]) * 512 * 2 ** low) / 1200;
  const rise = Math.max(0, Math.log2(screens * 0.9));
  const spin = turn(a.bearing, b.bearing);
  return (t: number): Pose => {
    const u = smooth(Math.min(1, Math.max(0, t)));
    return {
      center: unmercator([mix(p[0], q[0], u), mix(p[1], q[1], u)]),
      zoom: mix(a.zoom, b.zoom, u) - rise * Math.sin(Math.PI * u) ** 2,
      pitch: mix(a.pitch, b.pitch, u),
      bearing: a.bearing + spin * u,
    };
  };
}

/** One camera, never cut. It chases a moving target on a critically damped spring, so any move can be interrupted. */
export class Director {
  padding: Padding = { top: 0, bottom: 0, left: 0, right: 0 };
  /** True while the visitor has the camera. */
  free = false;
  onFree: (free: boolean) => void = () => {};

  private shot: (t: number) => Pose;
  private seconds = 1;
  private t = 1;
  private now: number[];
  private speed = [0, 0, 0, 0, 0];

  constructor(private stage: Stage, start: Pose, private calm: boolean) {
    this.shot = () => start;
    this.now = this.vector(start);
  }

  private vector(p: Pose) { return [...mercator(p.center), p.zoom, p.pitch, p.bearing]; }
  pose(): Pose { const [x, y, zoom, pitch, bearing] = this.now as [number, number, number, number, number]; return { center: unmercator([x, y]), zoom, pitch, bearing }; }

  /** True until the camera is nearly where it is going. */
  get travelling() { return !this.free && this.t < 0.88; }

  /** Move to a pose from wherever the camera is now. */
  to(pose: Pose, seconds: number) { this.play(flight(this.pose(), pose), seconds); }
  /** Join something that moves, and stay with it. */
  track(live: () => Pose, seconds: number) {
    const start = this.pose();
    this.play((t) => (t >= 1 ? live() : flight(start, live())(t)), seconds);
  }
  private play(shot: (t: number) => Pose, seconds: number) {
    this.shot = shot;
    this.seconds = seconds;
    this.t = this.calm ? 1 : 0;
    if (this.calm && !this.free) this.settle();
  }
  private settle() {
    this.now = this.vector(this.shot(1));
    this.speed.fill(0);
    this.apply();
  }

  /** The visitor takes the camera. */
  release() {
    if (this.free) return;
    this.free = true;
    this.stage.follow(true);
    this.onFree(true);
  }
  /** One tap brings the story's camera back. */
  take() {
    if (!this.free) return;
    this.free = false;
    this.stage.follow(false);
    this.now = this.vector(this.stage.seen());
    this.speed.fill(0);
    this.onFree(false);
    if (this.calm) this.settle();
  }

  update(dt: number) {
    this.t = Math.min(1, this.t + dt / this.seconds);
    if (this.free) return;
    const target = this.vector(this.shot(this.t));
    const omega = 5.5;
    this.now = this.now.map((x, i) => {
      const goal = i === 4 ? x + turn(x, target[4]!) : target[i]!;
      const d = x - goal, v = this.speed[i]!, e = Math.exp(-omega * dt), k = (v + omega * d) * dt;
      this.speed[i] = (v - omega * k) * e;
      return goal + (d + k) * e;
    });
    this.apply();
  }

  private apply() { this.stage.jumpTo({ ...this.pose(), padding: this.padding }); }
}
