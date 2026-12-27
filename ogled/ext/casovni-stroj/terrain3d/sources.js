// What the 3D terrain shows while »Časovni stroj« is open (pure; node test): the view's own source ("today") with the
// old year added on top, beside it (the curtain) or see-through over it.
//
// Contract:
//   layersOf(src) -> "id:opacity,…"   the layer list of an Imagery source; the GURS ortho base is the layer gurs_dof
//   sourcesFor(now, year, prefs) -> {source, compare, split: bool}   now: the view's Imagery source, year: {id},
//        prefs: {mode: "cel" | "zavesa" | "preliv", mix 0..1}

const MAX = 8;                                                 // the drape server takes 8 layers (drape.py MAX_LAYERS)

export function layersOf(src) {
  return src?.layers ? String(src.layers) : "gurs_dof:1.00";
}

export function sourcesFor(now, year, p) {
  const base = layersOf(now), old = `${year.id}:1.00`;
  const parts = base.split(",").filter(Boolean);
  const room = (list) => list.slice(0, MAX - 1);
  if (p.mode === "zavesa") return { source: { layers: base }, compare: { layers: [...room(parts), old].join(",") }, split: true };
  if (p.mode === "preliv") {
    const op = Math.round((1 - p.mix) * 10) / 10;               // tenths: the server keeps every drawn picture
    return { source: { layers: op > 0 ? [...room(parts), `${year.id}:${op.toFixed(2)}`].join(",") : base }, compare: null, split: false };
  }
  return { source: { layers: [...room(parts), old].join(",") }, compare: null, split: false };
}

