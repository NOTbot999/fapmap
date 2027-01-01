// Speed probe of the 3D view (docs/PLAN_JEDRO_ENGINA.md, step 0): the numbers every later step of the engine-core
// refactor is measured against ("before / after"). Loaded only in test mode (?test=1, view.js); outside it this file
// is never even loaded. Inside test mode it collects only between resetStats() and stopStats(): while off, the
// engine has no probe (engine.probe = null) and every wrapped method first checks one flag and passes through.
//
// What it measures (all times in real ms from performance.now(), never in frame counts):
//   frames     the interval between two engine loop runs (requestAnimationFrame: what the eye sees, including the
//              wait for the screen) and the work inside one run (ticks + drawing); p50/p95/p99/max, long frames
//              (interval > 50 ms, > 100 ms), and the work split by how many terrain patches that frame built
//   hooks      time per part of the frame: terrain (walk + builds), terrain_build (only the patch builds),
//              buildings, bridges, tunnels, trees, workshop, render (three.js render call), view (the view's whole
//              tick, which holds the parts above), mods (ticks the extensions registered), other (any other tick)
//   terrain    patches built (per second, peak second), patches built again after they were dropped, patches dropped
//   requests   every fetch of the page (bgFetch of web/shared/net.js goes through fetch too) and every height tile the
//              worker is asked for: total, the same URL more than once, the same URL while it was still on its way,
//              by group (image, tile, buildings, ways, tile2d, other); the shared queue's peak active / queued
//   imagery    images in the cache and their estimated MB, images never shown (never evictable), loads, the same image
//              loaded again, evicted, failed, and "forgotten": a patch on screen that showed its own image and now
//              shows a stand-in (an ancestor's image or none) again, with the time until its own came back
//   heights    height tiles by state, requests, the same tile asked again (refetch), evicted
//   gpu        renderer.info (geometries, textures, draw calls, triangles) and an estimate of the MB on the card
//   screen     the patches on screen now: own image, stand-in, bare (no image at all)
//   budget     the work scheduler (budget.js, step 2): screen frame time, build budget, fixed work, per part
//
// Contract:
//   const probe = installProbe(view)       view: the View3D (test mode); adds view.stats(), view.resetStats(),
//                                          view.stopStats(), view.screenState(), view.probe
//   probe.reset()   clears everything and starts collecting      probe.stop()   stops collecting
//   probe.segment(name)   frames, requests, builds and forgotten images are also counted under this name (flight legs)
//   probe.stats() -> plain JSON object (see the end of this file)       probe.screen() -> {shown, own, standIn, bare}
//   probe.label(name|null)   ticks the engine gets from now on are timed under this name (view.js: "mods" around the
//                            extensions' hooks)
// Pure parts (node tests, tests/test_perfprobe.py): summarise(xs), FrameLog, RequestLog, TextureWatch, groupOf(url)

const LONG_MS = 50, VERY_LONG_MS = 100;
const PAUSE_MS = 2000;               // longer: the page was not shown (minimised, covered), not a frame
const MAX_SAMPLES = 400000;

const now = () => performance.now();
const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

// {n, mean, p50, p95, p99, max} of a list of numbers (nearest rank); n = 0 gives nulls
export function summarise(xs) {
  const n = xs.length;
  if (!n) return { n: 0, mean: null, p50: null, p95: null, p99: null, max: null };
  const s = Float64Array.from(xs).sort();
  const at = (p) => s[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))];
  let sum = 0;
  for (const x of s) sum += x;
  return { n, mean: round(sum / n), p50: round(at(0.5)), p95: round(at(0.95)), p99: round(at(0.99)), max: round(s[n - 1]) };
}

