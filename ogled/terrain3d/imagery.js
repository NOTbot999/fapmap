// Images on terrain patches: the ortho photo, or the chosen map layers draped by the server.
//
// Contract:
//   const img = new Imagery({uniforms, onArrive, look})
//   img.setSource({ortho: "gurs"} | {layers: "id:op,…"}, compare = null)   reloads every patch image (the ortho
//                         photo is GURS DOF only; any other ortho name is read as "gurs")
//                         compare: a second source of the same kind (an old version of a layer, "id@version" in the
//                         layer list): every patch then carries both images and the shader shows the second one right
//                         of uniforms.uSplit (pixels; < 0 = off). Images stay cached per source, so flipping between
//                         two sources is instant once both were seen.
//   img.material(u, now) -> material for patch u ({S, e0, n0, hi}): its own image (hi: the terrain has no finer patches here, so
//                             a near one gets a second, sharper picture of HI_PX: u.img.hi), or while it waits the matching
//                             part of the nearest ancestor's image (never bare), or null (nothing yet). After setSource a patch
//                             keeps the picture it has until one of the new source is here (its own sharp one for OLD_MS also
//                             while only a coarse new one is)
//                             now = performance.now() of this frame (all ages are real ms, never frame counts)
//   img.request(list)     list of patches by priority (nearest first); starts at most a few loads
//   img.forget(u)         the patch was dropped (its materials are freed; images stay cached)
//   img.evict(now, cam, lod)  keeps the cache under its size; never drops an image used in the last KEEP_MS, and drops
//                         an image that arrived too late (no patch ever showed it) after NEVER_SHOWN_MS. Over the size,
//                         images this place does not need in any direction go first (cam = {E, N, z}: a patch of size S
//                         is refined within S * lod of the camera), then the least recently used: turning on the spot
//                         keeps the pictures behind the camera (user report: textures vanish when turning)
//   img.inflight, img.failed
//   cache entry: {tex, used: ms, shown: bool, live: materials using it, free: spare window textures}
// Failed loads are retried after 5 s, 10 s … at most 1 min.
//
// Engine-core step 1 (measured in step 0): images that arrived after their patch was gone were never evicted (12–28 %
// of the cache); ages were counted in frames (600 frames = 10 s at 60 Hz, 4 s at 144 Hz); every patch dropped with a
// stand-in window disposed its texture clone, so the last one freed the picture on the graphics card and the next
// patch uploaded it again. Now window textures of an image are kept with it (reused) and freed with the image, and
// its bitmap is closed when no material uses it any more.
//
// One picture, one waiting (from FAP MAP 4.0): the server cuts neighbouring patches out of one block picture (1024 px,
// app/terrain/layerimg.py _block_of) and all of them wait while that block is fetched. With 4 downloads at once the
// four nearest patches were often one block: 3 of the 4 only waited. Now every block has one patch on its way first
// (block()), the slots go to different blocks, and the neighbours follow when their block is there.
//
// Never bare (user report 2026-12-08: flat green squares with sharp edges while a few images loaded): every patch
// has two stand-ins, its 32 km root image and its 4 km ancestor image. request() asks for the missing stand-ins of
// the listed patches before any patch's own image, material() keeps them marked as used while a patch depends on
// them, and evict() never drops a root image. So a patch waits at most for two small images, not for its own turn.

import { SRGBColorSpace, Texture, ClampToEdgeWrapping, LinearMipmapLinearFilter } from "./three.js";
import { terrainMaterial } from "./shaders.js";
import { bgFetch } from "../shared/net.js";

const MAX_INFLIGHT = 4;
const ROOT = 32000;
const MID = 4000;                    // the second stand-in level
// 800 (was 500; engine-core step 1, user's "ok" 2026-12-14): a 360° turn at 320 m over Ljubljana needs more pictures
// than 500, so the ones behind the camera were evicted and vanished on the way round; ~+250 MB on the graphics card
export const CACHE_MAX = 800;
const KEEP_MS = 10000;               // an image used this recently is never evicted
const NEVER_SHOWN_MS = 30000;        // an image no patch showed (and no shown patch needs as a stand-in) goes after this
const BLOCK_PX = 1024, MAX_BLOCK_M = 32000;   // the server's block pictures (layerimg.py, the same numbers)
const RETRY_MS = 5000, RETRY_MAX_MS = 60000;
const OLD_MS = 8000;
const HI_PX = 1024;                  // a 500 m patch: 0.5 m a pixel, 1 km: 1 m (the server draws at most 1024)
// a picture the server marked "partial" (X-Cache; e.g. Javne parcele of a cadastral municipality still loading,
// 2026-12-15) is shown at once and asked again after PARTIAL_MS, at most PARTIAL_TRIES times; the new one replaces it
const PARTIAL_MS = 8000, PARTIAL_TRIES = 6;

