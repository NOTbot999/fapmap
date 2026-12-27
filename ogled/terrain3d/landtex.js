// Land cover classes on the GPU for the land colours of 🏞 Maketa (the double layer's slider "Barve tal",
// 2026-12-13): three square class maps that follow the camera, read by the terrain shader (shaders.js fapLand):
//   near  2048 px × 4 m   = 8.2 km   (the land cover's own resolution)
//   far   1024 px × 32 m  = 32.8 km
//   wide  2048 px × 128 m = 262 km   (one fixed box over all of Slovenia; ~1.5 s on the server, asked once)
// The class numbers come from the server (GET /api/terrain/landcover/classes: px · px bytes, row 0 = north;
// 1 meadow, 2 field, 3 forest, 4 water, 5 asphalt, 0 = none). A map is asked again when the camera has moved a
// quarter of its size from its centre (the box snaps to a grid, so the same boxes come back from the HTTP cache).
// Outside the maps (abroad) and where no map is there yet, the ground keeps its own colours. Nothing is asked while
// the slider is at 0.
//
// Contract:
//   const T = new LandTex({uniforms, engine})
//   T.setOn(on)          on = the slider is above 0
//   T.update()           a few times a second -> true when a map changed
//   uniforms: uLcNear, uLcFar, uLcWide (R8 textures, nearest), uLcNearBox, uLcFarBox, uLcWideBox (vec4: x0, z0 in
//             scene metres, size, 1 = loaded)

import { DataTexture, NearestFilter, RedFormat, UnsignedByteType, Vector4 } from "./three.js";
import { bgFetch } from "../shared/net.js";

const LEVELS = { near: { px: 2048, m: 4, snap: 2048 }, far: { px: 1024, m: 32, snap: 8192 },
  wide: { px: 2048, m: 128, fixed: { e0: 370000, n0: 20000 } } };      // one box over all of Slovenia
const KEY = { near: ["uLcNear", "uLcNearBox"], far: ["uLcFar", "uLcFarBox"], wide: ["uLcWide", "uLcWideBox"] };

function emptyTex(px) {
  const t = new DataTexture(new Uint8Array(px * px), px, px, RedFormat, UnsignedByteType);
  Object.assign(t, { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, flipY: false, needsUpdate: true });
  t.unpackAlignment = 1;
  return t;
}

export function landUniforms() {
  return {
    uLcNear: { value: emptyTex(LEVELS.near.px) }, uLcFar: { value: emptyTex(LEVELS.far.px) },
    uLcWide: { value: emptyTex(LEVELS.wide.px) },
    uLcNearBox: { value: new Vector4(0, 0, 1, 0) }, uLcFarBox: { value: new Vector4(0, 0, 1, 0) },
    uLcWideBox: { value: new Vector4(0, 0, 1, 0) },
  };
}

export class LandTex {
  constructor({ uniforms, engine }) {
    this.u = uniforms;
    this.eng = engine;
    this.on = false;
    this.box = { near: null, far: null, wide: null };     // {e0, n0, s} of the map in the texture
    this.loading = { near: false, far: false, wide: false };
    this.stats = { near: 0, far: 0, wide: 0, ms: 0 };
  }

  setOn(on) { this.on = !!on; }

  _box(level, E, N) {
    const L = LEVELS[level], s = L.px * L.m, g = L.snap;
    if (L.fixed) return { ...L.fixed, s };
    const cx = Math.round(E / g) * g, cy = Math.round(N / g) * g;
    return { e0: cx - s / 2, n0: cy - s / 2, s };
  }

  async _load(level, box) {
    this.loading[level] = true;
    const t0 = performance.now(), L = LEVELS[level];
    try {
      const q = `e0=${box.e0}&n0=${box.n0}&s=${box.s}&px=${L.px}`;
      const r = await bgFetch(`/api/terrain/landcover/classes?${q}`, { priority: 3, group: "3d" });
      if (!r.ok) throw new Error(String(r.status));
      const data = new Uint8Array(await r.arrayBuffer());
      if (data.length !== L.px * L.px) throw new Error("size");
      const tex = this.u[KEY[level][0]].value;
      tex.image.data.set(data);
      tex.needsUpdate = true;
      this.box[level] = box;
      this._uniform(level);
      this.stats[level]++;
      this.stats.ms = Math.round(performance.now() - t0);
      this.eng.markDirty();
    } catch {
      this.box[level] = { ...box, failed: performance.now() };
    } finally {
      this.loading[level] = false;
    }
  }

  // the box in scene metres: x = E − cE, z = −(N − cN); the shader's v runs from the north edge
  _uniform(level) {
    const b = this.box[level], f = this.eng.frame, v = this.u[KEY[level][1]].value;
    if (!b || b.failed) { v.w = 0; return; }
    v.set(b.e0 - f.cE, -(b.n0 + b.s - f.cN), b.s, 1);
  }

  update() {
    if (!this.on) return false;
    const f = this.eng.frame, cam = f.toEN(this.eng.camera.position);
    let changed = false;
    for (const level of ["wide", "far", "near"]) {
      this._uniform(level);                      // the scene's origin may have moved
      if (this.loading[level]) continue;
      const want = this._box(level, cam.E, cam.N), have = this.box[level];
      if (have && have.e0 === want.e0 && have.n0 === want.n0 && (!have.failed || performance.now() - have.failed < 15000)) continue;
      const d = have ? Math.max(Math.abs(cam.E - (have.e0 + have.s / 2)), Math.abs(cam.N - (have.n0 + have.s / 2))) : Infinity;
      if (have && !have.failed && d < have.s / 4) continue;
      this._load(level, want);
      changed = true;
    }
    return changed;
  }
}
