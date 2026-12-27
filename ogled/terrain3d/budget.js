// The work scheduler of one frame (docs/PLAN_JEDRO_ENGINA.md, engine core step 2).
//
// Before: the terrain built 6 patches per frame whatever they cost (≈ 5 ms each → 30–40 ms frames), and buildings,
// bridges, rails, roads and the workshop all ran in the same frame every 250 ms. Now every frame has a time budget
// for building work: what is left of the frame after the fixed work (camera, terrain walk, drawing), measured. The
// terrain gets the first slice (holes and what is near on screen first), the other parts share the rest; what does
// not fit waits for the next frame. A part never waits forever: one unit of work always runs (terrain) or runs
// anyway after a while (the others).
//
// Contract:
//   const B = new FrameBudget()
//   B.begin(t0)            the engine, at the start of a loop run (performance.now())
//   B.end(t1, drew)        the engine, at its end: the frame's work is measured (fixed work = work - build work)
//   B.gap()                the loop stopped (hidden view): the next interval is not a frame
//   B.until(part) -> ms    the deadline (performance.now() time) for this part's work in this frame
//                          ("terrain": its slice of the budget; any other part: the end of the whole budget)
//   B.fits(part) -> bool   is there time left for one more run of this part (its cost as measured so far)?
//   B.spent(part, ms)      after a run: the time it took (for the frame total and the part's cost)
//   B.left() -> ms         time left of the whole build budget in this frame (may be < 0)
//   B.ms                   the build budget of this frame (ms);  B.frameMs  the screen's frame time (measured: the
//                          10th percentile of the last 61 loop intervals)
//   B.stats()              {frameMs, budgetMs, fixedMs, scale, parts: {name: {ms, runs, costMs, over}}}
// Pure: no DOM, no three.js (node tests: tests/test_budget.py).

const MIN_MS = 3;                    // always at least this much building per frame (loading must go on)
const MAX_MS = 12;                   // never more, even on a fast frame (a 30 Hz screen, an idle camera)
const TERRAIN_SHARE = 0.65;          // the terrain's slice of the budget …
const TERRAIN_MIN_MS = 2, TERRAIN_MAX_MS = 7;    // … within these bounds (≈ 4–6 patches at ~1 ms)
const MARGIN_MS = 1.5;               // the browser's own work in the frame (compositing, events)
const RING = 61;                     // frame intervals kept to measure the screen's frame time (median)

export class FrameBudget {
  constructor({ now = () => performance.now() } = {}) {
    this.now = now;
    this.frameMs = 1000 / 60;
    this.fixedMs = 6;                // the frame's work without building (decaying p90-ish: up fast, down slowly)
    this.scale = 1;                  // shrinks after a frame that missed the screen while building, grows back
    this.ms = this._budget();
    this.t0 = 0;
    this.used = 0;
    this.parts = new Map();
    this._iv = [];
    this._prev = null;
    this._built = 0;                 // build work of the previous frame (ms)
  }

  _budget() {
    return Math.max(MIN_MS, Math.min(MAX_MS, (this.frameMs - this.fixedMs - MARGIN_MS) * this.scale));
  }

  begin(t0 = this.now()) {
    if (this._prev !== null) {
      const d = t0 - this._prev;
      if (d > 0 && d < 250) {
        this._iv.push(d);
        if (this._iv.length > RING) this._iv.shift();
        // the screen's frame time: a low percentile of the intervals, not the median – frames slowed by building
        // must not make the budget bigger (60 Hz stays 16.7 ms while at least 1 frame in 10 is on time)
        if (this._iv.length >= 15) {
          const s = [...this._iv].sort((a, b) => a - b);
          this.frameMs = Math.max(4, Math.min(34, s[Math.floor(s.length * 0.1)]));
        }
        // the previous frame built and still missed the screen by half a frame: build less; otherwise come back
        if (this._built > 0.5 && d > this.frameMs * 1.5) this.scale = Math.max(0.35, this.scale * 0.8);
        else this.scale = Math.min(1, this.scale + 0.02);
      }
    }
    this._prev = t0;
    this.t0 = t0;
    this.used = 0;
    this.ms = this._budget();
    return this.ms;
  }

  end(t1 = this.now()) {
    const work = t1 - this.t0, fixed = Math.min(Math.max(0, work - this.used), this.frameMs * 1.25);
    // up fast, down slower; one spike (a shader compiled, a big first draw) counts at most 1.25 frames and fades in
    // a few frames, so it does not starve the building for long
    this.fixedMs += (fixed - this.fixedMs) * (fixed > this.fixedMs ? 0.3 : 0.1);
    this._built = this.used;
  }

  gap() { this._prev = null; }

  left() { return this.ms - this.used; }

  until(part) {
    if (part === "terrain") {
      const slice = Math.max(TERRAIN_MIN_MS, Math.min(TERRAIN_MAX_MS, this.ms * TERRAIN_SHARE));
      return this.now() + Math.max(0, Math.min(slice, this.ms - this.used));
    }
    return this.now() + Math.max(0, this.ms - this.used);
  }

  _part(name) {
    let p = this.parts.get(name);
    if (!p) { p = { ms: 0, runs: 0, cost: 0, over: 0 }; this.parts.set(name, p); }
    return p;
  }

  fits(part) {
    const p = this.parts.get(part);
    return this.ms - this.used >= (p ? p.cost : 0);
  }

  spent(part, ms) {
    const p = this._part(part);
    this.used += ms;
    p.ms += ms;
    p.runs++;
    if (this.used > this.ms) p.over++;
    // cost of one run: up at once, down slowly (a part whose runs are mostly cheap but sometimes build stays honest)
    p.cost = ms > p.cost ? ms : p.cost * 0.9 + ms * 0.1;
  }

  stats() {
    const parts = {};
    for (const [k, p] of this.parts) parts[k] = { ms: Math.round(p.ms), runs: p.runs, costMs: Math.round(p.cost * 100) / 100, over: p.over };
    const r = (x) => Math.round(x * 100) / 100;
    return { frameMs: r(this.frameMs), budgetMs: r(this.ms), fixedMs: r(this.fixedMs), scale: r(this.scale), parts };
  }
}
