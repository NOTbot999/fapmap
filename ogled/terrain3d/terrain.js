// The lidar terrain of Slovenia as a quadtree of patches (level of detail).
// 125 m patches at full 1 m detail near the camera, up to 32 km patches at 32 m far away. Where the terrain has no such
// fine level (the public package ends at 8 m) the 1 km patches stay, with a sharper picture near the camera (u.hi). Only what the camera
// looks at is refined and loaded; a patch is split only when all four children are ready, so nothing is ever bare.
//
// Contract:
//   const t = new Terrain({frame: Frame, tiles: TileStore, imagery: Imagery, uniforms, budget})
//                            budget: the engine's FrameBudget (budget.js): patches are built while the terrain's slice
//                            of the frame lasts (at least one per frame), holes first, then what is near and big on
//                            screen; without it a fixed 4 ms slice
//   t.group                  add it to the world group (scaled by the height exaggeration)
//   t.update(camera, frame)  -> true when what is shown changed (then draw a frame)
//   t.lodFactor              detail: refine while distance < size × lodFactor
//   t.setPalette(p)          relief colours, recoloured in place
//   t.setOpacity(a), t.setTwoSided(on)    see-through terrain / underside visible (noclip)
//   t.setDepthAlways(on)     the terrain writes depth also while see-through (a mod's water under the ground must not
//                            show through it: 🌊 Gladina, user 2026-12-19); on/off calls are counted
//   t.warmUp(renderer, camera, scene) -> Promise   compiles the see-through and two-sided shader variants in the
//                            background, so the first ⛰ Prosojnost terena / noclip does not stall (2026-12-14 test:
//                            1,1–1,5 s the first time); renderers without compileAsync: nothing
//   t.visibleRange(E, N, radius) -> [min, max] height of the detailed patches near (E, N) ("Vidno")
//   t.stats                  {patches, tris, tilesLoading, imagesLoading, imagesFailed, bare, waiting}
//                            waiting = patches wanted but not built in the last frame (no time left or no tile yet)
//   t.forgetTiles(["k/x_y"], below = 0) drops the patches made from these tiles, and all of the levels under below (own lidar or another precision switched); they are built again
//   t.reshape(["k/x_y"], bbox, hits = null) the heights of these tiles changed (a mod's height edit, tiles.js terrainEdits): the
//                            built patches made from them (inside bbox [e0, n0, e1, n1], if given) get their new shape
//                            in place (same image, no hole) -> how many. With a bbox also the patches in it whose tile was
//                            dropped meanwhile (the coarse ones far above): they keep the old shape until the tile, asked
//                            again once the patch is needed, is here

import { BufferAttribute, BufferGeometry, Box3, DataTexture, Frustum, Group, Matrix4, Mesh, FrontSide, DoubleSide, Vector3 } from "./three.js";
import { TILE } from "./tiles.js";
import { normalisePalette, reliefColourer } from "./palettes.js";
import { terrainMaterial } from "./shaders.js";

const SEG = 125;                     // segments per patch side (126 × 126 vertices)
const V = SEG + 1;
const OTHER = [1, 0, 3, 2];          // the side of the neighbour that meets side 0 north, 1 south, 2 west, 3 east
const ROOT = 32000;                  // a root patch = one level-5 tile
const MIN_PATCH = 125;
const IMAGE_WAIT_MS = 120;           // a patch that shows a stand-in asks for its own image after this long on screen
const VIEW_EDGE = 0.05, EDGE_MAX = 0.5;       // pictures: this share of the view more on every side counts as in view; the most while turning
const TURN_AHEAD_S = 0.3;            // … what comes into view in this long (rad/s × s, about the share of a 60° view)
const NEAR_M = 400;                  // pictures: the ground this close always counts as in view
const RESHAPE_MS = 8;                // reshape: at once for so long, the nearest patches first; the rest in the next frames (_buildWanted)
const SLICE_MS = 4;                  // without a FrameBudget: build time per frame
const REFINE = 1e9;                  // build priority (lower first): a patch that only refines what is shown comes
                                     // after every hole (nothing shown in its place yet)
