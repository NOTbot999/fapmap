// Keeps the running GPS recording of Sledi (tracks.js) in the user store, so a closed window, a reload or a crash loses at
// most the last seconds of a walk: the new points are written about every 10 s and when the page goes away. They are kept
// in parts of PART points (/api/store/trackrec/<recording id>.<part>), not among the tracks: only the last part is
// written again, and it is small enough (< 64 kB) for what the browser still sends after the page is gone.
//
// Contract: recordingStore({api, locks}) ->
//   keeper(id, pts, onError(e)) -> {changed(), flush(), remove(), ok()}   pts: the live array of the recording, points are only added
//                               onError once per row of failures (it is tried again); remove() also ends the keeping
//                               ok(): the last write went well
//   unfinished(own), open(id, own): own = the id of the recording this tab itself was making before its page was made anew. Nobody holds its lock, so it is not waited for, though the page
//                               could not say that it closes (a phone that throws a page away)
//   unfinished() -> {found: [{id, pts}], wait}   the recordings left behind; wait = ms until it is worth asking again (one
//                               may still run, or could not be read), 0 = nothing more to wait for
//   open(id) -> {id, pts} | null    read again: null = saved, thrown away or running in another window meanwhile
//   remove(id)
// Still running? The window that records writes the time to <recording id>.live every 10 s, also without new points (seen by
// every browser and the app's own window), and says so when it closes. After a crash nobody says so: the recording counts as
// left behind ALIVE_MS after the last sign (browsers slow the timers of a hidden page to one a minute). In the same browser
// the lock "fapmap-rec-<id>" also tells it. Parts deleted by somebody else meanwhile are written again.

import { sendLeaving } from "../shared/leaving.js";

const AREA = "/api/store/trackrec";
const LOCK = "fapmap-rec-";
const PART = 300;
export const EVERY_MS = 10000, ALIVE_MS = 150000;
const AGAIN_MS = 10000;                       // a recording that could not be read is asked for again

export function recordingStore({ api, locks = globalThis.navigator?.locks }) {
  const url = (id, k) => `${AREA}/${id}.${String(k).padStart(5, "0")}`;
  const part = (id, pts, k) => ({ format: "fapmap-recording", version: 1, id, part: k, pts: pts.slice(k * PART, (k + 1) * PART) });
  const keysOf = async (id) => ((await api.get(AREA)).keys || []).filter((k) => !id || k.startsWith(`${id}.`)).sort();

  async function running() {
    try { return new Set((await locks.query()).held.map((l) => l.name)); } catch { return null; }       // no locks here
  }

  const live = (id, at) => ({ format: "fapmap-recording-live", version: 1, id, at });
  // ms until a recording counts as left behind (0 = it is); keys: what is stored
  async function runsFor(id, keys, held, own) {
    if (held?.has(LOCK + id)) return ALIVE_MS;
    if (held && own === id) return 0;
    if (!keys.includes(`${id}.live`)) return 0;
    const at = (await api.get(`${AREA}/${id}.live?missing=null`))?.at || 0;
    return Math.max(0, ALIVE_MS - Math.abs(Date.now() - at));
  }

  async function read(id, keys) {
    const parts = await Promise.all(keys.filter((k) => !k.endsWith(".live")).map((k) => api.get(`${AREA}/${k}?missing=null`)));
    return { id, pts: parts.flatMap((d) => (Array.isArray(d?.pts) ? d.pts : [])).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) };
  }

  async function unfinished(own) {
    const keys = await keysOf(), held = await running();
    const found = [], waits = [];
    await Promise.all([...new Set(keys.map((k) => k.split(".")[0]))].map(async (id) => {
      try {
        const mine = keys.filter((k) => k.startsWith(`${id}.`)), ms = await runsFor(id, mine, held, own);
        if (ms) waits.push(ms); else found.push(await read(id, mine));
      } catch { waits.push(AGAIN_MS); }        // the others are still offered
    }));
    return { found, wait: waits.length ? Math.min(...waits) + 500 : 0 };
  }

  async function open(id, own) {
    const keys = await keysOf(id);
    return keys.length && !(await runsFor(id, keys, await running(), own)) ? read(id, keys) : null;
  }

  async function remove(id) { for (const k of await keysOf(id)) await api.del(`${AREA}/${k}`); }

  function keeper(id, pts, onError = () => {}) {
    let done = 0, last = 0, timer = null, busy = null, closed = false, failed = false, release = () => {};
    try { locks?.request(LOCK + id, { ifAvailable: true }, () => new Promise((r) => { release = r; }))?.catch(() => {}); } catch { /* no locks here */ }

    async function write() {
      const n = pts.length;
      try {
        await api.put(`${AREA}/${id}.live`, live(id, Date.now()));
        if (done) {
          const have = new Set(await keysOf(id));
          for (let k = 0; k * PART < done; k++) if (!have.has(url(id, k).slice(AREA.length + 1))) { done = k * PART; break; }
        }
        while (done < n) {
          const k = Math.floor(done / PART), d = part(id, pts, k);
          await api.put(url(id, k), d);
          done = k * PART + d.pts.length;
        }
        failed = false;
      } catch (e) {
        if (!failed && !closed) onError(e);
        failed = true;
      }
    }
    function flush() {
      clearTimeout(timer);
      timer = null;
      last = Date.now();
      return (busy ??= write().finally(() => { busy = null; later(); }));
    }
    function later() { if (!closed) timer ??= setTimeout(flush, Math.max(0, last + EVERY_MS - Date.now())); }

    const leave = () => {
      if (!pts.length) return;
      const send = (to, doc) => { sendLeaving(to, "PUT", doc).catch(() => {}); };
      send(`${AREA}/${id}.live`, live(id, 0));               // no longer running: offered at once
      for (let k = Math.floor(done / PART); done < pts.length && k * PART < pts.length; k++) send(url(id, k), part(id, pts, k));
    };
    globalThis.addEventListener?.("pagehide", leave);

    return {
      changed: later, flush, ok: () => !failed,
      // no more points, what is there is kept as a recording left behind
      async end() {
        clearTimeout(timer);
        globalThis.removeEventListener?.("pagehide", leave);
        await busy;
        await write();
        closed = true;
        clearTimeout(timer);
        if (pts.length) await api.put(`${AREA}/${id}.live`, live(id, 0)).catch(() => {});
        release();
      },
      async remove() {
        closed = true;
        clearTimeout(timer);
        globalThis.removeEventListener?.("pagehide", leave);
        await busy;
        try { await remove(id); } finally { release(); }
      },
    };
  }

  return { keeper, unfinished, open, remove };
}
