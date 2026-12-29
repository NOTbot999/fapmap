// »Nariši Slovenijo« (pure, tested in node): what was drawn is compared with the true lines, and the drawings of all people become one.
//
// A drawing: {id, name, day ("2026-12-26"), own (drawn here), help (the true border was shown), things: {key: [[e, n, e, n …] …]}}      strokes in whole metres D96/TM
//   key = "meja" (the whole border, a ring) | "meja:Slovenska obala" (a part of it, a line) | "reka:Sava" (a line) | "obcina:Bled", "gore:Pohorje", "breg:Bohinjsko jezero" (rings)
//         | "mesto:Celje", "vrh:Triglav", "jezero:Blejsko jezero" (one point)
// Contract:
//   kindOf(key) -> "ring" | "line" | "point";   pairs(flat) -> [[e, n] …];   flat(points) -> [e, n …];   length(points) -> m
//   joined(strokes) -> points      strokes in any order and direction become one line, the nearest ends together; a stroke drawn over the line (both ends on it)
//        is a correction and takes the place of that part
//   thin(points, tol) -> points (Douglas–Peucker);   resample(points, n, closed) -> n points at even distances
//   nearest(p, [line …]) -> metres to the nearest of the lines
//   away(a, b) -> metres      the mean distance between two lines, measured both ways (something left out counts as well as something wrong)
//   fit(drawn, truth) -> {k, e, n}      size and shift that lay a border drawn on an empty sheet over the true one; no turning and no stretching
//   moved(points, f) -> points
//   grade(key, strokes, truth, tol) -> {hit, cover, mark, off}      what a round of the game is worth: hit (accuracy) = how much of what was drawn is right, cover (coverage) = how much
//        of the true thing was drawn, both 0 … 100; mark = both together (their harmonic mean: a scribble over everything covers all and is worth nothing). A town, a peak, a lake:
//        cover is null. An area is compared by its surface, a line by the distance (tol metres are free). strokes and truth are lists of [e, n]
//   judge(things, truth(key) -> points | null) -> {rows: [{key, off (m), hit, cover, points}], points (the mean), off}      a free drawing, every thing measured by grade
//   common(lines, kind) -> points      one line of many (the median of the places that belong together); nothing true is used
//   together(drawings) -> {n, things: {key: {n, line: flat}}}
//   crowd(drawings, all, truth) -> {key: {off, mean (of single drawings), beaten (how many of them are farther off), n}}
//   finished(sheet, {help, truth}) -> {things} | {error: "empty" | "border" | "open" (much of the border is missing)}      from the strokes on the sheet to a drawing in its true place
//   checked(doc, known?) -> [drawing …]      known(key) -> bool: the things the app has a true line for;  from a file of somebody else: only what is whole and within the limits, never more
export const LIMIT = { drawings: 300, things: 260, strokes: 200, points: 12000, name: 40 };
const BOX = [300000, -40000, 700000, 260000];                        // a drawing may go over the border, but not anywhere
const KEY = /^(meja|(meja|reka|obcina|gore|breg|mesto|vrh|jezero):[^\u0000-\u001f<>]{1,60})$/;

export const kindOf = (key) => (/^(meja$|obcina:|gore:|breg:)/.test(key) ? "ring" : /^(mesto|vrh|jezero):/.test(key) ? "point" : "line");
export const pairs = (q) => Array.from({ length: q.length >> 1 }, (_, i) => [q[2 * i], q[2 * i + 1]]);
export const flat = (p) => p.flatMap(([e, n]) => [Math.round(e), Math.round(n)]);
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const length = (p) => p.reduce((s, q, i) => (i ? s + gap(p[i - 1], q) : 0), 0);

export function joined(strokes) {
  const left = strokes.filter((s) => s.length > 1 || strokes.length === 1).map((s) => [...s]).sort((a, b) => length(b) - length(a));
  let line = left.shift() || [];
  while (left.length) {
    let best = null;
    left.forEach((q, i) => { for (const end of [0, 1]) for (const start of [0, 1]) { const d = gap(end ? line.at(-1) : line[0], start ? q[0] : q.at(-1)); if (!best || d < best.d) best = { d, i, end, start }; } });
    const q = left.splice(best.i, 1)[0], mended = mend(line, q, best.d);
    if (mended) { line = mended; continue; }
    line = best.end ? [...line, ...(best.start ? q : q.reverse())] : [...(best.start ? q.reverse() : q), ...line];
  }
  return line;
}

