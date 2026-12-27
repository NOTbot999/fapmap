// The game »Nariši Slovenijo«, its rounds (pure, tested in node): which things are asked, what may stand on the sheet beside them, what a round is worth.
// The same code runs in the app, on the site and later on the server, which counts a sent game again before it stands on the list for all.
//
// Contract:
//   open(doc) -> P      doc = podatki.json (tools/make_narisi_data.py). P.ask(id) {name, say, box} | P.may(id) | P.tip(id, i) {say, dots, ring} | P.truth(id) {key, line, fact}      each is read only when it is
//        asked for; the page asks for truth() at the end of a round. P.kind(id), P.border(), P.hills(), P.river(i), P.marks(), P.of(key) -> points | null (any true line, for the mod), P.keys()
//   plan(P, {seed, level, rounds = ROUNDS, recent}) -> [id × rounds]      the same for the same seed; what was asked lately comes last, what an earlier round names, shows or draws is not asked
//   wayOf(round, rounds) -> "list" | "karta"      where the help of that round stands
//   aids(P, id, {seed, round, level, rounds, later: [id …]}) -> {hills: [points], rivers: [{name, line}], marks: [{kind, name, at}], box}      later = what is still to be asked in this game: it
//        does not stand on the sheet before its round. The state border is never there: the whole of it is the last thing asked
//   alike(a, b) -> bool      two names that say something about each other (Kočevje, the town and the municipality)
//   worth(P, id, level, strokes, tips) -> {key, hit, cover, mark, off, points}      strokes: [[e, n, e, n …] …] as they are kept (small(…)), tips = how many hints were used
//   small(points) -> [e, n …]      a stroke as it is kept and measured: whole metres, without the points a line does not need
//   recount(P, game) -> {points, rounds: [{points}]}      a kept game counted anew from its strokes alone
import { flat, grade, kindOf, length, nearest, pairs, resample, thin } from "../map/model.js?v=6bba9041bf";
import { FRAME } from "../map/paper.js?v=6bba9041bf";

export const TIPS = [0.15, 0.25];
export const LEVELS = { lahka: { times: 1, ease: 1.4, help: 1, tier: -0.7 }, srednja: { times: 1.5, ease: 1, help: 0, tier: 0 }, tezka: { times: 2, ease: 0.7, help: -1, tier: 0.7 } };
// The games there are, by their number of rounds: [kind of a thing, how hard 1–3, how much help 1–3], from easy to hard. ROUNDS is the one that is played.
export const ROUNDS = 10;
export const GAMES = {
  10: [["mesto", 1, 3], ["reka", 1, 3], ["vrh", 1, 3], ["meja:", 2, 3], ["obcina", 1, 3], ["mesto", 2, 3], ["reka", 2, 3], ["gore", 1, 2], ["obcina", 2, 2], ["meja", 3, 2]],
  30: [["mesto", 1, 3], ["reka", 1, 3], ["vrh", 1, 3], ["mesto", 1, 3], ["jezero", 1, 3], ["meja:", 2, 3], ["mesto", 1, 3], ["reka", 1, 3], ["obcina", 1, 3], ["mesto", 2, 3], ["vrh", 2, 3], ["reka", 2, 3], ["obcina", 1, 2], ["mesto", 2, 2], ["meja:", 2, 2],
    ["reka", 2, 2], ["obcina", 2, 2], ["vrh", 2, 2], ["gore", 1, 2], ["mesto", 3, 2], ["reka", 3, 2], ["jezero", 3, 2], ["vrh", 3, 2], ["breg", 2, 2], ["reka", 3, 1], ["obcina", 3, 1], ["mesto", 3, 1], ["gore", 2, 1], ["meja:", 3, 1], ["meja", 3, 1]],
};
// where the help of a round stands: "list" = see-through on the sheet itself, "karta" = on a second, small map beside it, and the player carries the place over by eye (harder, so in the second half)
export const wayOf = (round, rounds = ROUNDS) => (round < rounds / 2 ? "list" : "karta");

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
export function plan(P, { seed, level, rounds = ROUNDS, recent = [] }) {
  const r = rng(`${seed}plan`), late = new Map(recent.map((id, i) => [id, 0.6 + 2.4 * (1 - i / recent.length)]).reverse()), out = [], game = GAMES[rounds];
  const of = (kind) => P.tasks.filter((t) => (kind === "meja" ? t.whole : !t.whole && t.kind === kind.replace(":", "")));
  const whole = new Set(P.tasks.filter((t) => t.whole).map((t) => t.id));
  // the names a round brings onto the sheet: the thing itself (at its end the true one is shown) and what its hints show. Two rounds that name each other do not come into one game
  const kept = new Map(), says = (id) => { if (!kept.has(id)) kept.set(id, [P.ask(id).name, ...TIPS.flatMap((_, i) => (P.tip(id, i).dots || []).map((d) => d[2]).filter(Boolean))]); return kept.get(id); };
  const of_ = (id) => (whole.has(id) ? null : outline(P, id));      // (the whole border holds its parts and is the last)
  const clash = (a, b) => says(a).some((x) => alike(x, says(b)[0])) || says(b).some((x) => alike(x, says(a)[0])) || givesAway(of_(a), of_(b)) || givesAway(of_(b), of_(a));
  // the kinds with few things choose first
  for (const i of game.map((_, k) => k).sort((a, b) => of(game[a][0]).length - of(game[b][0]).length || a - b)) {
    const [kind, tier] = game[i], want = Math.max(1, Math.min(3, tier + LEVELS[level].tier)), used = out.filter(Boolean);
    // of the right difficulty and not asked lately: what was asked just now is farther away than another difficulty, what was asked long ago is not
    const far = (t) => Math.abs(t.tier - want) + (late.get(t.id) ?? 0) + (used.some((x) => clash(x, t.id)) ? 5 : 0);
    out[i] = shuffled(of(kind).filter((t) => !used.includes(t.id)), r).map((t) => ({ id: t.id, far: far(t) })).sort((a, b) => a.far - b.far)[0].id;
  }
  return out;
}