const PATCH_KEEP_MS = 5000;          // a patch not visited for this long is dropped (real time, not frames)
const EVICT_EVERY_MS = 1000;
const SI_BOX = [372000, 30000, 628000, 196000];
const _INTS = [];                    // index scratch of _build (one build at a time)
const _ints = (slot, len) => (_INTS[slot] ||= new Int32Array(len));

export class Terrain {
  constructor({ frame, tiles, imagery, uniforms, budget = null }) {
    this.budget = budget;
    this.f = frame;                  // coordinate frame: origin and exaggeration
    this.tiles = tiles;
    this.imagery = imagery;
    this.group = new Group();
    this.group.name = "Teren";
    this.patches = new Map();
    this.lodFactor = 2.2;
    this.palette = normalisePalette();
    this.alpha = 1;
    this.twoSided = false;
    this.uniforms = uniforms;
    this.baseMat = terrainMaterial(uniforms);
    imagery.look = (m) => this._look(m);
    this._frustum = new Frustum();
    this._ahead = new Frustum();         // the same with an edge around it (_watch)
    this._wide = new Matrix4();
    this._dir = new Vector3();
    this._m4 = new Matrix4();
    this._box = new Box3();
    this.stats = { patches: 0, tris: 0, tilesLoading: 0, imagesLoading: 0 };
    this.frame = 0;
    this.now = 0;                    // performance.now() of this update: every age below is in real ms
    this._evictAt = 0;
  }

