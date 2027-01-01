// A place as somebody who stands in it sees it: the real terrain, houses, roads, streams and forest around a point, in a canvas of a mod's window
// (the camera and the walking: landmodel.js). It has nothing to do with the state of Slovenija 3D. Used by the collection »Skozi druge oči«.
//
// Contract:
//   treeSpots(forest ({px, on} | null), half, gap, most, seed?) -> [[x, y, height] …]      where trees stand (pure): one in a cell of `gap` metres that is
//        forest; the real trees are elsewhere, their places and heights are made up
//   createPlace(canvas, {sky}) -> P
//   P.load({api, e, n, half = 250, count = 101, gap = 9, trees = 4000, roads = true}) -> Promise<bool>      roads false: not asked for, they may come late (Netopir does not show them);  false = a newer load has begun; throws like readGrid (.empty: no terrain)
//   P.W (the world of landmodel.js);  metres from the middle: x east, y up from the middle point, z SOUTH
//   P.at(x, z) -> height of the ground (y);  P.z0 = the height of the middle above the sea;  P.late = roads or streams are still missing;  P.lost = {forest: no land cover came, holes: the terrain has gaps (over the border)}
//   P.houses [{e, n (its middle), ring [[x, z] …], base, height, mesh}];  P.trees [{x, z, y, h}];  P.roads, P.water [{pts [[x, z] …], type}]
//   P.land, P.wood (the meshes of the ground and of the trees)
//   P.inside(x, z) -> the house one would stand in | null;   P.free(x, z) -> [x, z] the nearest place out of the houses
//   P.stop(): a running load no longer changes the place;  P.dispose()
import { BufferGeometry, BufferAttribute, Mesh, InstancedMesh, MeshLambertMaterial, CanvasTexture, SRGBColorSpace, Shape, ShapeGeometry, Vector2, Vector3, Matrix4, ConeGeometry, DoubleSide } from "/terrain3d/three.js";
import { createWorld } from "/shared/landmodel.js";
import { readGrid } from "/shared/grid.js";
import { buildingsIn, waysIn, forestCells } from "/shared/atlas.js";

export function treeSpots(forest, half, gap, most, seed = 7) {
  if (!forest) return [];
  let s = seed; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647, out = [];
  for (let y = -half + gap / 2; y < half; y += gap) for (let x = -half + gap / 2; x < half; x += gap) {
    const a = x + (rand() - 0.5) * gap * 0.8, b = y + (rand() - 0.5) * gap * 0.8, h = 14 + rand() * 12, c = Math.floor((a + half) / (2 * half) * forest.px), r = Math.floor((half - b) / (2 * half) * forest.px);
    if (c >= 0 && r >= 0 && c < forest.px && r < forest.px && forest.on[r * forest.px + c]) out.push([a, b, h]);
  }
  // too many: every so-many-th one goes, and the forest stays even
  return out.length <= most ? out : out.filter((_, i) => Math.floor(i * most / out.length) !== Math.floor((i - 1) * most / out.length));
}
const within = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
const WALLS = ["#f0e6d2", "#e8dcc6", "#e6ded0", "#ddd2bd"], PX = 1024;