const pxOf = (S) => (S <= 1000 ? 512 : 256);     // sharp near the camera, light far away

// the server's block picture a patch of px pixels is cut from (the same rule as layerimg.py _block_of)
export function block(S, e0, n0, px = pxOf(S)) {
  let k = Math.max(1, Math.floor(BLOCK_PX / px));
  while (k > 1 && S * k > MAX_BLOCK_M) k /= 2;
  const size = S * k;
  return `${size}/${Math.floor(e0 / size)}/${Math.floor(n0 / size)}`;
}

export class Imagery {
  constructor({ uniforms, onArrive = () => {}, look = () => {} }) {
    this.u = uniforms;
    this.onArrive = onArrive;
    this.look = look;                // applies the terrain's opacity / sides to a new material
    this.cache = new Map();          // key -> {tex, used, shown, live, free}
    this.state = new Map();          // key -> {loading, fails, retryAt}
    this.refresh = new Map();        // key -> {at, url, S, tries}: partial pictures asked again later
    this.blocks = new Map();         // block on its way -> loads that wait for it
    this.inflight = 0;
    this.failed = 0;
    this.source = { ortho: "gurs" };
    this.compare = null;
    this.generation = 0;
    this.abort = new AbortController();   // a new source drops the old one's queued loads
  }

  setSource(src, compare = null) {
    const norm = (x) => (x ? (x.layers ? { layers: x.layers } : { ortho: "gurs" }) : null);
    const next = norm(src), cmp = norm(compare);
    if (JSON.stringify([next, cmp]) === JSON.stringify([this.source, this.compare])) return false;
    this.source = next;
    this.compare = cmp && JSON.stringify(cmp) !== JSON.stringify(next) ? cmp : null;
    this.generation++;
    this.since = performance.now();
    this.abort.abort();
    this.abort = new AbortController();
    this.state.clear();
    this.failed = 0;
    return true;
  }

  _key(S, e0, n0, src = this.source, hi = false) {
    const s = src.layers ? `L|${src.layers}` : `O|${src.ortho}`;
    return `${s}|${S}/${e0}/${n0}${hi ? "/hi" : ""}`;
  }

  _url(S, e0, n0, src = this.source, hi = false) {
    const px = hi ? HI_PX : pxOf(S);
    const box = `e0=${e0}&n0=${n0}&s=${S}&px=${px}`;
    return src.layers
      ? `/api/terrain/drape?${box}&layers=${encodeURIComponent(src.layers)}`
      : `/api/terrain/ortho?${box}&src=${src.ortho}`;
  }

  _sources() { return this.compare ? [this.source, this.compare] : [this.source]; }

  // the stand-in patches of u: its 32 km root and its 4 km ancestor (only those coarser than u)
  standIns(u) {
    const out = [];
    for (const Sa of [ROOT, MID]) if (Sa > u.S) out.push({ S: Sa, e0: Math.floor(u.e0 / Sa) * Sa, n0: Math.floor(u.n0 / Sa) * Sa });
    return out;
  }

  material(u, now = performance.now()) {
    const a = this._pick(u, now, this.source);
    if (!this.compare) {
      const old = u.img && !u.img.id.startsWith(`${this.generation}|`) ? u.img : null;
      if (old && (!a || (a.from !== "own" && old.id.includes("|own|") && now - this.since < OLD_MS))) {
        for (const c of [old.c, old.c2]) if (c) c.used = now;
        return old.mat;
      }
      return a ? this._patchMaterial(u, a) : null;
    }
    const b = this._pick(u, now, this.compare);
    if (!a && !b) return null;
    return this._patchMaterial(u, a || b, b || a);           // one side still loading: the other on both for now
  }