  // ------------------------------------------------------------------ one patch
  _build(e0, n0, S) {
    const k = this._level(S);     // tile level with the right spacing
    const T = TILE(k), sp = 2 ** k, tx = Math.floor(e0 / T), ty = Math.floor(n0 / T);
    const t = this.tiles.get(k, tx, ty);
    if (t.state === "missing") return "missing";
    if (t.state !== "ready") return null;
    const h = t.h, n = t.n, step = S / SEG / sp, d = S / SEG;
    const c0 = (e0 - tx * T) / sp, r0 = ((ty + 1) * T - (n0 + S)) / sp;
    // the tile nodes each row and column reads, clamped to the tile once (step 2: no clamping per height read)
    const cl = (x) => Math.min(n - 1, Math.max(0, x));
    const COL = _ints(0, V), COLW = _ints(1, V), COLE = _ints(2, V), ROW = _ints(3, V), ROWN = _ints(4, V), ROWS = _ints(5, V);
    for (let q = 0; q < V; q++) {
      const c = c0 + q * step, r = r0 + q * step;
      COL[q] = cl(c); COLW[q] = cl(c - step); COLE[q] = cl(c + step);
      ROW[q] = cl(r) * n; ROWN[q] = cl(r - step) * n; ROWS[q] = cl(r + step) * n;
    }
    const pos = new Float32Array(V * V * 3), nor = new Float32Array(V * V * 3), col = new Float32Array(V * V * 3);
    const uv = new Float32Array(V * V * 2), valid = new Uint8Array(V * V), colour = reliefColourer(this.palette);
    // ground a mod's height edit moved (t.h0 = the tile's own heights): the node or a neighbour changed by over 0.25 m.
    // Steep faces there get bare ground instead of the photo (shaders.js fapEditFace); everywhere else 0.
    const h0 = t.h0, edit = new Uint8Array(V * V);
    const moved = h0 ? (a) => Math.abs(h[a] - h0[a]) > 0.25 : null;
    const park = Number.isFinite(t.min) ? t.min : 0, d2 = 2 * d, half = S / 2;
    let zmin = Infinity, zmax = -Infinity;
    for (let j = 0, v = 0; j < V; j++) {
      const R = ROW[j], RN = ROWN[j], RS = ROWS[j], zj = j * d - half, vj = j / SEG;
      for (let i = 0; i < V; i++, v++) {
        const C = COL[i], i3 = v * 3;
        let z = h[R + C];
        const good = z === z;                                          // not NaN (the tiles hold no infinities)
        valid[v] = good ? 1 : 0;
        if (good) { if (z < zmin) zmin = z; if (z > zmax) zmax = z; } else z = park;   // parked: its triangles are dropped
        const gx = (h[R + COLE[i]] - h[R + COLW[i]]) / d2, gy = (h[RN + C] - h[RS + C]) / d2;
        const inv = 1 / Math.sqrt(gx * gx + 1 + gy * gy);
        pos[i3] = i * d - half; pos[i3 + 1] = z; pos[i3 + 2] = zj;    // local: x east, z south
        nor[i3] = -gx * inv || 0; nor[i3 + 1] = inv || 1; nor[i3 + 2] = gy * inv || 0;
        colour(z, Math.sqrt(gx * gx + gy * gy), col, i3);
        uv[v * 2] = i / SEG; uv[v * 2 + 1] = vj;                       // image row 0 = north edge
        if (moved && (moved(R + C) || moved(R + COLE[i]) || moved(R + COLW[i]) || moved(RN + C) || moved(RS + C))) edit[v] = 255;
      }
    }
    const idx = new Uint16Array(SEG * SEG * 6);
    let m = 0;
    const [a0, b0, a1, b1] = SI_BOX;
    const inside = e0 + 0.5 * d >= a0 && e0 + S - 0.5 * d <= a1 && n0 + 0.5 * d >= b0 && n0 + S - 0.5 * d <= b1;
    for (let j = 0; j < SEG; j++) {
      const nn = n0 + S - (j + 0.5) * d;
      if (!inside && (nn < b0 || nn > b1)) continue;
      for (let i = 0, a = j * V; i < SEG; i++, a++) {
        if (!inside) { const e = e0 + (i + 0.5) * d; if (e < a0 || e > a1) continue; }
        const b = a + 1, c = a + V, q = c + 1;
        if (valid[a] && valid[b] && valid[c]) { idx[m++] = a; idx[m++] = c; idx[m++] = b; }
        if (valid[b] && valid[c] && valid[q]) { idx[m++] = b; idx[m++] = c; idx[m++] = q; }
      }
    }
    if (!m) return "empty";
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("normal", new BufferAttribute(nor, 3));
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    g.setAttribute("aEdit", new BufferAttribute(edit, 1, true));
    g.setIndex(new BufferAttribute(idx.subarray(0, m), 1));
    g.computeBoundingSphere();
    const mesh = new Mesh(g, this.baseMat);
    const o = this.f.toLocal(e0 + S / 2, n0 + S / 2, 0);
    mesh.position.set(o.x, 0, o.z);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    const edges = new Float32Array(4 * V);          // original edge heights: snapped to coarser neighbours and back
    const known = new Uint8Array(4 * V);            // 0: no height there (parked)
    for (let q = 0; q < V; q++) {
      edges[q] = pos[q * 3 + 1]; edges[V + q] = pos[(SEG * V + q) * 3 + 1];
      edges[2 * V + q] = pos[q * V * 3 + 1]; edges[3 * V + q] = pos[(q * V + SEG) * 3 + 1];
      known[q] = valid[q]; known[V + q] = valid[SEG * V + q]; known[2 * V + q] = valid[q * V]; known[3 * V + q] = valid[q * V + SEG];
    }
    mesh.userData = { e0, n0, S, k, zmin, zmax, edges, known, edgeKey: "" };
    return mesh;
  }

  // the patch at (e0, n0, S); not built yet: it is wanted, with a priority (lower first): its distance in patch
  // sizes (near and big on screen first), plus REFINE when something is shown in its place already (not a hole)
  _patch(e0, n0, S, pri = 0) {
    const key = `${S}/${e0}/${n0}`;
    let p = this.patches.get(key);
    if (!p) { p = { mesh: null, state: "new", e0, n0, S, want: -1, pri: 0 }; this.patches.set(key, p); }
    p.used = this.now;
    if (p.old) pri = REFINE + (pri % REFINE);                         // it stands there with its old shape: after every hole
    if (p.old || (!p.mesh && p.state === "new")) {
      if (p.want !== this._pass) { p.want = this._pass; p.pri = pri; this._wanted.push(p); } else if (pri < p.pri) p.pri = pri;
    }
    return p;
  }

  _level(S) { return Math.max(0, Math.min(this.tiles.coarsest ?? 5, Math.floor(Math.log2(S / SEG)))); }       // the tile level with the right spacing

