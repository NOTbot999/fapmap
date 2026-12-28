// The game »Nariši Slovenijo«, its rounds (pure, tested in node): which things are asked, what may stand on the sheet beside them, what a round is worth.
// The same code runs in the app, on the site and later on the server, which counts a sent game again before it stands on the list for all.
//
// Contract:
//   open(doc) -> P      doc = podatki.json (tools/make_narisi_data.py). P.ask(id) {name, say, box} | P.may(id) | P.tip(id, i) {say, dots, ring} | P.truth(id) {key, line, fact}      each is read only when it is
//        asked for; the page asks for truth() at the end of a round. P.kind(id), P.border(), P.hills(), P.many (rivers), P.river(i), P.marks(), P.of(key) -> points | null (any true line, for the mod), P.keys(), P.named(key) -> its name
//   plan(P, {seed, level, recent, counts}) -> [id × ROUNDS]      one Slovenia: its border from afar and from near, rivers, mountains, places (GAMES[level]);      what was asked lately comes last, what an earlier round names, shows or draws is not asked.
//        counts: {key: how many drawings there are} from the server (oddaja.js cover()): what has the fewest comes first. null: one of the games in vrsta.js. The same for the same seed only with the same recent and counts, so who sends a game sends its tasks too
//   field(P, id, level) -> box | null      the part of the country where the thing is (a frame on the sheet; null: it is not said, or the thing is everywhere)
//   FIXED -> [{name, at} × 5]      the points by which drawings are laid over each other: only in what is saved;   refs(at) -> {name: at([e, n])}      the same for a file;   fieldOf(P, id) -> which part of the country a thing is in
//   tipCost(level, i) -> what the hint i costs (0.15 = 15 %)
//   base(P, id, {level = "srednja", later}) -> {border: [points], rivers: [{line, name}], lakes: [points]}      what stands on every sheet, so that nobody is lost on it: the border of the country, the rivers and
//        the lakes, only not what is asked nor what runs along it (a place or a peak: all of them, without names). The rivers have names when the sheet is made larger (LEVELS.names times); name "": it is still to be asked
//   around(P, id, {seed, round, level, later}) -> a key of KARTE | null      the real map that stands around the field of this round (null: the sheet is the whole country)
//   aids(P, id, {seed, round, level, later: [id …]}) -> {hills: [points], rivers: [{name, line}], marks: [{kind, name, at}], dots: [{kind, at}], box}      later = what is still to be asked in this game: it
//        is not named on the sheet before its round
//   tells(P, id, {later}, x) -> bool      x = {task, level} of the player's own map: would this earlier drawing give away what is asked now or later (then it is not shown for a while)
//   geometry(key, strokes, at) -> GeoJSON geometry | null      strokes as they are kept; at([e, n]) -> [lon, lat]
//   alike(a, b) -> bool      two names that say something about each other (Kočevje, the town and the municipality)
//   worth(P, id, level, strokes, tips) -> {key, hit, cover, mark, off, points}      strokes: [[e, n, e, n …] …] as they are kept (small(…)), tips = how many hints were used
//   small(points) -> [e, n …]      a stroke as it is kept and measured: whole metres, without the points a line does not need
//   recount(P, game) -> {points, rounds: [{points}]}      a kept game counted anew from its strokes alone
import { RIM } from "./karte.js?v=4b88b9fce5";
import { DATA, ROWS } from "./vrsta.js?v=4b88b9fce5";
import { flat, grade, joined, kindOf, length, nearest, pairs, resample, thin } from "../map/model.js?v=4b88b9fce5";
import { FRAME } from "../map/paper.js?v=4b88b9fce5";