// q drawn over the line: the line with q in place of the part between its ends, or null (q goes on from an end of the line)
function mend(line, q, gapToEnd) {
  if (line.length < 3 || q.length < 2) return null;
  const e = line.map((p) => p[0]), n = line.map((p) => p[1]), reach = Math.min(gapToEnd, 0.03 * Math.hypot(Math.max(...e) - Math.min(...e), Math.max(...n) - Math.min(...n)));
  const on = (p) => { let d = Infinity, at = 0; for (let i = 1; i < line.length; i++) { const x = toPiece(p, line[i - 1], line[i]); if (x < d) { d = x; at = i; } } return d < reach ? at : 0; };
  let a = on(q[0]), b = on(q.at(-1)), way = q;
  if (!a || !b) return null;
  if (a > b || (a === b && gap(line[a - 1], q[0]) > gap(line[a - 1], q.at(-1)))) { [a, b] = [Math.min(a, b), Math.max(a, b)]; way = [...q].reverse(); }
  const inner = line.slice(a, b), all = length(line), round = gap(line[0], line.at(-1)) < 0.1 * all;
  // on a ring the corrected part may be the one that goes over its beginning
  return round && length(inner) > all / 2 ? [...inner, ...[...way].reverse()] : [...line.slice(0, a), ...way, ...line.slice(b)];
}

export function thin(p, tol) {
  if (p.length < 3) return p;
  const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); let far = tol, at = -1;
    for (let i = a + 1; i < b; i++) { const d = toPiece(p[i], p[a], p[b]); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => p[i]);
}
function toPiece(p, a, b) {
  const x = b[0] - a[0], y = b[1] - a[1], q = x * x + y * y, t = q ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / q)) : 0;
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y);
}

export function resample(p, n, closed = false) {
  const q = closed && p.length > 1 && gap(p[0], p.at(-1)) > 0 ? [...p, p[0]] : p, all = length(q);
  if (!all) return Array.from({ length: n }, () => [...q[0]]);
  const step = all / (closed ? n : n - 1), out = []; let i = 1, at = 0;
  for (let k = 0; k < n; k++) {
    const want = Math.min(all, k * step);
    while (i < q.length - 1 && at + gap(q[i - 1], q[i]) < want) at += gap(q[i - 1], q[i++]);
    const d = gap(q[i - 1], q[i]), t = d ? Math.min(1, (want - at) / d) : 0;
    out.push([q[i - 1][0] + (q[i][0] - q[i - 1][0]) * t, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * t]);
  }
  return out;
}

const COUNT = 240, ring = (p, closed) => (closed && p.length > 2 ? [...p, p[0]] : p);
const oneWay = (from, to) => from.reduce((s, p) => { let d = Infinity; for (let i = 1; i < to.length; i++) d = Math.min(d, toPiece(p, to[i - 1], to[i])); return s + d; }, 0) / from.length;
export function away(a, b, closed = false, count = COUNT) {
  if (a.length < 2 || b.length < 2) return a.length && b.length ? gap(a[0], b[0]) : Infinity;
  // (even points on both, four times as many on the line they are measured to: a true line of thousands of corners is not measured corner by corner)
  const to = (p) => ring(resample(p, count * 4, closed), closed);
  return (oneWay(resample(a, count, closed), to(b)) + oneWay(resample(b, count, closed), to(a))) / 2;
}

// the middle and the size of a border: by its area, so a shaky line does not count more than a calm one
const area = (p) => { let a = 0, x = 0, y = 0; const [e0, n0] = p[0]; p.forEach((q, i) => { const r = p[(i + 1) % p.length], c = (q[0] - e0) * (r[1] - n0) - (r[0] - e0) * (q[1] - n0); a += c; x += (q[0] + r[0] - 2 * e0) * c; y += (q[1] + r[1] - 2 * n0) * c; }); return { a: a / 2, at: a ? [e0 + x / (3 * a), n0 + y / (3 * a)] : [e0, n0] }; };
export const moved = (p, f) => p.map(([e, n]) => [e * f.k + f.e, n * f.k + f.n]);
export function fit(drawn, truth) {
  const d = area(drawn), t = area(truth), start = Math.sqrt(Math.abs(t.a / d.a));
  if (!Number.isFinite(start) || !start) return null;
  const at = (k, c) => ({ k, e: c[0] - d.at[0] * k, n: c[1] - d.at[1] * k }), miss = (f) => away(moved(drawn, f), truth, true, 90);
  let k = start, c = t.at, best = miss(at(k, c)), step = 0.08, go = 8000;
  while (go > 250) {
    let next = null;
    for (const [dk, de, dn] of [[1 + step, 0, 0], [1 / (1 + step), 0, 0], [1, go, 0], [1, -go, 0], [1, 0, go], [1, 0, -go]]) { const kk = k * dk, cc = [c[0] + de, c[1] + dn], m = miss(at(kk, cc)); if (m < best - 1) { best = m; next = [kk, cc]; } }
    if (next) [k, c] = next; else { step /= 2; go /= 2; }
  }
  return at(k, c);
}

