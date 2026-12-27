// The drawing kept by two windows of the app (break test 22. 12. 2026: the later save threw away the other window's
// work): what this window changed since it last read or saved the drawing is put into what is stored now.
//
// Contract: mergeDrawing(base, mine, theirs, {fresh}) -> the drawing to show and save
//   base    the drawing as this window last read or saved it
//   mine    the drawing shown in this window;   theirs = the stored one
//   fresh   base is an empty drawing that was never stored: the stored one keeps its name and id
// An item or layer: changed or added here -> as here; deleted here -> gone; otherwise as stored (one deleted in the
// other window goes unless it was changed here). Items of mine that stay are the same objects (open pop-ups hold them).
//
//   changesOf(docs, mine) -> {changed, layers: {set, gone}, features: {set, gone}}   what mine has other than docs
//   docs = the drawing last read or saved and those sent since without an answer (each may be the stored one): an item
//   that is not the same in all of them is sent. Small enough to go when the window closes; app/map/drawing.py puts it
//   into the stored drawing by the rules above.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mergeList(base, mine, theirs) {
  const B = new Map(base.map((x) => [x.id, x])), M = new Map(mine.map((x) => [x.id, x])), out = [];
  const seen = new Set();
  for (const th of theirs) {
    seen.add(th.id);
    const b = B.get(th.id), m = M.get(th.id);
    if (!m) { if (!b) out.push(th); continue; }                 // new there; or deleted here
    if (!b || !same(b, m)) { out.push(m); continue; }           // changed here
    if (!same(m, th)) { for (const k of Object.keys(m)) delete m[k]; Object.assign(m, th); }
    out.push(m);
  }
  for (const m of mine) {
    if (seen.has(m.id)) continue;
    const b = B.get(m.id);
    if (!b || !same(b, m)) out.push(m);                         // added or changed here
  }
  return out;
}

const HEAD = ["id", "title", "description", "date", "active"];

function listChanges(docs, mine) {
  const maps = docs.map((d) => new Map(d.map((x) => [x.id, JSON.stringify(x)])));
  const here = new Set(mine.map((x) => x.id));
  const set = mine.filter((x) => { const s = JSON.stringify(x); return maps.some((m) => m.get(x.id) !== s); });
  return { set, gone: [...new Set(maps.flatMap((m) => [...m.keys()]))].filter((id) => !here.has(id)) };
}

export function changesOf(docs, mine) {
  return { changed: HEAD.filter((k) => docs.some((d) => !same(d[k], mine[k]))),
    layers: listChanges(docs.map((d) => d.layers), mine.layers), features: listChanges(docs.map((d) => d.features), mine.features) };
}

export function mergeDrawing(base, mine, theirs, { fresh = false } = {}) {
  const out = { ...theirs };
  for (const k of ["title", "description", "active", ...(fresh ? [] : ["id", "date"])]) if (!same(base[k], mine[k])) out[k] = mine[k];
  out.features = mergeList(base.features, mine.features, theirs.features);
  out.layers = mergeList(base.layers, mine.layers, theirs.layers);
  if (!out.layers.length) out.layers = mine.layers.length ? mine.layers : base.layers;
  const ids = new Set(out.layers.map((l) => l.id));
  if (!ids.has(out.active)) out.active = ids.has(theirs.active) ? theirs.active : out.layers[0].id;
  for (const f of out.features) if (!ids.has(f.layer)) f.layer = out.active;
  return out;
}
