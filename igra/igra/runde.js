// The game »Nariši Slovenijo«, its rounds (pure, tested in node): which things are asked, what may stand on the sheet beside them, what a round is worth.
// The same code runs in the app, on the site and later on the server, which counts a sent game again before it stands on the list for all.
//
// Contract:
//   open(doc) -> P      doc = podatki.json (tools/make_narisi_data.py). P.ask(id) {name, say, box} | P.may(id) | P.tip(id, i) {say, dots, ring} | P.truth(id) {key, line, fact}      each is read only when it is
//        asked for; the page asks for truth() at the end of a round. P.kind(id), P.border(), P.hills(), P.river(i), P.marks(), P.of(key) -> points | null (any true line, for the mod), P.keys()
//   plan(P, {seed, level, recent}) -> [id × ROUNDS]      one Slovenia: its border from afar and from near, rivers, mountains, places (GAMES[level]);      the same for the same seed; what was asked lately comes last, what an earlier round names, shows or draws is not asked
//   field(P, id, level) -> box | null      the part of the country the sheet is (null: all of it)
//   tipCost(level, i) -> what the hint i costs (0.15 = 15 %)
//   base(P, id, {level = "srednja", later}) -> {border: [points], rivers: [{line, name}], lakes: [points]}      what stands on every sheet, so that nobody is lost on it: the border of the country, the rivers and
//        the lakes, only not what is asked nor what runs along it. The rivers have names when the sheet is made larger (LEVELS.names times); name "": it is still to be asked
//   around(P, id, {seed, round, level, later}) -> a key of KARTE | null      the real map that stands around the field of this round (null: the sheet is the whole country)
//   aids(P, id, {seed, round, level, later: [id …]}) -> {hills: [points], rivers: [{name, line}], marks: [{kind, name, at}], box}      later = what is still to be asked in this game: it
//        is not named on the sheet before its round
//   tells(P, id, {level, later}, x) -> bool      x = {task, level} of the player's own map: would this earlier drawing give away what is asked now or later (then it is not shown for a while)
//   geometry(key, strokes, at) -> GeoJSON geometry | null      strokes as they are kept; at([e, n]) -> [lon, lat]
//   alike(a, b) -> bool      two names that say something about each other (Kočevje, the town and the municipality)
//   worth(P, id, level, strokes, tips) -> {key, hit, cover, mark, off, points}      strokes: [[e, n, e, n …] …] as they are kept (small(…)), tips = how many hints were used
//   small(points) -> [e, n …]      a stroke as it is kept and measured: whole metres, without the points a line does not need
//   recount(P, game) -> {points, rounds: [{points}]}      a kept game counted anew from its strokes alone
import { RIM } from "./karte.js?v=27f792428e";
import { flat, grade, joined, kindOf, length, nearest, pairs, resample, thin } from "../map/model.js?v=27f792428e";
import { FRAME } from "../map/paper.js?v=27f792428e";

export const TIPS = [0.15, 0.25];
// Three different games. lahka: a real map lies under the sheet and is drawn over (under), so everybody can do it and the drawings are good for a map of their own. srednja: a white field with the border, the rivers
// and some names on it. tezka: the outline of the country and one's own drawing, nothing else.
// ease: how far off is still right; field: the sheet is only the part around the thing; rivers: how many have names; marks: how many places; names: from what zoom on the other rivers have names; tip: how much of its price a hint costs
export const LEVELS = {
  lahka: { times: 1, ease: 1.6, under: true, field: true, rivers: 0, marks: 7, names: Infinity, tip: 1 / 3, maps: [] },
  srednja: { times: 1.5, ease: 1.2, field: true, rivers: 3, marks: 5, names: 1.5, tip: 1, maps: ["satelit", "relief", "dtk"] },
  tezka: { times: 2, ease: 1.2, field: false, rivers: 0, marks: 0, names: Infinity, tip: 1, maps: [] },
};
export const tipCost = (level, i) => Math.round(TIPS[i] * LEVELS[level].tip * 100) / 100;
// Every game draws one Slovenia: the whole border from afar, pieces of it from near (meja#; meja: a neighbour), then rivers, mountains and places. [kind of a thing, how hard 1–3]
export const ROUNDS = 10;
export const GAMES = {
  lahka: [["meja", 3], ["meja#", 1], ["reka", 1], ["reka", 1], ["reka", 2], ["gore", 1], ["vrh", 1], ["mesto", 1], ["mesto", 1], ["meja#", 1]],
  srednja: [["meja", 3], ["meja:", 2], ["reka", 1], ["reka", 2], ["gore", 1], ["vrh", 1], ["vrh", 2], ["mesto", 1], ["mesto", 2], ["meja#", 1]],
  tezka: [["meja", 3], ["meja:", 3], ["reka", 2], ["reka", 3], ["reka", 3], ["gore", 2], ["vrh", 2], ["vrh", 3], ["mesto", 2], ["mesto", 3]],
};
export const field = (P, id, level) => (LEVELS[level].field ? P.ask(id).box : null);

