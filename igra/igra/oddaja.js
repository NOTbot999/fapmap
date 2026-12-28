// The game »Nariši Slovenijo«: a finished game is handed over to the common layer with one press, without an account and without a name. This is the only file of the game that sends anything, and a drawing goes
// only when the player presses the button for it. What the server takes is written in server/risbe/sprejem.js; the owner looks at every drawing before it joins the layer.
//
// Contract:
//   createOddaja(address, keys, {box, ask, now}) -> {cover, make, send, withdraw, all}      address: of the server, without / at its end; keys: all keys of the game; the rest is for the tests
//   cover() -> {key: how many drawings there are} | null      for plan(…, {counts}) in runde.js; null: nobody knows. It never fails, and it waits no longer than WAIT: who cannot wait that long does not
//   make({level, rounds}) -> {token, level, n, doc} | null      one game as it is sent (n: how many things); null: nothing was drawn
//   send(drawing) -> {how, words, kept}      how: "ok" | "later" (no answer, or not now: the same drawing may be sent again and is still one) | "no" (it is not taken) | "new" (it was withdrawn meanwhile; it has a new
//        token now and may be sent as a new one); words: what the server says about it, only text; kept: false when the browser does not let its token be kept, then it can be withdrawn only until the page is closed
//   all() -> [{token, day, level, n, sent}]      what was handed over from this browser, the newest first; sent false: it may have come there, nobody has said so
//   withdraw(token) -> bool      true: it is not on the server any more. One that is just being sent is waited for, so that it does not come there after it was taken back
//   dayOf(milliseconds) -> "2026-12-27", by the clock of the player
// The token is made here once for a drawing and is kept in this browser before the drawing goes: whoever has it can take the drawing back, also when the answer was lost.
import { refs } from "./runde.js?v=4b88b9fce5";
import { LIMIT, flat, kindOf, pairs, thin } from "../map/model.js?v=4b88b9fce5";

const PLACE = "fapmap.narisi.oddane", WAIT = 20000, BYTES = 95000, DAYS = 365;          // (the server takes 100 kB and knows a drawing for a year)
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""), newToken = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const idOf = async (token) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`risba ${token}`)))).slice(0, 24);
const TOKEN = /^[0-9a-f]{32}$/;
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function createOddaja(address, keys, { box = () => localStorage, ask = (...x) => fetch(...x), now = () => Date.now() } = {}) {
  const going = new Map();          // token -> its sending, while it lasts
  const here = new Map();          // what this page has sent and the browser does not let be kept
  const good = (x) => typeof x?.token === "string" && TOKEN.test(x.token), read = () => { try { const l = JSON.parse(box().getItem(PLACE)); return Array.isArray(l) ? l.filter(good) : []; } catch { return []; } };
  const keep = (l) => { try { if (l.length) box().setItem(PLACE, JSON.stringify(l)); else box().removeItem(PLACE); return true; } catch { return false; } };
  // (another tab may have added something: always read anew)
  const note = (x) => { const old = dayOf(now() - DAYS * 864e5), kept = keep([x, ...read().filter((y) => y.token !== x.token && String(y.day) >= old)]); if (kept) here.delete(x.token); else here.set(x.token, x); return kept; };
  const forget = (token) => { here.delete(token); const l = read(); if (l.some((x) => x.token === token)) keep(l.filter((x) => x.token !== token)); };
  // (the clock runs until the whole answer is read)
  async function call(path, how = {}) {
    const stop = new AbortController(), clock = setTimeout(() => stop.abort(), WAIT);
    try { const r = await ask(address + path, { ...how, credentials: "omit", signal: stop.signal }); return { status: r.status, doc: r.status === 204 ? null : await r.json().catch(() => null) }; } catch { return { status: 0, doc: null }; } finally { clearTimeout(clock); }
  }
  async function send(d) {
    const x = { token: d.token, day: dayOf(now()), level: d.level, n: d.n, sent: false }, kept = note(x);
    const { status, doc } = await call("/risba", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d.doc) }), words = typeof doc?.error === "string" ? doc.error.slice(0, 200) : "";
    if (status === 201) return note({ ...x, sent: true }), { how: "ok", words: "", kept };
    if (status === 409) { forget(d.token); d.token = d.doc.token = newToken(); return { how: "new", words, kept }; }
    if (status >= 400 && status < 500 && status !== 429 && status !== 408) { forget(d.token); return { how: "no", words, kept }; }
    return { how: "later", words, kept };
  }
  return {
    async cover() {
      const { status, doc } = await call("/pokritost"); if (status !== 200 || doc?.format !== "fapmap-narisi-pokritost" || doc.version !== 1 || typeof doc.n !== "object" || !doc.n) return null;
      return Object.fromEntries(keys.map((k) => [k, Object.hasOwn(doc.n, k) ? doc.n[k] : 0]).filter(([, n]) => Number.isInteger(n) && n > 0));
    },
    make({ level, rounds }) {
      const lines = (tol) => rounds.filter((x) => keys.includes(x.key)).map(({ key, strokes }) => {
        const dot = kindOf(key) === "point", l = dot ? strokes.slice(-1).map((q) => q.slice(0, 2)) : tol ? strokes.map((q) => flat(thin(pairs(q), tol))) : strokes;
        return [key, l.map((q) => q.map(Math.round)).filter((q) => q.length >= (dot ? 2 : 4)).slice(0, LIMIT.strokes)];
      }).filter(([, l]) => l.length), many = ([, l]) => l.reduce((n, q) => n + q.length / 2, 0);
      const doc = { format: "fapmap-narisi-risba", version: 1, token: newToken(), level, tasks: rounds.map((x) => x.key), things: {}, ref: refs() };
      // a border in many strokes may be more than the server takes: then the lines are made simpler. A scribble stays as long as it was: it is left out, before it spoils the good ones
      const out = new Set(); let fits = false;
      while (!fits) {
        let l = []; for (const tol of [0, 60, 120, 250]) { l = lines(tol).filter(([k]) => !out.has(k)); doc.things = Object.fromEntries(l); fits = l.reduce((n, x) => n + many(x), 0) <= LIMIT.points && new TextEncoder().encode(JSON.stringify(doc)).length <= BYTES; if (fits) break; }
        if (!fits) out.add(l.reduce((x, y) => (many(y) > many(x) ? y : x))[0]);
      }
      const n = Object.keys(doc.things).length; return n ? { token: doc.token, level, n, doc } : null;
    },
    send(d) { const t = d.token, p = send(d).finally(() => going.delete(t)); going.set(t, p); return p; },
    async withdraw(token) {
      await going.get(token)?.catch(() => null); let id; try { id = await idOf(token); } catch { return false; }          // (a page without https has no crypto.subtle)
      const { status } = await call(`/risba/${id}`, { method: "DELETE", headers: { "x-izbris": token } });
      if (status !== 204 && status !== 404) return false;
      forget(token); return true;
    },
    all: () => { const l = read(), there = new Set(l.map((x) => x.token)); return [...[...here.values()].reverse().filter((x) => !there.has(x.token)), ...l].map(({ token, day, level, n, sent }) => ({ token, day: String(day ?? ""), level: String(level ?? ""), n: Number(n) || 0, sent: !!sent })); },
  };
}