// ------------------------------------------------------------------ one round of the game
const credit = (d, tol, soft) => { const v = d <= tol ? 1 : Math.exp((tol - d) / (soft * tol)); return v < 0.03 ? 0 : v; };
const mean = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
export const nearest = (p, lines) => { let d = Infinity; for (const l of lines) { if (l.length === 1) d = Math.min(d, gap(p, l[0])); for (let i = 1; i < l.length; i++) d = Math.min(d, toPiece(p, l[i - 1], l[i])); } return d; };
// which of the n even places along a line were drawn: for every stroke all between the places its points lie nearest to, and a little beyond its ends. What was not drawn is not covered, however
// near it is: a dash of 500 m in the middle of a short river is within a few kilometres of the whole of it
function touched(strokes, t, n, slack, closed) {
  const sums = [0], out = new Uint8Array(n); for (let i = 1; i < t.length; i++) sums.push(sums[i - 1] + gap(t[i - 1], t[i]));
  const all = sums.at(-1), place = (p) => { let d = Infinity, s = 0; for (let i = 1; i < t.length; i++) { const x = toPiece(p, t[i - 1], t[i]); if (x < d) { d = x; const a = t[i - 1], long = sums[i] - sums[i - 1]; s = sums[i - 1] + Math.max(0, Math.min(long, long ? ((p[0] - a[0]) * (t[i][0] - a[0]) + (p[1] - a[1]) * (t[i][1] - a[1])) / long : 0)); } } return s; };
  const mark = (from, to) => { for (let i = Math.ceil(((from - slack) / all) * (n - 1)); i <= ((to + slack) / all) * (n - 1); i++) { const k = closed ? (i + n - 1) % (n - 1) : i; if (k >= 0 && k < n) out[k] = 1; } };
  for (const q of strokes) q.map(place).forEach((s, i, l) => { const [a, b] = i ? [Math.min(l[i - 1], s), Math.max(l[i - 1], s)] : [s, s]; if (closed && b - a > all / 2) { mark(b, all); mark(0, a); } else mark(a, b); });
  if (closed) out[n - 1] = out[0];
  return out;
}
// the rows of a grid that a ring covers (a place gone around twice counts once)
function covered(p, x0, y0, step, w, h) {
  const out = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    const y = y0 + (r + 0.5) * step, at = [];
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; if ((a[1] <= y) !== (b[1] <= y)) at.push([a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), b[1] > a[1] ? 1 : -1]); });
    at.sort((a, b) => a[0] - b[0]);
    for (let i = 0, turns = 0; i < at.length - 1; i++) { turns += at[i][1]; if (turns) for (let c = Math.max(0, Math.ceil((at[i][0] - x0) / step - 0.5)); c < w && x0 + (c + 0.5) * step < at[i + 1][0]; c++) out[r * w + c] = 1; }
  }
  return out;
}
export function grade(key, strokes, truth, tol) {
  const kind = kindOf(key), drawn = strokes.filter((s) => s.length > (kind === "point" ? 0 : 1)), none = { hit: 0, cover: kind === "point" ? null : 0, mark: 0, off: null };
  if (!drawn.length) return none;
  if (kind === "point") { const off = gap(drawn.at(-1)[0], truth[0]), hit = Math.round(100 * credit(off, tol, 4)); return { hit, cover: null, mark: hit, off }; }
  let hit, cover, off;
  if (kind === "ring" && key !== "meja") {
    const d = joined(drawn), all = [...d, ...truth], e = all.map((p) => p[0]), n = all.map((p) => p[1]), x0 = Math.min(...e), y0 = Math.min(...n), wide = Math.max(...e) - x0, high = Math.max(...n) - y0;
    if (d.length < 3) return none;
    const step = Math.max(wide, high) / 240 || 1, w = Math.ceil(wide / step) + 1, h = Math.ceil(high / step) + 1, a = covered(d, x0, y0, step, w, h), b = covered(truth, x0, y0, step, w, h);
    let mine = 0, its = 0, both = 0; for (let i = 0; i < a.length; i++) { mine += a[i]; its += b[i]; both += a[i] & b[i]; }
    hit = mine ? both / mine : 0; cover = its ? both / its : 0; off = away(d, truth, true);
  } else {
    // the whole border is measured as a line as well: by its surface almost any potato would be Slovenia
    const t = key === "meja" ? [...truth, truth[0]] : truth, long = length(t), step = Math.max(long / 400, 50), parts = (l) => resample(l, Math.max(2, Math.ceil(length(l) / step) + 1));
    const cut = drawn.map(parts), mine = cut.flat().map((p) => nearest(p, [t])), its = parts(t).map((p) => nearest(p, drawn)), there = touched(cut, t, its.length, Math.min(tol / 4, 0.03 * long), key === "meja");
    // to and fro over the same place is not more accurate: the length that is too much counts as wrong
    const calm = (l) => length(resample(l, Math.max(2, Math.round(length(l) / Math.max(tol, 1)) + 1))), much = drawn.reduce((s, l) => s + calm(l), 0) / (1.35 * calm(t) || 1);
    hit = mean(mine.map((d) => credit(d, tol, 2))) / Math.max(1, much); cover = mean(its.map((d, i) => (there[i] ? credit(d, tol, 2) : 0))); off = (mean(mine) + mean(its)) / 2;
  }
  hit = Math.round(100 * hit); cover = Math.round(100 * cover);
  return { hit, cover, mark: hit + cover ? Math.round((2 * hit * cover) / (hit + cover)) : 0, off };
}