// ------------------------------------------------------------------ numbers that look random and are the same for the same seed
const hash = (text) => { let s = 2166136261; for (const b of new TextEncoder().encode(text)) s = Math.imul(s ^ b, 16777619) >>> 0; return s || 1; };
export function rng(seed) { let a = hash(String(seed)); return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shuffled = (list, r) => { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [l[i], l[k]] = [l[k], l[i]]; } return l; };

// ------------------------------------------------------------------ the data: texts and lines are written over with a key, so that no answer can be read by chance
function unseal(key, text) {
  const b = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); let s = hash(`fapmap·${key}`);
  for (let i = 0; i < b.length; i++) { s = (s ^ (s << 13)) >>> 0; s ^= s >>> 17; s = (s ^ (s << 5)) >>> 0; b[i] ^= s & 255; }
  return JSON.parse(new TextDecoder().decode(b));
}
const line = (q) => { const out = [[q[0], q[1]]]; for (let i = 2; i < q.length; i += 2) out.push([out.at(-1)[0] + q[i], out.at(-1)[1] + q[i + 1]]); return out; };
export function open(doc) {
  const by = new Map(doc.tasks.map((t) => [t.id, t])), kept = new Map(), once = (k, make) => { if (!kept.has(k)) kept.set(k, make()); return kept.get(k); };
  const truth = (id) => { const t = unseal(`${id}true`, by.get(id).true); return { ...t, line: line(t.line) }; };
  const keys = () => once("keys", () => new Map(doc.tasks.map((t) => [truth(t.id).key, t.id])));
  return {
    id: doc.id, version: doc.version, source: doc.source, tasks: doc.tasks, has: (id) => by.has(id), kind: (id) => by.get(id).kind,
    ask: (id) => unseal(`${id}ask`, by.get(id).ask), may: (id) => unseal(`${id}may`, by.get(id).may), tip: (id, i) => unseal(`${id}tip${i}`, by.get(id).tips[i]), truth,
    border: () => once("border", () => line(unseal("border", doc.border))), hills: () => once("hills", () => unseal("hills", doc.hills).map(line)),
    river: (i) => once(`river${i}`, () => { const r = unseal(`river${i}`, doc.rivers[i]); return { name: r.name, line: line(r.line) }; }),
    lakes: () => once("lakes", () => unseal("lakes", doc.lakes).map(([name, q]) => ({ name, line: line(q) }))),
    marks: () => once("marks", () => unseal("marks", doc.marks).map(([kind, name, e, n]) => ({ kind, name, at: [e, n] }))),
    keys: () => [...keys().keys()], of: (key) => { const id = keys().get(key); return id ? once(`of${id}`, () => truth(id).line) : null; },
  };
}

