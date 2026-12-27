// 3D looks (🏞 Maketa, 2026-12-13): the packs of textures and numbers from /api/terrain/looks (app/terrain/looks.py:
// the switched-on look3d mods, e.g. the official "Maketa železnice" from the mod library). Only pictures and numbers come from a pack; the
// shaders that use them are the app's own (shaders.js terrain, rails.js tracks, trees.js trees).
//
// Contract:
//   const L = new Looks({onChange})
//   await L.init()                -> the list ([] when the server has none)
//   L.list                        [{id, name, version, source, look3d, base}]
//   L.pick(id)                    the pack to use (null / unknown: the first one); loads its pictures (once)
//   L.current                     the picked pack or null
//   L.trackStyles() -> [{id, name}], L.track(styleId) -> {tex, width, repeat} or null (the first style when unknown;
//                                 tex is null until the picture has arrived; onChange() is called then)
//   L.terrainTextures() -> {grass, forest, rock, gravel, earth, field, water} textures or null (missing ones stay null)
//   L.road(kind) -> {tex, width, repeat} or null   kind main | minor | service | track (roads.js)
//   L.land() -> {meadow, field, forest, water, rock, asphalt} colours "#rrggbb" (the pack's, else the defaults):
//                                 the land colours of the double layer's slider (shaders.js, roads.js streams)
//   L.terrain() -> {tile_m, rock_slope_deg, saturation, strength} or null; L.trees() / L.buildings() / L.miniature() likewise
//   L.atmosphere() -> {sky, fog, light, brightness} or null; L.glow() -> {strength, contour_m, …, lines} or null;
//   L.snow() -> {cover, colour, max_slope_deg, min_alt_m} or null (2026-12-15)
//   L.trains() -> the look's trains for the mod Vlaki {style: real|toy|christmas, scale, colours, roof_snow, lights} or null
//   L.setExtra(on)                the double layer's second button: look3d.extra's sections replace the base ones

import { LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, ClampToEdgeWrapping, SRGBColorSpace, TextureLoader } from "./three.js";

export const LAND = { meadow: "#8cc45a", field: "#8b5a32", forest: "#2e5a28", water: "#3a7cc8", rock: "#a6a49e",
  asphalt: "#5b5e63" };

export class Looks {
  constructor({ onChange = null } = {}) {
    this.onChange = onChange;
    this.list = [];
    this.current = null;
    this.tex = new Map();            // url -> texture
    this.loader = new TextureLoader();
  }

  // the list, or null when the server did not answer (the list before stays; ask again)
  async init() {
    try {
      const r = await fetch("/api/terrain/looks");
      if (r.status >= 500) return null;
      this.list = r.ok ? ((await r.json()).looks || []) : [];
    } catch {
      return null;
    }
    return this.list;
  }

  pick(id) {
    this.current = this.list.find((l) => l.id === id) || this.list[0] || null;
    return this.current;
  }

  _texture(name, { along = false } = {}) {
    if (!this.current || !name) return null;
    const url = this.current.base + name;
    let t = this.tex.get(url);
    if (!t) {
      t = this.loader.load(url, () => this.onChange?.(), undefined, () => console.warn("look picture failed", url));
      Object.assign(t, { colorSpace: SRGBColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter, anisotropy: 8, wrapS: along ? ClampToEdgeWrapping : RepeatWrapping, wrapT: RepeatWrapping });
      this.tex.set(url, t);
    }
    return t;
  }

  trackStyles() {
    return (this.current?.look3d?.tracks || []).map((s) => ({ id: s.id, name: s.name }));
  }

  track(styleId) {
    const all = this.current?.look3d?.tracks || [];
    const s = all.find((x) => x.id === styleId) || all[0];
    if (!s) return null;
    const tex = this._texture(s.texture, { along: true });
    return { id: s.id, tex, width: s.width_m, repeat: s.repeat_m };
  }

  road(kind) {
    const s = this.current?.look3d?.roads?.[kind];
    if (!s) return null;
    return { kind, tex: this._texture(s.texture, { along: true }), width: s.width_m, repeat: s.repeat_m };
  }

  // the double layer's second button (look3d.extra, e.g. Zima → Božič): its sections replace the base ones
  setExtra(on) { this.extraOn = !!on; }
  _sec(k) {
    const lk = this.current?.look3d;
    return (this.extraOn && lk?.extra?.[k]) || lk?.[k] || null;
  }

  land() { return { ...LAND, ...(this._sec("land")?.colours || {}) }; }

  terrain() { return this.current?.look3d?.terrain || null; }
  trees() { return this._sec("trees"); }
  buildings() { return this._sec("buildings"); }
  miniature() { return this._sec("miniature"); }
  atmosphere() { return this._sec("atmosphere"); }
  glow() { return this._sec("glow"); }
  snow() { return this._sec("snow"); }
  props() { return this._sec("props"); }
  trains() { return this._sec("trains"); }      // the trains of the mod Vlaki (2026-12-21): {style, scale, colours, roof_snow, lights}

  terrainTextures() {
    const ter = this.terrain();
    if (!ter) return null;
    const out = {};
    for (const k of ["grass", "forest", "rock", "gravel", "earth", "field", "water"]) out[k] = this._texture(ter.textures?.[k]);
    return out;
  }
}
