// The game »Nariši Slovenijo«: a drawing inside a link (pure, tested in node). The link is the address of the game and, after #, the drawing: a browser never sends that part to a server.
//
// Contract:
//   written(things, {id, turn, room, keys}) -> {code, left}      things: [{key, strokes}] the best first, strokes as the game keeps them ([[e, n, e, n …] …]); room: how many characters the code may have.
//        The lines are made simpler until they fit, first those that take the most; what does not fit even then is left out, from the end (left = how many). Nothing that can be sent: code ""
//   read(code, keys) -> {id, turn, things: {key: strokes}} | null      code is from a stranger: only numbers come out of it and only things whose key the game knows (keys: all of them); null: not whole
//   newId() -> the number of a drawing (random, for one visit of the page; it says nothing about the player), so the same drawing is never counted twice.   turn: 0, 1 …, a later link of the same drawing has a higher one
//
// The code: base64url of bytes. 16 bits: check of the rest | 4 version | 48 id | turn + 1 | number of things | things: 24 bits of the key's hash, 3 the step of its net (STEPS), number of strokes |
// strokes: number of points, the first point on the net, then (more than one point) 4 bits k and the differences, each a Rice code with k. Numbers are Elias gamma codes. No text is in it.
import { LIMIT, kindOf, pairs, thin } from "../map/model.js?v=dbe1a6c3de";

// The longest link, address and all. Messenger takes 2000 characters in a message, a long SMS is ten parts of 153 (1530): documentation of Meta and Twilio, read on 27 Dec 2026. The code has only
// letters, digits, - and _, so an SMS stays in the small alphabet
export const LONGEST = 1500;
const VERSION = 1, CORNER = [300000, -40000], STEPS = [10, 20, 40, 80, 160, 320, 640, 1280], FINE = Array.from({ length: 22 }, (_, i) => 1.2 ** i), MOST = 4000;
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const hash = (bytes) => { let s = 2166136261; for (const b of bytes) s = Math.imul(s ^ b, 16777619) >>> 0; return s; };
export const short = (key) => hash(new TextEncoder().encode(key)) >>> 8;
const check = (bytes) => { const s = hash(bytes); return (s ^ (s >>> 16)) & 0xffff; };
export const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
const zigzag = (d) => (d < 0 ? -2 * d - 1 : 2 * d), back = (z) => (z % 2 ? -(z + 1) / 2 : z / 2);

function pen() {
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(Math.floor(v / 2 ** i) % 2); };
  return { put, count(v) { const n = Math.floor(Math.log2(v)); put(0, n); put(v, n + 1); }, rice(v, k) { for (let i = v >> k; i > 0; i--) bits.push(1); bits.push(0); put(v % 2 ** k, k); }, bits };
}
function eye(bytes) {
  let at = 0; const all = bytes.length * 8, bit = () => { if (at >= all) throw new Error("short"); const b = (bytes[at >> 3] >> (7 - (at & 7))) & 1; at++; return b; }, take = (n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + bit(); return v; };
  return { take, count() { let n = 0; while (!bit()) if (++n > 14) throw new Error("count"); return 2 ** n + take(n); }, rice(k) { let q = 0; while (bit()) q++; return q * 2 ** k + take(k); }, end() { if (all - at > 7 || take(all - at)) throw new Error("end"); } };
}

