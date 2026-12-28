// The sun goes to a new place instead of jumping there (27. 12. 2026, user: »violent transition« between the Sonce slider and
// "▶ Sonce v živo"): the direction and the height glide together for GLIDE_MS, and all that follows from them (light, sky, fog)
// with them. No DOM and no three.js: the engine asks .at() once a frame; run in node by tests/test_sunglide.py.
//
// Contract:
//   const g = new SunGlide()                  g.on: is a glide running
//   g.to(shown, target, how, now) -> {az, alt} to draw now
//       shown, target: {az, alt} (degrees); how:
//         "glide"   a new place was chosen (▶, Zdaj, a date): glides when it is more than JUMP away, from what is shown now;
//                   asked again within DRAG_MS (a dragged clock, an hour being typed) a running glide goes on to the new place
//         "hand"    the Sonce slider: the direction is the hand's at once, only the height glides
//         "follow"  the running clock: a running glide gets the new target and ends when it would have, else at once
//         "jump"    at once, a running glide ends
//   g.at(now) -> {az, alt} of the running glide (g.on goes false with the last one, which is the target itself)
//   turn(a, b) -> the shorter way from azimuth a to b, -180 … 180

export const GLIDE_MS = 1400;
export const STEP_MS = 100;                    // a frame that came late moves it no further than this: never a jump on a slow computer
export const JUMP = 5;                       // degrees: less than this is a step of a dragged or running clock
export const DRAG_MS = 250;
export const DARK = -12;                     // lower than this the scene does not change: a glide does not waste time there
const ease = (t) => t * t * (3 - 2 * t);
const low = (alt) => Math.max(DARK, alt);
export const turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;

const far = (a, b) => Math.max(Math.abs(turn(a.az, b.az)), Math.abs(low(a.alt) - low(b.alt))) > JUMP;

export class SunGlide {
  constructor() { this.on = false; this.asked = -Infinity; }

  to(shown, target, how, now) {
    const old = this.target, dragged = now - this.asked < DRAG_MS, dark = low(target.alt) === DARK && low(shown.alt) === DARK;    // night to night: nothing to see
    const higher = (from) => Math.abs(low(target.alt) - low(from.alt)) > JUMP;
    this.target = target;
    if (how === "glide") this.asked = now;
    if (how === "jump") this.on = false;
    else if (!this.on) { if (how === "glide" ? !dark && far(shown, target) : how === "hand" && higher(shown)) this._start(shown, now); }
    else if (how === "glide" && dragged) this.done = Math.min(this.done, GLIDE_MS / 2);
    else if (how === "glide" ? far(old, target) : how === "hand" && higher(old)) this._start(shown, now);
    if (this.on && how === "hand") this.cur.az = target.az;
    return this.on ? this.at(now) : target;
  }

  _start(shown, now) { this.on = true; this.cur = { az: shown.az, alt: low(shown.alt) }; this.done = 0; this.last = now; }

  // each frame goes its part of the way that is left, so a target that changes on the way never makes a jump
  at(now) {
    const was = ease(this.done / GLIDE_MS), c = this.cur, b = this.target;
    this.done += Math.max(0, Math.min(STEP_MS, now - this.last));
    this.last = now;
    if (this.done >= GLIDE_MS) { this.on = false; return b; }
    const k = (ease(this.done / GLIDE_MS) - was) / (1 - was);
    this.cur = { az: c.az + turn(c.az, b.az) * k, alt: c.alt + (low(b.alt) - c.alt) * k };
    return this.cur;
  }
}
