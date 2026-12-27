// 3D buildings (OSM): walls from the footprint up to the eaves, a roof shape from the footprint (buildroof.js: gable,
// hipped, pyramid or flat) and a procedural look without image assets (plaster walls with storeys and windows, tiled
// pitched roofs in red/brown tones, grey flat roofs). Every building keeps its true height under the height
// exaggeration (like the trees).
// Tiles of 2 × 2 km (format: app/terrain/buildings.py) load around the camera, in front of it first, and are
// dropped again farther out. One merged mesh (one draw call) per tile, built in buildings-worker.js one tile at a
// time, so the frame rate stays smooth; the page only reads the ground heights under the corners.
// Level of detail (phase 11 piece 11): the worker also builds a coarse mesh of the tile (flat-topped prisms over
// simplified footprints, up to the mean roof height, plain colours without the facade pattern, front faces only).
// A tile farther than ~1.5 km from the camera (to its nearest building) shows the coarse mesh, nearer the full one,
// with hysteresis (lod.js); still one draw call per tile. The vertex arrays are freed in the page once the graphics
// card has them.
// Measured heights (phase 11 piece 10 part B): a tile that touches a downloaded CLSS lidar sheet (clss3d.js) also gets
// the roof heights the server measured in the lidar (GET /api/terrain/buildings/heights/{x}_{y}.bin, NaN = none);
// buildroof.js then puts the eaves so the roof reaches that height. Where the lidar gives a height it wins.
// Cadastre heights (STATUS Q16): with the switch "🏢 Višine stavb iz katastra (GURS)" on, every tile also gets the ridge
// heights from the GURS real estate cadastre (kataster3d.js, app/terrain/kataster.py); buildroof.js uses them where
// the lidar gives none (lidar > cadastre > the tile's OSM height / 6 m default).
//
// Contract:
//   const B = new Buildings({engine, heightAt, clss, kataster})   clss: a Clss3D (clss3d.js) or null; kataster: a
//                                                                  Kataster3D (kataster3d.js) or null
//   await B.init()          false when there is no building data
//   B.setOn(on), B.setRange(metres), B.update() (a few times a second) -> true when the scene changed
//   B.forgetSheets(keys)    tiles touching those CLSS sheets are loaded and built again (lidar switched / changed)
//   B.forgetAll()           every tile is loaded and built again (the cadastre switch)
//   B.setToy({walls, roofs} | null)   🏞 Maketa (2026-12-13): the model kit look – walls in the look pack's pastel
//                           colours with white window frames, crossed panes, shutters, corner stones and a stone plinth,
//                           bigger crisp roof tiles in its roof colours, flat roofs with seams; null = the normal look.
//                           The kit models (buildroof.js toyInto: chimneys, eave boards, parapets, stair houses on
//                           flat roofs) are a third mesh per tile, built only while the maketa look is on (tiles built
//                           without them are built again; the old ones stay on screen until then) and shown only near
//                           (with the full mesh). Off: they are hidden, nothing is built.
//   B.setNeon({walls, roofs, windows, glow} | null)   a neon look (look3d buildings.style "neon", 2026-12-15): dark
//                           walls and roofs in the pack's colours, windows lit at random in its window colours and a
//                           glowing shop band over the ground floor, added as light after the lighting (they shine at
//                           night); far away the walls glow faintly in the mean window colour. null = the normal look.
//   B.setLit({walls, windows, lights, glow, roof_snow} | null)   a lit look (look3d buildings.style "lit", 2026-12-15,
//                           e.g. Božič): the normal facades (plaster with storeys, framed windows, shutters, plinth) in
//                           the pack's wall colours with weathered patches, most windows lit warm from inside (a soft
//                           gradient, a few dark), light strings along the eaves of tiled roofs in the pack's light
//                           colours, roofs under snow (roof_snow 0..1); the glow is light added after the lighting.
//   B.setRoofSnow(0..1)     snow on the roofs alone (any style)
//   B.setReal({wall, roof, wallCell, roofCell, flatCell, tintOf, tints} | null)   the realistic look (2026-12-21, mod
//                           »Realistična Slovenija«): every building gets its kind from OSM (app/terrain/buildtypes.py,
//                           GET /api/terrain/buildings/types/{x}_{y}.json; unknown ones guessed from size and height in
//                           buildroof.js) and the roof:shape OSM gives; walls and roofs are pictures from two atlases
//                           (wall: 2048 × 2048, 4 × 4 cells; roof: 2048 × 1024, 4 × 2 cells; cells counted from the
//                           top left). A wall cell is a facade 6 m wide and two storeys of 3 m: the lower half is the
//                           ground floor, the upper half repeats for every storey above. A roof cell covers 4 × 4 m.
//                           wallCell[kind], roofCell[kind] (pitched), flatCell[kind] = the cell of each building kind
//                           (16 entries, REAL_TYPES); tintOf[kind] 0..1 = how much the building's own colour (one of
//                           tints[4], picked per building) tints its walls. Far away the mean colour of the cell
//                           (the atlas's smallest mipmaps). Tiles built without kinds are built again; null = the
//                           normal look (the kinds stay in the tiles, the other looks ignore them).
//   Edits of single buildings (2026-12-21, for mods: the objects tool of 🏞 Teren in voda moves, turns and removes OSM
//   buildings; a mod cannot change the merged tile meshes itself):
//   B.pick(ray) -> {id, E, N, g, height, dist, at} | null   the nearest shown building the ray (a three.js Ray in scene
//                           coordinates, e.g. Raycaster.ray) meets; walls up to its highest point, the roof as a flat top
//                           over the footprint. id = "<tile key>/<E>/<N>" (the centre of the footprint, 0.1 m): it stays
//                           the same while the building data does not change; g = its ground height, height = its
//                           highest point above the ground (m); at = {E, N, z} where the ray meets it (z as frame.toEN
//                           gives it: compare with the ground hit, the terrain is not checked here)
//   B.hide(id, on = true)   the building is not drawn (also in tiles loaded or built later, until hide(id, false));
//                           hidden ones are drawn with geometry groups (two or more draw calls for that tile)
//   B.hidden -> [id]        the hidden ones
//   B.setClear(id, {bbox, test(E, N) -> bool} | null)   no building stands where test says true (a mod's road; as trees.js): a corner, the middle of a wall or of
//                           the house in it; also in tiles loaded later.  B.cleared(id) -> how many, in the tiles that are loaded
//   B.extract(id) -> {group, E, N, g, ring, height} | null   a copy of the building alone, the same look as in the
//                           tile (it shares the tile material, the true height under the exaggeration): group (a
//                           three.js Group) has the footprint centre at x = z = 0 and the ground at y = 0, so the
//                           caller adds it to eng.world at frame.toLocal(E, N, ground) and turns it about y; ring =
//                           [[dE, dN] …] the footprint from the centre (m). null while its tile is not loaded (ask
//                           again later). The caller owns the group: B.dispose(group) frees its geometry.
//   B.setAbsent(ask | null, from = -1)   many buildings at once that are not drawn (2026-12-23, 🕰 Časovni stroj: they were
//                           not there yet on the old photo). ask({key, E, N, rings}) -> Promise<Uint8Array | null>: one
//                           per building of the tile, 1 = not there; rings = the footprints [[[dE, dN] …] …] from (E, N).
//                           Asked once for every tile shown or built later. from = drawing-buffer pixels from the left
//                           where they start to be missing (-1 = everywhere, the curtain's line otherwise). Still one
//                           draw call per tile; null = all are back, as if never asked.
//   B.absentFrom(px)        moves that line
//   B.setCoded(ask | null, others = null)   buildings in the colour of what they are (2026-12-23, the pack Promet: bus
//                           stations, car parks, airports …). ask({key}) -> Promise<Uint8Array | null>: 4 bytes per building
//                           of the tile, r g b (sRGB) and one unused; 0 0 0 = not coded. others = "#rrggbb": the colour the
//                           rest fades towards (null: as they are). One user at a time; null = off.
//   Roof colours (2026-12-23, user: "z ortofota"): in the normal and the lit look every roof has its colour from the
//   ortho photo (app/terrain/roofcolors.py, GET /api/terrain/buildings/roofs/{x}_{y}.bin); painted on a tile when they
//   come, until then (and where the photo cannot be had) one of a few colours picked per building.
//   B.stats = {tiles, vertices, full, coarse, shownVertices, building, lastMs, lidar (buildings with a measured
//              height), kataster (buildings with a cadastre height)}

import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, FrontSide, Group, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, Sphere, TextureLoader, Vector3 } from "./three.js";
import { buildOne, buildTile, tileGround, tileRings } from "./buildroof.js";
import { BUILDING_BAND, BUILDING_LIMITS, boxDistance, pickLevel } from "./lod.js";
import { buildingTilesOf } from "./clss3d.js";
import { bgFetch } from "../shared/net.js";

const MAX_ALT = 4000;                // above this height over the ground no buildings are shown
const MAX_LOADING = 4;               // tiles being fetched at once (with their cadastre heights)
const GROUND_MS = 6;                 // main-thread time per update() for the ground heights under a tile
const RIDGE_WAIT_MS = 1500;          // a tile waits this long for its cadastre heights, then shows without them and
                                     // is built again when they come (the first download of a tile takes seconds)

const RETRY_MS = [20000, 60000, 300000];   // a tile that failed (no answer, no ground under it) is tried again
const ROOF_AGAIN_MS = [60e3, 300e3, 900e3];   // a tile without (all) its roof colours asks again after this