  // is there terrain for patches of size S here? (the four halves of a patch always lie in one tile)
  _finer(e0, n0, S) {
    const k = this._level(S), T = TILE(k);
    return this.tiles.has(k, Math.floor(e0 / T), Math.floor(n0 / T));
  }

  _dist(e0, n0, S, zc) {
    const cam = this._cam;
    const dx = Math.max(e0 - cam.E, 0, cam.E - (e0 + S)), dy = Math.max(n0 - cam.N, 0, cam.N - (n0 + S));
    return Math.hypot(dx, dy, cam.z - zc);
  }

  // build the wanted patches in priority order while the slice lasts; at least one per frame, so loading always
  // goes on. Those that do not fit still ask for their height tile (in the same order): it is there next frame.
  _buildWanted() {
    const list = this._wanted;
    list.sort((a, b) => a.pri - b.pri);
    const until = this.budget ? this.budget.until("terrain") : performance.now() + SLICE_MS;
    const t0 = performance.now();
    let est = this._buildMs || 1, i = 0, waiting = 0;
    for (; i < list.length; i++) {
      const t = performance.now();
      if (this.built > 0 && t + est * 0.5 > until) break;            // the next one would not fit (half may: ±)
      const p = list[i], r = p.old ? this._reform(p) : this._build(p.e0, p.n0, p.S);
      if (p.old) { if (!r) waiting++; else { p.old = false; this.built++; } } else if (r instanceof Mesh) {
        p.mesh = r; p.state = "ready"; this.built++;
        est = est * 0.8 + (performance.now() - t) * 0.2;            // what one build costs here (the next one's fit)
      } else if (r) p.state = r;
      else waiting++;                                               // its tile is not there yet
    }
    this._buildMs = est;
    for (; i < list.length; i++) {                                 // no time left: only ask for the tiles
      const p = list[i], k = this._level(p.S), T = TILE(k);
      const gone = this.tiles.get(k, Math.floor(p.e0 / T), Math.floor(p.n0 / T)).state === "missing";
      if (gone && p.old) p.old = false; else if (gone) p.state = "missing";
      else waiting++;
    }
    this.budget?.spent("terrain", performance.now() - t0);
    this.waiting = waiting;
    list.length = 0;
  }

  _inView(e0, n0, S, p, frustum = this._frustum) {
    const u = p.mesh?.userData, ex = this.f.exag;
    const lo = this.f.toLocal(e0, n0 + S, (u ? u.zmin : -300)), hi = this.f.toLocal(e0 + S, n0, (u ? u.zmax : 3000));
    this._box.min.set(lo.x, lo.y * ex, lo.z);
    this._box.max.set(hi.x, hi.y * ex, hi.z);
    return frustum.intersectsBox(this._box);
  }

