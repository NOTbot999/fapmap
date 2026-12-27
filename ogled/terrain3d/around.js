// 🌍 The world around Slovenia in Slovenija 3D (user 25. 12. 2026: »background on 3D slovenia like in 2D, rest of map, just classic OSM flat layer«): the
// OpenStreetMap picture tiles of the 2D map (the app's tile proxy with its cache) laid flat at sea level, sharper the nearer they are to the camera.
//
// There is no height data abroad, so the ground there is flat. It is painted before everything else and pushed back in depth, so the terrain is always drawn
// over it, and a tile that is still on its way shows the coarser one under it. Under Slovenia there is a hole (shared/country.js, a little smaller than
// the country), so a see-through terrain, a cave or a pit does not show a map beneath. Seen from below it is not drawn.
//
// Contract:
//   const A = new Around({engine, country = country()})   A.setOn(on)
//   A.update() -> true when the picture changed     a few times a second: which tiles are needed from here, asks for the missing ones
//   A.stats = {tiles, wanted, inflight}             A.shown -> something of it is in view (then the HUD names the source)
//   wantedTiles({E, N, z, far, px}, inside, sees = () => true) -> [{z, x, y, k, open}]   the tiles for a camera, coarse ones first; open: its finer ones are
//       in the list too (pure, tests/test_around.py);
//   painted(want, has(k)) -> Set of k      what is drawn: a tile only where its finer ones are not all there, so nothing is painted twice for long
//       px: pixels a metre has at a distance of 1 m; inside(e0, n0, e1, n1) -> the box lies wholly in the hole; sees(e, n, r) -> in the picture
//   tileBox(z, x, y) -> {e, n, r, box}              its middle, radius and box in D96/TM

import { BufferAttribute, BufferGeometry, DataTexture, FrontSide, Frustum, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshLambertMaterial, RedFormat, Sphere, SRGBColorSpace,
  Texture, Vector4 } from "./three.js";
import { wgs84ToD96 } from "../shared/coords.js";
import { country as readCountry, NONE } from "../shared/country.js";
import { bgFetch, net } from "../shared/net.js";

const ROOT_Z = 4, ROOTS = { x0: 7, x1: 10, y0: 4, y1: 6 };      // 22° W – 67° E, 22° N – 66° N
const MAX_Z = 16, TILE_PX = 380, MAX_TILES = 200, KEEP = 220, MAX_INFLIGHT = 4, RETRY_MS = 15000;      // of the 4 at most 2 run at once (shared/net.js GROUP_MAX)
const STUCK_MS = 90000;                                          // a load that has not ended after so long, with 3D on the screen, is given up (OpenStreetMap needs 20 s and more)
const SHAPE_AGAIN_MS = [20000, 60000, 300000];                   // the shape of Slovenia could not be read: asked again after this, the last wait repeated
const HOLE = 12;                                                 // cells of 250 m: the hole ends this far inside the border (seen at a slant from outside, the map goes on under the edge)
const LAT = (z, y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI, LON = (z, x) => (x / 2 ** z) * 360 - 180;

const boxes = new Map();
export function tileBox(z, x, y) {
  const k = `${z}/${x}/${y}`;
  if (boxes.has(k)) return boxes.get(k);
  let e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
  for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) {
    const { e, n } = wgs84ToD96(LAT(z, y + j / 2), LON(z, x + i / 2));
    e0 = Math.min(e0, e); e1 = Math.max(e1, e); n0 = Math.min(n0, n); n1 = Math.max(n1, n);
  }
  const b = { e: (e0 + e1) / 2, n: (n0 + n1) / 2, r: Math.hypot(e1 - e0, n1 - n0) / 2, size: Math.max(e1 - e0, n1 - n0), box: [e0, n0, e1, n1] };
  if (boxes.size > 20000) boxes.clear();
  boxes.set(k, b);
  return b;
}