const LATE = Symbol("late");
const TYPES_WAIT_MS = 1500;          // a tile waits this long for its building kinds (then shows without, built again)
const blankTex = () => { const t = new DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1); t.needsUpdate = true; return t; };
const TOY_WALLS = ["#fff6e3", "#ffeab8", "#fcdccb", "#e2eff6"];   // maketa colours when the pack gives none
const TOY_ROOFS = ["#b8432c", "#c9683a", "#8e3b2b", "#5d6772"];
const LIT_WALL = ["#efe6d6", "#f2dfb8", "#e6e2dc", "#ead2c0"];   // style lit / cottage: defaults when the pack gives none
const LIT_WIN = ["#ffc46b", "#ffb04d", "#ffd98f", "#ffa85c"];
const EAVE_COL = ["#ff2a2a", "#2aff5a", "#ffd23a", "#ff2a2a"];

export class Buildings {
  constructor({ engine, heightAt, clss = null, kataster = null }) {
    this.eng = engine;
    this.heightAt = heightAt;
    this.clss = clss;
    this.kataster = kataster;
    this.lidarTiles = new Set();
    this._hidden = new Map();            // id -> tile key (hide)
    this._clear = new Map();             // id -> {bbox, test} (setClear)
    this.group = new Group();
    this.group.name = "Stavbe";
    engine.world.add(this.group);
    engine.renderer?.domElement?.addEventListener("webglcontextrestored", () => this.graphicsBack());
    this.u = {
      uExag: { value: 1 },
      uMkB: { value: 0 },                                  // 1 = the maketa look (setToy)
      uMkWall: { value: TOY_WALLS.map((c) => new Color(c)) },
      uMkRoof: { value: TOY_ROOFS.map((c) => new Color(c)) },
      uNeon: { value: 0 },                                 // > 0 = the neon look (setNeon): the glow of the windows
      uNeonWall: { value: TOY_WALLS.map(() => new Color(0x15121f)) },
      uNeonRoof: { value: TOY_ROOFS.map(() => new Color(0x0d0b14)) },
      uNeonWin: { value: ["#00e5ff", "#ff2bd6", "#b84dff", "#ffd27a"].map((c) => new Color(c)) },
      uLit: { value: 0 },                                  // > 0 = the lit look (setLit): the glow of the windows
      uLitWall: { value: LIT_WALL.map((c) => new Color(c)) },
      uLitWin: { value: LIT_WIN.map((c) => new Color(c)) },
      uEave: { value: 0 },                                 // > 0 = light strings on the eaves
      uEaveCol: { value: EAVE_COL.map((c) => new Color(c)) },
      uRoofSnow: { value: 0 },
      uCottage: { value: 0 },                              // 1 = wooden cottages (style "cottage"): boards, white corners
      uReal: { value: 0 },                                 // 1 = the realistic look (setReal)
      uRealWall: { value: blankTex() },
      uRealRoof: { value: blankTex() },
      uRealWallCell: { value: new Array(16).fill(0) },
      uRealRoofCell: { value: new Array(16).fill(0) },
      uRealFlatCell: { value: new Array(16).fill(4) },
      uRealTintOf: { value: new Array(16).fill(0) },
      uRealTint: { value: LIT_WALL.map((c) => new Color(c)) },
    };
    this.u.uAbsentX = { value: -1 };
    this._absent = null;                 // setAbsent: ask
    this.u.uOthers = { value: new Color(1, 1, 1) };
    this.u.uOthersK = { value: 0 };
    this._coded = null;                  // setCoded: ask
    this._out = new Map();               // extracted group -> {key, bi}: its tile's roof colours may come later
    this.real = false;
    this.mat = facadeMaterial(this.u);
    this.coarseMat = facadeMaterial(this.u, true);
    this.tiles = new Map();
    this.failed = new Map();             // key -> {at: time of the last failure, n: failures}
    this.stale = new Map();              // key -> a tile kept on screen until its rebuilt one is ready (setToy)
    this.toy = false;
    this.on = true;
    this.setRange(3500);
    this._fwd = new Vector3();
    this._jobs = new Map();
    this._jobId = 0;
    this.stats = { tiles: 0, vertices: 0, full: 0, coarse: 0, shownVertices: 0, building: 0, lastMs: 0, lidar: 0, kataster: 0, toy: 0, toyVertices: 0 };
    try {
      this.worker = new Worker(new URL("./buildings-worker.js", import.meta.url), { type: "module" });
      this.worker.onmessage = (e) => this._done(e.data);
      this.worker.onerror = () => {                       // e.g. no module workers: fail the job, build on the page
        this.worker = null;
        for (const j of this._jobs.values()) this._fail(j.key, j.t);
        this._jobs.clear();
      };
    } catch {
      this.worker = null;                // built on the page instead (slower frames while a tile is built)
    }
  }

  // the index: false = there is none, null = the server did not answer (ask again)
  async init() {
    try {
      const r = await fetch("/api/terrain/buildings/index");
      if (!r.ok) return r.status < 500 ? false : null;
      this.index = await r.json();
      this.size = this.index.tile || 2000;
      this.have = new Set(Object.keys(this.index.tiles));
      return true;
    } catch {
      return null;
    }
  }

  setOn(on) { this.on = on; this.group.visible = on; this.eng.markDirty(); }