export function aids(P, id, { seed, round, level, rounds = ROUNDS, later = [] }) {
  const r = rng(`${seed}aid${round}`), may = P.may(id), { box } = P.ask(id), view = box || FRAME, help = Math.max(0, Math.min(4, GAMES[rounds][round][2] + LEVELS[level].help));
  const wide = view[2] - view[0], seen = ([e, n]) => e > view[0] && e < view[2] && n > view[1] && n < view[3];
  const names = later.map((x) => P.ask(x).name), open_ = (x) => !names.some((n) => alike(n, x.name)), ranges = later.filter((x) => P.kind(x) === "gore").map((x) => P.truth(x).line), told = (i, cut, l) => later.some((x) => once(P, `${i} ${cut ? id : ""} ${x}`, () => givesAway(l, outline(P, x))));
  let rivers = shuffled(may.reke, r).map(([i, cut]) => ({ i, name: P.river(i).name, cut, line: cut ? line(cut) : P.river(i).line })).filter((x) => open_(x) && x.line.some(seen) && !told(x.i, x.cut, x.line));
  if (!box) rivers = rivers.sort((a, b) => (a.i > 8) - (b.i > 8));              // over the whole country the big ones
  const marks = [], pool = [...shuffled(may.tocke, r).map((i) => P.marks()[i]), ...(may.svoje || []).map(([kind, name, e, n]) => ({ kind, name, at: [e, n] }))].filter(open_);
  const hills = may.gore && help > 1 && wide > 15000 ? P.hills().filter((p) => !ranges.some((t) => p.some((q) => inside(q, t)) || t.some((q) => inside(q, p)))) : [];
  for (const m of pool) if (marks.length < 4 + LEVELS[level].help && marks.every((x) => Math.hypot(x.at[0] - m.at[0], (x.at[1] - m.at[1]) * 1.6) > wide * 0.13)) marks.push(m);
  return { hills, rivers: rivers.slice(0, help && help + 1).map(({ name, line: l }) => ({ name, line: l })), marks, box };
}

// ------------------------------------------------------------------ what a round is worth
export const small = (points) => flat(thin(points, 40));
export function worth(P, id, level, strokes, tips = 0) {
  const { key, line: truth } = P.truth(id), { box } = P.ask(id), wide = box ? (box[2] - box[0]) / (FRAME[2] - FRAME[0]) : 1;
  const g = grade(key, strokes.map(pairs), truth, (kindOf(key) === "point" ? 3000 : 2500) * LEVELS[level].ease * Math.max(0.05, wide));
  return { key, ...g, points: Math.round(g.mark * LEVELS[level].times * (1 - TIPS.slice(0, tips).reduce((s, x) => s + x, 0))) };
}
export function recount(P, game) {
  const rounds = game.rounds.map((x) => ({ points: P.has(x.task) ? worth(P, x.task, game.level, x.strokes, x.tips).points : 0 }));
  return { points: rounds.reduce((s, x) => s + x.points, 0), rounds };
}
