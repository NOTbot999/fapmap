// The drops' paths drawn in Slovenija 3D (mod »Kaplja»): each path a blue line on the ground (LIFT over its
// true height, in the world group; the depth is pulled towards the eye, see onGround), a small white dot where it starts (all starts are one Points object, a few pixels each:
// a rain of many drops no longer melts into big white blobs, user 2026-12-20) and a mark where it stops (blue: the
// sea, amber: a pit or a lake, grey: the edge of the known terrain or too long). Paths that stop at the same place
// (closer than NEAR metres, same kind of end) share one mark, which grows with the number of drops in it. Moving
// drops (bright dots) run down every path at a steady speed, so the eye sees where the water goes; they are one
// Points object, updated in the view's frame. The area the rain fell on is drawn as a yellow outline. The dips a drop
// filled (Kaplja 1.1.0) are ponds: water at their spill level over the cells under it (one mesh a pond; a dip filled
// by many drops of a rain is drawn once; a big one is drawn in coarser squares, at most MAX_SQUARES). Where the water
// goes under a road (pipes.js) the line is sand yellow (a culvert OSM knows) or orange (a guess).
// A drop that runs into the way of an earlier one has only its own part drawn; its moving drops run on along the other's.
//
// Contract: const S = createStreams(eng, viewHeight?)   S.add(path)   S.area(points|null)   S.clear()   S.moving(on)
//   S.lakes(on) (the ponds shown or hidden)   S.ponds -> [{level, bottom, area}] (each pond once)
//   S.starts(on) (the white start dots shown or hidden)   S.tick(dt) -> bool   S.dispose()   S.count (paths)   S.ends (marks: [{E, N, end, n}])
//   S.add(path) -> the drawn path, given back as path.join.drawn by a later one that runs into it
//   path: {points: [{E, N, z, pipe?}], end, last, join?: {drawn, point}}  (point = index in drawn.points);  area points: [{E, N, z}] along the outline (closed by the caller)

import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Points, PointsMaterial, Mesh,
  SphereGeometry, MeshBasicMaterial, Color, LineSegments, CanvasTexture } from "/terrain3d/three.js";
import { createWaterMaterial, lakeGeometry } from "../watermat.js";

const LIFT = 0.2;                  // metres over the ground (4 m until 23. 12.: "kaplje lebdijo nad terenom")
const SPEED = 120;                 // metres a second for the moving drops (the eye can follow it)
const RUN = 6000;                  // metres a drop of a rain runs before it starts again (the whole way is often 100 km)
const NEAR = 150;                  // metres: ends closer than this are one place (as gather() in kaplja.js)
const END_COLOUR = { sea: 0x2f8fff, water: 0x36b6e8, pit: 0xffb43a, edge: 0x9aa3ad, long: 0x9aa3ad };
const MAX_SQUARES = 40000;         // squares a pond is drawn with (a karst field filled by the drop: coarser squares)
const POND_LIFT = 0.3;             // m over the level (the terrain far away is coarser than the drop's heights)

// a round dot for the moving drops (without a picture they are squares: many in one stream looked like blocks)
function disc() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.beginPath(); g.arc(16, 16, 14, 0, 2 * Math.PI); g.fill();
  return c;
}

// Far away the drawn terrain is coarser than the drop's heights and would hide the line. Instead of lifting it, every
// point is moved along the ray to the eye: it stays at its place on the screen and only wins over ground up to
// `metres` + 2 % of the distance in front of it.
function onGround(material, metres = 1.5) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      mvPosition.xyz *= 1.0 - min(0.4, 0.02 + ${metres.toFixed(1)} / max(0.1, length(mvPosition.xyz)));
      gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => `kaplja-${metres}`;
  return material;
}