// frames: interval between loop runs and the work inside one; a gap (the view was stopped, the page hidden) is not an
// interval, and an interval over PAUSE_MS is a pause (the browser stops the loop of a page it does not show), kept apart
export class FrameLog {
  constructor() { this.iv = []; this.ivBuilds = []; this.work = []; this.builds = []; this.pauses = []; this.prev = null; this.prevBuilds = 0; }
  gap() { this.prev = null; }
  add(t0, t1, builds = 0) {
    if (this.work.length >= MAX_SAMPLES) return;
    if (this.prev !== null) {
      const d = t0 - this.prev;
      if (d > PAUSE_MS) this.pauses.push(d);
      else { this.iv.push(d); this.ivBuilds.push(this.prevBuilds); }   // the interval holds the frame before it
    }
    this.prev = t0;
    this.prevBuilds = builds;
    this.work.push(t1 - t0);
    this.builds.push(builds);
  }
  stats() {
    const long = this.iv.filter((x) => x > LONG_MS).length, veryLong = this.iv.filter((x) => x > VERY_LONG_MS).length;
    const by = {};
    for (const [name, lo, hi] of [["0", 0, 0], ["1-2", 1, 2], ["3-4", 3, 4], ["5+", 5, 1e9]]) {
      const w = [];
      for (let i = 0; i < this.work.length; i++) if (this.builds[i] >= lo && this.builds[i] <= hi) w.push(this.work[i]);
      // the interval that follows a frame shows its cost (it runs from this frame's start to the next one's)
      let lg = 0;
      for (let i = 0; i < this.iv.length; i++) if (this.ivBuilds[i] >= lo && this.ivBuilds[i] <= hi && this.iv[i] > LONG_MS) lg++;
      by[name] = { frames: w.length, work: summarise(w), long50: lg };
    }
    const iv = summarise(this.iv);
    return { interval: iv, work: summarise(this.work), long50: long, long100: veryLong,
      pauses: this.pauses.length, pauseMs: round(this.pauses.reduce((a, b) => a + b, 0), 0),
      hz: iv.p50 ? round(1000 / iv.p50, 1) : null, byBuilds: by };
  }
}

// which part of the app a request belongs to
export function groupOf(url) {
  const p = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "");
  if (/^\/api\/terrain\/(ortho|drape)\b/.test(p)) return "image";
  if (/^\/api\/terrain\/tile\//.test(p)) return "tile";
  if (/^\/api\/terrain\/buildings\b/.test(p)) return "buildings";
  if (/^\/api\/terrain\/(bridges|tunnels)\b/.test(p)) return "ways";
  if (/^\/api\/layers\/tile\//.test(p)) return "tile2d";
  return "other";
}

// requests by URL: duplicates (asked before) and concurrent duplicates (asked while the same was still on its way)
export class RequestLog {
  constructor() { this.urls = new Map(); this.active = new Map(); this.total = 0; this.concurrentDup = 0; this.peakActive = 0; this.nActive = 0; this.polls = new Map(); }
  // the answer was "202 pending" (the server still works on it; web/shared/net.js asks again): the next ask of
  // this URL is a poll, counted apart from real repeats (step 1)
  pending(url) {
    const u = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "");
    this.polls.set(u, (this.polls.get(u) || 0) + 1);
  }
  // -> true when this URL was asked before
  add(url) {
    const u = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "");
    const n = (this.urls.get(u) || 0) + 1;
    this.urls.set(u, n);
    this.total++;
    return n > 1;
  }
  start(url) {
    const u = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "");
    const a = this.active.get(u) || 0;
    if (a > 0) this.concurrentDup++;
    this.active.set(u, a + 1);
    this.nActive++;
    if (this.nActive > this.peakActive) this.peakActive = this.nActive;
    return this.add(u);
  }
  done(url) {
    const u = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "");
    const a = this.active.get(u) || 0;
    if (a > 1) this.active.set(u, a - 1); else this.active.delete(u);
    this.nActive = Math.max(0, this.nActive - 1);
  }
  stats(top = 15) {
    const groups = {};
    let dupRequests = 0, dupUrls = 0, polls = 0, realDup = 0;
    for (const [u, n] of this.urls) {
      const g = groups[groupOf(u)] ||= { total: 0, unique: 0, dupRequests: 0, dupUrls: 0, polls: 0, realDup: 0 };
      g.total += n; g.unique++;
      if (n > 1) { g.dupRequests += n - 1; g.dupUrls++; dupRequests += n - 1; dupUrls++; }
      const pl = Math.min(this.polls.get(u) || 0, n - 1), real = Math.max(0, n - 1 - pl);
      g.polls += pl; g.realDup += real; polls += pl; realDup += real;
    }
    const worst = [...this.urls].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, top);
    return { total: this.total, unique: this.urls.size, dupRequests, dupUrls, pendingPolls: polls, realDup, concurrentDup: this.concurrentDup,
      peakActive: this.peakActive, byGroup: groups, top: worst };
  }
}

