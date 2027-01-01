// What the map and Slovenija 3D have in common: the blocks, their saving, the ground and the clock. One for the page, whichever view asks first.
//
// Contract:
//   const S = shared(api)          await S.ready
//   S.W (world.js);  S.list: Map(key -> [n, r, g, b, z]) every piece with blocks, also those that are not read yet
//   S.want(keys)                   reads these pieces (once);  S.on(fn(key, block)) -> off(): this piece has changed (block: only by this one) or was read; key null: the state
//   await S.piece(key) -> true when it is here (false: it could not be read, so nothing may be placed in it)
//   await S.ground(x, y) -> z | null (no terrain; S.troubled: it did not answer)     S.groundNow(x, y) -> the same at once, undefined while its tile is on the way;  S.tileAt(x, y) -> its 8 m tile
//   await S.act("put" | "paint" | "take", {x, y, z?, c}) -> null (done) or the reason (rules.js, "wait" = no block saved, "ground", "unread", "save" = the user folder does not take it)
//   S.clock() -> {n, left (ms), every};  S.every(ms);  S.started: false while the game's own record is not read yet;  S.me;  S.last -> {x, y, z} | null the last placed;  S.count -> blocks in all pieces
//   S.unsaved() -> true while something is not written yet;  S.failing: the last write did not succeed, it is tried again every 5 s;  await S.settled()
//   S.stop()                       the mod is switched off (saving goes on to its end)
import { keeper } from "/shared/modkit.js";
import { TileStore } from "/terrain3d/tiles.js";
import { PIECE, SIDE, cellOf, groundLevel, keyOf, pack, unpack } from "./grid.js";
import { createWorld } from "./world.js";
import { EVERY, left, mayPaint, mayPut, mayTake, settle, spend } from "./rules.js";

const KEY = /^-?\d+_-?\d+$/, ID = "slovenija-po-blokih", LEVEL = 3, WAIT = 15000;           // LEVEL 3 = 8 m: the heights that everybody has
let one = null;
export function shared(api) { return (one ||= make(api)); }