export function wantedTiles({ E, N, z: alt, far, px }, inside = () => false, sees = () => true) {
  const out = [], open = [];                                     // open: may be split, the one that looks the largest first
  const look = (z, x, y) => {
    const b = tileBox(z, x, y), d = Math.hypot(Math.max(b.box[0] - E, 0, E - b.box[2]), Math.max(b.box[1] - N, 0, N - b.box[3]), Math.max(alt, 30));
    if (d > far || !sees(b.e, b.n, b.r) || inside(...b.box)) return;
    const t = { z, x, y, k: `${z}/${x}/${y}`, open: false, d, look: (b.size / d) * px };
    out.push(t);
    if (z < MAX_Z && t.look > TILE_PX * 1.4) open.push(t);
  };
  for (let x = ROOTS.x0; x <= ROOTS.x1; x++) for (let y = ROOTS.y0; y <= ROOTS.y1; y++) look(ROOT_Z, x, y);
  while (open.length && out.length + 4 <= MAX_TILES) {
    let m = 0;
    for (let i = 1; i < open.length; i++) if (open[i].look > open[m].look) m = i;
    const [t] = open.splice(m, 1);
    t.open = true;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) look(t.z + 1, t.x * 2 + i, t.y * 2 + j);
  }
  return out.sort((a, b) => a.z - b.z);                          // a coarse one before the finer ones on it
}

export function painted(want, has) {
  const full = new Map(), draw = new Set(), at = new Map(want.map((t) => [t.k, t]));
  for (let i = want.length - 1; i >= 0; i--) {                   // the finest first
    const t = want[i];
    let over = t.open;
    if (over) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = `${t.z + 1}/${t.x * 2 + a}/${t.y * 2 + b}`; if (at.has(k) && !full.get(k)) over = false; }
    if (!over && has(t.k)) draw.add(t.k);
    full.set(t.k, over || has(t.k));
  }
  return draw;
}

// the picture stays where it is, only the depth goes back; the hole; far abroad it fades into the haze (the projection is not made for it)
function material(u, map) {
  const m = new MeshLambertMaterial({ map, side: FrontSide, depthTest: false });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "varying vec2 vEN;\nuniform vec2 uC;\n" + sh.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      { vec4 w = modelMatrix * vec4(transformed, 1.0); vEN = vec2(w.x + uC.x, uC.y - w.z);
        vec4 far4 = projectionMatrix * vec4(mvPosition.xyz * 1.08, 1.0); gl_Position.z = min(far4.z / far4.w, 0.99999) * gl_Position.w; }`);
    sh.fragmentShader = "varying vec2 vEN;\nuniform vec2 uC;\nuniform vec4 uHole;\nuniform sampler2D uInside;\n" + sh.fragmentShader
      .replace("#include <map_fragment>", `vec2 q = (vEN - uHole.xy) / uHole.zw;
        if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && texture2D(uInside, q).r > 0.5) discard;
        #include <map_fragment>`)
      .replace("#include <fog_fragment>", `#include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(1500000.0, 2100000.0, distance(vEN, uC)));
        #endif`);
  };
  m.customProgramCacheKey = () => "fap-around-1";
  return m;
}

export class Around {
  constructor({ engine, country = readCountry }) {
    this.eng = engine;
    this.on = false;
    this.group = new Group();
    this.group.name = "Svet okoli Slovenije";
    engine.world.add(this.group);
    this.tiles = new Map();              // key -> {tex, mesh, used} | {wait: true} | {again: ms}
    this.stats = { tiles: 0, wanted: 0, inflight: 0 };
    this.shown = false;
    const one = new DataTexture(new Uint8Array([0]), 1, 1, RedFormat);
    one.needsUpdate = true;
    this.u = { uC: { value: { x: engine.frame.cE, y: engine.frame.cN } }, uHole: { value: new Vector4(0, 0, 1, 1) }, uInside: { value: one } };
    this.hole = null;
    this._frustum = new Frustum(); this._m = new Matrix4(); this._s = new Sphere();
    this._country = country;
    this._tries = this._askAt = 0;
  }

  setOn(on) {
    this.on = !!on;
    if (this.on) { this._askAt = 0; this._shape(); }
    if (!this.on) for (const k of [...this.tiles.keys()]) this._drop(k);
    this.group.visible = this.on;
    this.shown = false;
    this._key = "";
    this.eng.markDirty();
  }