// patches on screen that lose their own image again ("forgotten") and the time until it comes back
export class TextureWatch {
  constructor() { this.reset(); }
  reset() { this.had = new Set(); this.lost = new Map(); this.forgotten = 0; this.restored = 0; this.restoreMs = []; }
  // one patch on screen this frame; own = it shows its own image; -> true when it just lost it
  see(key, own, t) {
    if (own) {
      this.had.add(key);
      const since = this.lost.get(key);
      if (since !== undefined) { this.lost.delete(key); this.restored++; this.restoreMs.push(t - since); }
      return false;
    }
    if (!this.had.has(key) || this.lost.has(key)) return false;
    this.lost.set(key, t);
    this.forgotten++;
    return true;
  }
  stats() { return { forgotten: this.forgotten, restored: this.restored, stillLost: this.lost.size, restoreMs: summarise(this.restoreMs) }; }
}

class HookTimes {
  constructor() { this.m = new Map(); }
  add(label, ms) {
    let h = this.m.get(label);
    if (!h) { h = { ms: 0, calls: 0, max: 0 }; this.m.set(label, h); }
    h.ms += ms; h.calls++;
    if (ms > h.max) h.max = ms;
  }
  stats(frames) {
    const out = {};
    for (const [k, h] of this.m) out[k] = { ms: round(h.ms, 1), calls: h.calls, maxMs: round(h.max), msPerFrame: frames ? round(h.ms / frames, 3) : null };
    return out;
  }
}

const SEG_KEYS = ["requests", "dupRequests", "builds", "forgotten", "imageLoads"];

class Probe {
  constructor(view) {
    this.v = view;
    this.on = false;
    this.tickLabel = null;
    this._clear();
    this._wrapAll();
    if (typeof document !== "undefined") {       // a hidden page's loop stops: not a long frame
      document.addEventListener("visibilitychange", () => { this.gap(); if (this.on && document.hidden) this.hiddenEvents++; });
    }
  }

  _clear() {
    this.t0 = now();
    this.frames = new FrameLog();
    this.hooks = new HookTimes();
    this.req = new RequestLog();
    this.tex = new TextureWatch();
    this.seg = "";
    this.segs = new Map();
    this.builds = 0;               // patch builds in the frame under way
    this.buildsTotal = 0;
    this.buildSeconds = new Map(); // whole second since reset -> builds
    this.builtKeys = new Set();
    this.rebuilds = 0;
    this.patchesDropped = 0;
    this.imageKeys = new Map();
    this.imageEvicted = 0;
    this.tileUrls = new Map();
    this.tilesEvicted = 0;
    this.peakQueued = 0;
    this.hiddenEvents = 0;
    this.gaps = 0;                 // the engine loop started again (the view was hidden, or the page)
    this.peakNetActive = 0;
    this.failed0 = this.v.imagery?.failures || 0;
    this.gen = this.v.imagery?.generation;
  }

  reset() {
    this._clear();
    this.on = true;
    this.v.eng.probe = this;
    return true;
  }