// ------------------------------------------------------------------ the rounds
const stems = (name) => name.split(/[ -]/).filter((w) => w.length > 3 || w[0] !== w[0]?.toLowerCase()).map((w) => w.slice(0, 3).toLowerCase()).filter((w) => w !== "jez" && w !== "mej");      // (as sounds_like in tools/make_narisi_data.py; »jezero« and »meja« say nothing)
export const alike = (a, b) => { const l = stems(b); return stems(a).some((w) => l.includes(w)); };
// the line of a thing (a ring closed, a point: null), and whether a line that stands on the sheet gives a good part of it away: Kolpa the border with Croatia, a municipality its neighbour
const KEPT = new WeakMap(), once = (P, k, make) => { if (!KEPT.has(P)) KEPT.set(P, new Map()); const m = KEPT.get(P); if (!m.has(k)) m.set(k, make()); return m.get(k); };
const outline = (P, id) => once(P, id, () => { const { key, line: l } = P.truth(id); return kindOf(key) === "point" ? null : kindOf(key) === "ring" ? [...l, l[0]] : l; });
const NEAR = 1000, boxOf = (l) => l.reduce((b, [e, n]) => [Math.min(b[0], e), Math.min(b[1], n), Math.max(b[2], e), Math.max(b[3], n)], [Infinity, Infinity, -Infinity, -Infinity]);
export function givesAway(shown, asked) {
  if (!shown || !asked) return false;
  const a = boxOf(shown), b = boxOf(asked); if (a[0] > b[2] + NEAR || b[0] > a[2] + NEAR || a[1] > b[3] + NEAR || b[1] > a[3] + NEAR) return false;
  const long = length(asked), parts = resample(asked, Math.min(300, Math.ceil(long / 700) + 2));
  return (parts.filter((p) => nearest(p, [shown]) < NEAR).length / parts.length) * long > Math.min(15000, 0.1 * long);
}
const inside = ([e, n], ring) => ring.reduce((is, a, i) => { const b = ring[(i + 1) % ring.length]; return (a[1] > n) !== (b[1] > n) && e < a[0] + ((b[0] - a[0]) * (n - a[1])) / (b[1] - a[1]) ? !is : is; }, false);
export function plan(P, { seed, level, recent = [] }) {
  const r = rng(`${seed}plan`), late = new Map(recent.map((id, i) => [id, 0.6 + 2.4 * (1 - i / recent.length)]).reverse()), out = [], game = GAMES[level];
  const of = (kind) => P.tasks.filter((t) => (kind === "meja" ? t.whole : !t.whole && t.kind === kind.replace(/[:#]/, "") && !!t.near === kind.endsWith("#")));
  const whole = new Set(P.tasks.filter((t) => t.whole).map((t) => t.id));
  // the names a round brings onto the sheet: the thing itself (at its end the true one is shown) and what its hints show. Two rounds that name each other do not come into one game
  const kept = new Map(), says = (id) => { if (!kept.has(id)) kept.set(id, [P.ask(id).name, ...TIPS.flatMap((_, i) => (P.tip(id, i).dots || []).map((d) => d[2]).filter(Boolean))]); return kept.get(id); };
  const of_ = (id) => (whole.has(id) ? null : outline(P, id));      // (the whole border holds its parts and is the first)
  const clash = (a, b) => says(a).some((x) => alike(x, says(b)[0])) || says(b).some((x) => alike(x, says(a)[0])) || givesAway(of_(a), of_(b)) || givesAway(of_(b), of_(a));
  // the kinds with few things choose first
  for (const i of game.map((_, k) => k).sort((a, b) => of(game[a][0]).length - of(game[b][0]).length || a - b)) {
    const [kind, tier] = game[i], used = out.filter(Boolean);
    // of the right difficulty and not asked lately: what was asked just now is farther away than another difficulty, what was asked long ago is not
    const far = (t) => Math.abs(t.tier - tier) + (late.get(t.id) ?? 0) + (used.some((x) => clash(x, t.id)) ? 5 : 0);
    out[i] = shuffled(of(kind).filter((t) => !used.includes(t.id)), r).map((t) => ({ id: t.id, far: far(t) })).sort((a, b) => a.far - b.far)[0].id;
  }
  return out;
}

export function base(P, id, { level = "srednja", later = [] } = {}) {
  if (LEVELS[level].under) return { border: [[...P.border(), P.border()[0]]], rivers: [], lakes: [] };          // (seen only until the real map comes, which has it all)
  const may = P.may(id), names = later.map((x) => P.ask(x).name), t = P.truth(id), name = (n) => (names.some((x) => alike(x, n)) || alike(P.ask(id).name, n) ? "" : n);
  // a part of the border is asked, or a river that runs along it (all of the Kolpa and the Sotla): only the rest of it stands there
  const rest = (wide) => once(P, `rest ${id}`, () => {
    const ring = P.border(), l = [...ring, ring[0]], out = [[]], along = l.filter((p) => nearest(p, [t.line]) < wide), river = P.kind(id) === "reka";
    // a river that only crosses the border: a gap there would tell where. And where one runs along it the gap is wider than the river, so that its ends are not told
    if (river && along.length < 12) return [l];
    const mine = l.map((p) => (river ? along.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 8000) : nearest(p, [t.line]) < wide));
    l.forEach((p, i) => { if (!mine[i]) out.at(-1).push(p); else if (out.at(-1).length) out.push([]); });
    if (out.length > 1 && !mine[0] && !mine.at(-1)) { const last = out.pop(); out[0] = [...last, ...out[0]]; }
    return out.filter((q) => q.length > 1 && (out.length === 1 || length(q) > 10000));          // (short pieces between two bends of the river would tell where it is)
  });
  const border = key_(P, id) === "meja" ? [] : P.kind(id) === "meja" ? rest(300) : P.kind(id) === "reka" ? rest(1500) : [[...P.border(), P.border()[0]]];
  if (!LEVELS[level].field) return { border, rivers: [], lakes: [] };
  return { border, rivers: may.reke.map(([i, cut]) => ({ line: cut ? line(cut) : P.river(i).line, name: name(P.river(i).name) })), lakes: may.jezera.map((i) => P.lakes()[i].line) };
}
const key_ = (P, id) => P.truth(id).key;
export function around(P, id, { seed, round, level, later = [] }) {
  const box = field(P, id, level), { maps } = LEVELS[level]; if (!box || !maps.length) return null;
  // a map with names around the field (karte.js shows RIM of it) does not name anything that comes later in the game
  const w = (box[2] - box[0]) * (RIM + 0.05), holds = (m, [e, n]) => e > box[0] - m && e < box[2] + m && n > box[1] - m && n < box[3] + m, middle = (l) => [l.reduce((a, p) => a + p[0], 0) / l.length, l.reduce((a, p) => a + p[1], 0) / l.length];
  const near = later.some((x) => P.kind(x) !== "meja" && [...P.truth(x).line, middle(P.truth(x).line)].some((p) => holds(w, p) && !holds(-0.05 * w, p))), from = hash(`${seed}map`) % maps.length;
  const all = maps.map((_, i) => maps[(from + round + i) % maps.length]);
  return (near && all.find((m) => m === "satelit" || m === "relief")) || all[0];
}

export function aids(P, id, { seed, round, level, later = [] }) {
  const r = rng(`${seed}aid${round}`), may = P.may(id), box = field(P, id, level), view = box || FRAME, L = LEVELS[level], most = L.marks || (key_(P, id) === "meja" ? 5 : 0);          // (before the border is drawn there would be nothing at all)
  const wide = view[2] - view[0], seen = ([e, n]) => e > view[0] && e < view[2] && n > view[1] && n < view[3];
  const names = later.map((x) => P.ask(x).name), open_ = (x) => !names.some((n) => alike(n, x.name)), ranges = later.filter((x) => P.kind(x) === "gore").map((x) => P.truth(x).line), told = (i, cut, l) => later.some((x) => once(P, `${i} ${cut ? id : ""} ${x}`, () => givesAway(l, outline(P, x))));
  let rivers = shuffled(may.reke, r).map(([i, cut]) => ({ i, name: P.river(i).name, cut, line: cut ? line(cut) : P.river(i).line })).filter((x) => open_(x) && x.line.some(seen) && !told(x.i, x.cut, x.line));
  if (!box) rivers = rivers.sort((a, b) => (a.i > 8) - (b.i > 8));              // over the whole country the big ones
  const marks = [], pool = [...shuffled(may.tocke, r).map((i) => P.marks()[i]), ...(may.svoje || []).map(([kind, name, e, n]) => ({ kind, name, at: [e, n] }))].filter(open_);
  const hills = may.gore && L.rivers && wide > 15000 ? P.hills().filter((p) => !ranges.some((t) => p.some((q) => inside(q, t)) || t.some((q) => inside(q, p)))) : [];
  for (const m of pool) if (marks.length < most && marks.every((x) => Math.hypot(x.at[0] - m.at[0], (x.at[1] - m.at[1]) * 1.6) > wide * 0.13)) marks.push(m);
  return { hills, rivers: rivers.slice(0, L.rivers).map(({ name, line: l }) => ({ name, line: l })), marks, box };
}

// ------------------------------------------------------------------ what a round is worth
// what was drawn over a map in an easy game is as good as the map: a river that runs along the asked border, and the border along the asked river, would show it
const beside = (P, border, river) => once(P, `beside ${border} ${river}`, () => P.truth(border).line.filter((p) => nearest(p, [P.truth(river).line]) < 1500).length >= 12);
export function tells(P, id, { level, later = [] }, x) {
  const kind = P.kind(id), old = P.kind(x.task);
  if (x.task === id || (kind === "meja" && old === "meja")) return true;          // (what is drawn now is not drawn over an older try)
  if (LEVELS[level].under) return false;
  if (later.includes(x.task)) return true;
  return !!LEVELS[x.level].under && ((kind === "reka" && old === "meja" && beside(P, x.task, id)) || (kind === "meja" && old === "reka" && beside(P, id, x.task)));
}
export function geometry(key, strokes, at) {
  const l = strokes.map(pairs), kind = kindOf(key);
  if (kind === "point") return l.at(-1)?.length ? { type: "Point", coordinates: at(l.at(-1)[0]) } : null;
  const ring = kind === "ring" && key !== "meja" ? joined(l) : [];
  if (ring.length > 2) {                                                         // closed, and the way round that the format asks for
    const turn = ring.reduce((s, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return s + x * v - u * y; }, 0), r = (turn < 0 ? [...ring].reverse() : ring).map(at);
    if (turn) return { type: "Polygon", coordinates: [[...r, r[0]]] };
  }
  const lines = l.filter((q) => q.length > 1).map((q) => q.map(at)); return lines.length ? { type: "MultiLineString", coordinates: lines } : null;
}

// a shore is as exact as its field is small; for the rest a smaller field is a help, not a stricter measure
const small_ = (key) => key.startsWith("breg:") || key.includes("#") || key === "meja:Slovenska obala";
export const small = (points) => flat(thin(points, 40));
export function worth(P, id, level, strokes, tips = 0) {
  const { key, line: truth } = P.truth(id), box = field(P, id, level), wide = box ? (box[2] - box[0]) / (FRAME[2] - FRAME[0]) : 1;
  const g = grade(key, strokes.map(pairs), truth, (kindOf(key) === "point" ? 3000 : 2500) * LEVELS[level].ease * (small_(key) ? Math.max(0.05, wide) : Math.sqrt(wide)));
  return { key, ...g, points: Math.round(g.mark * LEVELS[level].times * (1 - TIPS.slice(0, tips).reduce((s, _x, i) => s + tipCost(level, i), 0))) };
}
export function recount(P, game) {
  const rounds = game.rounds.map((x) => ({ points: P.has(x.task) ? worth(P, x.task, game.level, x.strokes, x.tips).points : 0 }));
  return { points: rounds.reduce((s, x) => s + x.points, 0), rounds };
}
