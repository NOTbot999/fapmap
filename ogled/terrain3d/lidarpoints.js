// The user's own lidar files in Slovenija 3D (phase 11 piece 9). Uploaded in the map's lidar panel (🕳, "Lastni
// lidar", web/map/lidar.js; server app/lidar/uploads.py).
//   - bus "lidar:uploads": a file was added, switched on/off or deleted. Its heights win over the normal terrain
//     on the server (app/terrain/overlay.py); here the tile index is read again and the patches of those tiles
//     are built again (tiles.reloadIndex, terrain.forgetTiles).
//   - bus "lidar:points" {id, name, center: {e, n}, on}: the file's preview points (at most 300 000, subsampled on
//     the server) as one three.js Points object; ground brown, vegetation green, buildings red, water blue, others
//     grey; a file without classes is coloured by height. on: false (or another file) hides them.
//
// Contract: attachLidarUploads(view, t) -> {show(msg), hide()}   view: the View3D (eng, tiles, terrain, bus, toast)

import { BufferAttribute, BufferGeometry, Points, PointsMaterial } from "./three.js";
import { terrainEdits } from "./tiles.js";

const CLASS_RGB = {
  2: [0.72, 0.55, 0.36], 3: [0.62, 0.82, 0.45], 4: [0.38, 0.7, 0.32], 5: [0.18, 0.52, 0.22],
  6: [0.86, 0.32, 0.26], 9: [0.3, 0.52, 0.92],
};
const OTHER = [0.62, 0.62, 0.66];
const LIFT = 0.15;                       // a little above the ground, so the terrain does not hide the ground points

export function attachLidarUploads(view, t) {
  const { bus } = view;
  const eng = view.eng;
  let shown = null;                      // {id, obj}
  let ask = 0;

  function hide() {
    if (!shown) return;
    eng.world.remove(shown.obj);
    shown.obj.geometry.dispose();
    shown.obj.material.dispose();
    shown = null;
    eng.markDirty();
  }

  async function show(msg) {
    const my = ++ask;
    if (!msg?.id || msg.on === false) { if (!msg?.id || shown?.id === msg.id) hide(); return; }
    if (shown?.id === msg.id) return;
    let buf;
    try {
      const r = await fetch(`/api/lidar/uploads/${msg.id}/points`);
      if (!r.ok) throw new Error(r.statusText);
      buf = await r.arrayBuffer();
    } catch (err) {
      view.toast(t("terrain3d.lidar.points_failed", { error: String(err.message || err) }));
      return;
    }
    if (my !== ask) return;              // asked again meanwhile
    hide();
    const a = new Float32Array(buf), n = Math.floor(a.length / 4);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let zmin = Infinity, zmax = -Infinity, oneClass = true;
    for (let i = 0; i < n; i++) {
      const z = a[i * 4 + 2];
      if (z < zmin) zmin = z;
      if (z > zmax) zmax = z;
      if (a[i * 4 + 3] !== a[3]) oneClass = false;
    }
    const span = Math.max(1, zmax - zmin);
    for (let i = 0; i < n; i++) {
      const dE = a[i * 4], dN = a[i * 4 + 1], z = a[i * 4 + 2], c = a[i * 4 + 3];
      pos[i * 3] = dE; pos[i * 3 + 1] = z + LIFT; pos[i * 3 + 2] = -dN;     // local: x east, z south
      let rgb;
      if (oneClass) {                    // no classes: low = blue-green, high = yellow-white
        const q = (z - zmin) / span;
        rgb = [0.2 + 0.8 * q, 0.45 + 0.5 * q, 0.6 - 0.3 * q];
      } else rgb = CLASS_RGB[c] || OTHER;
      col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.computeBoundingSphere();
    const obj = new Points(g, new PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }));
    obj.name = `Lidar ${msg.name || msg.id}`;
    const o = eng.frame.toLocal(msg.center.e, msg.center.n, 0);
    obj.position.set(o.x, 0, o.z);
    eng.world.add(obj);
    shown = { id: msg.id, obj };
    eng.markDirty();
    view.toast(t("terrain3d.lidar.points_on", { name: msg.name || msg.id, n: n.toLocaleString("sl-SI") }));
  }

  async function overlayChanged() {
    for (const s of terrainEdits.stores) if (s !== view.tiles) s.reloadIndex?.();      // the heights that tools keep for themselves (💧 Kaplja, Reka …)
    const was = view.tiles.packs, keys = await view.tiles.reloadIndex(), now = view.tiles.packs;
    const below = was.tag === now.tag ? 0 : Math.max(was.below, now.below);           // another precision: also the patches whose tile is not kept any more
    if (keys.length || below) view.terrain.forgetTiles(keys, below);
    eng.markDirty();
  }

  bus.on("lidar:points", (m) => show(m));
  bus.on("lidar:uploads", () => overlayChanged());
  const last = bus.last("lidar:points");          // asked before Slovenija 3D was opened
  if (last?.on) show(last);
  return { show, hide };
}