export function createPlace(canvas, { sky = "#bcd3e6" } = {}) {
  let G = null, job = 0; const mine = [];
  const at = (x, z) => {
    if (!G) return 0; const c = Math.max(0, Math.min(G.count - 1.001, (x + G.half) / G.step - 0.5)), r = Math.max(0, Math.min(G.count - 1.001, (z + G.half) / G.step - 0.5)), i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, q = (a, b) => G.y[b * G.count + a];
    return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
  };
  const up = new Vector3(0, 1, 0), W = createWorld(canvas, { size: 600, sky, ground: (p) => { const m = G ? G.half - 2 : 0, x = Math.max(-m, Math.min(m, p.x)), z = Math.max(-m, Math.min(m, p.z)); return { point: new Vector3(x, at(x, z), z), up }; } });
  const P = { W, at, load, inside: (x, z) => P.houses.find((o) => o.mesh.visible && within(o.ring, x, z)) || null, houses: [], trees: [], roads: [], water: [], z0: 0, late: false, lost: {}, land: null, wood: null,
    free(x, z) { for (let d = 0; d < 120; d += 1) for (let a = 0; a < 16; a++) { const p = [x + d * Math.cos(a * Math.PI / 8), z + d * Math.sin(a * Math.PI / 8)]; if (!P.houses.some((o) => within(o.ring, ...p))) return p; } return [x, z]; },
    stop() { job++; }, dispose() { job++; W.dispose(); } };
  const clean = () => { for (const m of mine.splice(0)) { W.scene.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); m.dispose?.(); } };
  const put = (m) => { mine.push(m); W.scene.add(m); return m; };
  function paper(half, wood) {
    const c = document.createElement("canvas"), g = c.getContext("2d"), k = PX / (2 * half); c.width = c.height = PX;
    g.fillStyle = "#8db267"; g.fillRect(0, 0, PX, PX);
    if (wood) { const q = PX / wood.px; g.fillStyle = "#4f7a45"; for (let r = 0; r < wood.px; r++) for (let i = 0; i < wood.px; i++) if (wood.on[r * wood.px + i]) g.fillRect(i * q, r * q, q + 0.5, q + 0.5); }
    g.lineCap = g.lineJoin = "round";
    const line = (o, w, col) => { g.strokeStyle = col; g.lineWidth = Math.max(1.5, w * k); g.beginPath(); o.pts.forEach(([x, z], i) => (i ? g.lineTo((x + half) * k, (z + half) * k) : g.moveTo((x + half) * k, (z + half) * k))); g.stroke(); };
    for (const o of P.water) line(o, 4, "#4f93c4");
    for (const o of P.roads) line(o, /motorway|trunk|primary|secondary|tertiary/.test(o.type) ? 7 : /path|foot|track|steps|cycle/.test(o.type) ? 2 : 4.5, /path|foot|track|steps/.test(o.type) ? "#c9b48b" : "#8a8f96");
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
  }
  async function load({ api, e, n, half = 250, count = 101, gap = 9, trees = 4000, roads = true }) {
    const my = ++job, box = [e - half, n - half, e + half, n + half];
    const [grid, homes, ways, wood] = await Promise.all([readGrid(api, { e, n, size: 2 * half, count }), buildingsIn(box), roads ? waysIn(box).catch(() => ({ roads: [], water: [], late: true })) : { roads: [], water: [] }, forestCells([Math.round(e - half), Math.round(n - half), Math.round(e - half) + 2 * half, Math.round(n - half) + 2 * half]).catch(() => null)]);
    if (my !== job) return false;
    clean(); const z0 = grid.h[Math.floor(count / 2) * count + Math.floor(count / 2)]; P.z0 = z0; P.late = !!ways.late; P.lost = { forest: !wood, holes: grid.holes > 0 }; G = { y: Float32Array.from(grid.h, (v) => v - z0), count, step: grid.step, half };
    const flat = (o) => ({ pts: o.pts.map(([a, b]) => [a - e, n - b]), type: o.type || "" }); P.roads = ways.roads.map(flat); P.water = ways.water.map(flat);
    const pos = new Float32Array(count * count * 3), uv = new Float32Array(count * count * 2), idx = [];
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) { const i = r * count + c; pos.set([(c + 0.5) * grid.step - half, G.y[i], (r + 0.5) * grid.step - half], 3 * i); uv.set([(c + 0.5) / count, 1 - (r + 0.5) / count], 2 * i); if (r && c) idx.push(i - count - 1, i - 1, i - count, i - count, i - 1, i); }
    const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    P.land = put(new Mesh(g, new MeshLambertMaterial({ map: paper(half, wood) })));
    P.houses = homes.map((o, i) => {
      const ring = o.ring.map(([a, b]) => [a - e, n - b]), base = Math.min(...ring.map(([x, z]) => at(x, z))), top = base + Math.max(2.5, o.height), v = [];
      for (let k = 0; k < ring.length; k++) { const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length]; v.push(ax, base - 1, az, bx, base - 1, bz, bx, top, bz, ax, base - 1, az, bx, top, bz, ax, top, az); }
      const lid = new ShapeGeometry(new Shape(ring.map(([x, z]) => new Vector2(x, z)))), lp = lid.attributes.position, li = lid.index.array; for (const k of li) v.push(lp.getX(k), top, lp.getY(k)); lid.dispose();
      const q = new BufferGeometry(); q.setAttribute("position", new BufferAttribute(Float32Array.from(v), 3)); q.computeVertexNormals();
      return { e: o.ring.reduce((s, p) => s + p[0], 0) / ring.length, n: o.ring.reduce((s, p) => s + p[1], 0) / ring.length, ring, base, height: top - base, mesh: put(new Mesh(q, new MeshLambertMaterial({ color: WALLS[i % 4], side: DoubleSide, emissive: "#4a4338" }))) };
    });
    P.trees = treeSpots(wood, half, gap, trees).map(([x, y, h]) => ({ x, z: -y, y: at(x, -y), h })).filter((t) => !P.houses.some((o) => within(o.ring, t.x, t.z)));
    const cone = new ConeGeometry(0.22, 1, 6); cone.translate(0, 0.5, 0); P.wood = put(new InstancedMesh(cone, new MeshLambertMaterial({ color: "#2f6b3c" }), Math.max(1, P.trees.length))); P.wood.count = P.trees.length;
    const m = new Matrix4(); P.trees.forEach((t, i) => { m.makeScale(t.h, t.h, t.h); m.setPosition(t.x, t.y - 0.3, t.z); P.wood.setMatrixAt(i, m); }); P.wood.frustumCulled = false;
    W.draw(); return true;
  }
  return P;
}