  setToy(look) {
    this.u.uMkB.value = look ? 1 : 0;
    this.toy = !!look;
    for (const t of [...this.tiles.values(), ...this.stale.values()]) if (t.toyMesh) t.toyMesh.visible = this.toy && t.lod === 0;
    if (this.toy) {                                       // tiles built (or being built) without the models: again, old ones stay meanwhile
      for (const [key, t] of this.tiles) {
        if ((t.state !== "ready" && t.state !== "building") || t.withToy) continue;
        if (t.mesh) { if (!this.stale.has(key)) this.stale.set(key, t); else this._drop(t); }
        this.tiles.delete(key);
      }
    }
    for (const [key, list, dflt] of [["walls", this.u.uMkWall.value, TOY_WALLS], ["roofs", this.u.uMkRoof.value, TOY_ROOFS]]) {
      const got = (look?.[key] || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
      const use = got.length ? got : dflt;
      for (let i = 0; i < 4; i++) list[i].set(use[i % use.length]);
    }
    this.eng.markDirty();
  }
  setNeon(look) {
    this.u.uNeon.value = look ? Math.max(0.05, Math.min(3, +(look.glow ?? 1) || 1)) : 0;
    for (const [key, list] of [["walls", this.u.uNeonWall.value], ["roofs", this.u.uNeonRoof.value], ["windows", this.u.uNeonWin.value]]) {
      const got = (look?.[key] || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
      if (got.length) for (let i = 0; i < 4; i++) list[i].set(got[i % got.length]);
    }
    this.eng.markDirty();
  }

  setLit(look) {
    const glow = Number(look?.glow ?? 1);
    this.u.uLit.value = look ? Math.max(0.05, Math.min(3, Number.isFinite(glow) ? glow : 1)) : 0;
    this.u.uCottage.value = look?.style === "cottage" ? 1 : 0;
    const lights = (look?.lights || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
    this.u.uEave.value = look && lights.length ? 1 : 0;
    // a pack without its own colours gets the defaults again, not the previous pack's (2026-12-15 review)
    for (const [list, got, def] of [[this.u.uLitWall.value, look?.walls, LIT_WALL], [this.u.uLitWin.value, look?.windows, LIT_WIN],
      [this.u.uEaveCol.value, lights, EAVE_COL]]) {
      const ok = (got || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)), use = ok.length ? ok : def;
      for (let i = 0; i < 4; i++) list[i].set(use[i % use.length]);
    }
    this.eng.markDirty();
  }

  setReal(look) {
    const was = this.real;
    this.real = !!look;
    this.u.uReal.value = look ? 1 : 0;
    if (look) {
      const load = (url, slot) => {
        if (!url || this["_" + slot] === url) return;
        this["_" + slot] = url;
        new TextureLoader().load(url, (tex) => {
          if (this["_" + slot] !== url) { tex.dispose(); return; }
          tex.colorSpace = SRGBColorSpace;
          tex.wrapS = tex.wrapT = RepeatWrapping;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.anisotropy = 4;
          const old = this.u[slot].value;
          this.u[slot].value = tex;
          old?.dispose?.();
          this.eng.markDirty();
        });
      };
      load(look.wall, "uRealWall");
      load(look.roof, "uRealRoof");
      const nums = (arr, dflt, lo, hi) => Array.from({ length: 16 }, (_, i) => {
        const v = Number(arr?.[i]);
        return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
      });
      this.u.uRealWallCell.value = nums(look.wallCell, 0, 0, 15);
      this.u.uRealRoofCell.value = nums(look.roofCell, 0, 0, 7);
      this.u.uRealFlatCell.value = nums(look.flatCell, 4, 0, 7);
      this.u.uRealTintOf.value = nums(look.tintOf, 0, 0, 1);
      const tints = (look.tints || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
      const use = tints.length ? tints : LIT_WALL;
      for (let i = 0; i < 4; i++) this.u.uRealTint.value[i].set(use[i % use.length]);
    }
    if (this.real && !was) {                              // tiles built (or on their way) without the kinds: again, old ones stay meanwhile
      for (const [key, t] of this.tiles) {
        if (t.state === "empty" || t.withTypes) continue;
        if (t.mesh) { if (!this.stale.has(key)) this.stale.set(key, t); else this._drop(t); }
        this.tiles.delete(key);
      }
    }
    this.eng.markDirty();
  }

  // the kinds of a tile's buildings ({t: Uint8Array, s: [roof:shape]}) or null; the server answers 202 while it asks
  // Overpass, so it is asked again for a while
  async _kinds(key) {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await bgFetch(`/api/terrain/buildings/types/${key}.json`, { priority: 2, group: "3d" });
        if (r.status === 200) {
          const d = await r.json();
          return { t: Uint8Array.from(d.t || [], (v) => (v >= 0 && v < 16 ? v : 0)), s: (d.s || []).map((x) => (typeof x === "string" ? x : null)) };
        }
        if (r.status !== 202) return null;
      } catch { return null; }
      await new Promise((ok) => setTimeout(ok, 3000));
    }
    return null;
  }

  _lateKinds(key, t, got) {
    if (!got || this.tiles.get(key) !== t) return;
    if (t.state === "data") { t.kinds = got; return; }
    if (t.mesh) { if (!this.stale.has(key)) { this.stale.set(key, t); } else { this._drop(t); this._count(); } }
    this.tiles.delete(key);
    this.eng.markDirty();
  }

  setRoofSnow(v) { this.u.uRoofSnow.value = Math.max(0, Math.min(1, +v || 0)); this.eng.markDirty(); }

  setRange(r) { this.loadR = r; this.dropR = Math.round(r * 1.7); }

  async _load(key) {
    const t = { state: "loading", tries: 0, key };
    this.tiles.set(key, t);
    const lidar = this.clss?.on && this.lidarTiles.has(key) ? this.clss.heights(key) : null;
    const ridges = this.kataster?.on ? this.kataster.heights(key) : null;
    const kinds = this.real ? this._kinds(key) : null;
    t.withTypes = this.real;
    try {
      const r = await bgFetch(`/api/terrain/buildings/${key}.bin`, { priority: 2, group: "3d" });   // shared queue
      if (!r.ok) throw new Error(String(r.status));
      t.data = await r.arrayBuffer();
      t.tops = await lidar;                         // null: no lidar there (or it could not be had)
      t.ridges = ridges ? await Promise.race([ridges, new Promise((ok) => setTimeout(() => ok(LATE), RIDGE_WAIT_MS))]) : null;
      if (t.ridges === LATE) {                      // null: cadastre off, offline or no answer
        t.ridges = null;
        ridges.then((got) => this._lateRidges(key, t, got));
      }
      t.kinds = kinds ? await Promise.race([kinds, new Promise((ok) => setTimeout(() => ok(LATE), TYPES_WAIT_MS))]) : null;
      if (t.kinds === LATE) {                       // Overpass still being asked: shown with guesses, built again later
        t.kinds = null;
        kinds.then((got) => this._lateKinds(key, t, got));
      }
      t.state = "data";
    } catch {
      this._fail(key, t);
    }
  }

  // asked again after RETRY_MS (as rails.js); a load that was given up meanwhile is no failure
  _fail(key, t) {
    t.state = "failed";
    if (this.tiles.get(key) !== t) return;
    this.tiles.delete(key);
    this.failed.set(key, { at: performance.now(), n: (this.failed.get(key)?.n || 0) + 1 });
  }

  _resting(key) {
    const f = this.failed.get(key);
    return !!f && performance.now() - f.at < RETRY_MS[Math.min(f.n, RETRY_MS.length) - 1];
  }

  // the CLSS sheets changed (or the lidar switch): those tiles are dropped and loaded again with their heights
  forgetSheets(keys) {
    this.lidarTiles = this.clss ? buildingTilesOf(this.clss.sheets.keys()) : new Set();
    const again = buildingTilesOf(keys);
    let changed = false;
    for (const key of again) {
      const t = this.tiles.get(key);
      if (!t) continue;
      if (t.mesh) { this._drop(t); changed = true; }
      this.tiles.delete(key);                       // a load or build still under way is ignored when it ends
    }
    if (changed) { this._count(); this.eng.markDirty(); }
  }

  // cadastre heights that came after the tile was shown: it is built again (the server has them cached by now)
  _lateRidges(key, t, got) {
    if (!got || this.tiles.get(key) !== t) return;
    if (t.state === "data") { t.ridges = got; return; }
    if (t.mesh) { this._drop(t); this._count(); this.eng.markDirty(); }
    this.tiles.delete(key);
  }

  // the cadastre switch: every tile is loaded and built again
  forgetAll() {
    let changed = false;
    for (const t of this.tiles.values()) if (t.mesh) { this._drop(t); changed = true; }
    this.failed = new Map();
    this.tiles.clear();                             // a load or build still under way is ignored when it ends
    if (changed) { this._count(); this.eng.markDirty(); }
  }

  // the graphics card was reset (driver restart, sleep, too little memory): the meshes keep no page copy to be sent to
  // it again (_mesh), so all are dropped and built anew; before, every frame then failed and 3D stood still until the
  // page was loaded again (break test 22. 12. 2026)
  graphicsBack() {
    for (const t of this.stale.values()) this._drop(t);
    this.stale.clear();
    this.forgetAll();
    this._count();
    this.eng.markDirty();
  }

  // ground heights on the page (a few ms per call), the mesh in the worker; false while the terrain under the tile
  // is not loaded yet
  _build(key, t) {
    const [tx, ty] = key.split("_").map(Number), S = this.size;
    const e0 = tx * S - 1000, n0 = ty * S - 1000, oE = (tx + 0.5) * S, oN = (ty + 0.5) * S;
    const st = t.ground = tileGround(t.data, e0, n0, this.heightAt, t.ground, GROUND_MS);
    if (!st.done) return true;                                 // more next time
    t.ground = null;
    const { ground, missing, count } = st;
    if (missing > count * 0.2) return false;
    const job = { id: ++this._jobId, key, t, oE, oN, t0: performance.now() };
    t.state = "building";
    this.stats.building = 1;
    const msg = { id: job.id, buf: t.data, ground, dE: e0 - oE, dN: n0 - oN, tops: t.tops || null, ridges: t.ridges || null,
      toy: this.toy, types: t.withTypes ? (t.kinds?.t || new Uint8Array(count)) : null, shapes: t.withTypes ? (t.kinds?.s || null) : null };
    t.withToy = job.toy = this.toy;
    // a copy of the input stays on the page: single buildings are picked and built again from it (pick, extract)
    job.src = { buf: t.data.slice(0), ground: ground.slice(), dE: msg.dE, dN: msg.dN, tops: msg.tops, ridges: msg.ridges,
      types: msg.types, shapes: msg.shapes };
    t.data = null;
    if (this.worker) {
      this._jobs.set(job.id, job);
      this.worker.postMessage(msg, [msg.buf, ground.buffer]);
    } else {
      this._jobs.set(job.id, job);
      this._done({ id: job.id, ...buildTile(msg.buf, ground, { ...msg, coarse: true }) });
    }
    return true;
  }

  _done(r) {
    const job = this._jobs.get(r.id);
    this._jobs.delete(r.id);
    this.stats.building = this._jobs.size;
    if (!job) return;
    const { key, t } = job;
    if (this.tiles.get(key) !== t || t.state !== "building") return;          // dropped meanwhile
    if (r.error) { this._fail(key, t); return; }
    this.failed.delete(key);
    if (!r.n) { t.state = "empty"; return; }
    const [x0, y0, z0, x1, y1, z1] = r.bounds;
    const sphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    const mesh = this._mesh(r, this.mat, sphere, job);
    const coarse = r.coarse?.n ? this._mesh(r.coarse, this.coarseMat, sphere, job) : null;
    const toyMesh = r.toy?.n ? this._mesh(r.toy, this.mat, sphere, job) : null;
    Object.assign(t, { mesh, coarse, toyMesh, state: "ready", n: r.n, nc: r.coarse?.n || 0, nt: r.toy?.n || 0,
      bounds: r.bounds, oE: job.oE, oN: job.oN, lod: null, lidar: r.stats?.lidar || 0, kataster: r.stats?.kataster || 0,
      toyCount: r.stats?.toy || 0, tops: null, ridges: null, kinds: null, spans: r.spans || null, heights: r.heights || null,
      src: job.src, roofs: null, coded: null, rings: null, cent: null, boxes: null });
    this._mask(t);
    this._askAbsent(t);
    this._askRoofs(t);
    this._askCoded(t);
    this._lod(t, this.eng.frame.toEN(this.eng.camera.position));
    this.group.add(mesh);
    if (coarse) this.group.add(coarse);
    if (toyMesh) this.group.add(toyMesh);
    const old = this.stale.get(key);
    if (old) { this._drop(old); this.stale.delete(key); }
    this.stats.lastMs = Math.round(performance.now() - job.t0);
    this._count();
    this.eng.markDirty();
  }

  _mesh(r, mat, sphere, job) {
    const geo = new BufferGeometry(), free = function () { this.array = null; };    // no page copy: see graphicsBack
    geo.setAttribute("position", new BufferAttribute(r.pos, 3).onUpload(free));
    geo.setAttribute("normal", new BufferAttribute(r.nrm, 3, true).onUpload(free));
    geo.setAttribute("aFac", new BufferAttribute(r.fac, 4).onUpload(free));
    geo.boundingSphere = sphere;
    const mesh = new Mesh(geo, mat), f = this.eng.frame;
    mesh.userData.mat0 = mat;
    mesh.position.set(job.oE - f.cE, 0, -(job.oN - f.cN));
    mesh.onBeforeRender = () => { this.u.uExag.value = this.eng.frame.exag; };
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  // full or coarse by the distance from the camera to the tile's buildings -> true when it switched
  _lod(t, cam) {
    if (!t.mesh) return false;
    const d = boxDistance(cam.E - t.oE, cam.z, -(cam.N - t.oN), t.bounds);
    const lod = t.coarse ? pickLevel(d, t.lod, BUILDING_LIMITS, BUILDING_BAND) : 0;
    if (lod === t.lod) return false;
    t.lod = lod;
    t.mesh.visible = lod === 0;
    if (t.coarse) t.coarse.visible = lod === 1;
    if (t.toyMesh) t.toyMesh.visible = this.toy && lod === 0;
    return true;
  }

  // ------------------------------------------------------------------ single buildings (pick, hide, extract)
  get hidden() { return [...this._hidden.keys()]; }

  static _parse(id) {
    const m = /^(-?\d+_-?\d+)\/(-?[\d.]+)\/(-?[\d.]+)$/.exec(String(id || ""));
    return m ? { key: m[1], E: +m[2], N: +m[3] } : null;
  }

  // the footprints, their centres and boxes of a built tile (once)
  _index(t) {
    if (t.cent || !t.src) return !!t.cent;
    const rings = tileRings(t.src.buf, { dE: t.src.dE, dN: t.src.dN }), n = rings.length;
    const cent = new Float64Array(n * 2), boxes = new Float32Array(n * 4);
    for (let bi = 0; bi < n; bi++) {
      const r = rings[bi];
      let sx = 0, sy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of r) { sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      cent[bi * 2] = r.length ? sx / r.length : NaN; cent[bi * 2 + 1] = r.length ? sy / r.length : NaN;
      boxes.set([x0, y0, x1, y1], bi * 4);
    }
    Object.assign(t, { rings, cent, boxes });
    return true;
  }

  _idOf(key, t, bi) {
    return `${key}/${(t.oE + t.cent[bi * 2]).toFixed(1)}/${(t.oN + t.cent[bi * 2 + 1]).toFixed(1)}`;
  }

  // building index of an id in a tile (the nearest centre within 1.5 m) or -1
  _resolve(t, p) {
    if (!p || !this._index(t)) return -1;
    const x = p.E - t.oE, y = p.N - t.oN, c = t.cent;
    let best = -1, bd = 1.5;
    for (let bi = 0; bi < c.length / 2; bi++) {
      const d = Math.abs(c[bi * 2] - x) + Math.abs(c[bi * 2 + 1] - y);
      if (d < bd) { bd = d; best = bi; }
    }
    return best;
  }

  _find(id) {
    const p = Buildings._parse(id);
    if (!p) return null;
    for (const t of [this.tiles.get(p.key), this.stale.get(p.key)]) {
      if (!t?.src || t.state !== "ready") continue;
      const bi = this._resolve(t, p);
      if (bi >= 0) return { key: p.key, t, bi };
    }
    return null;
  }

  // geometry groups leave out the hidden buildings of a tile (none hidden: one draw call as always)
  _mask(t) {
    if (!t?.spans || !t.mesh) return;
    const bis = [];
    for (const [id, key] of this._hidden) {
      if (key !== t.key) continue;
      const bi = this._resolve(t, Buildings._parse(id));
      if (bi >= 0) bis.push(bi);
    }
    for (const c of this._clear.values()) for (const bi of this._under(t, c)) if (!bis.includes(bi)) bis.push(bi);
    for (const [m, j, n] of [[t.mesh, 0, t.n], [t.coarse, 2, t.nc], [t.toyMesh, 4, t.nt]]) {
      if (!m) continue;
      const geo = m.geometry, base = m.userData.mat0;
      geo.clearGroups();
      if (!bis.length) { m.material = base; continue; }
      const cut = bis.map((bi) => [t.spans[bi * 6 + j], t.spans[bi * 6 + j + 1]]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
      let at = 0;
      for (const [a, b] of cut) { if (a > at) geo.addGroup(at, a - at, 0); at = Math.max(at, b); }
      if (n > at) geo.addGroup(at, n - at, 0);
      if (!geo.groups.length) geo.addGroup(0, 0, 0);
      m.material = [base];
    }
  }

  // the buildings of a tile that stand where c.test says true
  _under(t, c) {
    const out = [], [e0, n0, e1, n1] = c.bbox;
    if (!this._index(t)) return out;
    for (let bi = 0; bi < t.rings.length; bi++) {
      const b = t.boxes, r = t.rings[bi], at = (x, y) => c.test(t.oE + x, t.oN + y);
      if (!r.length || t.oE + b[bi * 4 + 2] < e0 || t.oE + b[bi * 4] > e1 || t.oN + b[bi * 4 + 3] < n0 || t.oN + b[bi * 4 + 1] > n1) continue;
      if (at(t.cent[bi * 2], t.cent[bi * 2 + 1]) || r.some(([x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return at(x, y) || at((x + u) / 2, (y + v) / 2); })) out.push(bi);
    }
    return out;
  }

  setClear(id, clear) {
    const was = this._clear.get(id), meets = (t, c) => c && t.oE < c.bbox[2] + 1500 && t.oE > c.bbox[0] - 3500 && t.oN < c.bbox[3] + 3500 && t.oN > c.bbox[1] - 3500;
    if (clear) this._clear.set(id, clear); else this._clear.delete(id);
    for (const t of [...this.tiles.values(), ...this.stale.values()]) if (meets(t, was) || meets(t, clear)) this._mask(t);
    this.eng.markDirty();
  }

  cleared(id) {
    const c = this._clear.get(id);
    let n = 0;
    if (c) for (const t of this.tiles.values()) if (t.mesh) n += this._under(t, c).length;
    return n;
  }

  hide(id, on = true) {
    const p = Buildings._parse(id);
    if (!p) return false;
    if (on) this._hidden.set(id, p.key); else this._hidden.delete(id);
    for (const t of [this.tiles.get(p.key), this.stale.get(p.key)]) if (t) this._mask(t);
    this.eng.markDirty();
    return true;
  }

  // ------------------------------------------------------------------ many buildings at once (setAbsent)
  setAbsent(ask, from = -1) {
    this._absent = ask || null;
    for (const m of [this.mat, this.coarseMat]) {          // no work in the shader while nobody asks
      if (("FAP_ABSENT" in (m.defines || {})) === !!ask) continue;
      if (ask) m.defines = { ...m.defines, FAP_ABSENT: "" }; else delete m.defines.FAP_ABSENT;
      m.needsUpdate = true;
    }
    for (const t of [...this.tiles.values(), ...this.stale.values()]) {
      if (ask) { this._askAbsent(t); continue; }           // the last answer stays until the new one is here
      t.absent = null;
      this._paintAbsent(t);
    }
    this.absentFrom(from);
    this.eng.markDirty();
  }

  absentFrom(px) {
    if (this.u.uAbsentX.value === px) return;
    this.u.uAbsentX.value = px;
    this.eng.markDirty();
  }

  async _askAbsent(t) {
    const ask = this._absent;
    if (!ask || !t.mesh || !t.spans || !this._index(t)) return;
    let got = null;
    try { got = await ask({ key: t.key, E: t.oE, N: t.oN, rings: t.rings }); } catch (err) { console.error("buildings: absent", err); }
    if (this._absent !== ask || !t.mesh) return;
    t.absent = got?.length === t.rings.length ? got : null;
    this._paintAbsent(t);
    this.eng.markDirty();
  }

  // aAbsent of every vertex (a tile nobody marked has no such attribute: the shader reads 0)
  _paintAbsent(t) {
    for (const [m, j, n] of [[t.mesh, 0, t.n], [t.coarse, 2, t.nc], [t.toyMesh, 4, t.nt]]) {
      if (!m) continue;
      let a = m.geometry.getAttribute("aAbsent");
      if (!a) {
        if (!t.absent?.some((v) => v)) continue;
        a = new BufferAttribute(new Uint8Array(n), 1);
        m.geometry.setAttribute("aAbsent", a);
      }
      a.array.fill(0);
      if (t.absent) for (let bi = 0; bi < t.absent.length; bi++) if (t.absent[bi]) a.array.fill(1, t.spans[bi * 6 + j], t.spans[bi * 6 + j + 1]);
      a.needsUpdate = true;
    }
  }

  // the roofs' colours from the photo: aRoof of every vertex (without it the shader reads 0 0 0 = not known)
  async _askRoofs(t, tries = 0) {
    let got = null, whole = false;
    try {
      const r = await bgFetch(`/api/terrain/buildings/roofs/${t.key}.bin`, { priority: 4, group: "3d" });
      if (r.ok && r.status !== 202) {
        got = new Uint8Array(await r.arrayBuffer());
        whole = !r.headers.get("X-Partial");
      }
    } catch { /* the picked colours stay */ }
    if (!whole && t.mesh && tries < ROOF_AGAIN_MS.length) {
      setTimeout(() => { if (t.mesh) this._askRoofs(t, tries + 1); }, ROOF_AGAIN_MS[tries]);
    }
    if (!got || !t.mesh || !t.spans || got.length * 6 !== t.spans.length * 4) return;
    t.roofs = got;
    this._paintColours(t, "aRoof", got);
  }

  // a colour per building (4 bytes each) on every vertex of the tile and of its extracted buildings
  _paintColours(t, name, got) {
    for (const [m, j, n] of [[t.mesh, 0, t.n], [t.coarse, 2, t.nc], [name === "aCode" ? t.toyMesh : null, 4, t.nt]]) {
      if (!m) continue;
      const a = new Uint8Array(n * 4);
      for (let bi = 0; bi < got.length / 4; bi++) paintOne(a, got, bi, t.spans[bi * 6 + j], t.spans[bi * 6 + j + 1]);
      m.geometry.setAttribute(name, new BufferAttribute(a, 4, true).onUpload(function () { this.array = null; }));
    }
    for (const [group, o] of this._out) if (o.key === t.key) this._colourOf(group, name, got, o.bi);
    this.eng.markDirty();
  }

  _colourOf(group, name, colours, bi) {                // an extracted building
    for (const { geometry: geo } of group.children) {
      const n = geo.getAttribute("position").count, a = new Uint8Array(n * 4);
      paintOne(a, colours, bi, 0, n);
      geo.setAttribute(name, new BufferAttribute(a, 4, true));
    }
  }

  // ------------------------------------------------------------------ buildings in the colour of what they are (setCoded)
  setCoded(ask, others = null) {
    this.u.uOthersK.value = ask && others ? 1 : 0;
    if (others) this.u.uOthers.value.set(others);
    this.eng.markDirty();
    if (this._coded === (ask || null)) return;
    this._coded = ask || null;
    for (const m of [this.mat, this.coarseMat]) {
      if (("FAP_CODED" in (m.defines || {})) === !!ask) continue;
      if (ask) m.defines = { ...m.defines, FAP_CODED: "" }; else delete m.defines.FAP_CODED;
      m.needsUpdate = true;
    }
    if (ask) for (const t of [...this.tiles.values(), ...this.stale.values()]) this._askCoded(t);
  }

  async _askCoded(t, tries = 0) {
    const ask = this._coded;
    if (!ask || !t.mesh || !t.spans) return;
    let got = null;
    try { got = await ask({ key: t.key }); } catch (err) { console.warn("buildings: coded", err); }
    if (this._coded !== ask || !t.mesh) return;
    if (got && got.length * 6 === t.spans.length * 4) { t.coded = got; this._paintColours(t, "aCode", got); return; }
    if (t.coded) {                                        // no answer for this tile: the colours of the question before go
      t.coded = null;
      this._paintColours(t, "aCode", new Uint8Array(t.spans.length / 6 * 4));
    }
    if (!got && tries < ROOF_AGAIN_MS.length) setTimeout(() => this._askCoded(t, tries + 1), ROOF_AGAIN_MS[tries]);
  }

  // is the point of the ray on the side of the line where absent buildings are not drawn?
  _cutAt(ray, dist) {
    const from = this.u.uAbsentX.value;
    if (from < 0) return true;
    const p = ray.origin.clone().addScaledVector(ray.direction, dist).project(this.eng.camera);
    return ((p.x + 1) / 2) * this.eng.renderer.domElement.width >= from;
  }

  pick(ray) {
    if (!this.on || !ray) return null;
    const inv = new Matrix4().copy(this.eng.world.matrixWorld).invert();
    const o = ray.origin.clone().applyMatrix4(inv), d = ray.origin.clone().add(ray.direction).applyMatrix4(inv).sub(o);
    const f = this.eng.frame, exag = f.exag || 1;
    let best = null;
    for (const [key, t] of this.tiles) {
      if (t.state !== "ready" || !t.mesh || !t.heights || !(t.mesh.visible || t.coarse?.visible) || !this._index(t)) continue;
      const hid = new Set();                                   // hidden ones (the same tolerance as _mask)
      for (const [id, k] of this._hidden) if (k === key) hid.add(this._resolve(t, Buildings._parse(id)));
      for (const c of this._clear.values()) for (const bi of this._under(t, c)) hid.add(bi);
      const ox = t.oE - f.cE, oz = -(t.oN - f.cN);
      // the ray in the tile's footprint coordinates: x east, y north from the tile origin, h = the height
      const px = o.x - ox, py = -(o.z - oz), ph = o.y, dx = d.x, dy = -d.z, dh = d.y;
      const B = t.boxes, G = t.src.ground;
      for (let bi = 0; bi < t.heights.length; bi++) {
        const g = G[bi];
        if (!Number.isFinite(g) || t.spans[bi * 6 + 1] === t.spans[bi * 6]) continue;
        const top = g + t.heights[bi] / exag;
        // the box first (slabs)
        let t0 = 0, t1 = Infinity;
        for (const [p0, dd, lo, hi] of [[px, dx, B[bi * 4], B[bi * 4 + 2]], [py, dy, B[bi * 4 + 1], B[bi * 4 + 3]], [ph, dh, g, top]]) {
          if (Math.abs(dd) < 1e-12) { if (p0 < lo || p0 > hi) { t0 = Infinity; break; } continue; }
          let a = (lo - p0) / dd, b = (hi - p0) / dd;
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          if (t0 > t1) break;
        }
        if (!(t0 <= t1) || (best && t0 >= best.dist)) continue;
        const hit = prismHit(t.rings[bi], g, top, px, py, ph, dx, dy, dh);
        if (hit === null || (best && hit >= best.dist) || hid.has(bi) || (t.absent?.[bi] && this._cutAt(ray, hit))) continue;
        best = { id: this._idOf(key, t, bi), E: t.oE + t.cent[bi * 2], N: t.oN + t.cent[bi * 2 + 1], g, height: t.heights[bi],
          dist: hit, at: { E: px + dx * hit + t.oE, N: py + dy * hit + t.oN, z: ph + dh * hit } };
      }
    }
    return best;
  }

  extract(id) {
    const f = this._find(id);
    if (!f) return null;
    const { t, bi } = f, s = t.src;
    const one = buildOne(s.buf, bi, s.ground, { dE: s.dE, dN: s.dN, shapes: s.shapes, tops: s.tops, ridges: s.ridges,
      types: s.types, toy: !!t.withToy });               // as its tile (the maketa models or not)
    if (!one) return null;
    const cx = t.cent[bi * 2], cy = t.cent[bi * 2 + 1], g = s.ground[bi];
    const group = new Group();
    group.name = "Stavba";
    for (const part of [one.full, one.toy]) {
      if (!part) continue;
      for (let i = 0; i < part.n; i++) { part.pos[i * 3] -= cx; part.pos[i * 3 + 1] -= g; part.pos[i * 3 + 2] += cy; }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(part.pos, 3));
      geo.setAttribute("normal", new BufferAttribute(part.nrm, 3, true));
      geo.setAttribute("aFac", new BufferAttribute(part.fac, 4));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      const mesh = new Mesh(geo, this.mat);
      mesh.onBeforeRender = () => { this.u.uExag.value = this.eng.frame.exag; };
      group.add(mesh);
    }
    this._out.set(group, { key: t.key, bi });
    if (t.roofs) this._colourOf(group, "aRoof", t.roofs, bi);
    if (t.coded) this._colourOf(group, "aCode", t.coded, bi);
    return { group, E: t.oE + cx, N: t.oN + cy, g, height: t.heights?.[bi] || 0,
      ring: t.rings[bi].map(([x, y]) => [x - cx, y - cy]) };
  }

  dispose(group) { this._out.delete(group); group?.traverse?.((m) => { if (m.isMesh) m.geometry.dispose(); }); }

  _drop(t) {
    for (const m of [t.mesh, t.coarse, t.toyMesh]) if (m) { this.group.remove(m); m.geometry.dispose(); }
    t.mesh = t.coarse = t.toyMesh = null;
  }

  _count() {
    let tiles = 0, vertices = 0, full = 0, coarse = 0, shown = 0, lidar = 0, kataster = 0, toy = 0, toyVertices = 0;
    for (const t of this.tiles.values()) {
      if (!t.mesh) continue;
      tiles++;
      vertices += t.n;
      toy += t.toyCount || 0;
      toyVertices += t.nt || 0;
      lidar += t.lidar || 0;
      kataster += t.kataster || 0;
      if (t.lod === 1) { coarse++; shown += t.nc; } else { full++; shown += t.n; }
    }
    Object.assign(this.stats, { tiles, vertices, full, coarse, shownVertices: shown, lidar, kataster, toy, toyVertices, stale: this.stale.size });
  }

  update() {
    if (!this.index || !this.on) return false;
    const f = this.eng.frame, cam = f.toEN(this.eng.camera.position), S = this.size;
    const near = cam.z - (this.heightAt(cam.E, cam.N) ?? 0) < MAX_ALT;
    let changed = false;
    if (near) {
      this.eng.camera.getWorldDirection(this._fwd);
      const cx = Math.floor(cam.E / S), cy = Math.floor(cam.N / S), r = Math.ceil(this.loadR / S), want = [];
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
        const key = `${x}_${y}`;
        if (!this.have.has(key) || this.tiles.has(key) || this._resting(key)) continue;
        const dx = (x + 0.5) * S - cam.E, dy = (y + 0.5) * S - cam.N, d = Math.hypot(dx, dy);
        if (d > this.loadR) continue;
        const ahead = (dx * this._fwd.x - dy * this._fwd.z) / (d || 1);
        if (ahead < -0.2 && d > S) continue;                 // behind the camera: not now
        want.push([d * (ahead > 0.3 ? 1 : 2.5), key]);
      }
      for (const key of this.stale.keys()) {               // tiles waiting for their rebuilt ones: wanted wherever they are
        if (this.tiles.has(key) || this._resting(key)) continue;
        const [x, y] = key.split("_").map(Number);
        want.push([Math.hypot((x + 0.5) * S - cam.E, (y + 0.5) * S - cam.N), key]);
      }
      // at most MAX_LOADING tiles asked at once (they wait in the shared queue, web/shared/net.js; far ones asked
      // early would stay in front of the near ones the camera reaches later)
      let loading = 0;
      for (const t of this.tiles.values()) if (t.state === "loading") loading++;
      want.sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, Math.min(3, MAX_LOADING - loading))).forEach(([, key]) => this._load(key));
      if (!this._jobs.size) {                                // one tile in the worker at a time
        const ready = [...this.tiles.entries()].filter(([, t]) => t.state === "data" && !(t.wait > performance.now()))
          .map(([key, t]) => { const [x, y] = key.split("_").map(Number); return [Math.hypot((x + 0.5) * S - cam.E, (y + 0.5) * S - cam.N), key, t]; })
          .sort((a, b) => a[0] - b[0]);
        if (ready.length) {
          const [, key, t] = ready[0];
          if (!this._build(key, t) && ++t.tries > 40) {      // no ground there (yet): its data stays, one try after each wait
            t.wait = performance.now() + RETRY_MS[Math.min(t.tries - 40, RETRY_MS.length) - 1];
          }
        }
      }
    }
    let switched = false;
    for (const [key, t] of this.tiles) {
      const [x, y] = key.split("_").map(Number);
      if (near && Math.hypot((x + 0.5) * S - cam.E, (y + 0.5) * S - cam.N) <= this.dropR) {
        if (this._lod(t, cam)) switched = true;
        continue;
      }
      if (t.mesh) { this._drop(t); changed = true; }
      if (t.state !== "loading") this.tiles.delete(key);
    }
    for (const [key, t] of this.stale) {                    // old tiles waiting for their rebuilt ones
      const [x, y] = key.split("_").map(Number);
      if (near && Math.hypot((x + 0.5) * S - cam.E, (y + 0.5) * S - cam.N) <= this.dropR) {
        if (this._lod(t, cam)) switched = true;
        continue;
      }
      this._drop(t);
      this.stale.delete(key);
      changed = true;
    }
    if (changed || switched) this._count();
    return changed || switched;
  }
}

