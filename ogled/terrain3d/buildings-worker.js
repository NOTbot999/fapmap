// Builds the merged building meshes of one tile off the main thread (web/terrain3d/buildroof.js): the full one and
// the coarse one shown far away (phase 11 piece 11).
// In: {id, buf: ArrayBuffer (tile bytes), ground: Float32Array, dE, dN, tops: Float32Array | null (measured roof
// heights from the CLSS lidar, phase 11 piece 10 part B), ridges: Float32Array | null (ridge heights from the GURS
// cadastre, app/terrain/kataster.py)}.
// types, shapes (the realistic look, buildings.js setReal): each building's kind code and OSM roof:shape.
// toy: true (🏞 Maketa) also builds the mesh of the kit models (chimneys, eave boards, parapets, stair houses).
// Out: {id, pos, nrm, fac, n, stats, spans, heights, bounds, coarse: {pos, nrm, fac, n}, toy?: {pos, nrm, fac, n}} (arrays
// transferred) or {id, error}.
import { buildTile } from "./buildroof.js";

self.onmessage = (e) => {
  const { id, buf, ground, dE, dN, tops, ridges, toy, types, shapes } = e.data;
  try {
    const r = buildTile(buf, ground, { dE, dN, tops, ridges, coarse: true, toy: !!toy, types: types || null, shapes: shapes || null }),
      c = r.coarse, t = r.toy;
    const move = [r.pos.buffer, r.nrm.buffer, r.fac.buffer, c.pos.buffer, c.nrm.buffer, c.fac.buffer, r.spans.buffer, r.heights.buffer];
    if (t) move.push(t.pos.buffer, t.nrm.buffer, t.fac.buffer);
    self.postMessage({ id, ...r }, move);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