export const FREE = { point: 3000, line: 2500, ring: 2500 };           // metres that cost nothing on a sheet of the whole country
export function judge(things, truth) {
  const rows = [];
  for (const [key, strokes] of Object.entries(things)) { const t = truth(key); if (!t) continue; const g = grade(key, strokes.map(pairs), t, FREE[kindOf(key)]); if (g.off !== null) rows.push({ key, off: g.off, hit: g.hit, cover: g.cover, points: g.mark }); }
  return { rows, points: Math.round(mean(rows.map((r) => r.points))), off: mean(rows.map((r) => r.off)) };
}

// ------------------------------------------------------------------ one line of many
const median = (v) => { v.sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const apart = (a, b, shift = 0) => { let s = 0; for (let i = 0; i < a.length; i++) { const q = b[(i + shift) % b.length]; s += (a[i][0] - q[0]) ** 2 + (a[i][1] - q[1]) ** 2; } return s; };
// the points of b in the order that lies best on a: turned around, and for a ring begun elsewhere
function laid(a, b, closed) {
  let best = null;
  for (const q of [b, [...b].reverse()]) {
    let s = 0, d = apart(a, q);
    if (closed) {
      const try_ = (k) => { const x = apart(a, q, k); if (x < d) { d = x; s = k; } }, n = q.length;
      const step = Math.round(n / 40); for (let k = step; k < n; k += step) try_(k);
      const near = s; for (let k = near - step + 1; k < near + step; k++) try_((k + n) % n);
    }
    if (!best || d < best.d) best = { d, p: q.map((_, i) => q[(i + s) % q.length]) };
  }
  return best;
}
export function common(lines, kind) {
  if (kind === "point") return [[median(lines.map((l) => l[0][0])), median(lines.map((l) => l[0][1]))]];
  const closed = kind === "ring", points = closed && median(lines.map(length)) > 300000 ? 700 : COUNT, all = lines.map((l) => resample(l, points, closed));      // the border of the country is long
  if (all.length === 1) return all[0];
  // begun from the drawing that is most like the others (a few are enough to find it)
  const some = all.slice(0, 15); let mid = null;
  for (const a of some) { const d = some.reduce((s, b) => s + Math.sqrt(laid(a, b, closed).d), 0); if (!mid || d < mid.d) mid = { d, p: a }; }
  let line = mid.p;
  for (let turn = 0; turn < 3; turn++) { const l = all.map((b) => laid(line, b, closed).p); line = line.map((_, i) => [median(l.map((p) => p[i][0])), median(l.map((p) => p[i][1]))]); }
  return line;
}
export function together(drawings) {
  const by = new Map(), things = {};
  for (const d of drawings) for (const [key, strokes] of Object.entries(d.things)) { const l = joined(strokes.map(pairs)); if (!by.has(key)) by.set(key, []); by.get(key).push(l); }
  for (const [key, lines] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) things[key] = { n: lines.length, line: flat(thin(common(lines, kindOf(key)), 60)) };
  return { n: drawings.length, things };
}
export function crowd(drawings, all, truth) {
  const out = {};
  for (const [key, x] of Object.entries(all.things)) {
    const t = truth(key); if (!t) continue;
    const closed = kindOf(key) === "ring", off = away(pairs(x.line), t, closed, 90), each = drawings.filter((d) => d.things[key]).map((d) => away(joined(d.things[key].map(pairs)), t, closed, 90));
    out[key] = { off, n: each.length, mean: each.reduce((s, v) => s + v, 0) / each.length, beaten: each.filter((v) => v > off + 1).length };
  }
  return out;
}

// ------------------------------------------------------------------ from the sheet to a drawing
export function finished(sheet, { help, truth }) {
  const keys = Object.keys(sheet).filter((k) => sheet[k].some((s) => s.length > (kindOf(k) === "point" ? 0 : 1)));
  if (!keys.length) return { error: "empty" };
  let f = { k: 1, e: 0, n: 0 };
  if (!help) {                                                       // an empty sheet: the drawn border says where everything else is
    const b = sheet.meja && joined(sheet.meja), whole = b && length(ring(b, true));
    if (whole && sheet.meja.reduce((s, q) => s + length(q), 0) < 0.85 * whole) return { error: "open" };
    f = b && b.length > 2 && length(b) > 20000 ? fit(b, truth("meja")) : null;
    if (!f) return { error: "border" };
  }
  const inside = ([e, n]) => [Math.max(BOX[0], Math.min(BOX[2], e)), Math.max(BOX[1], Math.min(BOX[3], n))], things = {};
  for (const k of keys) { const point = kindOf(k) === "point"; things[k] = sheet[k].filter((s) => point || s.length > 1).slice(-(point ? 1 : LIMIT.strokes)).map((s) => flat(thin(moved(s, f).map(inside), 80))); }
  return { things };
}

const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, LIMIT.name);
export function checked(doc, known = () => true) {
  const list = isObj(doc) && Array.isArray(doc.drawings) ? doc.drawings : [], out = [], seen = new Set();
  for (const d of list) {
    if (out.length >= LIMIT.drawings) break;
    if (!isObj(d) || !isObj(d.things) || typeof d.id !== "string" || !/^[a-z0-9]{6,40}$/.test(d.id) || seen.has(d.id)) continue;
    const things = {}; let points = 0;
    for (const [key, strokes] of Object.entries(d.things).slice(0, LIMIT.things)) {
      if (!KEY.test(key) || !known(key) || !Array.isArray(strokes) || !strokes.length || strokes.length > LIMIT.strokes) continue;
      const least = kindOf(key) === "point" ? 2 : 4;
      if (!strokes.every((s) => Array.isArray(s) && s.length >= least && s.length % 2 === 0 && s.every((v, i) => Number.isFinite(v) && v >= BOX[i % 2] && v <= BOX[2 + (i % 2)]))) continue;
      points += strokes.reduce((s, q) => s + q.length / 2, 0);
      things[key] = strokes.map((s) => s.map(Math.round));
    }
    if (!Object.keys(things).length || points > LIMIT.points) continue;
    seen.add(d.id); out.push({ id: d.id, name: clean(d.name), day: /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? d.day : "", help: d.help === true, things });
  }
  return out;
}

// the kept drawings with those of a file: what is new comes in; a drawing that is there and has grown since is filled up (its player drew on),
// an earlier one (by the day, on the same day with fewer things) only gives what is missing, and one's own drawing stays as it is.   -> {list, added, grown}
export function taken(list, got) {
  const out = [...list], at = new Map(out.map((d, i) => [d?.id, i])); let added = 0, grown = 0;
  for (const d of got) {
    const i = at.get(d.id), old = out[i];
    if (i === undefined) { if (out.length < LIMIT.drawings) { at.set(d.id, out.length); out.push(d); added++; } continue; }
    if (old.own || old.from === "receiver") continue;          // (what was handed over and confirmed is not added to by a file)
    const size = (x) => Object.keys(x.things).length, before = d.day < old.day || (d.day === old.day && size(d) < size(old)), things = before ? { ...d.things, ...old.things } : { ...old.things, ...d.things };
    if (JSON.stringify(things) === JSON.stringify(old.things) || Object.values(things).flat().reduce((n, q) => n + q.length / 2, 0) > LIMIT.points) continue;
    out[i] = { ...old, day: d.day > old.day ? d.day : old.day, help: old.help || d.help, things }; grown++;
  }
  return { list: out, added, grown };
}