// ------------------------------------------------------------------ the look
// aFac = (u, v, kind + hash / 2, height above the ground), see buildroof.js. Patterns fade into their mean colour
// where they would be finer than a pixel (no shimmer far away).
const FRAG = /* glsl */ `
varying vec4 vFac;
varying vec3 vRoof;
uniform float uReal;
uniform sampler2D uRealWall, uRealRoof;
uniform float uRealWallCell[16], uRealRoofCell[16], uRealFlatCell[16], uRealTintOf[16];
uniform vec3 uRealTint[4];
uniform float uMkB;
uniform vec3 uMkWall[4];
uniform vec3 uMkRoof[4];
uniform float uNeon;
uniform vec3 uNeonWall[4], uNeonRoof[4], uNeonWin[4];
uniform float uLit, uEave, uRoofSnow, uCottage;
uniform vec3 uLitWall[4], uLitWin[4], uEaveCol[4];
vec3 fapEmit = vec3(0.0);                            // light the look adds after the lighting (neon windows)
vec3 fapPickN(vec3 a[4], float h) { return h < 0.25 ? a[0] : h < 0.5 ? a[1] : h < 0.75 ? a[2] : a[3]; }
float fapH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float fapBox(float x, float hw, float aa) { return 1.0 - smoothstep(hw - aa, hw + aa, abs(x)); }
float fapBand(float y, float a, float b, float aa) { return smoothstep(a - aa, a + aa, y) * (1.0 - smoothstep(b - aa, b + aa, y)); }
vec3 fapPick4(float h, vec3 a, vec3 b, vec3 c, vec3 d) { return h < 0.25 ? a : h < 0.5 ? b : h < 0.75 ? c : d; }
vec3 fapPickW(float h) { return h < 0.25 ? uMkWall[0] : h < 0.5 ? uMkWall[1] : h < 0.75 ? uMkWall[2] : uMkWall[3]; }
vec3 fapPickR(float h) { return h < 0.25 ? uMkRoof[0] : h < 0.5 ? uMkRoof[1] : h < 0.75 ? uMkRoof[2] : uMkRoof[3]; }
// the realistic look: a cell of an atlas (cols × rows, counted from the top left), f = place in the cell (0..1, may
// wrap), g = the same coordinates without the wrap (for the mipmap: no seams where f jumps)
vec2 fapCellUV(float cell, vec2 grid, vec2 f) {
  vec2 cs = 1.0 / grid, org = vec2(mod(cell, grid.x), grid.y - 1.0 - floor(cell / grid.x)) * cs, ins = cs * 0.004;
  return org + ins + fract(f) * (cs - 2.0 * ins);
}
vec3 fapAtlas(sampler2D tex, float cell, vec2 grid, vec2 f, vec2 g) {
  vec2 cs = 1.0 / grid;
  return textureGrad(tex, fapCellUV(cell, grid, f), dFdx(g) * cs, dFdy(g) * cs).rgb;
}
vec3 fapAtlasMean(sampler2D tex, float cell, vec2 grid) { return textureLod(tex, fapCellUV(cell, grid, vec2(0.5)), 9.0).rgb; }
vec3 fapRealTint(float rt, float hs) {
  return mix(vec3(1.0), fapPickN(uRealTint, fract(hs * 7.31)) / 0.9, uRealTintOf[int(rt)]);
}
#ifndef FAP_COARSE
// neon (setNeon): dark walls, windows lit at random in the pack's colours, a glowing band over the ground floor
vec3 fapNeon(float kind, float hs, float u, float v, float ha, float au, float av, float ah) {
  vec3 c;
  if (kind < 1.5) {
    c = fapPickN(uNeonWall, fract(hs * 7.31));
    float storey = kind < 0.5 ? 3.0 : 4.5, yy = mod(ha, storey);
    float n = max(1.0, floor(v / 2.6)), slot = v / n, xx = mod(u, slot) - 0.5 * slot;
    float detail = 1.0 - smoothstep(0.3, 0.8, max(au, ah));
    float ok = step(2.4, v) * step(3.4, ha);                       // the ground floor is the shop band
    float win = fapBox(xx, 0.42 * slot, au) * fapBand(yy, 0.9, 2.2, ah) * ok;
    vec2 id = vec2(floor(u / slot), floor(ha / storey));
    float lit = step(0.45, fapH(id + hs * 131.0));
    vec3 wc = fapPickN(uNeonWin, fapH(id * 1.7 + hs * 53.0));
    c = mix(c, c * 0.5, win);
    fapEmit = wc * win * lit * detail * 0.9;
    fapEmit += wc * win * lit * (1.0 - detail) * 0.35;            // far: the windows average out
    float shop = fapBand(ha, 2.75, 3.05, ah) * step(0.4, fract(hs * 3.3));
    fapEmit += fapPickN(uNeonWin, fract(hs * 9.1)) * shop * 1.4;
  } else {                                                         // roofs: dark, a thin glowing seam grid
    c = fapPickN(uNeonRoof, fract(hs * 7.31));
    float seam = max(1.0 - fapBox(mod(u, 6.0) - 3.0, 2.95, au), 1.0 - fapBox(mod(v, 6.0) - 3.0, 2.95, av));
    fapEmit = fapPickN(uNeonWin, fract(hs * 4.7)) * seam * 0.15 * (1.0 - smoothstep(0.1, 0.4, au));
  }
  fapEmit *= uNeon;
  return c;
}
// 🏞 Maketa: a painted model kit – clean pastel walls, white frames, crossed panes, shutters, corner stones, a stone
// plinth, overscale roof tiles, flat roofs with seams; no weathering
vec3 fapToy(float kind, float hs, float u, float v, float ha, float au, float av, float ah) {
  vec3 c = vec3(0.7);
  if (kind < 0.5) {
    c = fapPickW(fract(hs * 7.31));
    float storey = 3.0, yy = mod(ha, storey);
    float n = max(1.0, floor(v / 3.4)), slot = v / n, xx = mod(u, slot) - 0.5 * slot;
    float hw = 0.55, detail = 1.0 - smoothstep(0.25, 0.6, max(au, ah));
    float ok = step(2.4, v) * step(0.7, ha);
    float win = fapBox(xx, hw, au) * fapBand(yy, 1.0, 2.25, ah) * ok;
    float frame = fapBox(xx, hw + 0.15, au) * fapBand(yy, 0.85, 2.4, ah) * ok - win;
    float sill = fapBox(xx, hw + 0.25, au) * fapBand(yy, 0.74, 0.86, ah) * ok;
    float bars = max(fapBox(xx, 0.05, au), fapBox(yy - 1.75, 0.05, ah)) * win;
    float shut = step(fract(hs * 11.7), 0.6) * step(hw + 0.75, slot * 0.5) * ok *
      fapBox(abs(xx) - hw - 0.37, 0.24, au) * fapBand(yy, 0.95, 2.3, ah);
    float glint = smoothstep(0.0, 0.08, 0.12 - abs(xx * 0.8 + yy - 1.9));
    vec3 glass = mix(vec3(0.10, 0.14, 0.22), vec3(0.42, 0.52, 0.66), glint * 0.7);
    vec3 shutter = fract(hs * 13.1) < 0.5 ? vec3(0.16, 0.38, 0.20) : vec3(0.50, 0.20, 0.13);
    float corner = min(u, v - u);                                         // corner stones (quoins)
    float quoin = (1.0 - smoothstep(0.32, 0.32 + au, corner - 0.18 * step(0.5, fract(ha / 0.9)))) * step(0.6, ha) * step(2.4, v);
    vec3 fine = mix(c, vec3(0.97, 0.96, 0.93), max(frame, sill) * 0.95);
    fine = mix(fine, shutter, shut);
    fine = mix(fine, glass, win);
    fine = mix(fine, vec3(0.95), bars);
    fine = mix(fine, c * 0.78 + 0.18, quoin);
    c = mix(c * (1.0 - 0.15 * ok), fine, detail);
    float stone = 0.92 + 0.08 * fapH(floor(vec2(u / 0.6 + 0.5 * floor(ha / 0.3), ha / 0.3)));
    c = mix(vec3(0.55, 0.53, 0.50) * stone, c, smoothstep(0.55, 0.65, ha));   // stone plinth
  } else if (kind < 1.5) {                            // hall: coloured corrugated sheet, a window band, a gate
    c = fapPickW(fract(hs * 5.13 + 0.5)) * vec3(0.82, 0.86, 0.9);
    float detail = 1.0 - smoothstep(0.1, 0.25, au);
    c *= mix(0.95, 0.86 + 0.14 * smoothstep(-0.4, 0.4, sin(u * 20.94)), detail);
    float band = fapBand(ha, 3.2, 4.0, ah) * (1.0 - fapBox(mod(u, 5.0) - 2.5, 2.3, au));
    c = mix(c, vec3(0.16, 0.2, 0.27), band * (1.0 - smoothstep(0.3, 0.8, ah)));
    float gate = fapBox(mod(u, 18.0) - 9.0, 2.0, au) * (1.0 - smoothstep(2.9, 3.0, ha)) * step(12.0, v);
    c = mix(c, vec3(0.35, 0.36, 0.38) * (0.9 + 0.1 * step(0.5, fract(ha / 0.4))), gate);
    c = mix(c, vec3(0.6, 0.58, 0.55), 1.0 - smoothstep(0.4, 0.5, ha));
  } else if (kind < 2.5) {                            // overscale tiles, crisp rows
    c = fapPickR(fract(hs * 7.31));
    float row = floor(v / 0.45), ry = fract(v / 0.45), cu = u / 0.34 + 0.5 * mod(row, 2.0), col = floor(cu);
    float detail = 1.0 - smoothstep(0.08, 0.2, max(au, av));
    float t = (0.93 + 0.1 * fapH(vec2(col, row))) * mix(0.62, 1.0, smoothstep(0.0, 0.18, ry))
      * (1.0 - 0.25 * smoothstep(0.82, 1.0, abs(fract(cu) - 0.5) * 2.0));
    c *= mix(0.88, t, detail);
  } else if (kind > 3.5) {                           // kit models (buildroof.js toyInto)
    if (kind < 4.5) {                                 // chimney: brick or plaster, brick rows
      c = fract(hs * 3.1) < 0.6 ? vec3(0.52, 0.20, 0.13) : fapPickW(fract(hs * 7.31)) * 0.9;
      float row = floor(ha / 0.25), bu = u / 0.5 + 0.5 * mod(row, 2.0);
      float detail = 1.0 - smoothstep(0.05, 0.12, max(au, ah));
      float joint = max(1.0 - fapBox(fract(ha / 0.25) - 0.5, 0.42, ah / 0.25), 1.0 - fapBox(fract(bu) - 0.5, 0.45, au / 0.5));
      c *= mix(1.0, mix(1.0, 0.7, joint), detail);
    } else if (kind < 5.5) {                          // eave and barge boards: white or dark wood
      c = fract(hs * 9.7) < 0.6 ? vec3(0.93, 0.92, 0.88) : vec3(0.36, 0.23, 0.14);
    } else {                                          // parapet, stair house on a flat roof: light concrete
      c = vec3(0.82, 0.81, 0.78);
    }
  } else {                                            // flat roof: light grey sheet with seams
    c = vec3(0.70 + 0.06 * fract(hs * 7.31));
    float detail = 1.0 - smoothstep(0.1, 0.3, au);
    float seam = max(fapBox(mod(u, 4.0) - 2.0, 1.92, au), fapBox(mod(v, 4.0) - 2.0, 1.92, av));
    c *= mix(1.0, mix(0.78, 1.0, seam), detail);
  }
  return c;
}
#endif
vec3 fapLook() {
  float kz = floor(vFac.z + 0.001), kind = mod(kz, 8.0), rt = min(15.0, floor(kz / 8.0 + 0.001)), hs = fract(vFac.z) * 2.0;
  bool photo = vRoof.r + vRoof.g + vRoof.b > 0.0;    // the roof's colour from the ortho photo is known
#ifdef FAP_COARSE
  // far away: the mean colours of the full look (windows, tiles and patches averaged out), no patterns; in the
  // maketa look the kit colours
  float pk = fract(hs * 7.31);
  bool toy = uMkB > 0.5;
  vec3 c;
  if (uReal > 0.5 && kind < 3.5) {                   // realistic far away: the mean colour of the kind's cell
    float sh = 0.92 + 0.12 * pk;
    if (kind < 1.5) return fapAtlasMean(uRealWall, uRealWallCell[int(rt)], vec2(4.0)) * fapRealTint(rt, hs) * sh * 0.95;
    float rc = kind < 2.5 ? uRealRoofCell[int(rt)] : uRealFlatCell[int(rt)];
    return mix(fapAtlasMean(uRealRoof, rc, vec2(4.0, 2.0)) * sh, vec3(0.93, 0.95, 1.0), uRoofSnow * 0.9);
  }
  if (uNeon > 0.0) {                                 // neon far away: dark, walls glow in the mean window colour
    vec3 mw = (uNeonWin[0] + uNeonWin[1] + uNeonWin[2] + uNeonWin[3]) * 0.25;
    if (kind < 1.5) { fapEmit = mw * 0.22 * uNeon; return fapPickN(uNeonWall, pk); }
    return fapPickN(uNeonRoof, pk);
  }
  if (uLit > 0.0 && kind < 1.5) {                    // lit far away: the wall colour, windows averaged to a warm glow
    fapEmit = (uLitWin[0] + uLitWin[1] + uLitWin[2] + uLitWin[3]) * 0.25 * 0.12 * uLit;
    return fapPickN(uLitWall, pk) * 0.8;
  }
  if (kind < 0.5) {
    c = toy ? fapPickW(pk) * 0.9 : fapPick4(pk, vec3(0.93, 0.91, 0.86), vec3(0.94, 0.87, 0.70), vec3(0.88, 0.88, 0.86), vec3(0.91, 0.80, 0.68)) * 0.84;
  } else if (kind < 1.5) {
    c = toy ? fapPickW(fract(hs * 5.13 + 0.5)) * vec3(0.74, 0.77, 0.81) : fapPick4(pk, vec3(0.80, 0.81, 0.82), vec3(0.80, 0.77, 0.68), vec3(0.60, 0.66, 0.72), vec3(0.47, 0.53, 0.49)) * 0.93;
  } else if (kind < 2.5) {
    c = fapPick4(pk, vec3(0.62, 0.26, 0.17), vec3(0.50, 0.28, 0.20), vec3(0.37, 0.25, 0.20), vec3(0.66, 0.37, 0.23));
    if (fract(hs * 17.9) < 0.15) c = vec3(0.36, 0.34, 0.33);
    if (photo) c = vRoof / 0.86;
    c = toy ? fapPickR(pk) * 0.86 : c * 0.86;
  } else {
    c = toy ? vec3(0.68) : photo && kind < 5.5 ? vRoof : vec3(0.54 + 0.12 * pk) * 0.97;
  }
  if (kind > 1.5 && kind < 5.5) c = mix(c, vec3(0.93, 0.95, 1.0), uRoofSnow * 0.9);
  return c;
#else
  float u = vFac.x, v = vFac.y, ha = vFac.w;
  float au = max(fwidth(u), 1e-4), ah = max(fwidth(ha), 1e-4);
  float av = max(fwidth(v), 1e-4);
  vec3 c;
  if (uReal > 0.5 && kind < 3.5) {                   // realistic: pictures of real facades and roofs per kind
    float sh = 0.92 + 0.12 * fapH(vec2(hs * 91.0, rt));
    if (kind < 1.5) {
      float fy = ha < 3.0 ? ha / 6.0 : 0.5 + fract((ha - 3.0) / 3.0) * 0.5;
      c = fapAtlas(uRealWall, uRealWallCell[int(rt)], vec2(4.0), vec2(u / 6.0, fy), vec2(u, ha) / 6.0);
      c *= fapRealTint(rt, hs) * sh;
    } else {
      float rc = kind < 2.5 ? uRealRoofCell[int(rt)] : uRealFlatCell[int(rt)];
      vec2 q = vec2(u, v) / 4.0;
      c = fapAtlas(uRealRoof, rc, vec2(4.0, 2.0), q, q) * sh;
      if (uRoofSnow > 0.0) c = mix(c, vec3(0.92, 0.94, 1.0), uRoofSnow * smoothstep(0.1, 0.9, v) * 0.9);
    }
  }
  else if (uNeon > 0.0) c = fapNeon(kind, hs, u, v, ha, au, av, ah);
  else if (uMkB > 0.5) c = fapToy(kind, hs, u, v, ha, au, av, ah);
  else if (kind < 0.5) {                              // plastered wall, storeys and windows
    c = fapPick4(fract(hs * 7.31), vec3(0.93, 0.91, 0.86), vec3(0.94, 0.87, 0.70), vec3(0.88, 0.88, 0.86), vec3(0.91, 0.80, 0.68));
    if (uLit > 0.0) {                                  // the pack's walls, weathered in patches, a darker band per storey
      c = fapPickN(uLitWall, fract(hs * 7.31));
      c *= 0.88 + 0.14 * fapH(floor(vec2(u, ha) / vec2(1.7, 1.3)) + hs * 41.0);
      if (uCottage > 0.5) {                            // wooden boards with dark seams, each board its own tone
        float ah2 = max(fwidth(ha), 1e-4), bd = floor(ha / 0.24);
        float seam = 1.0 - fapBand(fract(ha / 0.24) * 0.24, 0.02, 0.22, ah2);
        c = fapPickN(uLitWall, fract(hs * 7.31)) * (0.9 + 0.16 * fapH(vec2(bd, floor(u / 3.0)) + hs * 13.0));
        c *= mix(1.0, 0.6, seam * (1.0 - smoothstep(0.03, 0.1, ah2)));
      }
    }
    float storey = 2.8 + 0.4 * fract(hs * 3.7), yy = mod(ha, storey);
    float n = max(1.0, floor(v / 3.1)), slot = v / n, xx = mod(u, slot) - 0.5 * slot;
    float hw = 0.5 + 0.15 * fract(hs * 5.3), detail = 1.0 - smoothstep(0.2, 0.5, max(au, ah));
    float ok = step(2.4, v) * step(0.6, ha);
    float win = fapBox(xx, hw, au) * fapBand(yy, 0.95, 2.2, ah) * ok;
    float frame = fapBox(xx, hw + 0.08, au) * fapBand(yy, 0.87, 2.28, ah) * ok - win;
    float shut = step(fract(hs * 11.7), 0.45) * step(hw + 0.55, slot * 0.5) * ok *
      (fapBox(abs(xx) - hw - 0.3, 0.2, au)) * fapBand(yy, 0.95, 2.2, ah);
    vec3 glass = mix(vec3(0.13, 0.15, 0.19), vec3(0.32, 0.37, 0.45), smoothstep(1.2, 2.2, yy));
    vec3 shutter = fract(hs * 13.1) < 0.5 ? vec3(0.38, 0.24, 0.14) : vec3(0.27, 0.36, 0.25);
    vec3 fine = mix(c, vec3(0.96), frame * 0.8);
    fine = mix(fine, shutter, shut);
    fine = mix(fine, glass, win);
    c = mix(c * (1.0 - 0.12 * ok), fine, detail);
    c *= mix(0.62, 1.0, smoothstep(0.35, 0.5, ha));                       // plinth
    if (uCottage > 0.5) {                              // white corner boards and a stone plinth
      float cb = 1.0 - smoothstep(0.28, 0.28 + au, min(u, v - u));
      c = mix(c, vec3(0.95, 0.94, 0.9), cb * step(0.5, ha));
      c = mix(vec3(0.58, 0.57, 0.55) * (0.9 + 0.1 * fapH(floor(vec2(u / 0.5, ha / 0.3)))), c, smoothstep(0.45, 0.55, ha));
    }
    if (uLit > 0.0) {                                  // warm windows: most lit, a soft glow from the bottom, a few dark
      vec2 wid = vec2(floor(u / slot), floor(ha / storey));
      float on = step(0.22, fapH(wid + hs * 77.0));
      vec3 wc = fapPickN(uLitWin, fapH(wid * 1.3 + hs * 19.0));
      float grad = mix(1.0, 0.55, smoothstep(0.95, 2.2, yy));          // brighter low (a lamp on the sill)
      float curtain = 1.0 - 0.35 * fapBox(xx, 0.06, au);              // the cross bar of the frame
      fapEmit = wc * win * on * grad * curtain * uLit * mix(0.35, 1.0, detail);
      c = mix(c, wc * 0.35, win * on);                // a lit pane is not glass-blue
    }
  } else if (kind < 1.5) {                            // hall: metal cladding, a band of windows
    c = fapPick4(fract(hs * 7.31), vec3(0.80, 0.81, 0.82), vec3(0.80, 0.77, 0.68), vec3(0.60, 0.66, 0.72), vec3(0.47, 0.53, 0.49));
    float detail = 1.0 - smoothstep(0.08, 0.2, au);
    c *= mix(0.97, 0.93 + 0.07 * sin(u * 25.13), detail);
    float band = fapBand(ha, 3.1, 3.8, ah) * (1.0 - fapBox(mod(u, 6.0) - 3.0, 2.85, au));
    c = mix(c, vec3(0.2, 0.24, 0.29), band * (1.0 - smoothstep(0.3, 0.8, ah)));
    c = mix(c, vec3(0.55), 1.0 - smoothstep(0.5, 0.65, ha));
  } else if (kind < 2.5) {                            // tiled roof
    c = fapPick4(fract(hs * 7.31), vec3(0.62, 0.26, 0.17), vec3(0.50, 0.28, 0.20), vec3(0.37, 0.25, 0.20), vec3(0.66, 0.37, 0.23));
    if (fract(hs * 17.9) < 0.15) c = vec3(0.36, 0.34, 0.33);           // some grey concrete tiles
    if (photo) c = vRoof / 0.86;                      // the tiles and patches below take that much on average
    float row = floor(v / 0.34), ry = fract(v / 0.34), cu = u / 0.25 + 0.5 * mod(row, 2.0), col = floor(cu);
    float detail = 1.0 - smoothstep(0.06, 0.16, max(au, fwidth(v)));
    float t = (0.88 + 0.22 * fapH(vec2(col, row))) * mix(0.7, 1.0, smoothstep(0.0, 0.3, ry))
      * (1.0 - 0.2 * smoothstep(0.85, 1.0, abs(fract(cu) - 0.5) * 2.0));
    c *= mix(0.9, t, detail);
    c *= 0.9 + 0.12 * fapH(floor(vec2(u, v) / 2.5) + hs * 97.0);       // weathering in patches
    if (uRoofSnow > 0.0) {                            // snow, thinner at the eave, rows still showing
      float lay = uRoofSnow * smoothstep(0.1, 0.9, v) * (0.85 + 0.15 * fapH(floor(vec2(u, v) / 0.7)));
      c = mix(c, vec3(0.92, 0.94, 1.0) * mix(0.96, 1.0, t), lay);
    }
    if (uEave > 0.0) {                                // a light string along the eave: bulbs every 0.6 m
      float cell = floor(u / 0.6);
      float bulb = fapBox(mod(u, 0.6) - 0.3, 0.07, au) * fapBand(v, 0.06, 0.2, max(av, 0.02));
      vec3 bc = fapPickN(uEaveCol, fract(cell * 0.25 + 0.01));
      float far = smoothstep(0.08, 0.3, au);          // far away: a thin coloured line instead of bulbs
      fapEmit += bc * mix(bulb * 2.2, fapBand(v, 0.05, 0.22, max(av, 0.02)) * 0.6, far) * uEave;
    }
  } else {                                            // flat roof: gravel / membrane
    c = photo && kind < 5.5 ? vRoof / 0.97 : vec3(0.54 + 0.12 * fract(hs * 7.31));
    float detail = 1.0 - smoothstep(0.1, 0.3, au);
    c *= mix(1.0, 0.9 + 0.2 * fapH(floor(vec2(u, v) * 2.0)), detail);
    c *= 0.92 + 0.1 * fapH(floor(vec2(u, v) / 6.0) + hs * 31.0);
    c = mix(c, vec3(0.93, 0.95, 1.0) * (0.95 + 0.05 * fapH(floor(vec2(u, v)))), uRoofSnow * 0.95 * step(kind, 5.5));   // not on a chimney's walls
  }
  if (!gl_FrontFacing) c *= 0.45;                     // eaves and insides seen from below
  return c;
#endif
}
`;

