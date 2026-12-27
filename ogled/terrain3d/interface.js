// The small JavaScript interface of the 3D part for the cave parts (SPEC 1.4):
//   terrain3d.addObject(id, object, placement, {current}?) -> true when added; object in scene axes (x east,
//                                               y up, z south), metres from its origin; placed with the world
//                                               formula (await: the terrain height is asked from the server for
//                                               h_mode "terrain"); current(): checked once the height is known,
//                                               false = a newer load won meanwhile: nothing added, returns false
//   terrain3d.removeObject(id, object?)         with object: only when that object is the one shown under id
//   terrain3d.flyTo({e, n, h?})                 h = height to look at (default: the terrain)
//   terrain3d.pick(screenX, screenY) -> {e, n, h} or null
//   terrain3d.flyToObject(object, {through})    orbit view of an object; the terrain is made see-through when the object
//                                               lies under it, or always with through
//   terrain3d.stats()                           numbers for tests (fps, patches, tiles, images)
// The 3D view binds it when it is first opened; calls before that wait for it.

import { api } from "../shared/api.js";

let impl = null;
let ready;
const bound = new Promise((r) => { ready = r; });

export function bind(i) { impl = i; ready(i); }

export async function terrainHeight(e, n) {
  const r = await api.get(`/api/terrain/height?e=${e}&n=${n}`);
  return r.h;
}

export const terrain3d = {
  addObject: async (id, object, placement, opts) => (await bound).addObject(id, object, placement, opts),
  removeObject: (id, object) => impl?.removeObject(id, object),
  flyTo: async (at) => (await bound).flyTo(at),
  pick: (x, y) => impl?.pick(x, y) ?? null,
  flyToObject: async (o, how) => (await bound).flyToObject(o, how),
  stats: () => impl?.stats() ?? null,
};
export default terrain3d;