  // the image for patch u from one source: its own, or the window of the nearest ancestor's
  //   -> {from, c (cache entry), tex, rep, ou, ov}
  _pick(u, now, src) {
    for (const a of this.standIns(u)) {                       // kept while anything below them is shown
      const c = this.cache.get(this._key(a.S, a.e0, a.n0, src));
      if (c) c.used = now;
    }
    for (const hi of u.hi ? [true, false] : [false]) {
      const own = this.cache.get(this._key(u.S, u.e0, u.n0, src, hi));
      if (!own) continue;
      own.used = now;
      own.shown = true;
      return { from: "own", hi, c: own, tex: own.tex, rep: 1, ou: 0, ov: 0 };
    }
    for (let Sa = u.S * 2; Sa <= ROOT; Sa *= 2) {               // nearest ancestor with an image
      const ea = Math.floor(u.e0 / Sa) * Sa, na = Math.floor(u.n0 / Sa) * Sa;
      const c = this.cache.get(this._key(Sa, ea, na, src));
      if (!c) continue;
      c.used = now;
      c.shown = true;
      // image row 0 = north edge (textures are not flipped): v grows southwards
      return { from: `${Sa}`, c, tex: c.tex, rep: u.S / Sa, ou: (u.e0 - ea) / Sa, ov: (na + Sa - (u.n0 + u.S)) / Sa };
    }
    return null;
  }

  // one material per patch and image; a parent's image is shared (a window texture = same picture, other window)
  _patchMaterial(u, a, b = null) {
    const id = `${this.generation}|${a.from}|${a.tex.uuid}` + (b ? `|${b.from}|${b.tex.uuid}` : "");
    if (u.img?.id === id) return u.img.mat;
    this.forget(u);
    let t = a.tex;
    const window = a.rep < 1;
    if (window) {
      // three.js shares the uploaded picture between textures of one source; a spare window texture of this image
      // is reused, so the picture stays on the graphics card while the image is cached
      t = (a.c.free ||= []).pop() || a.tex.clone();
      t.repeat.set(a.rep, a.rep);
      t.offset.set(a.ou, a.ov);
    }
    const second = b ? { tex: b.tex, rep: b.rep, ou: b.ou, ov: b.ov } : null;
    a.c.live = (a.c.live || 0) + 1;
    if (b) b.c.live = (b.c.live || 0) + 1;
    u.img = { id, mat: terrainMaterial(this.u, t, second), tex: window ? t : null, hi: !!a.hi && (!b || !!b.hi), c: a.c, c2: b ? b.c : null };
    this.look(u.img.mat);
    return u.img.mat;
  }

  forget(u) {
    if (!u?.img) return;
    const { mat, tex, c, c2 } = u.img;
    u.img = null;
    mat.dispose();
    if (tex) { if (c.dead) tex.dispose(); else (c.free ||= []).push(tex); }   // kept with its image for the next patch
    this._release(c);
    if (c2) this._release(c2);
  }

  _release(c) {
    c.live--;
    if (c.dead && c.live <= 0) c.tex.image?.close?.();        // evicted and no material uses it: the bitmap goes
  }

  // an image leaves the cache: its spare windows and its texture are freed; the bitmap when no material uses it
  _drop(key, c, keepRefresh = false) {
    this.cache.delete(key);
    if (!keepRefresh) this.refresh.delete(key);
    c.dead = true;
    for (const t of c.free || []) t.dispose();
    c.free = [];
    c.tex.dispose();
    if (!(c.live > 0)) c.tex.image?.close?.();
  }

  request(list, now = performance.now()) {
    const srcs = this._sources(), seen = new Set(), first = [];
    for (const u of list) {                                   // the stand-ins of every listed patch come first
      for (const a of this.standIns(u)) {
        for (const src of srcs) {
          const k = this._key(a.S, a.e0, a.n0, src);
          if (!seen.has(k) && !this.cache.has(k)) { seen.add(k); first.push([a, src]); }
        }
      }
    }
    first.sort((a, b) => b[0].S - a[0].S);                    // roots before the 4 km images
    const max = MAX_INFLIGHT * srcs.length;
    for (const [key, f] of this.refresh) {                   // partial pictures whose time has come: asked again
      if (this.inflight >= max) return;
      if (now < f.at) continue;
      const st = this.state.get(key) || {};
      if (st.loading) continue;
      if (this.cache.has(key)) this._load(key, f.url, st, f.S, f.tries);   // the entry stays until the new one is here
      else this.refresh.delete(key);
    }
    const behind = [];                                        // patches whose block is on its way already
    const start = (u, src, wait) => {
      const hi = !!u.hi && this.cache.has(this._key(u.S, u.e0, u.n0, src)), key = this._key(u.S, u.e0, u.n0, src, hi);      // sharper: once its own is here
      if (this.cache.has(key)) return;
      const st = this.state.get(key) || {};
      if (st.loading || now < (st.retryAt || 0)) return;
      const b = `${src.layers || src.ortho}|${block(u.S, u.e0, u.n0, hi ? HI_PX : undefined)}`;
      if (wait && this.blocks.has(b)) { behind.push([u, src]); return; }
      this._load(key, this._url(u.S, u.e0, u.n0, src, hi), st, u.S, 0, b);
    };
    for (const [u, src] of [...first, ...list.flatMap((u) => srcs.map((src) => [u, src]))]) {
      if (this.inflight >= max) return;
      start(u, src, true);
    }
    // slots left over: the photo alone is always cut from a block, so a neighbour would only wait; chosen layers may be
    // map tiles, which have no blocks: their neighbours go on at once
    for (const [u, src] of behind) {
      if (this.inflight >= max) return;
      if (src.layers) start(u, src, false);
    }
  }