function facadeMaterial(u, coarse = false) {
  const m = new MeshLambertMaterial({ side: coarse ? FrontSide : DoubleSide });
  if (coarse) m.defines = { FAP_COARSE: "" };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "attribute vec4 aFac;\nattribute vec3 aRoof;\nuniform float uExag;\nvarying vec4 vFac;\nvarying vec3 vRoof;\n#ifdef FAP_ABSENT\nattribute float aAbsent;\nvarying float vAbsent;\n#endif\n#ifdef FAP_CODED\nattribute vec3 aCode;\nvarying vec3 vCode;\n#endif\n" + sh.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFac = aFac;
        vRoof = pow(aRoof, vec3(2.2));                      // sRGB of the photo -> linear
        #ifdef FAP_ABSENT
        vAbsent = aAbsent;
        #endif
        #ifdef FAP_CODED
        vCode = pow(aCode, vec3(2.2));
        #endif
        transformed.y -= aFac.w * (1.0 - 1.0 / uExag);      // true building height under the exaggeration`);
    sh.fragmentShader = "#ifdef FAP_ABSENT\nvarying float vAbsent;\nuniform float uAbsentX;\n#endif\n#ifdef FAP_CODED\nvarying vec3 vCode;\nuniform vec3 uOthers;\nuniform float uOthersK;\n#endif\n" + FRAG + sh.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
#ifdef FAP_ABSENT
  if (vAbsent > 0.5 && gl_FragCoord.x >= uAbsentX) discard;
#endif
  diffuseColor.rgb = fapLook();
#ifdef FAP_CODED
  { float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), wall = step(mod(floor(vFac.z + 0.001), 8.0), 1.5);
    if (vCode.r + vCode.g + vCode.b > 0.0) {                                 // a roof in the colour, walls in a light tint of it
      vec3 tint = mix(vCode, mix(vec3(0.86), vCode, 0.3), wall);
      diffuseColor.rgb = mix(diffuseColor.rgb, tint * mix(1.0, 0.8 + 0.3 * lum, wall), mix(0.8, 1.0, uOthersK));
    } else diffuseColor.rgb = mix(diffuseColor.rgb, uOthers * (0.9 + 0.14 * lum), uOthersK); }
