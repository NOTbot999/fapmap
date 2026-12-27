// Frees what an object tree holds on the graphics card (phase 11 piece 11): geometries, materials and their
// textures. For objects that are dropped for good (a reloaded workshop object or cave), not for ones that are only
// moved. Materials or geometries listed in `keep` are left alone (shared ones).
// Contract: disposeObject(obj, keep = new Set()) -> number of geometries freed

const MAPS = ["map", "alphaMap", "aoMap", "bumpMap", "emissiveMap", "lightMap", "metalnessMap", "normalMap", "roughnessMap"];

export function disposeObject(obj, keep = new Set()) {
  if (!obj) return 0;
  const geos = new Set(), mats = new Set();
  obj.traverse((o) => {
    if (o.geometry && !keep.has(o.geometry)) geos.add(o.geometry);
    for (const m of [].concat(o.material || [])) if (!keep.has(m)) mats.add(m);
    if (o.isInstancedMesh) o.dispose();                // the instance matrices and colours
  });
  for (const g of geos) g.dispose();
  for (const m of mats) {
    for (const k of MAPS) if (m[k] && !keep.has(m[k])) m[k].dispose();
    m.dispose();
  }
  return geos.size;
}