export function createStreams(eng, viewHeight = null) {
  const group = new Group();
  group.name = "Kaplja";
  eng.world.add(group);
  const lineMat = new LineBasicMaterial({ color: new Color(0x34b7ff), transparent: true, opacity: 0.95 });
  const pipeMats = { osm: new LineBasicMaterial({ color: new Color(0xffe08a) }),
    guess: new LineBasicMaterial({ color: new Color(0xff9a3a) }) };
  for (const m of Object.values(pipeMats)) onGround(m, 15);      // seen through the road's embankment, not through a hill
  const startMat = new PointsMaterial({ color: new Color(0xffffff), size: 5, sizeAttenuation: false });
  const areaMat = new LineBasicMaterial({ color: new Color(0xffd84a), transparent: true, opacity: 0.95 });
  const endMats = Object.fromEntries(Object.entries(END_COLOUR).map(([k, c]) => [k, new MeshBasicMaterial({ color: new Color(c) })]));
  const dropTex = new CanvasTexture(disc());
  const dropMat = new PointsMaterial({ color: new Color(0xd6f3ff), map: dropTex, size: 7, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false });
  const ball = new SphereGeometry(1, 12, 8);
  for (const m of [lineMat, startMat, areaMat, dropMat]) onGround(m);
  const pond = createWaterMaterial(eng);           // the ponds: the water of »Teren in voda« (watermat.js)
  const pondMat = pond.material;
  let paths = [], ends = [], ponds = [], dropsObj = null, startsObj = null, areaObj = null, moving = true, showStarts = true, showLakes = true, t = 0;

  // one pond: squares of the drop's flood grid (or coarser blocks for a big one) at the level
  function addPond(l) {
    const box = { e0: Infinity, e1: -Infinity, n0: Infinity, n1: -Infinity };
    for (const c of l.cells) {
      box.e0 = Math.min(box.e0, c.E); box.e1 = Math.max(box.e1, c.E); box.n0 = Math.min(box.n0, c.N); box.n1 = Math.max(box.n1, c.N);
    }
    // the same dip filled by another drop, or a small one inside a bigger one with higher water: one pond
    const within = (a, b, m) => a.e0 >= b.e0 - m && a.e1 <= b.e1 + m && a.n0 >= b.n0 - m && a.n1 <= b.n1 + m;
    const o = l.cells[0], key = (E, N) => Math.round((E - o.E) / l.step) * 1048576 + Math.round((N - o.N) / l.step);
    const wet = new Set(l.cells.map((c) => key(c.E, c.N))), covers = (E, N) => wet.has(key(E, N));
    if (ponds.some((p) => p.level >= l.level - 0.05 && within(box, p.box, l.step) && p.covers(o.E, o.N))) return;
    ponds = ponds.filter((p) => {
      if (!(l.level >= p.level - 0.05 && within(p.box, box, 0) && covers(p.at.E, p.at.N))) return true;
      group.remove(p.mesh); p.mesh.geometry.dispose();
      return false;
    });
    let size = l.step, cells = l.cells;
    if (cells.length > MAX_SQUARES) {
      size = l.step * Math.ceil(Math.sqrt(cells.length / MAX_SQUARES));
      const seen = new Map();
      for (const c of cells) { const k = `${Math.floor(c.E / size)},${Math.floor(c.N / size)}`; if (!seen.has(k)) seen.set(k, { E: (Math.floor(c.E / size) + 0.5) * size, N: (Math.floor(c.N / size) + 0.5) * size }); }
      cells = [...seen.values()];
    }
    // a node where the view's (coarser) terrain is above the water lies on that terrain, so the pond is not hidden;
    // the ring around it (depth 0) fades into the shore (watermat.js lakeGeometry: no squares)
    const vh = (E, N) => { const v = viewHeight ? viewHeight(E, N) : null; return Number.isFinite(v) ? v : -Infinity; };
    const geo = lakeGeometry(cells.map((c) => ({ E: c.E, N: c.N, level: l.level })), size,
      (E, N, z) => local({ E, N, z: Math.max(z, vh(E, N)) + POND_LIFT - LIFT }), { ground: viewHeight, lift: 0 });
    const mesh = new Mesh(geo, pondMat);
    mesh.renderOrder = 5;
    mesh.visible = showLakes;
    group.add(mesh);
    ponds.push({ box, covers, at: o, mesh, level: l.level, bottom: l.bottom, area: l.area });
  }

  function local(p) { return eng.frame.toLocal(p.E, p.N, p.z + LIFT); }

  function rebuildDrops() {
    if (dropsObj) { group.remove(dropsObj); dropsObj.geometry.dispose(); dropsObj = null; }
    if (!paths.length) return;
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(new Float32Array(paths.length * 3 * 3), 3));
    dropsObj = new Points(geo, dropMat);
    dropsObj.frustumCulled = false;
    dropsObj.visible = moving;
    group.add(dropsObj);
    place();
  }

  function rebuildStarts() {
    if (startsObj) { group.remove(startsObj); startsObj.geometry.dispose(); startsObj = null; }
    if (!paths.length) return;
    const geo = new BufferGeometry().setFromPoints(paths.map((p) => local(p.points[0])));
    startsObj = new Points(geo, startMat);
    startsObj.frustumCulled = false;
    startsObj.renderOrder = 7;
    startsObj.visible = showStarts;
    group.add(startsObj);
  }

  const endSize = (n) => Math.min(45, 7 + 5 * Math.sqrt(n - 1));

  // the place s metres down a path, on along the path it runs into
  function along(p, s) {
    while (p.join && s > p.own) { s += p.join.at - p.own; p = p.join.drawn; }
    let lo = 1, hi = p.cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (p.cum[m] < s) lo = m + 1; else hi = m; }
    const a = p.points[lo - 1], b = p.points[lo] || a, seg = p.cum[lo] - p.cum[lo - 1] || 1;
    const u = Math.min(1, Math.max(0, (s - p.cum[lo - 1]) / seg));
    return { E: a.E + (b.E - a.E) * u, N: a.N + (b.N - a.N) * u, z: a.z + (b.z - a.z) * u };
  }

  // three drops a path, a third of the way apart; each loops from the start to the end
  function place() {
    if (!dropsObj) return;
    const arr = dropsObj.geometry.attributes.position.array;
    paths.forEach((p, i) => {
      for (let k = 0; k < 3; k++) {
        const way = Math.max(1, paths.length > 1 ? Math.min(RUN, p.length) : p.length);
        const v = local(along(p, (((t * SPEED) / way + k / 3 + i * 0.618) % 1) * way));   // 0.618: not all at once
        arr.set([v.x, v.y, v.z], (i * 3 + k) * 3);
      }
    });
    dropsObj.geometry.attributes.position.needsUpdate = true;
  }

  function add(path) {
    const { drawn, point } = path.join || {};
    const pts = drawn ? [...path.points, { ...drawn.points[point], pipe: null }] : path.points;
    if (pts.length < 2) return null;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].E - pts[i - 1].E, pts[i].N - pts[i - 1].N, pts[i].z - pts[i - 1].z));
    const line = new Line(new BufferGeometry().setFromPoints(pts.map(local)), lineMat);
    line.frustumCulled = false;
    line.renderOrder = 6;
    group.add(line);
    const pipes = [];
    for (const kind of Object.keys(pipeMats)) {
      const seg = pts.flatMap((q, i) => (i && q.pipe === kind ? [local(pts[i - 1]), local(q)] : []));
      if (!seg.length) continue;
      const m = new LineSegments(new BufferGeometry().setFromPoints(seg), pipeMats[kind]);
      m.frustumCulled = false;
      m.renderOrder = 8;
      group.add(m);
      pipes.push(m);
    }
    const last = path.last, kind = END_COLOUR[path.end] ? path.end : "edge";
    let mark = ends.find((m) => m.end === kind && Math.hypot(m.E - last.E, m.N - last.N) < NEAR);
    if (mark) mark.n++;
    else {
      mark = { E: last.E, N: last.N, end: kind, n: 1, mesh: new Mesh(ball, endMats[kind]) };
      mark.mesh.position.copy(local(last));
      group.add(mark.mesh);
      ends.push(mark);
    }
    mark.mesh.scale.setScalar(endSize(mark.n));
    const own = cum[cum.length - 1], join = drawn ? { drawn, at: drawn.cum[point] } : null;
    const me = { points: pts, cum, own, join, length: own + (join ? drawn.length - join.at : 0), line, pipes };
    paths.push(me);
    for (const l of path.lakes || []) if (l.cells?.length) addPond(l);
    rebuildStarts();
    rebuildDrops();
    eng.markDirty();
    return me;
  }

  function clear() {
    for (const p of paths) for (const m of [p.line, ...p.pipes]) { group.remove(m); m.geometry.dispose(); }
    for (const m of ends) group.remove(m.mesh);
    for (const p of ponds) { group.remove(p.mesh); p.mesh.geometry.dispose(); }
    paths = []; ends = []; ponds = [];
    area(null);
    rebuildStarts();
    rebuildDrops();
    eng.markDirty();
  }

  function area(points) {
    if (areaObj) { group.remove(areaObj); areaObj.geometry.dispose(); areaObj = null; }
    if (points && points.length > 1) {
      areaObj = new Line(new BufferGeometry().setFromPoints(points.map(local)), areaMat);
      areaObj.frustumCulled = false;
      areaObj.renderOrder = 6;
      group.add(areaObj);
    }
    eng.markDirty();
  }

  return {
    add, clear, area,
    starts(on) { showStarts = !!on; if (startsObj) startsObj.visible = showStarts; eng.markDirty(); },
    moving(on) { moving = !!on; if (dropsObj) dropsObj.visible = moving; eng.markDirty(); },
    lakes(on) { showLakes = !!on; for (const p of ponds) p.mesh.visible = showLakes; eng.markDirty(); },
    get ponds() { return ponds.map(({ level, bottom, area }) => ({ level, bottom, area })); },
    tick(dt) {
      if (!moving || !paths.length) return false;
      if (ponds.length && showLakes) pond.tick(dt);   // the ponds' waves move with the drops (no extra redraws)
      t += Math.min(dt, 0.25);
      place();
      return true;
    },
    get count() { return paths.length; },
    get ends() { return ends.map(({ E, N, end, n }) => ({ E, N, end, n })); },
    dispose() {
      clear(); eng.world.remove(group);
      lineMat.dispose(); for (const m of Object.values(pipeMats)) m.dispose(); startMat.dispose(); areaMat.dispose(); dropMat.dispose(); dropTex.dispose(); ball.dispose(); pond.dispose();
      for (const m of Object.values(endMats)) m.dispose();
    },
  };
}