function make(api) {
  const W = createWorld(), list = new Map(), fns = new Set(), keeps = new Map(), reading = new Map(), owed = new Map(), sums = new Map();
  let game = null, index = null, clock = null, every = EVERY, me = "", last = null, tiles = null, begun = null, off = false, busy = null, retry = 0, troubled = false, failing = false, started = false;
  const tell = (key, b) => { for (const fn of [...fns]) try { fn(key, b); } catch (e) { console.error(ID, e); } };
  const keepOf = (key) => { if (!keeps.has(key)) keeps.set(key, keeper(api, ID, `kos-${key}`)); return keeps.get(key); };
  const fail = (on) => { if (failing !== on) { failing = on; tell(null); } };
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  // a document that is really read: nothing is ever made up in place of one that did not answer (the player would lose the name and with it the blocks)
  async function read(name) {
    for (let pause = 1000; !off; pause = Math.min(15000, pause * 2)) {
      const k = keeper(api, ID, name), doc = await k.load();
      if (k.ok()) return [k, doc];
      fail(true);
      await wait(pause);
    }
    return [null, {}];
  }
  const took = (g) => {
    every = Number.isFinite(g.every) && g.every >= 0 ? g.every : EVERY; clock = settle(g.clock, Date.now(), every); me = g.me;
    last = Array.isArray(g.last) && g.last.length === 3 && g.last.every(Number.isInteger) ? { x: g.last[0], y: g.last[1], z: g.last[2] } : null;
  };
  // what the game keeps is changed on what is stored now: two windows have one name and one saving
  const change = async (fn) => { let now = null; const ok = await game.update((g) => (now = fn(g))); if (ok) took(now); return ok; };
  const ready = (async () => {
    let doc;
    [game] = await read("igra");
    const name = `igralec-${Math.random().toString(36).slice(2, 10)}`;
    while (!off && !(await change((g) => ({ ...g, me: typeof g.me === "string" && g.me ? g.me : name, clock: settle(g.clock, Date.now(), Number.isFinite(g.every) && g.every >= 0 ? g.every : EVERY) })))) { fail(true); await wait(2000); }
    [index, doc] = await read("kosi");
    if (off) return;
    for (const [key, s] of Object.entries(doc.list || {})) if (KEY.test(key) && Array.isArray(s) && s.length === 5 && s.every(Number.isFinite) && !list.has(key)) list.set(key, s);
    started = true; fail(false); tell(null);
    mend();
  })();
  // pieces that are stored but not in the list (the page was closed between the two writes)
  async function mend() {
    let names = [];
    try { names = await api.get(`/api/store/${ID}`); } catch { return; }
    for (const n of Array.isArray(names) ? names : names?.keys || []) {
      const key = String(n).startsWith("kos-") ? String(n).slice(4) : "";
      if (KEY.test(key) && !list.has(key) && !off && await piece(key) && W.sum(key)) { sums.set(key, W.sum(key)); flush(); }
    }
  }

  function piece(key) {
    if (!reading.has(key)) reading.set(key, ready.then(async () => {
      const k = keepOf(key), doc = await k.load(), blocks = k.ok() ? unpack(doc, key) : null;
      if (!blocks) { keeps.delete(key); setTimeout(() => reading.delete(key), 5000); return false; }       // asked again later
      W.fill(key, blocks);
      note(key);
      tell(key);
      return true;
    }));
    return reading.get(key);
  }
  const note = (key) => { const s = W.sum(key); if (s) list.set(key, s); else list.delete(key); };

  // ---- the ground
  const store = () => {
    if (!tiles) { tiles = new TileStore(); begun = tiles.init().then((ok) => { if (ok === null) begun = null; return ok; }); }
    else if (!begun) begun = tiles.init().then((ok) => { if (ok === null) begun = null; return ok; });
    return tiles;
  };
  const tileAt = (x, y) => {
    const T = 1000 * 2 ** LEVEL, i = Math.floor(x / 10 / T), j = Math.floor(y / 10 / T), t = store().get(LEVEL, i, j);
    if (t.state === "missing") return null;
    // h0: the tile's own heights, when a mod (also this one) has changed the terrain
    return t.state === "ready" ? { E0: i * T, N1: (j + 1) * T, sp: 2 ** LEVEL, n: t.n, h: t.h0 || t.h } : undefined;
  };
  const groundNow = (x, y) => { const t = tileAt(x, y); return t ? groundLevel(t, x, y) : t; };
  async function ground(x, y) {
    for (const end = Date.now() + WAIT; Date.now() < end && !off;) {
      store();
      const ok = await begun;
      if (ok === false) return null;
      const z = ok ? groundNow(x, y) : undefined;
      if (z !== undefined) { troubled = false; return z; }
      await new Promise((r) => { setTimeout(r, ok ? 60 : 1000); });
    }
    troubled = true;
    return null;
  }

  // ---- saving: what was done is put on what is stored now, so a second window of the app loses nothing. A piece that cannot be written does not hold the others back
  const put = (V, jobs) => { for (const { what, b } of jobs) if (what === "take") V.take(b.x, b.y, b.z); else V.put(b); };
  const flush = () => (busy ||= owed.size || sums.size ? save() : null) || Promise.resolve();
  async function save() {
    const bad = new Set();
    try {
      for (let key; (key = [...owed.keys()].find((k) => !bad.has(k)));) {
        const jobs = owed.get(key), n = jobs.length;
        let all = null;
        const ok = await keepOf(key).update((doc) => {
          const V = createWorld(), was = unpack(doc, key);
          if (!was) throw new Error("unreadable piece");
          V.fill(key, was); put(V, jobs.slice(0, n));
          all = V;
          return pack(V.blocks(key));
        });
        if (!ok) { bad.add(key); continue; }
        jobs.splice(0, n);
        if (!jobs.length) owed.delete(key);
        sums.set(key, all.sum(key));
        // blocks of another window came with it
        if (all.sum(key)?.[0] !== (W.sum(key)?.[0] ?? undefined) && !jobs.length) { W.fill(key, all.blocks(key)); note(key); tell(key); }
      }
      if (sums.size) {
        const now = [...sums];
        const ok = await index.update((doc) => { const all = { ...(doc.list || {}) }; for (const [key, s] of now) if (s) all[key] = s; else delete all[key]; return { ...doc, list: all }; });
        if (ok) { for (const [key, s] of now) if (sums.get(key) === s) sums.delete(key); } else bad.add("kosi");
      }
      fail(bad.size > 0);
    } finally {
      busy = null;
      clearTimeout(retry);
      if ([...owed.keys()].some((k) => !bad.has(k)) || (sums.size && !bad.size)) flush(); else if (bad.size) retry = setTimeout(flush, 5000);
    }
  }
  const write = (what, b) => { const key = keyOf(b.x, b.y); if (!owed.has(key)) owed.set(key, []); owed.get(key).push({ what, b }); note(key); tell(key, b); flush(); };
  const leaving = (e) => { if (owed.size) e.preventDefault(); };      // closed while something is not written: the browser asks
  globalThis.addEventListener?.("beforeunload", leaving);

  // one at a time: two quick clicks never spend the same block
  let line = Promise.resolve();
  const act = (what, at) => { const p = line.then(() => doIt(what, at)); line = p.catch(() => {}); return p; };
  async function doIt(what, { x, y, z, c }) {
    if (!started) return "unread";
    // the block may stand on one in the piece beside
    const keys = [...new Set([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => keyOf(x + a, y + b)))];
    if ((await Promise.all(keys.map(piece))).includes(false)) return "unread";
    if (what === "take") {
      const no = mayTake(W, { x, y, z, me });
      if (no) return no;
      const b = W.get(x, y, z);
      W.take(x, y, z); write("take", b);
      return null;
    }
    const under = what === "paint" ? mayPaint(W, { x, y, me }) : null;
    if (typeof under === "string") return under;
    if (under && under.c === c) return "same";
    if (under) z = under.z;
    else {
      const g = await ground(x, y);
      if (g === null && troubled) return "ground";
      z ??= g;
      const no = mayPut(W, { x, y, z, ground: g });
      if (no) return no;
    }
    let paid = false;
    const ok = await change((g) => {
      const e = Number.isFinite(g.every) && g.every >= 0 ? g.every : EVERY, now = Date.now(), next = spend(g.clock, now, e);
      paid = !!next;
      return next ? { ...g, clock: next, last: [x, y, z] } : { ...g, clock: settle(g.clock, now, e) };
    });
    if (!ok) return "save";
    if (!paid) return "wait";
    const b = { x, y, z, c, w: me, t: Math.floor(Date.now() / 60000) };
    W.put(b); write("put", b);
    return null;
  }

  return { W, list, ready, piece, tell, ground, groundNow, tileAt, act, flush,
    want(keys) { for (const k of keys) if (list.has(k)) piece(k); },
    on(fn) { fns.add(fn); return () => fns.delete(fn); },
    clock() {
      const now = Date.now(), back = clock && clock.at > now;
      if (clock) clock = settle(clock, now, every);
      if (back) change((g) => ({ ...g, clock: settle(g.clock, now, every) }));     // the computer's clock was set back: it counts on from here
      return { n: clock ? clock.n : 0, left: clock ? left(clock, now, every) : 0, every }; },
    every: (ms) => (started ? change((g) => { const now = Date.now(); return { ...g, every: ms, clock: { n: settle(g.clock, now, Number.isFinite(g.every) ? g.every : EVERY).n, at: now } }; }) : Promise.resolve(false)),
    get me() { return me; }, get last() { return last; }, get troubled() { return troubled; }, get failing() { return failing; },
    get count() { let n = 0; for (const s of list.values()) n += s[0]; return n; },
    get started() { return started; }, unsaved: () => owed.size > 0, async settled() { await line; do await flush(); while (!failing && (owed.size || sums.size)); },
    stop() { off = true; globalThis.removeEventListener?.("beforeunload", leaving); clearTimeout(retry); fns.clear(); tiles?.dispose(); tiles = null; one = null; } };
}
export { PIECE, SIDE, cellOf, keyOf };