  async _load(key, url, st, S0 = 0, tries = 0, b = null) {
    const gen = this.generation;
    st.loading = true;
    this.state.set(key, st);
    this.inflight++;
    if (b) this.blocks.set(b, (this.blocks.get(b) || 0) + 1);
    try {
      // the shared background queue (web/shared/net.js): the stand-ins first, then near patches
      const r = await bgFetch(url, { priority: S0 >= MID ? 0 : 1, group: "3d", signal: this.abort.signal });
      if (!r.ok || r.status === 202) throw new Error(String(r.status));
      // decoded off the main thread; a see-through drape (WebP with alpha) keeps its colours as they are
      const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: "none" });
      if (gen !== this.generation) { bmp.close(); return; }
      const tex = new Texture(bmp);
      Object.assign(tex, { flipY: false, colorSpace: SRGBColorSpace, anisotropy: 4, wrapS: ClampToEdgeWrapping,
        wrapT: ClampToEdgeWrapping, minFilter: LinearMipmapLinearFilter, needsUpdate: true });
      // "used" = arrival until a patch shows it or a shown patch needs it as a stand-in; "shown" once one did
      const old = this.cache.get(key);                       // a partial picture asked again: the new one replaces it
      if (old) this._drop(key, old, true);
      this.cache.set(key, { tex, used: performance.now(), shown: !!old?.shown, live: 0, free: [] });
      if (r.headers.get("X-Cache") === "partial" && tries < PARTIAL_TRIES) {
        this.refresh.set(key, { at: performance.now() + PARTIAL_MS * (tries + 1), url, S: S0, tries: tries + 1 });
      } else this.refresh.delete(key);
      st.fails = 0;
      this.onArrive();
    } catch (err) {
      if (gen === this.generation && err?.name !== "AbortError") {
        st.fails = (st.fails || 0) + 1;
        st.retryAt = performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * st.fails);
        this.failed++;
        const f = this.refresh.get(key);                     // a partial picture stays: asked again later, it counts as a try
        if (f && ++f.tries > PARTIAL_TRIES) this.refresh.delete(key);
        else if (f) f.at = performance.now() + PARTIAL_MS * f.tries;
      }
    } finally {
      st.loading = false;
      this.inflight--;
      if (b) { const n = this.blocks.get(b) - 1; if (n > 0) this.blocks.set(b, n); else this.blocks.delete(b); }
    }
  }

  evict(now = performance.now(), cam = null, lod = 2.2) {
    const root = `|${ROOT}/`;
    for (const [key, c] of this.cache) {                      // arrived too late: no patch wanted it since
      if (c.shown === false && !(c.live > 0) && now - c.used > NEVER_SHOWN_MS && !key.includes(root)) this._drop(key, c);
    }
    if (this.cache.size <= CACHE_MAX) return;
    const near = (k) => {                                     // would a patch here show this image when looked at?
      if (!cam) return false;
      const [S, e0, n0] = k.slice(k.lastIndexOf("|") + 1).split("/").map(Number);
      const dx = Math.max(e0 - cam.E, 0, cam.E - (e0 + S)), dy = Math.max(n0 - cam.N, 0, cam.N - (n0 + S));
      return Math.hypot(dx, dy) < S * lod;
    };
    const old = [...this.cache.entries()]
      .filter(([k, c]) => now - c.used > KEEP_MS && !k.includes(root))
      .map(([k, c]) => [k, c, near(k)])
      .sort((a, b) => a[2] - b[2] || a[1].used - b[1].used).slice(0, this.cache.size - CACHE_MAX);
    for (const [key, c] of old) this._drop(key, c);
  }
}