  stop() {
    this.on = false;
    if (this.v.eng.probe === this) this.v.eng.probe = null;
    return true;
  }

  label(name) { this.tickLabel = name || null; }

  segment(name) {
    this.seg = name || "";
    if (this.seg && !this.segs.has(this.seg)) {
      const s = { frames: new FrameLog(), t0: now(), t1: 0 };
      for (const k of SEG_KEYS) s[k] = 0;
      this.segs.set(this.seg, s);
    }
    for (const [k, s] of this.segs) if (k !== this.seg && !s.t1) s.t1 = now();
  }

  _count(key, n = 1) {
    const s = this.seg && this.segs.get(this.seg);
    if (s) s[key] += n;
  }

  // ------------------------------------------------------------------ called by the engine (engine.js _tick)
  frame(t0, t1) {
    this.frames.add(t0, t1, this.builds);
    const s = this.seg && this.segs.get(this.seg);
    if (s) s.frames.add(t0, t1, this.builds);
    this.builds = 0;
    const n = globalThis.__fapNet?.stats?.();
    if (n) {
      if (n.queued > this.peakQueued) this.peakQueued = n.queued;
      if (n.active > this.peakNetActive) this.peakNetActive = n.active;
    }
  }

  gap() {
    if (this.on) this.gaps++;
    this.frames.gap();
    for (const s of this.segs.values()) s.frames.gap();
  }

  // ------------------------------------------------------------------ wrapping (installed once, in test mode only)
  _time(obj, name, label, after = null) {
    const orig = obj?.[name];
    if (typeof orig !== "function") return;
    const P = this;
    obj[name] = function probed(...a) {
      if (!P.on) return orig.apply(this, a);
      const t = now();
      let r;
      try { r = orig.apply(this, a); } finally { P.hooks.add(label, now() - t); }
      if (after) after(r, a);
      return r;
    };
  }

  _wrapAll() {
    const v = this.v, eng = v.eng, P = this;
    this._time(v.terrain, "update", "terrain", () => this._watchTextures());
    this._time(v.terrain, "_build", "terrain_build", (r, [e0, n0, S]) => {
      if (!r || !r.isMesh) return;
      this.builds++; this.buildsTotal++; this._count("builds");
      const sec = Math.floor((now() - this.t0) / 1000);
      this.buildSeconds.set(sec, (this.buildSeconds.get(sec) || 0) + 1);
      const key = `${S}/${e0}/${n0}`;
      if (this.builtKeys.has(key)) this.rebuilds++; else this.builtKeys.add(key);
    });
    this._dropCount(v.terrain, "_evict", () => v.terrain.patches.size, (n) => { this.patchesDropped += n; });
    for (const [obj, label] of [[v.buildings, "buildings"], [v.bridges, "bridges"], [v.tunnels, "tunnels"],
      [v.trees, "trees"], [v.workshop, "workshop"], [v.rails, "rails"], [v.roads, "roads"], [v.landTex, "landtex"]]) this._time(obj, "update", label);
    this._time(eng.renderer, "render", "render");
    // ticks: those already there are "other"; later ones get the label view.js sets (probe.label: "view", "mods")
    eng.ticks = eng.ticks.map((fn) => this._tick(fn, "other"));
    const onTick = eng.onTick.bind(eng);
    eng.onTick = (fn, core) => onTick(this._tick(fn, this.tickLabel || "other"), core);
    // images: every load, the same image loaded again, evicted
    const load = v.imagery._load;
    v.imagery._load = function counted(key, ...rest) {
      if (P.on) {
        P._count("imageLoads");
        P.imageKeys.set(key, (P.imageKeys.get(key) || 0) + 1);
      }
      return load.call(this, key, ...rest);
    };
    this._dropCount(v.imagery, "evict", () => v.imagery.cache.size, (n) => { this.imageEvicted += n; });
    // height tiles: the worker is asked with {id, url}
    const w = v.tiles.worker, post = w.postMessage.bind(w);
    w.postMessage = (msg, ...rest) => {
      if (P.on && msg?.url) {
        const dup = P.req.add(msg.url);
        P.tileUrls.set(msg.url, (P.tileUrls.get(msg.url) || 0) + 1);
        P._count("requests");
        if (dup) P._count("dupRequests");
      }
      return post(msg, ...rest);
    };
    this._dropCount(v.tiles, "evict", () => v.tiles.tiles.size, (n) => { this.tilesEvicted += n; });
    // every fetch of the page (bgFetch looks fetch up on every call, so it comes here too)
    const f = globalThis.fetch;
    globalThis.fetch = function probedFetch(input, init) {
      if (!P.on) return f.call(this, input, init);
      const url = typeof input === "string" ? input : input?.url || String(input);
      const dup = P.req.start(url);
      P._count("requests");
      if (dup) P._count("dupRequests");
      const p = f.call(this, input, init);
      const done = () => P.req.done(url);
      p.then((r) => { done(); if (r?.status === 202) P.req.pending(url); }, done);
      return p;
    };
  }