#endif`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += fapEmit;\n#ifdef FAP_CODED\n  totalEmissiveRadiance += diffuseColor.rgb * 0.27 * uOthersK;       // a pale model: no black shadows\n#endif");
  };
  m.customProgramCacheKey = () => (coarse ? "fap-buildings-coarse-9" : "fap-buildings-10");
  return m;
}

// the colour of building bi (4 bytes each) into the vertices from … to
function paintOne(out, colours, bi, from, to) {
  for (let i = from; i < to; i++) for (let c = 0; c < 3; c++) out[i * 4 + c] = colours[bi * 4 + c];
}

// where a ray (p + d·t, footprint coordinates x east, y north, h up) first meets a vertical prism over the ring from
// height lo to hi: t or null
function prismHit(ring, lo, hi, px, py, ph, dx, dy, dh) {
  let best = null;
  if (Math.abs(dh) > 1e-12) {                                   // the top
    const t = (hi - ph) / dh;
    if (t > 0 && insideRing(ring, px + dx * t, py + dy * t)) best = t;
  }
  for (let i = 0, n = ring.length; i < n; i++) {                // the walls
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n], ex = bx - ax, ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((ax - px) * ey - (ay - py) * ex) / den, u = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t <= 0 || u < 0 || u > 1 || (best !== null && t >= best)) continue;
    const h = ph + dh * t;
    if (h >= lo && h <= hi) best = t;
  }
  return best;
}

function insideRing(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