  // without the shape of Slovenia there is no hole for it, so no map either: one failed read is not the end of it
  _shape() {
    if (this.hole || this._asked || performance.now() < this._askAt) return;
    this._asked = true;
    this._country().then((c) => { this._makeHole(c); this.eng.markDirty(); }, () => {
      this._asked = false;
      this._askAt = performance.now() + SHAPE_AGAIN_MS[Math.min(this._tries++, SHAPE_AGAIN_MS.length - 1)];
    });
  }

  // 1 where Slovenia is, HOLE cells in from its border
  _makeHole(c) {
    const { w, h } = c, n = w * h, a = new Int16Array(n);
    for (let i = 0; i < n; i++) a[i] = c.z[i] === NONE ? 0 : 99;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; a[i] = Math.min(a[i], (x ? a[i - 1] : 0) + 1, (y ? a[i - w] : 0) + 1); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; a[i] = Math.min(a[i], (x < w - 1 ? a[i + 1] : 0) + 1, (y < h - 1 ? a[i + w] : 0) + 1); }
    const px = new Uint8Array(n);                                 // rows from the south, as the texture has them
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[(h - 1 - y) * w + x] = a[y * w + x] > HOLE + 1 ? 255 : 0;
    const t = new DataTexture(px, w, h, RedFormat);
    t.unpackAlignment = 1; t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true;
    this.u.uInside.value = t;
    this.u.uHole.value.set(c.e0, c.n1 - h * c.step, w * c.step, h * c.step);
    this.hole = (e0, n0, e1, n1) => {
      const x0 = Math.floor((e0 - c.e0) / c.step), x1 = Math.floor((e1 - c.e0) / c.step), y0 = Math.floor((n0 - c.n1) / c.step) + h, y1 = Math.floor((n1 - c.n1) / c.step) + h;
      if (x0 < 0 || y0 < 0 || x1 >= w || y1 >= h || (x1 - x0) * (y1 - y0) > 40000) return false;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!px[y * w + x]) return false;
      return true;
    };
    this._key = "";
  }

  update() {
    if (!this.on) return false;
    if (!this.hole) { this._shape(); return false; }
    const { camera, frame } = this.eng, c = frame.toEN(camera.position), H = this.eng.canvas.clientHeight || 800, now = performance.now();
    const key = [c.E, c.N, c.z].map((v) => Math.round(v / Math.max(20, c.z / 50))).join() + [...camera.quaternion].map((v) => v.toFixed(2)).join() + H;
    let changed = false;
    if (key !== this._key || now - (this._at || 0) > 2000) {
      this._giveUp(Math.min(now - (this._at || now), 2500));
      this._key = key; this._at = now;
      camera.updateMatrixWorld();
      this._frustum.setFromProjectionMatrix(this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const sees = (e, n, r) => { this._s.center.set(e - frame.cE, 0, -(n - frame.cN)); this._s.radius = r; return this._frustum.intersectsSphere(this._s); };
      this.want = c.z > 0 ? wantedTiles({ E: c.E, N: c.N, z: c.z, far: Math.min(camera.far, this.eng.scene.fog.far * 1.02), px: H / 2 / Math.tan((camera.fov * Math.PI) / 360) }, this.hole, sees) : [];
      const live = new Set(this.want.map((t) => t.k));
      for (const k of live) { const t = this.tiles.get(k); if (t?.mesh) t.used = now; }
      this._evict(live);
      changed = this._show();
      this.shown = this.want.length > 0;
      this.stats.wanted = this.want.length;
    }
    this._next();
    this.stats.tiles = this.group.children.length;
    return changed;
  }

  // Four loads that never end held every place, and the map stayed away for the rest of the run (seen once in 40 starts, 26. 12. 2026).
  // Only the time in which 3D runs counts: behind another view the queue waits on purpose.
  _giveUp(ms) {
    for (const [k, t] of this.tiles) if (t.wait && (t.age = (t.age || 0) + ms) > STUCK_MS) { this.tiles.delete(k); t.stop.abort(); net.resume("around3d"); }
  }

  // first the coarse ones, so that nothing stays bare, then the finest, the nearest first; what is in between only when it is the finest
  _next() {
    const now = performance.now(), rank = (t) => (t.z <= ROOT_Z + 1 ? 0 : 1);
    if (this.stats.inflight >= MAX_INFLIGHT || !this.on) return;
    const list = (this.want || []).filter((t) => { const has = this.tiles.get(t.k); return (t.z <= ROOT_Z + 1 || !t.open) && (!has || (has.again && now > has.again)); }).sort((a, b) => rank(a) - rank(b) || a.d - b.d);
    for (const t of list.slice(0, MAX_INFLIGHT - this.stats.inflight)) this._load(t.k, t);
  }

  _show() {
    const draw = painted(this.want || [], (k) => !!this.tiles.get(k)?.mesh);
    let changed = false;
    for (const [k, t] of this.tiles) if (t.mesh && t.mesh.visible !== draw.has(k)) { t.mesh.visible = draw.has(k); changed = true; }
    return changed;
  }

  async _load(k, t) {
    const mark = { wait: true, stop: new AbortController() }, { signal } = mark.stop;
    const given = new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason), { once: true }));
    this.tiles.set(k, mark);
    this.stats.inflight++;
    try {
      const img = await Promise.race([given, (async () => {
        const r = await bgFetch(`/api/layers/tile/osm/${k}`, { priority: 6, group: "around3d", signal });
        if (!r.ok) throw new Error(String(r.status));
        return createImageBitmap(await r.blob(), { imageOrientation: "flipY" });
      })()]);
      if (this.tiles.get(k) !== mark) { img.close(); return; }        // switched off meanwhile
      const tex = new Texture(img);
      tex.colorSpace = SRGBColorSpace; tex.flipY = false; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
      const mesh = this._mesh(t, tex);
      this.tiles.set(k, { mesh, tex, used: performance.now() });
      this.group.add(mesh);
      this._show();
      this.eng.markDirty();
    } catch { if (this.tiles.get(k) === mark) this.tiles.set(k, { again: performance.now() + RETRY_MS }); } finally { this.stats.inflight--; this._next(); }
  }

  _mesh({ z, x, y }, tex) {
    const n = z < 7 ? 12 : z < 10 ? 6 : z < 13 ? 3 : 1, f = this.eng.frame, b = tileBox(z, x, y), oE = Math.round(b.e), oN = Math.round(b.n), pos = [], uv = [], nor = [], idx = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const p = wgs84ToD96(LAT(z, y + j / n), LON(z, x + i / n));
      pos.push(p.e - oE, 0, -(p.n - oN)); uv.push(i / n, 1 - j / n); nor.push(0, 1, 0);
      if (i < n && j < n) { const a = j * (n + 1) + i, d = a + n + 1; idx.push(a, d, a + 1, a + 1, d, d + 1); }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    geo.setIndex(idx);
    const mesh = new Mesh(geo, material(this.u, tex));
    mesh.position.set(oE - f.cE, 0, -(oN - f.cN));
    mesh.renderOrder = -1000 + z;
    mesh.frustumCulled = false;                                  // chosen by wantedTiles
    mesh.name = `Zemljevid ${z}/${x}/${y}`;
    return mesh;
  }

  _drop(k) {
    const t = this.tiles.get(k);
    this.tiles.delete(k);
    if (!t?.mesh) return;
    this.group.remove(t.mesh);
    t.mesh.geometry.dispose(); t.mesh.material.dispose(); t.tex.image?.close?.(); t.tex.dispose();
  }

  _evict(live) {
    const have = [...this.tiles].filter(([k, t]) => t.mesh && !live.has(k));
    let over = this.group.children.length - KEEP;
    if (over <= 0) return;
    for (const [k] of have.sort((a, b) => a[1].used - b[1].used)) { if (over-- <= 0) break; this._drop(k); }
  }
}