  _tick(fn, name) {
    const P = this;
    return function probedTick(...a) {
      if (!P.on) return fn.apply(this, a);
      const t = now();
      try { return fn.apply(this, a); } finally { P.hooks.add(name, now() - t); }
    };
  }

  // obj[name]() drops entries: count how many (size before - size after)
  _dropCount(obj, name, size, add) {
    const orig = obj?.[name];
    if (typeof orig !== "function") return;
    const P = this;
    obj[name] = function counted(...a) {
      if (!P.on) return orig.apply(this, a);
      const before = size();
      const r = orig.apply(this, a);
      add(Math.max(0, before - size()));
      return r;
    };
  }

  _watchTextures() {
    const img = this.v.imagery;
    if (img.generation !== this.gen) { this.gen = img.generation; this.tex.reset(); }
    const t = now();
    for (const m of this.v.terrain.group.children) {
      const u = m.userData;
      if (this.tex.see(`${u.S}/${u.e0}/${u.n0}`, _from(m, this.v.terrain) === "own", t)) this._count("forgotten");
    }
  }

  // ------------------------------------------------------------------ reading
  screen() {
    const out = { shown: 0, own: 0, standIn: 0, bare: 0 };
    for (const m of this.v.terrain.group.children) {
      out.shown++;
      const f = _from(m, this.v.terrain);
      if (f === "own") out.own++; else if (f === null) out.bare++; else out.standIn++;
    }
    return out;
  }

  _gpu() {
    const v = this.v, r = v.eng.renderer, geos = new Set(), texs = new Set();
    const addMat = (mat) => {
      for (const mm of Array.isArray(mat) ? mat : [mat]) {
        if (!mm) continue;
        for (const k of ["map", "alphaMap", "normalMap", "emissiveMap"]) if (mm[k]?.isTexture) texs.add(mm[k].source || mm[k]);
        for (const u of Object.values(mm.uniforms || {})) if (u?.value?.isTexture) texs.add(u.value.source || u.value);
      }
    };
    v.eng.scene.traverse((o) => { if (o.geometry) geos.add(o.geometry); if (o.material) addMat(o.material); });
    for (const p of v.terrain.patches.values()) if (p.mesh) geos.add(p.mesh.geometry);   // built once: kept on the card
    let gBytes = 0, tBytes = 0;
    for (const g of geos) {
      for (const a of Object.values(g.attributes || {})) gBytes += a.array?.byteLength || 0;
      gBytes += g.index?.array?.byteLength || 0;
    }
    let neverShown = 0;
    for (const c of v.imagery.cache.values()) {
      if (c.shown === false || c.used === Infinity) { neverShown++; continue; }   // never drawn: not on the card
      texs.add(c.tex.source || c.tex);
    }
    for (const t of texs) {
      const im = t.data || t.image;
      const w = im?.width || 0, h = im?.height || 0;
      tBytes += w * h * 4 * (4 / 3);                                    // RGBA + mipmaps
    }
    const info = r.info;
    return { geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls,
      triangles: info.render.triangles, estMB: { geometry: round(gBytes / 2 ** 20, 1), texture: round(tBytes / 2 ** 20, 1),
        total: round((gBytes + tBytes) / 2 ** 20, 1) }, imagesNeverShown: neverShown };
  }