export const TIPS = [0.15, 0.25];
// Three different games. lahka: a real map lies under the sheet and is drawn over (under), without names and without the border, so everybody can do it and the drawings are good for a map of their own. srednja: a white field with the border, the rivers
// and some names on it. tezka: the outline of the country, a few towns anywhere in it and one's own drawing. The sheet is the same in all of them: the whole country.
// tier: how hard the things are that it would like to ask (1 well known – 3 hardly; what has fewer drawings still comes first, so all the levels together ask every thing equally often: what is known to the first two, the rest to tezka); ease: how far off is still right; field: a frame on the sheet says in which part of the country the thing is; rivers: how many have names; marks: how many places; names: from what zoom on the other rivers have names; tip: how much of its price a hint costs
export const LEVELS = {
  lahka: { tier: 1.5, times: 1, ease: 1.6, under: ["nema", "satelit", "relief"], field: true, rivers: 0, marks: 7, names: Infinity, tip: 1 / 3, maps: [] },
  srednja: { tier: 1.5, times: 1.5, ease: 1.2, field: true, rivers: 3, marks: 5, names: 1.5, tip: 1, maps: ["satelit", "relief", "dtk"] },
  tezka: { tier: 2.5, times: 2, ease: 1.2, field: false, rivers: 0, marks: 5, names: Infinity, tip: 1, maps: [] },
};
export const tipCost = (level, i) => Math.round(TIPS[i] * LEVELS[level].tip * 100) / 100;
// Every game draws one Slovenia: the whole border from afar, pieces of it from near (meja#; meja: a neighbour), then rivers, mountains and places.
export const ROUNDS = 10;
export const GAMES = {
  lahka: ["meja", "meja#", "reka", "reka", "mesto", "gore", "vrh", "mesto", "mesto", "meja#"],
  srednja: ["meja", "meja:", "reka", "reka", "gore", "vrh", "mesto", "mesto", "mesto", "meja#"],
  tezka: ["meja", "meja:", "reka", "reka", "mesto", "gore", "vrh", "mesto", "mesto", "vrh"],
};
const GAMES_ALL = new Set(["meja", "reka", "gore", "vrh", "mesto"]);
// Five points of every saved picture and file, always the same (user, 27 Dec 2026: »točke so za tebe in mene, da jih potem samo porovnamo«): drawings of different people are laid over each other by them. The player does not see them
export const FIXED = [["Bled", 431528, 136909], ["Ljubljana", 461843, 101255], ["Koper", 400871, 46125], ["Celje", 520185, 121104], ["Velenje", 508852, 135515]].map(([name, e, n]) => ({ name, at: [e, n] }));
export const refs = (at = (p) => p) => Object.fromEntries(FIXED.map((f) => [f.name, at(f.at)]));
// towns beyond the border (D96/TM), by their Slovenian names: they tell where the border cannot be
const ABROAD = [["Trst", 404660, 57351], ["Gorica", 393153, 89943], ["Čedad", 378771, 107185], ["Trbiž", 390912, 152731], ["Beljak", 412355, 164045], ["Celovec", 446800, 165244], ["Velikovec", 471960, 169143], ["Pliberk", 484590, 161294], ["Volšperk", 488010, 189031], ["Lipnica", 541103, 182601], ["Čakovec", 610291, 139299], ["Varaždin", 603050, 130278], ["Krapina", 567878, 113823], ["Zagreb", 575967, 75258], ["Samobor", 555266, 73906], ["Karlovec", 543402, 39370], ["Delnice", 484389, 29004], ["Buje", 395001, 30816], ["Buzet", 419118, 30460], ["Lenti", 617803, 166070], ["Ozalj", 537132, 52866], ["Vrbovsko", 506243, 25876],
  ["Hum na Sotli", 554033, 120476], ["Brod na Kolpi", 488564, 35655], ["Severin na Kolpi", 513477, 31142], ["Klanjec", 557482, 101429], ["Čabar", 472420, 50767], ["Klana", 451055, 34029], ["Pregrada", 558108, 113936], ["Ribnik", 527326, 48463], ["Umag", 384385, 33555], ["Mursko Središče", 610390, 153532], ["Štrigova", 598594, 152107], ["Lepoglava", 580573, 119170], ["Cestica", 586876, 137546], ["Labot", 495567, 166889], ["Ivnik", 518753, 171880], ["Lučane", 535829, 169856], ["Borovlje", 446343, 154333], ["Podklošter", 400857, 157375]];