// a thing on its net, as bits: what is small has a finer one, a stroke of which only a dot would be left is not needed; null: nothing is left of it
function cut({ key, strokes }, f) {
  const l = strokes.map(pairs), all = l.flat(), e = all.map((p) => p[0]), n = all.map((p) => p[1]), wide = Math.max(Math.max(...e) - Math.min(...e), Math.max(...n) - Math.min(...n)), dot = kindOf(key) === "point";
  const tol = dot ? 40 : Math.max(STEPS[0], Math.min(wide / 8, 10 * FINE[f] * Math.sqrt(wide / 1000))), s = Math.max(0, STEPS.findLastIndex((x) => x <= tol));
  const net = (p) => p.map((v, i) => Math.round((v - CORNER[i]) / STEPS[s]));
  const drawn = (dot ? l.slice(-1).map((q) => q.slice(0, 1)) : l).map((q) => thin(q, tol).map(net).filter((p, i, m) => !i || p[0] !== m[i - 1][0] || p[1] !== m[i - 1][1])).filter((q) => q.length > (dot ? 0 : 1));
  if (!drawn.length) return null;
  const w = pen(); w.put(short(key), 24); w.put(s, 3); w.count(drawn.length);
  for (const q of drawn) {
    w.count(q.length); for (const v of q[0]) w.put(v, 16 - s);
    if (q.length < 2) continue;
    const d = q.slice(1).flatMap((p, i) => [zigzag(p[0] - q[i][0]), zigzag(p[1] - q[i][1])]), cost = (k) => d.reduce((a, v) => a + (v >> k) + 1 + k, 0); let k = 0; for (let i = 1; i < 16; i++) if (cost(i) < cost(k)) k = i;
    w.put(k, 4); for (const v of d) w.rice(v, k);
  }
  return { f, bits: w.bits, dear: dot ? 0 : w.bits.length / Math.sqrt(wide) };          // dear: how much it takes for its size
}
function code(list, { id, turn }) {
  const w = pen(); w.put(VERSION, 4); w.put(parseInt(id, 16), 48); w.count(Math.min(16000, turn) + 1); w.count(list.length);
  const bits = w.bits.concat(...list.map((x) => x.bits)); while (bits.length % 8) bits.push(0);
  const body = Uint8Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(8 * i, 8 * i + 8).reduce((a, b) => 2 * a + b, 0)), sum = check(body);
  return text(Uint8Array.of(sum >> 8, sum & 255, ...body));
}
const text = (bytes) => { let out = ""; for (let i = 0; i < bytes.length; i += 3) { const v = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0), n = Math.min(3, bytes.length - i) + 1; for (let k = 0; k < n; k++) out += ABC[(v >> (18 - 6 * k)) & 63]; } return out; };
function untext(s) {
  if (typeof s !== "string" || s.length < 16 || s.length > MOST || !/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) return null;
  const out = []; for (let i = 0; i < s.length; i += 4) { const q = [...s.slice(i, i + 4)].map((c) => ABC.indexOf(c)), v = q.reduce((a, b, k) => a | (b << (18 - 6 * k)), 0); for (let k = 0; k < q.length - 1; k++) out.push((v >> (16 - 8 * k)) & 255); }
  return Uint8Array.from(out);
}

export function written(things, { id, turn = 0, room = LONGEST }) {
  const last = FINE.length - 1, free = Math.floor((room * 6) / 8) * 8 - 16 - 110, all = (l) => l.reduce((n, x) => n + x.bits.length, 0);          // free: bits for the things (110: the most that the head takes)
  let list = things.map((x) => ({ x, ...cut(x, 0) })).filter((x) => x.bits);
  // when not even the simplest lines fit, a scribble that takes much of the room is left out first, before it spoils the good ones
  if (list.length > 1 && all(list) > free && all(list.map((t) => cut(t.x, last) || t)) > free) { const calm = list.filter((t) => t.bits.length < free / 4 || (cut(t.x, last)?.bits.length ?? 0) < free / 4); if (calm.length) list = calm; }
  while (list.length && all(list) > free) {
    // the one that takes the most for its size is made simpler first; when none can be, the worst one goes
    let most = null; for (const t of list) if (t.f < last && t.dear && (!most || t.dear > most.dear)) most = t;
    const next = most && cut(most.x, most.f + 1);
    if (next) Object.assign(most, next); else list = list.filter((t) => t !== (most || list.at(-1)));
  }
  return { code: list.length ? code(list, { id, turn }) : "", left: things.length - list.length };
}

export function read(sent, keys) {
  try {
    const bytes = untext(sent); if (!bytes) return null;
    const body = bytes.slice(2); if (check(body) !== bytes[0] * 256 + bytes[1]) return null;
    const r = eye(body), known = new Map(keys.map((k) => [short(k), k])), things = {}, met = new Set(); if (r.take(4) !== VERSION) return null;
    const id = r.take(48).toString(16).padStart(12, "0"), turn = r.count() - 1, many = r.count(); let points = 0;
    if (many > LIMIT.things) return null;
    for (let i = 0; i < many; i++) {
      const h = r.take(24), s = r.take(3), n = r.count(), strokes = [], key = known.get(h), dot = key && kindOf(key) === "point";
      if (met.has(h) || n > LIMIT.strokes) return null; met.add(h);
      for (let j = 0; j < n; j++) {
        const m = r.count(); points += m; if (points > LIMIT.points) return null;
        let p = [r.take(16 - s), r.take(16 - s)]; const q = [p], k = m > 1 ? r.take(4) : 0;
        for (let x = 1; x < m; x++) q.push((p = [p[0] + back(r.rice(k)), p[1] + back(r.rice(k))]));
        strokes.push(q.flatMap((c) => c.map((v, a) => v * STEPS[s] + CORNER[a])));
        if (key && (dot ? n > 1 || m > 1 : m < 2)) return null;
      }
      if (key) things[key] = strokes;          // (a thing of a newer game is passed over)
    }
    r.end();
    return Object.keys(things).length ? { id, turn, things } : null;
  } catch { return null; }
}