  // ------------------------------------------------------------------ per frame
  update(camera, frame) {
    this.frame = frame;
    this.now = performance.now();
    this.tiles.frame = frame;
    this.tiles.now = this.now;
    this.built = 0;
    this._pass = (this._pass || 0) + 1;
    const cam = this.f.toEN(camera.position);
    this._cam = cam;
    this._frustum.setFromProjectionMatrix(this._m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const show = new Set();
    let tris = 0;
    const [a0, b0, a1, b1] = SI_BOX;
    this._wanted ||= [];
    // cov: something is shown in this patch's place already (an ancestor's mesh): building it only refines
    const visit = (e0, n0, S, pri, cov) => {
      if (e0 > a1 || e0 + S < a0 || n0 > b1 || n0 + S < b0) return true;
      const p = this._patch(e0, n0, S, pri);
      if (p.state === "missing" || p.state === "empty") return true;
      const zc = p.mesh ? (p.mesh.userData.zmin + p.mesh.userData.zmax) / 2 : cam.z - 50;
      const dist = this._dist(e0, n0, S, zc);
      // refine what is in view, and the ground right around the camera (turning never shows a hole)
      const close = S > MIN_PATCH && dist < S * this.lodFactor && (dist < S * 0.6 || this._inView(e0, n0, S, p)), finer = close && this._finer(e0, n0, S / 2);
      if (p.mesh) p.mesh.userData.hi = close && !finer && S <= 1000;
      if (finer) {
        const h = S / 2, kids = [[e0, n0 + h], [e0 + h, n0 + h], [e0, n0], [e0 + h, n0]];
        const covered = cov || !!p.mesh;
        // the four children get one priority (the parent's distance): they are built together and the split shows
        const kp = (covered ? REFINE : 0) + dist / h;
        let ready = true;
        for (const [e, n] of kids) { const c = this._patch(e, n, h, kp); if (!(c.mesh || c.state === "missing" || c.state === "empty")) ready = false; }
        if (ready || !p.mesh) {
          let all = true;
          for (const [e, n] of kids) all = visit(e, n, h, kp, covered) && all;
          if (all || !p.mesh) return all;
        }
      }
      if (!p.mesh) return false;
      show.add(p.mesh);
      tris += p.mesh.geometry.index.count / 3;
      return true;
    };
    for (let e = Math.floor(a0 / ROOT) * ROOT; e < a1; e += ROOT)
      for (let n = Math.floor(b0 / ROOT) * ROOT; n < b1; n += ROOT) visit(e, n, ROOT, this._dist(e, n, ROOT, 0) / ROOT, false);
    this._buildWanted();

    let changed = this.built > 0, swapped = !!this._reshaped;   // the edges depend only on which patches are shown and on their shape
    this._reshaped = false;
    for (const m of [...this.group.children]) if (!show.has(m)) { this.group.remove(m); m.userData.since = 0; changed = swapped = true; }
    for (const m of show) if (m.parent !== this.group) { this.group.add(m); m.userData.since = this.now; changed = swapped = true; }
    if (swapped) this._joinEdges(show);
    changed = this._images(show, camera) || changed;
    if (this.now - this._evictAt >= EVICT_EVERY_MS) { this._evictAt = this.now; this._evict(); }
    this.stats = { patches: show.size, tris, tilesLoading: this.tiles.inflight, imagesLoading: this.imagery.inflight,
      imagesFailed: this.imagery.failed, bare: this.bare, waiting: this.waiting };
    return changed;
  }

  // No cracks between levels: the edge vertices of a patch go onto the straight lines of its coarser neighbour's edge as
  // that edge is DRAWN. A patch has 125 steps (an odd number), so a corner of a patch can lie in the middle of a
  // coarser patch's step: it moves onto that line, and everything that meets there must take the moved height.
  // corner(E, N) is that one height for all patches at a point (null: nobody moves it). It asks only coarser and
  // coarser patches, so it ends. All heights come from the shown patches themselves (u.edges), never from tiles
  // that may be dropped by now.
  _joinEdges(show) {
    const bySize = new Map(), id = (x, y) => x * 65536 + y;
    for (const m of show) {
      const u = m.userData;
      if (!bySize.has(u.S)) bySize.set(u.S, new Map());
      bySize.get(u.S).set(id(u.e0 / u.S, u.n0 / u.S), m);
    }
    const sizes = [...bySize.entries()].sort((a, b) => a[0] - b[0]);
    const at = (E, N) => { for (const [S, ms] of sizes) { const m = ms.get(id(Math.floor(E / S), Math.floor(N / S))); if (m) return m; } return null; };
    // sides: 0 north, 1 south, 2 west, 3 east; vertex q counts from the west or from the north
    const corners = new Map();
    const corner = (E, N) => {
      const key = E * 1e7 + N;
      let z = corners.get(key);
      if (z !== undefined) return z;
      let big = null;
      for (const [x, y] of [[E - 0.5, N - 0.5], [E + 0.5, N - 0.5], [E - 0.5, N + 0.5], [E + 0.5, N + 0.5]]) {
        const m = at(x, y);
        if (m && (!big || m.userData.S > big.userData.S)) big = m;
      }
      z = null;
      if (big && (E % big.userData.S || N % big.userData.S)) {              // not its corner: inside one of its edges
        const u = big.userData;
        z = N === u.n0 + u.S ? line(big, 0, E) : N === u.n0 ? line(big, 1, E) : E === u.e0 ? line(big, 2, N) : line(big, 3, N);
      }
      corners.set(key, z);
      return z;
    };
    const vertex = (m, s, q) => {
      const u = m.userData;
      if (q === 0 || q === SEG) {
        const z = corner(s === 3 || (s < 2 && q) ? u.e0 + u.S : u.e0, s === 0 || (s > 1 && !q) ? u.n0 + u.S : u.n0);
        if (z !== null) return z;
      }
      return u.known[s * V + q] ? u.edges[s * V + q] : null;
    };
    const line = (m, s, a) => {                      // the drawn edge s of a patch at a (E on 0 and 1, N on 2 and 3)
      const u = m.userData, f = (s < 2 ? a - u.e0 : u.n0 + u.S - a) / u.S * SEG;
      const q = Math.min(SEG - 1, Math.floor(f + 1e-9)), t = f - q, h0 = vertex(m, s, q);
      if (h0 === null || t < 1e-6) return h0;
      const h1 = vertex(m, s, q + 1);
      return h1 === null ? null : h0 * (1 - t) + h1 * t;
    };
    for (const m of show) {
      const u = m.userData, S = u.S, cx = u.e0 + S / 2, cy = u.n0 + S / 2;
      const nb = [at(cx, u.n0 + S + 0.5), at(cx, u.n0 - 0.5), at(u.e0 - 0.5, cy), at(u.e0 + S + 0.5, cy)].map((n) => (n && n.userData.S > S ? n : null));
      // what the edges depend on: which coarser patches (a reshaped one has a new geometry), the moved corners of both
      const key = [corner(u.e0, u.n0), corner(u.e0 + S, u.n0), corner(u.e0, u.n0 + S), corner(u.e0 + S, u.n0 + S),
        ...nb.flatMap((n, s) => (n ? [n.geometry.id, vertex(n, OTHER[s], 0), vertex(n, OTHER[s], SEG)] : [0]))].join(",");
      if (u.edgeKey !== key) { u.edgeKey = key; this._snapEdges(m, nb, line, vertex); }
    }
  }

  _snapEdges(m, nb, line, vertex) {
    const u = m.userData, d = u.S / SEG, ys = m.geometry.attributes.position.array;
    let moved = false;
    for (let s = 0; s < 4; s++) {
      for (let q = 0; q < V; q++) {
        const i = (s === 0 ? q : s === 1 ? SEG * V + q : s === 2 ? q * V : q * V + SEG) * 3 + 1;
        const z = q === 0 || q === SEG ? vertex(m, s, q) : nb[s] ? line(nb[s], OTHER[s], s < 2 ? u.e0 + q * d : u.n0 + u.S - q * d) : null;
        const y = Math.fround(z ?? u.edges[s * V + q]);
        if (ys[i] !== y) { ys[i] = y; moved = true; }
      }
    }
    if (moved) m.geometry.attributes.position.needsUpdate = true;
  }

  // the order of the pictures (user 29. 12. 2026: »3D slike po bližini in pogledom«): 0 = in view with VIEW_EDGE of the picture more on every
  // side (more while the camera turns), or within NEAR_M of the camera on the map, however high it is; 1 = beside the view; 2 = behind the camera
  _watch(camera) {
    const q = camera.quaternion, was = this._turn;
    if (!was || this.now > was.at) {
      const s = was ? Math.min(1, (this.now - was.at) / 1000) : 1;
      this._turn = { q: q.clone(), at: this.now, rate: was && s > 0 ? Math.max(was.q.angleTo(q) / s, was.rate * Math.exp(-3 * s)) : 0 };
    }
    const wide = 1 + 2 * Math.min(EDGE_MAX, VIEW_EDGE + this._turn.rate * TURN_AHEAD_S);
    this._wide.copy(camera.projectionMatrix);
    for (const k of [0, 4, 8, 12, 1, 5, 9, 13]) this._wide.elements[k] /= wide;      // x and y of the picture drawn that much smaller
    this._ahead.setFromProjectionMatrix(this._m4.multiplyMatrices(this._wide, camera.matrixWorldInverse));
    camera.getWorldDirection(this._dir);
  }

  _rank(m, camera) {
    const u = m.userData;
    const dx = Math.max(u.e0 - this._cam.E, 0, this._cam.E - u.e0 - u.S), dy = Math.max(u.n0 - this._cam.N, 0, this._cam.N - u.n0 - u.S);
    if (Math.hypot(dx, dy) < NEAR_M || this._inView(u.e0, u.n0, u.S, { mesh: m }, this._ahead)) return 0;
    return (m.position.x - camera.position.x) * this._dir.x + (m.position.z - camera.position.z) * this._dir.z < 0 ? 2 : 1;
  }

  // images by that order, then nearest first; a waiting patch shows its ancestor's image
  _images(show, camera) {
    let changed = false;
    const want = [];
    this._watch(camera);
    this.bare = 0;                                   // patches with no picture at all yet (tests: never while flying)
    for (const m of show) {
      const u = m.userData;
      const mat = this.imagery.material(u, this.now) || this.baseMat;
      if (mat === this.baseMat) this.bare++;
      if (m.material !== mat) { m.material = mat; changed = true; }
      // its own image of the current source is on (id: generation|from|uuid); after a layer change the old
      // source's id is still there until the new image comes, so it must not stop the request (2026-12-14: a still
      // camera stayed without pictures after ▤ Sloji until it moved)
      const own = u.img?.id.startsWith(`${this.imagery.generation}|own|`);
      if (own && (!u.hi || u.img.hi)) continue;
      // a level shown only on the way to a finer one (step 2 builds one level per frame) would ask the server for
      // an image nobody needs: a patch that already shows a stand-in asks after IMAGE_WAIT_MS on screen
      if (mat !== this.baseMat && this.now - (u.since || 0) < IMAGE_WAIT_MS) { changed = true; continue; }
      want.push([m.position.distanceToSquared(camera.position) * (u.S / 125) + (own ? 1e12 : 0), u, this._rank(m, camera)]);      // the sharper picture after every first one
    }
    // the coarse root images first (every place gets a picture fast), then by distance
    want.sort((a, b) => (b[1].S >= 16000) - (a[1].S >= 16000) || a[2] - b[2] || a[0] - b[0]);
    const last = want.findLastIndex(([, , r]) => r === 0);
    this.imagery.request(want.map(([, u]) => u), this.now, last + 1);
    return changed;
  }

  _evict() {
    for (const [key, p] of this.patches) {
      if (this.now - p.used <= PATCH_KEEP_MS) continue;
      if (p.mesh) { p.mesh.geometry.dispose(); this.imagery.forget(p.mesh.userData); }
      this.patches.delete(key);
    }
    this.imagery.evict(this.now, this._cam, this.lodFactor);
    this.tiles.evict();
  }

  // ------------------------------------------------------------------ look
  setPalette(pal) {
    this.palette = normalisePalette(pal);
    const colour = reliefColourer(this.palette);
    for (const p of this.patches.values()) {       // recolour in place: no blank terrain while rebuilding
      const g = p.mesh?.geometry;
      if (!g) continue;
      const pos = g.attributes.position.array, nor = g.attributes.normal.array, col = g.attributes.color.array;
      for (let i = 0; i < pos.length; i += 3) colour(pos[i + 1], Math.hypot(nor[i], nor[i + 2]) / (nor[i + 1] || 1), col, i);
      g.attributes.color.needsUpdate = true;
    }
  }

  setOpacity(a) { this.alpha = a; this._relook(); }
  setTwoSided(on) { this.twoSided = on; this._relook(); }
  setDepthAlways(on) { this.depthAlways = Math.max(0, (this.depthAlways || 0) + (on ? 1 : -1)); this._relook(); }

  _relook() {
    this._look(this.baseMat);
    for (const p of this.patches.values()) if (p.mesh?.userData.img) this._look(p.mesh.userData.img.mat);
  }

  _look(m) {
    const transparent = this.alpha < 0.999, side = this.twoSided ? DoubleSide : FrontSide;
    // only a change of the shader variant needs a new program; the opacity slider alone does not (before: every
    // slider step marked all ~200 patch materials for a rebuild)
    if (m.transparent !== transparent || m.side !== side) m.needsUpdate = true;
    m.opacity = this.alpha;
    m.transparent = transparent;
    m.depthWrite = this.alpha > 0.6 || this.depthAlways > 0;
    m.side = side;
  }

  warmUp(renderer, camera, scene) {
    if (typeof renderer?.compileAsync !== "function") return Promise.resolve();
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
    geo.setAttribute("color", new BufferAttribute(new Float32Array(9), 3));
    const tex = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    const g = new Group(), mats = [];
    const second = { tex, rep: 1, ou: 0, ov: 0 };                // the compare split (two sources) has its own shader
    for (const [t, two] of [[null, null], [tex, null], [tex, second]]) {
      for (const [transparent, side] of [[true, FrontSide], [false, DoubleSide], [true, DoubleSide]]) {
        const m = terrainMaterial(this.uniforms, t, two);
        Object.assign(m, { transparent, side, opacity: transparent ? 0.5 : 1, depthWrite: !transparent });
        const mesh = new Mesh(geo, m);
        mesh.frustumCulled = false;
        g.add(mesh);
        mats.push(m);
      }
    }
    // the materials are kept (not disposed): three.js frees a program as soon as no material uses it any more
    this._warm = { g, mats, geo, tex };
    return renderer.compileAsync(g, camera, scene).catch((err) => console.warn("terrain warm-up", err));
  }

  visibleRange(E, N, radius = 8000) {
    let lo = Infinity, hi = -Infinity;
    for (const m of this.group.children) {
      const u = m.userData;
      if (u.S > 4000 || Math.hypot(u.e0 + u.S / 2 - E, u.n0 + u.S / 2 - N) > radius) continue;
      lo = Math.min(lo, u.zmin);
      hi = Math.max(hi, u.zmax);
    }
    return Number.isFinite(lo) ? [lo, hi] : null;
  }

  forgetTiles(keys, below = 0) {
    const drop = new Set(keys);
    for (const [key, p] of this.patches) {
      const [S, e0, n0] = key.split("/").map(Number);
      const k = this._level(S), T = TILE(k);
      if (k >= below && !drop.has(`${k}/${Math.floor(e0 / T)}_${Math.floor(n0 / T)}`)) continue;
      if (p.mesh) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); this.imagery.forget(p.mesh.userData); }
      this.patches.delete(key);
      this._reshaped = true;
    }
  }

  // the new shape of a built patch from its tile; the old mesh keeps its material and image. -> what _build gave (null: no tile yet)
  _reform(p) {
    const m = this._build(p.e0, p.n0, p.S);
    if (!(m instanceof Mesh)) return m;
    const u = p.mesh.userData;
    p.mesh.geometry.dispose();
    p.mesh.geometry = m.geometry;
    Object.assign(u, { zmin: m.userData.zmin, zmax: m.userData.zmax, edges: m.userData.edges, known: m.userData.known, edgeKey: "" });
    this._reshaped = true;
    return m;
  }

  reshape(keys, bbox = null, hits = null) {
    const want = new Set(keys), now = [];
    let n = 0;
    for (const [key, p] of this.patches) {
      if (!p.mesh) continue;
      const [S, e0, n0] = key.split("/").map(Number);
      const k = this._level(S), T = TILE(k);
      if (bbox && (e0 > bbox[2] || e0 + S < bbox[0] || n0 > bbox[3] || n0 + S < bbox[1])) continue;
      const tile = `${k}/${Math.floor(e0 / T)}_${Math.floor(n0 / T)}`, d = (2 * S) / SEG;       // (its slopes read a node further)
      if (hits && !hits(e0 - d, n0 - d, e0 + S + d, n0 + S + d)) continue;
      if (want.has(tile)) { now.push([this._cam ? this._dist(e0, n0, S, p.mesh.userData.zmax) : 0, p]); continue; }
      else if (bbox && this.tiles.tiles.get(tile)?.state !== "ready") p.old = true;      // only looked at: nothing is loaded for a patch nobody sees
      else continue;
      n++;
    }
    const until = performance.now() + RESHAPE_MS;
    for (const [, p] of now.sort((a, b) => a[0] - b[0])) {
      if (performance.now() > until) { p.old = true; n++; } else if (this._reform(p) instanceof Mesh) { p.old = false; n++; }
    }
    return n;
  }

  dispose() {
    for (const p of this.patches.values()) { p.mesh?.geometry.dispose(); this.imagery.forget(p.mesh?.userData); }
    this.patches.clear();
    this.baseMat.dispose();
  }
}
