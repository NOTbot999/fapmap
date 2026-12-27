// One shared queue for background requests (user report 2026-12-11: "klik na i – nič, 30–60 s kasneje se naloži";
// views, menus and buttons lagged). The browser opens at most 6 connections to 127.0.0.1:<port>; the 3D images,
// buildings, bridges, tunnels, cadastre heights, first aid, map tiles … used to take all six, some for a minute
// (slow outside servers), so a click's own request (a view's module, /api/core/status, a save) waited in the
// browser's queue behind them. Every background loader goes through here: at most MAX at once, the most urgent
// (lowest priority number) first, so the other connections always stay free for what the user just clicked.
// Requests the user waits for (api.js, view modules, saves) never go through here.
//
// The server answers "202 {pending: true, retry_after}" when it fetches a slow outside source in the background
// (app/core/background.py); bgFetch then waits retry_after (without holding a slot) and asks again.
//
// Contract:
//   bgFetch(url, {priority = 5, group = "", signal, init, pending = true, maxWaitMs}) -> Promise<Response>
//        the body is read inside the slot (the connection is free when the promise resolves); 202 answers are
//        asked again until maxWaitMs (then the 202 response itself is returned)
//   api.bg(path, opts) (web/shared/api.js) -> the same as parsed JSON
//   bgSlot({priority, group, signal}) -> Promise<release()>   for loads that are not fetch (an <img> tile)
//   net.pause(group) / net.resume(group)   queued requests of a hidden view wait (running ones finish)
//   net.stats() -> {active, queued, max, done, pendingRetries}
//   new Scheduler({max, fetchFn, setTimer, limits}) for tests;  limits: {group: how many of it at once}

export const MAX_BACKGROUND = 4;          // of the browser's 6 connections; 2 always stay free for clicks
// Tiles the app draws from OpenStreetMap wait 20 s and more for it. They held all the slots and the orthophoto (0.3 s a tile)
// stayed grey at the edges (user's pictures, 25. 12. 2026): at most two at once, the rest of the map goes past them. The same for the DTK25
// sheets of GeoHub (map/d96tiles.js) and in Slovenija 3D for the flat map around the country (terrain3d/around.js): the terrain goes past it.
export const GROUP_MAX = { "map-slow": 2, around3d: 2 };
const RETRY_MIN_MS = 500, RETRY_MAX_MS = 15000;
const PENDING_MAX_WAIT_MS = 180000;
const NULL_BODY = new Set([101, 204, 205, 304]);

function abortError() {
  try { return new DOMException("aborted", "AbortError"); } catch { const e = new Error("aborted"); e.name = "AbortError"; return e; }
}

export class Scheduler {
  constructor({ max = MAX_BACKGROUND, fetchFn = null, setTimer = null, limits = GROUP_MAX } = {}) {
    this.max = max;
    this.limits = limits;
    this.running = {};                    // group -> how many of it run now (only the groups with a limit)
    this.fetchFn = fetchFn || ((...a) => globalThis.fetch(...a));   // looked up per call (tests replace fetch)
    this.setTimer = setTimer || ((fn, ms) => setTimeout(fn, ms));
    this.queue = [];
    this.active = 0;
    this.paused = new Set();
    this.seq = 0;
    this.done = 0;
    this.waiting = 0;                     // 202 answers waiting for their retry (they hold no slot)
  }

  // run(start) -> start's result; start() runs when a slot is free and the slot is held until it settles
  run(start, { priority = 5, group = "", signal = null } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const job = { start, priority: Number.isFinite(priority) ? priority : 5, group, signal, resolve, reject, seq: this.seq++ };
      if (signal) {
        job.onAbort = () => {
          const i = this.queue.indexOf(job);
          if (i >= 0) { this.queue.splice(i, 1); reject(abortError()); }
        };
        signal.addEventListener("abort", job.onAbort, { once: true });
      }
      this.queue.push(job);
      this._pump();
    });
  }

  _next() {
    let best = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const j = this.queue[i];
      if (this.paused.has(j.group) || (this.running[j.group] || 0) >= (this.limits[j.group] ?? Infinity)) continue;
      if (best < 0 || j.priority < this.queue[best].priority
          || (j.priority === this.queue[best].priority && j.seq < this.queue[best].seq)) best = i;
    }
    return best < 0 ? null : this.queue.splice(best, 1)[0];
  }

  _pump() {
    while (this.active < this.max) {
      const job = this._next();
      if (!job) return;
      if (job.signal && job.onAbort) job.signal.removeEventListener("abort", job.onAbort);
      if (job.signal?.aborted) { job.reject(abortError()); continue; }
      this.active++;
      if (job.group in this.limits) this.running[job.group] = (this.running[job.group] || 0) + 1;
      let p;
      try { p = Promise.resolve(job.start()); } catch (err) { p = Promise.reject(err); }
      p.then(job.resolve, job.reject).finally(() => { this.active--; this.done++; if (job.group in this.limits) this.running[job.group]--; this._pump(); });
    }
  }

  pause(group) { this.paused.add(group); }
  resume(group) { if (this.paused.delete(group)) this._pump(); }

  stats() {
    return { active: this.active, queued: this.queue.length, max: this.max, done: this.done, pendingRetries: this.waiting };
  }

  slot(opts = {}) {
    return new Promise((resolve, reject) => {
      this.run(() => new Promise((release) => resolve(release)), opts).catch(reject);
    });
  }

  async fetch(url, { priority = 5, group = "", signal = null, init = {}, pending = true, maxWaitMs = PENDING_MAX_WAIT_MS } = {}) {
    const t0 = Date.now();
    for (let attempt = 0; ; attempt++) {
      const res = await this.run(async () => {
        const r = await this.fetchFn(url, signal ? { ...init, signal } : init);
        return buffered(r);
      }, { priority, group, signal });
      if (!(pending && res.status === 202) || Date.now() - t0 > maxWaitMs) return res;
      let after = 2;
      try { after = Number((await res.clone().json())?.retry_after) || 2; } catch { /* default */ }
      const ms = Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, after * 1000 * (attempt > 3 ? 2 : 1)));
      this.waiting++;
      try {
        await new Promise((ok, no) => {
          const t = this.setTimer(ok, ms);
          signal?.addEventListener("abort", () => { clearTimeout(t); no(abortError()); }, { once: true });
        });
      } finally {
        this.waiting--;
      }
    }
  }
}

// the whole body read while the slot is held, so the connection is free when the caller gets the response
async function buffered(r) {
  if (typeof Response === "undefined" || !(r instanceof Response)) return r;       // a test's fake answer
  const body = NULL_BODY.has(r.status) ? null : await r.arrayBuffer();
  const out = new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
  try { Object.defineProperty(out, "url", { value: r.url }); } catch { /* read-only: fine */ }
  return out;
}

export const net = new Scheduler();
export const bgFetch = (url, opts) => net.fetch(url, opts);
export const bgSlot = (opts) => net.slot(opts);

if (typeof window !== "undefined") window.__fapNet = net;            // the browser self-test and perf checks