// (a town or a peak that is asked from memory has no frame: few others would be in it)
export const field = (P, id, level) => (LEVELS[level].field && (LEVELS[level].under || kindOf(key_(P, id)) !== "point") ? P.ask(id).box : null);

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
  const ask = (id) => unseal(`${id}ask`, by.get(id).ask), truth = (id) => { const t = unseal(`${id}true`, by.get(id).true); return { ...t, line: line(t.line) }; };
  const keys = () => once("keys", () => new Map(doc.tasks.map((t) => [truth(t.id).key, t.id])));
  return {
    id: doc.id, version: doc.version, source: doc.source, tasks: doc.tasks, has: (id) => by.has(id), kind: (id) => by.get(id).kind,
    ask, may: (id) => unseal(`${id}may`, by.get(id).may), tip: (id, i) => unseal(`${id}tip${i}`, by.get(id).tips[i]), truth,
    border: () => once("border", () => line(unseal("border", doc.border))), hills: () => once("hills", () => unseal("hills", doc.hills).map(line)),
    many: doc.rivers.length, river: (i) => once(`river${i}`, () => { const r = unseal(`river${i}`, doc.rivers[i]); return { name: r.name, line: line(r.line) }; }),
    lakes: () => once("lakes", () => unseal("lakes", doc.lakes).map(([name, q]) => ({ name, line: line(q) }))),
    marks: () => once("marks", () => unseal("marks", doc.marks).map(([kind, name, e, n]) => ({ kind, name, at: [e, n] }))),
    keys: () => [...keys().keys()], named: (key) => ask(keys().get(key)).name, of: (key) => { const id = keys().get(key); return id ? once(`of${id}`, () => truth(id).line) : null; },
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
// The country in fields of 43 × 42 km: a thing is of the field where its middle is
export const fieldOf = (P, id) => once(P, `field ${id}`, () => { const { line: l } = P.truth(id), m = l.length > 1 ? resample(l, 21)[10] : l[0], at = kindOf(key_(P, id)) === "ring" && l.length > 2 ? [l.reduce((a, q) => a + q[0], 0) / l.length, l.reduce((a, q) => a + q[1], 0) / l.length] : m; return `${Math.floor(((at[0] - FRAME[0]) / (FRAME[2] - FRAME[0])) * 6)}${Math.floor(((at[1] - FRAME[1]) / (FRAME[3] - FRAME[1])) * 4)}`; });
export function plan(P, { seed, level, recent = [], counts = null }) {
  const r = rng(`${seed}plan`), late = new Map(recent.map((id, i) => [id, 0.6 + 2.4 * (1 - i / recent.length)]).reverse()), out = [], game = GAMES[level];
  const of = (kind) => P.tasks.filter((t) => (kind === "meja" ? t.whole : !t.whole && t.kind === kind.replace(/[:#]/, "") && !!t.near === kind.endsWith("#")));
  if (!counts && DATA === P.id && ROWS[level]) {
    const rows = ROWS[level].map((x) => x.match(/../g).map((c) => P.tasks[parseInt(c, 36)].id)), from = Math.floor(r() * rows.length), just = new Set(recent.slice(0, ROUNDS)), again = (ids) => ids.slice(1).reduce((s, id) => s + (just.has(id) ? 9 : late.get(id) ?? 0), 0);
    return rows.map((_, i) => rows[(from + i) % rows.length]).map((ids, i) => ({ ids, far: again(ids) + i * 1e-3 })).sort((a, b) => a.far - b.far)[0].ids;
  }
  // the common Slovenia needs every thing from several hands: what has the fewest drawings comes first, then the part of the country that has the fewest (counts: key -> how many; null: nobody knows, then the game is one of a row that asks every thing equally often)
  const had = (t) => counts?.[key_(P, t.id)] || 0, byField = new Map(); for (const t of counts ? P.tasks.filter((x) => !x.whole && GAMES_ALL.has(x.kind)) : []) { const f = byField.get(fieldOf(P, t.id)) || byField.set(fieldOf(P, t.id), [0, 0]).get(fieldOf(P, t.id)); f[0] += had(t); f[1]++; }
  const thin_ = (t) => { const f = byField.get(fieldOf(P, t.id)); return f ? f[0] / f[1] : 0; };
  const whole = new Set(P.tasks.filter((t) => t.whole).map((t) => t.id));
  // the names a round brings onto the sheet: the thing itself (at its end the true one is shown) and what its hints show. Two rounds that name each other do not come into one game
  const kept = new Map(), says = (id) => { if (!kept.has(id)) kept.set(id, [P.ask(id).name, ...TIPS.flatMap((_, i) => (P.tip(id, i).dots || []).map((d) => d[2]).filter(Boolean))]); return kept.get(id); };
  const of_ = (id) => (whole.has(id) ? null : outline(P, id));      // (the whole border holds its parts and is the first)
  const clash = (a, b) => says(a).some((x) => alike(x, says(b)[0])) || says(b).some((x) => alike(x, says(a)[0])) || givesAway(of_(a), of_(b)) || givesAway(of_(b), of_(a));
  // the kinds with few things choose first
  for (const i of game.map((_, k) => k).sort((a, b) => of(game[a]).length - of(game[b]).length || a - b)) {
    const kind = game[i], used = out.filter(Boolean), all = of(kind), few = Math.min(...all.map(had)), fields = new Set(used.filter((x) => !whole.has(x)).map((x) => fieldOf(P, x)));
    // as hard as this level is (one drawing less counts more than that), from a part of the country that this game has not asked yet, and not asked lately: what was asked just now is farther away than another difficulty, what was asked long ago is not
    const far = (t) => 0.5 * Math.abs(t.tier - LEVELS[level].tier) + (late.get(t.id) ?? 0) + (used.some((x) => clash(x, t.id)) ? 9 : 0) + (fields.has(fieldOf(P, t.id)) ? 0.5 : 0) + (counts ? Math.min(6, 1.2 * (had(t) - few)) + Math.min(1, 0.1 * thin_(t)) : 0);
    out[i] = shuffled(all.filter((t) => !used.includes(t.id)), r).map((t) => ({ id: t.id, far: far(t) })).sort((a, b) => a.far - b.far)[0].id;
  }
  return out;
}

export function base(P, id, { level = "srednja", later = [] } = {}) {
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
  // a piece of it that is asked later in the game is left out as well
  const hidden = later.filter((x) => P.kind(x) === "meja" && key_(P, x) !== "meja").map((x) => once(P, `piece ${x}`, () => new Set(P.border().filter((p) => nearest(p, [P.truth(x).line]) < 300))));
  const open_ = (lines) => (hidden.length ? lines.flatMap((l) => { const out = [[]]; for (const p of l) if (!hidden.some((s) => s.has(p))) out.at(-1).push(p); else if (out.at(-1).length) out.push([]); return out.filter((q) => q.length > 1); }) : lines);
  const border = open_(key_(P, id) === "meja" ? [] : P.kind(id) === "meja" ? rest(300) : P.kind(id) === "reka" ? rest(1500) : [[...P.border(), P.border()[0]]]);
  if (!LEVELS[level].field) return { border, rivers: [], lakes: [] };
  // a place or a peak stands among many of its kind over the whole country, so nothing may be missing beside it: Dravograd without the Drava, Bled without its lake. And no river has a name there, or the one that is called like the place would be the only one without
  if (kindOf(key_(P, id)) === "point") return { border, rivers: Array.from({ length: P.many }, (_, i) => ({ line: P.river(i).line, name: "" })), lakes: P.lakes().map((l) => l.line) };
  return { border, rivers: may.reke.map(([i, cut]) => ({ line: cut ? line(cut) : P.river(i).line, name: name(P.river(i).name) })), lakes: may.jezera.map((i) => P.lakes()[i].line) };
}
const key_ = (P, id) => P.truth(id).key;
export function around(P, id, { seed, round, level, later = [] }) {
  const box = field(P, id, level), { maps } = LEVELS[level]; if (!box || !maps.length) return null;
  // a map with names around the field (karte.js shows RIM of it) does not name anything that comes later in the game
  const w = (box[2] - box[0]) * (RIM + 0.05), holds = (m, [e, n]) => e > box[0] - m && e < box[2] + m && n > box[1] - m && n < box[3] + m, middle = (l) => [l.reduce((a, p) => a + p[0], 0) / l.length, l.reduce((a, p) => a + p[1], 0) / l.length];
  const near = later.some((x) => P.kind(x) !== "meja" && [...P.truth(x).line, middle(P.truth(x).line)].some((p) => holds(w, p) && !holds(-0.05 * w, p))), from = hash(`${seed}map`) % maps.length;
  // the topographic map ends at the border, so it would draw a piece of it that comes later
  const ends = later.some((x) => P.kind(x) === "meja" && P.truth(x).line.some((p) => holds(w, p))), all = maps.map((_, i) => maps[(from + round + i) % maps.length]).filter((m) => !(ends && m === "dtk"));
  return (near && all.find((m) => m === "satelit" || m === "relief")) || all[0];
}

// When a town or a peak is asked from memory, it stands on the sheet among many others without a name (user, 27 Dec 2026: »Maribor je bil očiten, ker je bil edini brez imena«): the bigger ones first, over the whole country and not around the asked one
const DOTS = 45;
const allOf = (P, kind) => once(P, `all ${kind}`, () => { const out = []; for (const m of [...P.tasks.filter((t) => t.kind === kind).sort((a, b) => a.tier - b.tier).map((t) => ({ id: t.id, tier: t.tier, at: P.truth(t.id).line[0] })), ...P.marks().filter((m) => m.kind === kind).map((m) => ({ tier: 2, at: m.at }))]) if (!out.some((x) => Math.hypot(x.at[0] - m.at[0], x.at[1] - m.at[1]) < 2500)) out.push(m); return out; });
function crowd_(P, id, seed, marks) {
  const kind = P.kind(id); if (kind !== "mesto" && kind !== "vrh") return [];
  const r = rng(seed), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), all = allOf(P, kind).map((m) => ({ ...m, turn: m.tier + 1.5 * r() })).sort((a, b) => a.turn - b.turn), at = P.truth(id).line[0], out = [];
  for (const m of all) if (m.id === id || (out.length < DOTS - 1 && far(m.at, at) >= 2500 && marks.every((x) => far(x.at, m.at) > 2500))) out.push(m);
  return shuffled(out, r).map((m) => ({ kind, at: m.at }));
}
export function aids(P, id, { seed, round, level, later = [] }) {
  const r = rng(`${seed}aid${round}`), may = P.may(id), box = field(P, id, level), view = box || FRAME, L = LEVELS[level], most = !L.field && P.kind(id) === "meja" && key_(P, id) !== "meja" ? 0 : L.marks + (L.under && key_(P, id) === "meja" ? 3 : 0);          // (the rest of the outline is enough for a part of it)
  const wide = view[2] - view[0], seen = ([e, n]) => e > view[0] && e < view[2] && n > view[1] && n < view[3];
  const names = later.map((x) => P.ask(x).name), open_ = (x) => !names.some((n) => alike(n, x.name)), ranges = later.filter((x) => P.kind(x) === "gore").map((x) => P.truth(x).line), told = (i, cut, l) => later.some((x) => once(P, `${i} ${cut ? id : ""} ${x}`, () => givesAway(l, outline(P, x))));
  let rivers = shuffled(may.reke, r).map(([i, cut]) => ({ i, name: P.river(i).name, cut, line: cut ? line(cut) : P.river(i).line })).filter((x) => open_(x) && x.line.some(seen) && !told(x.i, x.cut, x.line));
  if (!box) rivers = rivers.sort((a, b) => (a.i > 8) - (b.i > 8));              // over the whole country the big ones
  let pool = [...shuffled(may.tocke, r).map((i) => P.marks()[i]), ...(may.svoje || []).map(([kind, name, e, n]) => ({ kind, name, at: [e, n] }))];
  const t = P.truth(id);
  // over the whole country: towns anywhere, none that is called like what is asked or stands on it
  if (!L.field || (!box && kindOf(t.key) === "point")) pool = shuffled(P.marks().filter((m) => m.kind === "mesto" && !alike(m.name, P.ask(id).name) && nearest(m.at, [t.line]) > (kindOf(t.key) === "point" ? 9000 : 3500)), r);
  // the border: every second place lies on the other side of it
  if (P.kind(id) === "meja" && most) { const over = shuffled(ABROAD, r).map(([name, e, n]) => ({ kind: "mesto", name, at: [e, n] })).filter((m) => seen(m.at) && Math.min(m.at[0] - view[0], view[2] - m.at[0], m.at[1] - view[1], view[3] - m.at[1]) > wide * 0.01 && nearest(m.at, [t.line]) > wide * 0.015); pool = pool.flatMap((m, i) => (over[i] ? [over[i], m] : [m])).concat(over.slice(pool.length)); }
  pool = pool.filter(open_); const marks = [];
  const hills = may.gore && L.rivers && wide > 15000 ? P.hills().filter((p) => !ranges.some((t) => p.some((q) => inside(q, t)) || t.some((q) => inside(q, p)))) : [];
  for (const m of pool) if (marks.length < most && marks.every((x) => Math.hypot(x.at[0] - m.at[0], (x.at[1] - m.at[1]) * 1.6) > wide * 0.13)) marks.push(m);
  return { hills, rivers: rivers.slice(0, L.rivers).map(({ name, line: l }) => ({ name, line: l })), marks, dots: L.under ? [] : crowd_(P, id, `${seed}dots${round}`, marks), box };
}

// ------------------------------------------------------------------ what a round is worth
// what was drawn over a map in an easy game is as good as the map: a river that runs along the asked border, and the border along the asked river, would show it
const beside = (P, border, river) => once(P, `beside ${border} ${river}`, () => P.truth(border).line.filter((p) => nearest(p, [P.truth(river).line]) < 1500).length >= 12);
export function tells(P, id, { later = [] }, x) {
  const kind = P.kind(id), old = P.kind(x.task);
  if (x.task === id || (kind === "meja" && old === "meja")) return true;          // (what is drawn now is not drawn over an older try)
  if (later.includes(x.task)) return true;
  // names that say something about each other (Nanos and Trnovski gozd z Nanosom), as everywhere on the sheet
  if ([id, ...later].some((t) => once(P, `named ${t} ${x.task}`, () => alike(P.ask(t).name, P.ask(x.task).name)))) return true;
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
const small_ = (key) => key.startsWith("breg:") || key === "meja:Slovenska obala";
export const small = (points) => flat(thin(points, 40));
export function worth(P, id, level, strokes, tips = 0) {
  const { key, line: truth } = P.truth(id), box = field(P, id, level), wide = box ? (box[2] - box[0]) / (FRAME[2] - FRAME[0]) : 1;
  const g = grade(key, strokes.map(pairs), truth, (kindOf(key) === "point" ? 3000 : 2500) * LEVELS[level].ease * (small_(key) ? Math.max(0.05, wide) : wide ** (key.includes("#") ? 0.75 : 0.5)));
  return { key, ...g, points: Math.round(g.mark * LEVELS[level].times * (1 - TIPS.slice(0, tips).reduce((s, _x, i) => s + tipCost(level, i), 0))) };
}
export function recount(P, game) {
  const rounds = game.rounds.map((x) => ({ points: P.has(x.task) ? worth(P, x.task, game.level, x.strokes, x.tips).points : 0 }));
  return { points: rounds.reduce((s, x) => s + x.points, 0), rounds };
}