  _imagery() {
    const img = this.v.imagery;
    let bytes = 0, neverShown = 0;
    for (const c of img.cache.values()) {
      const im = c.tex.image;
      bytes += (im?.width || 0) * (im?.height || 0) * 4 * (4 / 3);
      if (c.shown === false || c.used === Infinity) neverShown++;
    }
    let loads = 0, reloads = 0, reloadedKeys = 0;
    for (const n of this.imageKeys.values()) { loads += n; if (n > 1) { reloads += n - 1; reloadedKeys++; } }
    return { images: img.cache.size, mb: round(bytes / 2 ** 20, 1), neverShown, loads, reloads, reloadedKeys,
      evicted: this.imageEvicted, failed: img.failures - this.failed0, inflight: img.inflight, ...this.tex.stats() };
  }

  _heights() {
    const t = this.v.tiles, by = {};
    for (const x of t.tiles.values()) by[x.state] = (by[x.state] || 0) + 1;
    let requests = 0, refetches = 0;
    for (const n of this.tileUrls.values()) { requests += n; if (n > 1) refetches += n - 1; }
    return { cached: t.tiles.size, byState: by, requests, refetches, evicted: this.tilesEvicted, inflight: t.inflight };
  }

  stats() {
    const elapsed = (now() - this.t0) / 1000, fs = this.frames.stats();
    const secs = [...this.buildSeconds.values()];
    const segments = {};
    for (const [k, s] of this.segs) {
      const f = s.frames.stats();
      segments[k] = { seconds: round(((s.t1 || now()) - s.t0) / 1000, 1), interval: f.interval, work: f.work,
        long50: f.long50, long100: f.long100, pauses: f.pauses };
      for (const key of SEG_KEYS) segments[k][key] = s[key];
    }
    const net = globalThis.__fapNet?.stats?.() || null;
    return {
      on: this.on, seconds: round(elapsed, 1), segment: this.seg,
      frames: { ...fs, count: this.frames.work.length, hiddenEvents: this.hiddenEvents, gaps: this.gaps },
      hooks: this.hooks.stats(this.frames.work.length),
      terrain: { builds: this.buildsTotal, buildsPerS: round(this.buildsTotal / Math.max(elapsed, 1e-3), 1),
        peakBuildsPerS: secs.length ? Math.max(...secs) : 0, rebuilds: this.rebuilds, patchesDropped: this.patchesDropped,
        patchesKept: this.v.terrain.patches.size, shown: this.v.terrain.group.children.length },
      requests: { ...this.req.stats(), peakQueued: this.peakQueued, peakNetActive: this.peakNetActive, net },
      imagery: this._imagery(),
      heights: this._heights(),
      gpu: this._gpu(),
      screen: this.screen(),
      segments,
      budget: this.v.eng.budget?.stats?.() || null,       // the frame's work scheduler (budget.js, step 2)
    };
  }
}

// what a terrain patch shows: "own", the stand-in's size ("4000", …) or null (bare: no image)
function _from(m, terrain) {
  if (m.material === terrain.baseMat) return null;
  const id = m.userData.img?.id;
  if (!id) return null;
  return id.split("|")[1] || null;
}

export function installProbe(view) {
  const probe = new Probe(view);
  Object.assign(view, {
    probe,
    stats: () => probe.stats(),
    resetStats: () => probe.reset(),
    stopStats: () => probe.stop(),
    screenState: () => probe.screen(),
  });
  return probe;
}
