// "▶ Sonce v živo" (⛰ 3D teren → Višina → Sonce): the sun follows its real position for a simulated clock that runs
// at a chosen speed (1:1 = real time, faster, slower or backwards). No DOM and no three.js here: the view gives
// the light and the place, sunpanel.js draws the buttons; the logic is run in node by tests/test_sunpos.py.
//
// Speed buttons (the user's rule, I-1 answered 2026-12-11): +×2 / +×5 / +×10 / +×50 ADD their value, −×… subtract
// it, from the speed as it is: from 1:1 one click of +×10 gives ×11, two give ×21; five clicks of −×50 give −×249.
// A sum of exactly 0 skips to real time in the click's direction (±1). ×0.5 and ×0.2 are slow motion (the direction
// is kept); "1:1" goes back to real time.
//
// Contract:
//   addSpeed(speed, d) -> new speed      slowSpeed(speed, k) -> ±k       MAX_SPEED
//   updateEvery(speed) -> ms between sun updates (the sun moves ~0.05° per update; 33 ms … 20 s)
//   new SimClock(now = Date.now)  .at(): simulated ms  .set(ms)  .speed  .setSpeed(s)  .playing  .play()  .pause()
//   new SunPlay({ clock, place: () => {lat, lon}, light: ({azimuth, altitude, ms, lat, lon}) => void, onTick: (ms) => void })
//       .start() / .stop()   (re)starts the update timer while the clock plays; .update() applies the sun once

import { sunPosition } from "./sunpos.js";

export const MAX_SPEED = 10000;           // one day in under 9 s
export const STEPS = [2, 5, 10, 50];
export const SLOW = [0.5, 0.2];

export function addSpeed(speed, d) {
  const r = speed + d;                                         // 1:1 counts as 1: 1 + 10 = ×11
  if (r === 0) return d > 0 ? 1 : -1;                          // no standing still: real time, forwards or back
  return Math.max(-MAX_SPEED, Math.min(MAX_SPEED, r));
}

export function slowSpeed(speed, k) { return speed < 0 ? -k : k; }

// the sun turns 360° a day: 0.05° takes 12 s at 1:1, 0.24 s at ×50, 48 ms at ×250
export function updateEvery(speed) {
  const s = Math.abs(speed) || 1;
  return Math.max(33, Math.min(20000, (0.05 / 360) * 86400000 / s));
}

export class SimClock {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.t0 = now();       // simulated moment at wall time w0
    this.w0 = this.t0;
    this.speed = 1;
    this.playing = false;
  }

  at() { return this.playing ? this.t0 + (this.now() - this.w0) * this.speed : this.t0; }
  _rebase() { this.t0 = this.at(); this.w0 = this.now(); }
  set(ms) { this.t0 = ms; this.w0 = this.now(); }
  setSpeed(s) { this._rebase(); this.speed = s; }
  play() { if (!this.playing) { this.w0 = this.now(); this.playing = true; } }
  pause() { if (this.playing) { this._rebase(); this.playing = false; } }
}

export class SunPlay {
  constructor({ clock, place, light, onTick = () => {} }) {
    Object.assign(this, { clock, place, light, onTick });
    this._t = 0;
  }

  update() {
    const ms = this.clock.at(), p = this.place();
    if (p) {
      const s = sunPosition(ms, p.lat, p.lon);
      this.light({ azimuth: s.azimuth, altitude: s.altitude, ms, lat: p.lat, lon: p.lon });
    }
    this.onTick(ms);
  }

  start() {
    this.stop();
    this.update();
    if (!this.clock.playing) return;
    const loop = () => { this.update(); this._t = setTimeout(loop, updateEvery(this.clock.speed)); };
    this._t = setTimeout(loop, updateEvery(this.clock.speed));
  }

  stop() { clearTimeout(this._t); this._t = 0; }
}
