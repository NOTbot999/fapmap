// Slovenija 3D: the view module the shell loads (web/shell/views.js). It builds the page part, connects the
// terrain, imagery, controls, labels, points, buildings, bridges, tunnels and trees, and talks to the rest of the app only through
// the bus and the shared state (SPEC 1.4, 1.10).
//
// Bus: listens to view:open (at {e, n, h?} or {lat, lon}), layers:changed, poi:changed, pin,
//      workshop:installed (workshop objects reload), lidar:uploads / lidar:points (own lidar files, lidarpoints.js; the
//      downloaded CLSS sheets: real trees and building heights, clss3d.js),
//      pick:request (tools3d.js); sends pin, view:open (back to the map) and
//      pick:result. Tools (tools3d.js): 📏 Merjenje (M), 📍 Izberi na terenu (P).
// Settings are kept in /api/store/terrain3d/settings. Other 3D modules change them with view.set(key, value) (saved)
// or view.applyLive(key, value) (this page only, the saved value stays: mods3d.js, a switched-off code mod).
// Extensions (code mods, docs/EXTENSIONS.md; the 3D caves are the mod Jame since 2026-12-13) attach to this view with
// its host API (_hostApi): their own settings, apply functions, panel sections, 🧊 menu switches, rail buttons,
// actions, the P key, and a call when the terrain is ready.
// 🏞 Maketa (2026-12-13): an installed 3D look mod (look3d, e.g. the official "Maketa železnice") is a "double layer"
// in ▤ Sloji (app/workshop/modlayers.py, web/shell/menus.js): its button switches the look (the model railway terrain,
// toy trees, kit buildings and a miniature blur: S.miniature) and its slider the land colours (shaders.js fapLand,
// landtex.js, the streams of roads.js); one row, one eye, one ×, so the two always go together (_lookLayer). The 🧊
// menu has 🚂 Tiri (rails.js, S.rails, S.trackStyle) and 🛣 Ceste (roads.js, S.roads), drawn with the look's pictures;
// they need an installed look. Nothing of this is on by default: the normal look stays.
// ▤ Vreme (weather3d.js, 2026-12-14): the live weather layers – radar, temperature and clouds draped as one picture
// (the shader's uWx), wind arrows and the ARSO stations as markers; built a few rows per frame in the build budget.
// Old versions of draped layers (app/core/versions.py): ▤ "🕘 Različica" picks a kept version per layer (S.versions);
// the bar at the bottom flips "Prejšnja ↔ zdaj" or splits the view (◐: left now, right the version, drag the line).

import { h } from "../shell/dom.js";
import { t as text, list, loadPartTexts } from "../shared/texts.js";
import { wgs84ToD96, d96ToWgs84, convergence } from "../shared/coords.js";
import { openMenu } from "../shell/menus.js";
import { Box3, Vector3 } from "./three.js";
import { Engine } from "./engine.js";
import { TileStore } from "./tiles.js";
import { Imagery } from "./imagery.js";
import { Terrain } from "./terrain.js";
import { createUniforms, setAnalysis, setGlow, setGround, setImagery, setLand, setMaketa, setSnow } from "./shaders.js";
import { Looks } from "./looks.js";
import { Snowfall } from "./snowfall.js";
import { SkyDeco } from "./skydeco.js";
import { Props3D } from "./props3d.js";
import { Rails } from "./rails.js";
import { Roads } from "./roads.js";
import { LandTex } from "./landtex.js";
import { Controls } from "./controls.js";
import { pickGround } from "./pick.js";
import { Labels } from "./labels.js";
import { Poi } from "./poi.js";
import { Buildings } from "./buildings.js";
import { Clss3D } from "./clss3d.js";
import { Kataster3D, statusText as katasterText } from "./kataster3d.js";
import { Around } from "./around.js";
import { Bridges } from "./bridges.js";
import { net } from "../shared/net.js";
import { createKeep } from "../shared/keep.js";
import { infoRows, kindName, tagRows } from "../shared/osmtags.js";
import { createFab } from "../shell/fab.js";
import { hasTouch } from "../shell/phone.js";
import { BASIC_3D } from "../shell/firststate.js";
import { openSettingsPanel } from "../shell/uisettings.js";
import { Tunnels } from "./tunnels.js";
import { Trees } from "./trees.js";
import { Workshop3D } from "./workshop3d.js";
import { Pin } from "./pin.js";
import { buildPanel } from "./panel.js";
import { buildMenu3d, RANGES } from "./menu3d.js";
import { createMods3d } from "./mods3d.js";
import { createSearch3d } from "./search3d.js";
import { createLegend } from "../shell/legend.js";
import { Weather3D } from "./weather3d.js";
import { watchGraphics } from "./graphicslost.js";
import { qualityOf, followDefaults, suggestQuality, readHardware, DEFAULT_QUALITY } from "./quality.js";
import { setWorkshopScale } from "./lod.js";
import { bind, terrainHeight } from "./interface.js";
import { placeGroup } from "./placement.js";
import { attachTools } from "./tools3d.js";
import { attachDrawings3d } from "./draw3d.js";
import { FAR_BG } from "./farforest.js";
import { attachRoute3d } from "./route3d.js";
import { SimClock, SunPlay } from "./sunplay.js";
import { sunPosition, toLj } from "./sunpos.js";
import { sunPath } from "./sunsky.js";
import { SunSky } from "./sunsky3d.js";
import { attachHooks, extensionNow } from "../shared/extensions.js";
import { viewForMod } from "./modview.js";
import { sendLeaving } from "../shared/leaving.js";
import { createDocks } from "./docks.js";
import { fitCam } from "../shell/viewbars.js";
import { createCollections } from "../shared/collections.js";
import { createSteps } from "../shared/steps.js";

const STORE = "/api/store/terrain3d/settings";
const PART_WAIT_MS = 750;             // a part that is due never waits longer than this for room in the frame budget
const DEFAULTS = {
  palette: { name: "zelena", hue: 0, sat: 1, light: 1 }, shade: 40, relief: true, around: true, photo: 1,
  analysis: { mode: "none", mix: 0.7, contour: 0, h0: 0, h1: 2900, band: 100, fade: true },
  versions: {},
  exag: 1, sun: 300, sunPlay: { on: false, speed: 1 }, sunWas: null, sunSky: true, sunPath: false, fog: 50, range: 2, buildings: true, bridges: true, tunnels: true, trees: true, rails: false, trackStyle: "igraca", roads: false, miniature: true, clss: true, kataster: true, workshop: true, xray: false, terrainOpacity: 1, panel: false,
  sections: {},                      // ⛰ panel and 🧊 menu sections the user opened/closed (panelfold.js)
  quality: DEFAULT_QUALITY,          // 🖥 Zmogljivost računalnika (quality.js); "medium" = the values before the setting
  farForest: FAR_BG,                 // 🌲 Daljni gozd: blocks of forest up to this many m (farforest.js); 0 = off
  qualityHinted: false,              // the suggestion for this computer was shown once as a toast
  lookOnce: false,                   // the first 3D look switched the tracks and the roads on (once, not at every start)
};
// the simple 3D of a first start (docs/NACRT_OSNOVNA_APLIKACIJA.md step 5): the ground with its picture; buildings, bridges, tunnels and
// trees are switched on in 🏗 Prikaz. Whoever has used the 3D before has them saved and keeps them.
const SIMPLE = { buildings: false, bridges: false, tunnels: false, trees: false };
const t = Object.assign((k, v) => text(k, v), { list });
let V = null;                        // the one mounted view
const SLIDE_MS = 250;                // a slider of the picture on the terrain rests this long before new pictures are asked for
const LAYERS_AGAIN_MS = [2000, 10000, 30000], POI_AGAIN_MS = [20000, 60000, 300000];   // a list the server did not give is asked again after this, the last wait repeated
const VERSION_ID = /^([a-z0-9_]{1,64})@(\d{4}-\d{2}-\d{2}(?:-m)?)$/;
const versionOf = (id) => { const m = VERSION_ID.exec(id || ""); return m ? { of: m[1], version: m[2] } : null; };

function merge(base, saved) {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(saved || {})) {
    if (!(k in out)) continue;
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...out[k], ...v } : v;
  }
  return out;
}

export async function mount(el, { bus, state, api }) {
  document.head.append(h("link", { rel: "stylesheet", href: "/terrain3d/terrain3d.css" }));
  await loadPartTexts("terrain3d", "/terrain3d/sl.json");
  let saved = null, unread = false;
  for (let k = 0; k < 4; k++) {              // 404: first start, defaults; another error: the settings are there but
    try { saved = await api.get(STORE); unread = false; break; } catch (e) {       // cannot be read now
      if (e.status === 404) break;
      unread = true;
      if (k < 3) await new Promise((r) => setTimeout(r, 300));
    }
  }
  const first = !saved && !unread, S = merge(first ? { ...DEFAULTS, ...SIMPLE } : DEFAULTS, saved);
  if (!S.sections || typeof S.sections !== "object" || Array.isArray(S.sections)) S.sections = {};
  V = new View3D(el, { bus, state, api, S, saved: saved || {} });
  if (first) for (const k of Object.keys(SIMPLE)) V._changed.add(k);      // saved with the first change: the next start is simple too
  V.unread = unread;                         // then this run's settings are not saved over them
  if (unread) console.warn("3D settings not read: this run starts with the defaults and does not save them");
  await V.start();
}

// hidden: the drawing stops and the 3D loads still waiting in the shared queue wait too (web/shared/net.js), so the
// view the user switched to gets the connections
export function show() { net.resume("3d"); net.resume("around3d"); V?.resume(); }
export function hide() { net.pause("3d"); net.pause("around3d"); V?.pause(); }

class View3D {
  constructor(el, { bus, state, api, S, saved = {} }) {
    Object.assign(this, { el, bus, state, api, S, saved });
    this.shownParts = new Map();        // id of a mod -> () => [{key, icon, name, where, off, on}]: what it shows, one by one, for 📋 Vklopljeno
    // the stored document as this window last read or wrote it (with its "rev"), and one on its way: for _saveLeaving
    this._stored = saved;
    this._sent = null;
    this.keep = this._keeper(api);
    this._changed = new Set();                                // settings changed since the last save
    this._saving = new Set();                                 // [keys] of the saves under way
    this.ext = { keys: [], apply: new Map(), acts: new Map(), loaded: [], ready: false, pickKey: null };
    this.test = new URLSearchParams(location.search).get("test") === "1";
    if (this.test) globalThis.__fap3d = this;                // test mode only: browser checks drive the view
    // ?test=1&smoke=1: the 3D smoke test (smoke3d.js, tests/test_smoke3d.py) collects errors from here on
    this.smoke = this.test && new URLSearchParams(location.search).get("smoke") === "1"
      ? import("./smoke3d.js").then((m) => { m.collectErrors(); return m; }) : null;
    this.objects = new Map();
    this.baseFade = 1;               // × the base's visibility: an extension's paler base (setPale)
    this.verMode = "version";        // a picked version: "version" (shown), "now" (flipped back), "split" (◐)
    this.splitX = 0.5;
    this.canvas = h("canvas", { class: "t3-canvas" });
    this.tiltEl = h("div", { class: "t3-tilt", hidden: true }, h("i", { class: "t3-tilt-top" }), h("i", { class: "t3-tilt-bottom" }));
    this.layer = h("div", { class: "t3-labels" });
    this.hud = h("div", { class: "t3-hud" });
    this.msg = h("div", { class: "t3-msg" }, t("terrain3d.loading"));
    this.toastEl = h("div", { class: "t3-toast", hidden: true });
    el.classList.add("t3-view");
    el.append(this.canvas, this.tiltEl, this.layer, this.hud, this.msg, this.toastEl);
  }

  async start() {
    try {
      this.eng = new Engine(this.canvas);
    } catch {
      this.msg.textContent = t("terrain3d.no_webgl");
      return;
    }
    const eng = this.eng, f = eng.frame, dirty = () => eng.markDirty();
    watchGraphics({ canvas: this.canvas, box: this.el, t, level: () => this.S.quality, setLevel: (id) => this._setQuality(id) });
    this.uniforms = createUniforms();
    this.tiles = new TileStore({ onArrive: dirty });
    // a mod's height edit changed tiles (tiles.js terrainEdits): the patches made from them take the new shape
    // … and the trees in the changed box stand on the new ground (trees.js reseat)
    this.tiles.onEdited = (keys, bbox, hits) => {
      const shaped = this.terrain?.reshape(keys, bbox, hits), trees = this.trees?.reseat(bbox);
      if (shaped || trees) this.eng.markDirty();
    };
    this.imagery = new Imagery({ uniforms: this.uniforms, onArrive: dirty });
    this.terrain = new Terrain({ frame: f, tiles: this.tiles, imagery: this.imagery, uniforms: this.uniforms, budget: this.eng.budget });
    eng.world.add(this.terrain.group);
    const heightAt = (E, N) => this.tiles.heightAt(E, N);
    this.heightAt = heightAt;
    this.controls = new Controls({ engine: eng, element: this.canvas, heightAt,
      onNoclip: (on) => { this.terrain.setTwoSided(on); this.panel?.refresh(this._ui()); },
      onMode: () => this.panel?.refresh(this._ui()) });
    this.labels = new Labels({ layer: this.layer, engine: eng, heightAt, onPick: (it, g) => this._pickLabel(it, g) });
    this.pin = new Pin({ layer: this.layer, engine: eng, heightAt, rough: () => this.tiles.level > 5, t, onMap: (a) => this._toMap(a), onChange: () => this.legend?.changed(), beside: () => this.fab?.el });
    this.weather = new Weather3D({ uniforms: this.uniforms, engine: eng, labels: this.labels, toast: (m) => this.toast(m) });
    const said = new Set();          // an extension source's note (a missing key) once per category
    this.poi = new Poi({ labels: this.labels, onError: (c) => this.toast(t("terrain3d.errors.poi", { name: c.name })),
      onMessage: (c, m) => { if (!said.has(c.id)) { said.add(c.id); this.toast(`${c.name}: ${m}`); } } });
    this.clss = new Clss3D();                         // downloaded CLSS lidar: real trees, building heights
    this.kataster = new Kataster3D({ onChange: () => this._katasterNote() });   // building heights from the cadastre
    this.buildings = new Buildings({ engine: eng, heightAt, clss: this.clss, kataster: this.kataster });
    this.bridges = new Bridges({ engine: eng, heightAt });
    this.around = new Around({ engine: eng });         // 🌍 the flat OpenStreetMap around Slovenia
    this.tunnels = new Tunnels({ engine: eng, heightAt });
    this.looks = new Looks({ onChange: () => { this._maketaApply(); this.roads?.setStyle(); } });
    this.rails = new Rails({ engine: eng, heightAt, looks: this.looks });
    this.roads = new Roads({ engine: eng, heightAt, looks: this.looks });
    this.landTex = new LandTex({ uniforms: this.uniforms, engine: eng });
    this.lookState = { id: null, look: null, on: false, land: 0 };
    this.snowfall = new Snowfall({ engine: eng });     // a look's falling snow (atmosphere.snowfall)
    this.skyDeco = new SkyDeco({ engine: eng });       // a look's moon and stars (atmosphere.moon, .stars)
    this.trees = new Trees({ engine: eng, tiles: this.tiles, uniforms: this.uniforms, clss: this.clss });
    // a look's props (look3d.props), placed by the trees' land cover map
    this.props3d = new Props3D({ engine: eng, heightAt, tiles: this.tiles, classAt: (E, N) => {
      this.trees._wait = false;
      const c = this.trees._classAt(E, N);
      return { c, wait: !!this.trees._wait };
    } });
    bind(this._interface());
    this.workshop = new Workshop3D({ terrain3d: this._interface(), engine: eng, test: this.test });
    // test mode: the speed probe (perfprobe.js, docs/PLAN_JEDRO_ENGINA.md step 0); __fap3d.stats() / resetStats()
    if (this.test) await import("./perfprobe.js").then(({ installProbe }) => installProbe(this)).catch((err) => console.warn(err));
    this._sunSetup();
    this._buildUi();
    this.probe?.label("mods");
    await attachHooks("terrain3d", this._hostApi());          // the extensions' 3D parts (the mod Jame: caves)
    this.probe?.label(null);
    this._wireInput();
    this._wireBus();
    attachTools(this, t).then((tools) => {
      this.tools = tools;
      this.route = attachRoute3d(this, t, tools);       // 🧭 the map's ways on the terrain, 📍 Moja lokacija (route3d.js)
    });
    this.drawings = attachDrawings3d(this);             // ✏ the map's drawings on the terrain (draw3d.js)
    import("./export3d.js").then(({ attachExport }) => attachExport(this, t)).catch((err) => console.warn(err));   // 📦 GLB
    import("./lidarpoints.js").then(({ attachLidarUploads }) => { this.ownLidar = attachLidarUploads(this, t); })
      .catch((err) => console.warn(err));            // own lidar: overlay switched, point preview
    this._applyAll();
    this._looks();
    this.probe?.label("view");
    eng.onTick((dt, n, moved) => this._tick(dt, n, moved), true);
    this.probe?.label(null);
    eng.onDraw(() => { this.labels.draw(); this.pin.draw(); }, true);
    this._overview();
    eng.start();
    if (!(await this._index())) return;
    await Promise.all([this._markers(), this._ask("buildings", () => this.buildings.init()),
      this._clssReload()]);
    this.ext.ready = true;
    // the see-through / two-sided terrain shaders, compiled while nobody waits for them (first ⛰ Prosojnost terena)
    setTimeout(() => this.terrain.warmUp(eng.renderer, eng.camera, eng.scene), 3000);
    for (const fn of this.ext.loaded) { try { fn(); } catch (err) { console.error(err); } }
    this.workshop.load().then(() => this.mods3d.refresh());
    const at = this.bus.last("view:open")?.at;
    if (at) this._goTo(at);
    // test mode: ?stats=1 collects from here on; ?flight=1 flies the fixed path of tools/perf_flight.py
    // (?flight=kranj: its Kranj path)
    const q = new URLSearchParams(location.search), flight = q.get("flight");
    if (this.probe && q.get("stats") === "1") this.probe.reset();
    if (this.smoke) {
      const mods = (q.get("mods") || "").split(",").filter(Boolean);
      this.smoke.then((m) => m.runSmoke(this, { mods })).catch((err) => console.error(err));
    }
    if (this.probe && (flight === "1" || flight === "kranj")) {
      import("./perfflight.js").then(({ runFlight }) => runFlight(this, { path: flight === "kranj" ? "kranj" : "main" }))
        .catch((err) => console.error(err));
    }
  }

  // the terrain's index: nothing in 3D can start without it, so this waits until the server answers -> false: no terrain
  async _index() {
    for (let n = 0; ; n++) {
      const got = await this.tiles.init();
      if (got !== null) {
        this.msg.textContent = t(got ? "terrain3d.loading" : "terrain3d.no_terrain");
        return got;
      }
      this.msg.textContent = t("terrain3d.terrain_again");
      await new Promise((ok) => setTimeout(ok, POI_AGAIN_MS[Math.min(n, POI_AGAIN_MS.length - 1)]));
    }
  }

  // one list of the server: ask() -> null when it did not answer, then it is asked again later, while the rest of 3D goes
  // on. Only the newest question about the same list counts
  async _ask(name, ask, tries = 0) {
    const mine = (this._asks ||= {})[name] = {};
    const got = await ask();
    if (got === null && this._asks[name] === mine) {
      setTimeout(() => { if (this._asks[name] === mine) this._ask(name, ask, tries + 1); }, POI_AGAIN_MS[Math.min(tries, POI_AGAIN_MS.length - 1)]);
    }
    return got;
  }

  // the marker categories
  _markers() {
    return this._ask("markers", () => this.poi.reload(this.state.get("poi")).then(() => true, (err) => {
      console.warn("3D markers", err);
      return err?.status < 500 ? false : null;
    }));
  }

  // the installed 3D looks
  _looks() {
    return this._ask("looks", async () => {
      const list = await this.looks.init();
      this._lookApply();
      this.mods3d?.refresh();
      return list;
    });
  }

  // ------------------------------------------------------------------ per frame
  _every(key, ms) {
    const now = performance.now(), last = (this._due ||= {})[key] || 0;
    if (now - last < ms) return false;
    this._due[key] = now;
    return true;
  }

  // the parts that build on the main thread besides the terrain: [name, how often (ms; 0 = it throttles itself), run]
  _parts() {
    return this._partList ||= [
      ["buildings", 250, () => this.buildings.update()],
      ["bridges", 250, () => this.bridges.update()],
      ["rails", 250, () => this.rails.update()],
      ["roads", 250, () => this.roads.update()],
      ["landtex", 500, () => this.landTex.update()],
      ["around", 200, () => this.around.update()],
      ["tunnels", 0, () => this.tunnels.update()],
      ["workshop", 250, () => this.workshop.update()],             // levels of detail of workshop objects
      ["trees", 0, () => this.trees.update(performance.now(), Math.max(1, this.eng.budget.left()))],
      ["weather", 0, () => this.weather.update()],                // ▤ Vreme: rows of its pictures until the deadline
    ];
  }

  _tick(dt, n) {
    let changed = this.controls.update(dt);
    if (this.snowfall?.tick(dt)) { changed = true; this.eng.markDirty(); }
    this.skyDeco?.follow();
    const nowP = performance.now();
    if (nowP - (this._propsT || 0) > 300) { this._propsT = nowP; if (this.props3d?.update()) changed = true; }
    changed = this.terrain.update(this.eng.camera, n) || changed;
    if (this.terrain.stats.patches) this.msg.hidden = true;
    else if (this._noHeights) this.msg.hidden = false;
    // by time, not by frame number: while idle the engine runs ticks only on some frames, so a fixed slot such as
    // n % 15 === 7 could be skipped for a long time (bridges did not load after switching on while standing still).
    // Engine core step 2: a part that is due runs only when its usual cost fits in what is left of this frame's
    // build budget (eng.budget, after the terrain); otherwise it waits for a later frame, never longer than PART_WAIT_MS.
    // The one that waited longest goes first, so the parts due at the same time spread over frames.
    const B = this.eng.budget, now = performance.now(), due = (this._due ||= {});
    const parts = this._parts().filter(([key, ms]) => now - (due[key] || 0) >= ms)
      .sort((a, b) => (due[a[0]] || 0) - (due[b[0]] || 0));
    for (const [key, ms, run] of parts) {
      if (!B.fits(key) && now - (due[key] || 0) - ms < PART_WAIT_MS) continue;
      const t = performance.now();
      changed = run() || changed;
      due[key] = performance.now();
      B.spent(key, due[key] - t);
    }
    if (this._every("slow", 1000)) { this._slow(); this._skyPath(); }      // the path follows a far flight
    if (this.imagery.compare && this._every("split", 500)) this._splitApply();     // the window was resized
    if (n % 6 === 0) this._hud();
    return changed;
  }

  _slow() {
    const trouble = this.tiles.trouble;
    if (trouble !== !!this._noHeights) {                 // the height tiles do not come / come again
      this._noHeights = trouble;
      this.msg.textContent = t(trouble ? "terrain3d.errors.heights" : "terrain3d.loading");
      if (trouble && this.terrain.stats.patches) this.toast(t("terrain3d.errors.heights"));
    }
    const en = this.eng.frame.toEN(this.eng.camera.position), g = this.heightAt(en.E, en.N) ?? 0;
    this.poi.update(en.E, en.N, en.z - g);
    const failed = this.terrain.stats.imagesFailed;
    if (!failed) this._failedShown = 0;
    else if (failed >= 2 * (this._failedShown || 0.5)) { this._failedShown = failed; this.toast(t("terrain3d.errors.images", { n: failed })); }      // not again for every few more
  }

  _hud() {
    const en = this.eng.frame.toEN(this.eng.camera.position), g = this.heightAt(en.E, en.N), s = this.terrain.stats;
    const rain = this.weather?.radarAt?.(), time = rain && { time: rain.at.toLocaleString("sl-SI", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" }) };
    const ground = g === null ? "" : en.z >= g ? t("terrain3d.hud_above", { d: (en.z - g).toFixed(0) }) : t("terrain3d.hud_below", { d: (g - en.z).toFixed(0) });
    const warn = (this._noHeights ? `⚠ ${t("terrain3d.errors.heights")} · ` : "") + (rain?.old ? `⚠ ${t("terrain3d.errors.radar_old", time)} · ` : ""), ui = this.state?.get("settings")?.ui;
    const line = t("terrain3d.hud", { e: en.E.toFixed(0), n: en.N.toFixed(0), z: en.z.toFixed(0), ground,
      fps: this.eng.still ? t("terrain3d.hud_still") : t("terrain3d.hud_fps", { fps: this.eng.fps }), tris: (s.tris / 1e6).toFixed(2), patches: s.patches, tiles: s.tilesLoading, images: s.imagesLoading,
      speed: this.controls.speed.toFixed(0), noclip: this.controls.noclip ? " · NOCLIP" : "" }) + (this.around?.shown ? ` · ${t("terrain3d.hud_around")}` : "") + (rain && !rain.old ? ` · ${t("terrain3d.hud_radar", time)}` : "");
    // ⚙ Nastavitve → Na zaslonu: without the line what is wrong and whose data are shown is said all the same
    const text = ui?.coordsHidden ? (warn + (this.around?.shown ? t("terrain3d.hud_around") : "")).replace(/ · $/, "") : warn + line;
    this.hud.textContent = text;
    this.hud.hidden = !text;
    this.hud.classList?.toggle("short", !!ui?.coordsHidden);
  }

  // ------------------------------------------------------------------ settings
  _ui() { return { mode: this.controls.mode, noclip: this.controls.noclip, layers: !!this.imagery.source.layers }; }

  // a top-level setting changed for this page only (mods3d.js: the 3D parts of a code mod switched off in
  // 📦 Moji modi go at once): what is saved keeps the user's own value (this._live: key -> that value), also when
  // another setting is saved meanwhile; set() of the same key is the user's choice again and ends the override
  applyLive(key, value) {
    this._live ||= new Map();
    if (!this._live.has(key)) this._live.set(key, this.S[key]);
    if (this._live.get(key) === value) this._live.delete(key);
    this._show(key, value);
  }

  set(key, value) {
    this._live?.delete(key.split(".")[0]);
    this._show(key, value);
    clearTimeout(this._saveT);
    this._changed.add(key.split(".")[0]);
    if (!this.unread) this._saveT = setTimeout(() => this._save(), 800);
  }

  // only what this window changed: another window's settings stay (web/shared/keep.js). What was not saved goes with the next change.
  async _save() {
    clearTimeout(this._saveT);
    this._saveT = 0;
    const keys = [...this._changed], all = this._saved();
    this._changed.clear();
    this._saving.add(keys);
    const ok = await this.keep.save(JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, all[k]])))));
    this._saving.delete(keys);
    if (!ok) for (const k of keys) this._changed.add(k);
    if (!ok && !this._saveSaid) this.toast(t("terrain3d.errors.save"));       // once, until a save works again
    this._saveSaid = !ok;
  }

  _keeper(server) {
    const api = {
      get: async (p) => { const doc = await server.get(p); this._stored = doc; this._sent = null; return doc; },
      put: async (p, doc) => { this._sent = doc; const r = await server.put(p, doc); this._stored = doc; this._sent = null; return r; },
    };
    return createKeep({ api, id: "terrain3d", key: "settings" });
  }

  // the page closes: no time to read first, so what is not saved yet goes in one write that the browser still sends. The
  // server takes it only when the stored document is the one this window knows; what another window saved stays
  _saveLeaving() {
    const keys = new Set([...this._changed, ...[...this._saving].flat()]);
    if (this.unread || !keys.size) return;
    const all = this._saved(), base = this._sent || this._stored || {};
    const revs = [this._stored?.rev || "", ...(this._sent ? [this._sent.rev] : [])];
    const doc = { ...base, ...Object.fromEntries([...keys].map((k) => [k, all[k]])), rev: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` };
    sendLeaving(`${STORE}?rev=${revs.map(encodeURIComponent).join(",")}`, "PUT", doc).catch(() => {});
  }

  _show(key, value) {
    const [a, b] = key.split(".");
    if (b) this.S[a][b] = value; else this.S[a] = value;
    this._apply(a);
    this.panel.refresh(this._ui());
  }

  // the settings as saved: the user's values, not the ones applyLive changed for this page
  _saved() {
    return this._live?.size ? { ...this.S, ...Object.fromEntries(this._live) } : this.S;
  }

  _apply(key) {
    const S = this.S, eng = this.eng;
    const fns = {
      palette: () => this.terrain.setPalette(S.palette),
      shade: () => eng.setShade(S.shade),
      relief: () => setImagery(this.uniforms, { relief: S.relief }),
      around: () => this.around.setOn(S.around),
      // the image on the terrain always fully (its slider left the panel on 2026-12-19: Sloji → Vidnost podlage does it)
      photo: () => setImagery(this.uniforms, { photo: 1 }),
      versions: () => this._imagerySource(),
      analysis: () => setAnalysis(this.uniforms, S.analysis),
      exag: () => {                  // the camera and the orbit centre keep their real heights
        this.controls.orbit.target.y *= S.exag / eng.frame.exag;
        eng.setExag(S.exag);
        this.uniforms.uExag.value = S.exag;
        this.tunnels?.setExag(S.exag);
      },
      sun: () => this._sunManual(),
      sunPlay: () => this._sunPlayApply(),
      sunSky: () => this._skyApply(),
      sunPath: () => this._skyApply(),
      fog: () => eng.setFog(S.fog),
      range: () => {
        const r = RANGES[S.range] || RANGES[2], q = qualityOf(S.quality), radius = Math.round(r.buildings * q.loadK);
        this.terrain.lodFactor = r.lod * q.terrainK;
        this.buildings.setRange(radius); this.bridges.setRange(radius); this.tunnels.setRange(radius);
        this.rails.setRange(Math.round(radius * 1.6));    // a few thousand vertices per tile: tracks are seen farther
        this.roads.setRange(Math.round(radius * 0.8));    // many roads per tile: a little less far than the buildings
      },
      quality: () => {               // 🖥 Zmogljivost računalnika: everything it sets, live (quality.js)
        const q = qualityOf(S.quality);
        eng.setMaxRatio(q.maxRatio);
        this.trees.setBudget({ ...q.trees, farBg: S.farForest });
        const wk = this._workshopK ?? 1;
        setWorkshopScale(q.workshopK);
        if (wk !== q.workshopK) { this._workshopK = q.workshopK; if (this.workshop.stats.placements) this.workshop.load(); }
        this._apply("range");
        this.menu3d?.setQuality(S.quality);
      },
      buildings: () => { this.buildings.setOn(S.buildings); this.mods3d?.sync(); },
      bridges: () => this.bridges.setOn(S.bridges),
      tunnels: () => this.tunnels.setOn(S.tunnels),
      trees: () => { this.trees.setOn(S.trees); this.mods3d?.sync(); },
      farForest: () => this.trees.setBudget({ ...qualityOf(S.quality).trees, farBg: S.farForest }),
      rails: () => this.rails.setOn(S.rails),
      trackStyle: () => this.rails.setStyle(S.trackStyle),
      roads: () => this.roads.setRoads(S.roads),
      miniature: () => this._maketaApply(),
      clss: () => {
        if (this.clss.on === (S.clss !== false)) return;
        this.clss.on = S.clss !== false;
        const all = [...this.clss.sheets.keys()];
        this.trees.forgetSheets(all);
        this.buildings.forgetSheets(all);
      },
      kataster: () => {
        if (this.kataster.on === (S.kataster !== false)) return;
        this.kataster.on = S.kataster !== false;
        this.buildings.forgetAll();
        this._katasterNote();
      },
      workshop: () => this.workshop.setVisible(S.workshop),
      xray: () => this.tunnels.setXray(S.xray),
      terrainOpacity: () => { this.terrain.setOpacity(S.terrainOpacity); this.trees.setSeeThrough(S.terrainOpacity < 0.95); },
      panel: () => {
        this.panel.hidden = !S.panel; this.fab.setOn("panel", S.panel);
      },
    };
    fns[key]?.();
    for (const fn of this.ext.apply.get(key) || []) {         // an extension's part of this setting (or its own key)
      try { fn(S[key]); } catch (err) { console.error(`extension apply ${key}`, err); }
    }
    eng.markDirty();
  }

  // the 3D looks arrived, or the look in use changed: its track styles in the menu, its pictures on the terrain,
  // the tracks and the roads (the look of the active double layer; without one the first installed look)
  _lookApply() {
    const L = this.looks;
    if (!L.list.length) {                              // the last look is gone: its tracks and roads go too
      L.current = null;
      this.rails.setStyle(this.S.trackStyle);
      this.roads.setStyle();
      this._maketaApply(); this.mods3d?.refresh();
      return;
    }
    L.pick(this.lookState.look);
    const styles = L.trackStyles();
    this.mods3d?.refresh();
    if (styles.length && !styles.some((x) => x.id === this.S.trackStyle)) this.S.trackStyle = styles[0].id;
    this.rails.setStyle(this.S.trackStyle);
    this.roads.setStyle();
    this._maketaApply();
  }

  // the double layer of a 3D look (▤ Sloji): the topmost visible one gives the look (its button) and the land colours
  // (its slider); a hidden or removed row switches both off
  _lookLayer() {
    const ids = this.lookLayers || new Map();
    const o = [...this.state.get("overlays")].reverse().find((x) => ids.has(x.id) && x.visible !== false);
    const st = o ? { id: o.id, look: ids.get(o.id), on: o.look !== false, land: Math.max(0, Math.min(1, +(o.opacity ?? 0))),
      extra: o.look !== false && !!o.extra }
      : { id: null, look: null, on: false, land: 0, extra: false };
    const was = this.lookState;
    this.lookState = st;
    // the first time the look is switched on: tracks and roads too. Once, kept with the settings: a start with the look on is no
    // switching on, and tracks or roads the user has saved before stay as they are
    const start = !this._lookSeen;
    if (start && st.on) this._lookTold = st.id;
    this._lookSeen = true;
    if (st.on && !was.on && !this.S.lookOnce) {
      const chosen = start && ("rails" in this.saved || "roads" in this.saved);
      this.set("lookOnce", true);
      if (!chosen && !this.S.rails) this.set("rails", true);
      if (!chosen && !this.S.roads) this.set("roads", true);
    }
    if (st.id !== was.id || st.on !== was.on) this.mods3d?.refresh();      // not for the slider: it is being dragged
    if (st.look !== was.look) this._lookApply();
    else if (st.on !== was.on || st.land !== was.land || st.extra !== was.extra) this._maketaApply();
    if (st.extra !== was.extra) this.mods3d?.refresh();
  }

  // what the look in use dresses, but is switched off: ["buildings", "trees"]
  lookLacks() {
    const L = this.looks;
    if (!this.lookState?.on || !L?.current) return [];
    return [L.buildings() && !this.S.buildings && "buildings", L.trees() && !this.S.trees && "trees"].filter(Boolean);
  }

  // 🏞 Maketa on / off: terrain textures, toy trees, model kit buildings and the miniature blur (only uniforms and one
  // CSS switch); the land colours of the slider
  _maketaApply() {
    const L = this.looks, on = !!this.lookState?.on && !!L?.current;
    L?.setExtra?.(on && !!this.lookState?.extra);       // the double layer's second button (look3d.extra)
    const land = L?.current ? this.lookState?.land || 0 : 0;
    setLand(this.uniforms, { value: land, colours: L?.land?.(), textures: L?.current ? L.terrainTextures() : null });
    this.landTex.setOn(land > 0 || !!(on && L.snow()));    // the snow keeps the map's water open
    this.roads.setLand(land);
    setMaketa(this.uniforms, { on: on && !!L.terrain(), textures: on ? L.terrainTextures() : null, terrain: L?.terrain() });
    const tr = on ? L.trees() : null;
    this.trees.setToy(tr?.style === "toy" ? tr.colours || [] : null);
    const bd = on ? L.buildings() : null;
    this.buildings.setToy(bd?.style === "toy" ? bd : null);
    this.buildings.setNeon(bd?.style === "neon" ? bd : null);
    this.buildings.setLit(bd?.style === "lit" || bd?.style === "cottage" ? bd : null);
    this.buildings.setRoofSnow(bd?.roof_snow || 0);
    this.trees.setSnow(tr?.snow || 0);
    setSnow(this.uniforms, on ? L.snow() : null);
    // a look's own sky and glowing lines (e.g. Neon, 2026-12-15): only while its button is on
    const atm = on ? L.atmosphere() : null, glow = on ? L.glow() : null;
    if (JSON.stringify(atm) !== this._atmKey) { this._atmKey = JSON.stringify(atm); this.eng.setAtmosphere(atm); }
    setGlow(this.uniforms, glow);
    this.rails.setGlow(glow?.lines || 0);
    this.roads.setGlow(glow?.lines || 0);
    this.snowfall.setAmount(atm?.snowfall || 0);
    this.skyDeco.set(atm);
    this.props3d.set(on ? L.props() : null, L?.current?.base);
    const tilt = on && this.S.miniature !== false ? (L.miniature()?.tilt_shift ?? 0.5) : 0;
    this.tiltEl.hidden = tilt <= 0;
    this.tiltEl.style.setProperty("--t3-tilt", String(tilt));
    this.el.classList.toggle("t3-maketa", on);
    this.eng.markDirty();
    // switched on while the buildings or trees it dresses are off (a new user has them off): said once, the button is in 🏗 Prikaz
    if (!this.lookState?.on) this._lookTold = null;             // on, but its colours are not here yet (a start): nothing to forget
    else if (on && this._lookTold !== this.lookState.id) {
      this._lookTold = this.lookState.id;
      const off = this.lookLacks();
      if (off.length) this.toast(t(`terrain3d.menu3d.look_lacks_${off.join("_")}`) + " " + t("terrain3d.menu3d.look_lacks_where"));
      this.mods3d?.refresh();
    }
  }

  // a new 🖥 level: "Razdalja prikaza" follows it unless the user picked another distance than the old level's
  _setQuality(id) {
    const d = followDefaults(this.S, this.S.quality, id);
    if (d.range !== undefined) { this.S.range = d.range; this._changed.add("range"); this.menu3d.setRange(d.range); }
    this.set("quality", id);
  }

  // the level suggested for this computer: shown in the menu when it differs, and once as a toast; never applied
  _suggestQuality() {
    let id = null;
    try { id = suggestQuality(readHardware(this.eng.renderer.getContext())); } catch { /* no suggestion */ }
    this.menu3d.setSuggestion(id);
    if (id && id !== this.S.quality && !this.S.qualityHinted) {
      setTimeout(() => this.toast(t("terrain3d.menu3d.quality_hint", { name: t(`terrain3d.menu3d.quality_${id}`) })), 3000);
      this.set("qualityHinted", true);
    }
  }

  // a paler ground for an extension's look: fade = × the base picture's visibility, ground = the plain colour under it
  // (instead of the relief colours); null = as usual. One user at a time (the look »Promet«)
  setPale(p) {
    this.baseFade = p ? p.fade : 1;
    setGround(this.uniforms, p?.ground || null);
    this._imagerySource();
    this.eng.markDirty();
  }

  // the downloaded CLSS sheets were read again: what changed is built again
  _clssReload() {
    return this._ask("clss", async () => {
      const changed = await this.clss.load();
      this.menu3d?.setClss(this.clss.sheets.size);
      if (!changed?.length) return changed;
      this.trees.forgetSheets(changed);
      this.buildings.forgetSheets(changed);
      this.eng.markDirty();
      return changed;
    });
  }

  // the cadastre switch's note: what is downloaded (asked again at most every 0.5 s)
  _katasterNote() {
    if (this._katT) return;
    this._katT = setTimeout(async () => {
      const st = await this.kataster.status();
      this._katT = null;
      this.menu3d?.setKataster(katasterText(st, t));
      if (st?.fetching) setTimeout(() => this._katasterNote(), 1500);    // follow a download under way
    }, 500);
  }

  _applyAll() {
    for (const k of [...Object.keys(DEFAULTS), ...this.ext.keys]) this._apply(k);
    this._imagerySource();
    this.panel.refresh(this._ui());
    this._opened = true;
    this._sunBorrowers();
  }

  // ------------------------------------------------------------------ extensions (docs/EXTENSIONS.md, host "terrain3d")
  _hostApi() {
    const push = (map, k, fn) => { if (!map.has(k)) map.set(k, []); map.get(k).push(fn); };
    const api = {
      view: this, engine: this.eng, t, bus: this.bus, api: this.api, state: this.state, S: this.S, test: this.test,
      iface: this._interface(), heightAt: this.heightAt,
      // own settings: the saved value wins over the default; migrate(saved) may drop old saved values first
      defaults: (obj, migrate = null) => {
        const saved = { ...this.saved };
        if (migrate) migrate(saved);
        for (const [k, v] of Object.entries(obj)) {
          if (!this.ext.keys.includes(k)) this.ext.keys.push(k);
          this.S[k] = k in saved ? saved[k] : v;
        }
      },
      set: (k, v) => this.set(k, v),
      onApply: (key, fn) => push(this.ext.apply, key, fn),
      onAct: (name, fn) => this.ext.acts.set(name, fn),
      act: (name, arg) => this._act(name, arg),
      onLoaded: (fn) => { this.ext.loaded.push(fn); if (this.ext.ready) fn(); },
      onPickKey: (fn) => { this.ext.pickKey = fn; },
      addRailButton: (b) => this.fab.add({ ...b, mod: b.mod || true }),       // a line in ⛰ 3D teren (docks.js entry), in the column when the user wants it there
      addPanelTool: (tool) => this.docks.add(tool),             // the mod's tool inside ⛰ 3D teren (docks.js)
      panelPlace: (id) => this.docks.place(id),
      steps: (tool) => createSteps(tool, t),                   // ↶ ↷ 🗑 ↺ of a mod's panel (shared/steps.js)
      addPanelSection: (opts) => this.panel.addSection(opts),
      addMenuSwitch: (opts) => this.mods3d.addSwitch(opts),     // a code mod's switch: in 🏗 Prikaz or Podzemlje (mods3d.js)
      refreshPanel: () => this.panel.refresh(this._ui()),
      toast: (m) => this.toast(m),
      // each extension gets the same API through its scope: all it registers goes when it is switched off (modview.js)
      forExtension: (e, scope) => viewForMod(api, e, scope),
    };
    return api;
  }

  // the shared layers: the base map and overlays are draped by the server; the GURS ortho base alone is the photo
  // Only layers the server can drape (in3d, not live or computed) are asked for: one map-only layer in the list made
  // the server refuse every image, so the whole terrain stayed bare relief.
  _imagerySource() {
    if (!this.drapable && !this._layersAsk) this._readLayers();
    if (!this.drapable) return;
    this._lookLayer();                // a 3D look's double layer: not draped, read here
    this.weather.setLayers(this.state.get("overlays"), this.layerDoc);     // ▤ Vreme: not draped by the server either
    // "<id>@<version>": an old version (shown as a layer on the map, or picked here per layer in S.versions)
    const kept = (lid, name) => !!this.kept?.[lid]?.some((v) => v.name === name);
    const ok = (id) => { const v = versionOf(id); return v ? this.drapable.has(v.of) && kept(v.of, v.version) : this.drapable.has(id); };
    const base0 = this.state.get("base");
    const base = ok(base0) && !versionOf(base0) ? base0 : "gurs_dof";
    const strength = (o) => { const x = +(o.opacity ?? 0.8); return Number.isFinite(x) ? x : 0.8; };
    const overlays = this.state.get("overlays").filter((o) => o.visible !== false && ok(o.id) && strength(o) > 0);      // at 0 % nothing of it is seen, as on the map
    const pick = (id) => { const n = this.S.versions?.[id]; return n && kept(id, n) ? `${id}@${n}` : id; };
    // the base's visibility (Sloji → "Vidnost podlage", shared with the map): 0 = only the active layers, over 1 = stronger
    const bop = Math.max(0, Math.min(2, +(this.state.get("settings").map?.baseOpacity ?? 1) || 0)) * this.baseFade;
    const build = (old) => {        // old = with the versions, else the layers as they are now
      const b = old ? pick(base) : base;
      const ovs = overlays.filter((o) => old || !versionOf(o.id));
      if (b === "gurs_dof" && !ovs.length && bop === 1) return { ortho: "gurs" };
      return { layers: [`${b}:${bop.toFixed(2)}`, ...ovs.map((o) => `${old ? pick(o.id) : o.id}:${strength(o).toFixed(2)}`)].join(",") };
    };
    const now = build(false), old = build(true);
    const shown = old.layers ? old.layers.split(",").map((x) => versionOf(x.split(":")[0])).filter(Boolean) : [];
    this.verShown = shown;           // [{of, version}] of the versions in the picture (the bar)
    const mode = shown.length ? this.verMode : "now";
    const src = mode === "split" ? [now, old] : [mode === "now" ? now : old], text = JSON.stringify(src), what = text.replace(/:\d+\.\d\d/g, "");
    const put = () => { if (this.imagery.setSource(...src)) this.eng.markDirty(); };
    // only a strength changed: a slider is being dragged, every step would be a new picture of the whole terrain
    clearTimeout(this._srcT);
    if (what === this._srcWhat && text !== this._srcText) this._srcT = setTimeout(put, SLIDE_MS); else put();
    this._srcWhat = what;
    this._srcText = text;
    this._splitApply();
    this._verBar();
    this.panel?.refresh(this._ui());
  }

  // the layer list from the server; until it comes the one before stays in use. A failed question is asked again
  _readLayers(tries = 0) {
    const ask = this._layersAsk = {};                      // the mods changed again meanwhile: only the newest question counts
    this.api.get("/api/layers").then((doc) => {
      if (ask !== this._layersAsk) return;
      this._layersAsk = null;
      this.drapable = new Set(doc.layers.filter((l) => l.in3d && (l.drape3d === true    // a live layer the server draws (Javne parcele)
          || !["live", "computed", "look3d"].includes(l.type))).map((l) => l.id));
      this.lookLayers = new Map(doc.layers.filter((l) => l.type === "look3d").map((l) => [l.id, l.look]));
      this.layerNames = new Map(doc.layers.map((l) => [l.id, l.name]));
      this.layerDoc = doc;
      this.mods3d?.refresh();
      this._imagerySource();
    }, () => {
      if (ask !== this._layersAsk) return;
      setTimeout(() => { if (ask === this._layersAsk) this._readLayers(tries + 1); }, LAYERS_AGAIN_MS[Math.min(tries, LAYERS_AGAIN_MS.length - 1)]);
    });
    if (!tries) this._loadKept();
  }

  // the kept versions of every layer ({id: [{name, date, kind, …}]}), from the server
  async _loadKept() {
    try { this.kept = (await this.api.get("/api/layers/versions")).layers || {}; } catch { this.kept ??= {}; }
    if (this.drapable?.size) this._imagerySource();
  }

  _setVersion(lid, name) {
    const next = { ...(this.S.versions || {}) };
    if (name) next[lid] = name; else delete next[lid];
    if (name && this.verMode === "now") this.verMode = "version";
    this.set("versions", next);
  }

  _verMode(mode) {
    this.verMode = mode;
    this._imagerySource();
  }

  // the bar shown while a version is draped: what is shown, ⇄ previous / now, ◐ split, × back to now
  _verBar() {
    const vs = this.verShown || [], bar = this.verBarEl;
    if (!bar) return;
    bar.hidden = !vs.length;
    if (!vs.length) { this.splitEl.hidden = true; return; }
    const names = vs.map((v) => `${this.layerNames?.get(v.of) || v.of} ${v.version}`).join(", ");
    const m = this.verMode, T = (k, v) => t(`terrain3d.versions.${k}`, v);
    bar.replaceChildren(
      h("span", { class: "t3-ver-what", title: names }, m === "now" ? T("showing_now") : m === "split" ? T("showing_split", { names }) : T("showing_old", { names })),
      h("button", { type: "button", id: "t3-ver-flip", title: T("flip_title"), onclick: () => this._verMode(m === "version" ? "now" : "version") },
        m === "version" ? T("to_now") : T("to_old")),
      h("button", { type: "button", id: "t3-ver-split", class: m === "split" ? "on" : "", title: T("split_title"), onclick: () => this._verMode(m === "split" ? "version" : "split") },
        m === "split" ? T("split_off") : T("split_on")),
      h("button", { type: "button", id: "t3-ver-off", title: T("off_title"), onclick: () => {
        this.verMode = "version";
        this.set("versions", {});
        const rest = this.state.get("overlays").filter((o) => !versionOf(o.id));
        if (rest.length !== this.state.get("overlays").length) this.state.setLayers({ overlays: rest });
      } }, "×"));
    this.splitEl.hidden = m !== "split";
    if (m === "split") this.splitEl.querySelector(".t3-split-r").textContent = vs.map((v) => v.version).join(", ");
  }

  // the split line: the shader shows the version right of uSplit (drawing-buffer pixels)
  _splitApply() {
    const on = this.verMode === "split" && !!this.imagery.compare;
    const px = on ? Math.round((this.splitX ?? 0.5) * this.canvas.width) : -1;
    if (this.uniforms.uSplit.value !== px) { this.uniforms.uSplit.value = px; this.eng.markDirty(); }
    if (this.splitEl) this.splitEl.style.left = `${(this.splitX ?? 0.5) * 100}%`;
  }

  // ------------------------------------------------------------------ the real sun (Sonce v živo, sunplay.js)
  // live = the light follows the simulated clock (playing, or paused at a moment); moving the Sonce slider goes
  // back to the manual sun. The timer runs only while playing (1:1: one sun update every ~12 s).
  // A new moment or switching over is glided to (engine.moveSun); only what the page opens with is there at once.
  _sunSetup() {
    this.sunClock = new SimClock();
    this.sunLive = false;
    this.sky = new SunSky({ engine: this.eng });       // ☀ Sonce na nebu, Pot sonca (sunsky3d.js)
    this.sunPlay = new SunPlay({
      clock: this.sunClock,
      place: () => {
        const en = this.eng.frame.toEN(this.eng.camera.position);
        try { return d96ToWgs84(en.E, en.N); } catch { return { lat: 46.05, lon: 14.51 }; }
      },
      light: ({ azimuth, altitude, lat, lon }) => {
        if (!this.sunLive) return;
        this.eng.moveSun(azimuth - convergence(lat, lon), altitude, this._sunHow || "follow");      // the scene's north is grid north
        this._sunShown = { azimuth, altitude };
      },
      onTick: (ms) => { this.panel?.setSunClock({ ms, ...(this._sunShown || {}), live: this.sunLive }); this._skyPath(); },
    });
  }

  // "Pot sonca": today's path (the day of the sun clock: today unless "Sonce v živo" was set to another moment) for
  // the place under the camera, and a marker for the clock's moment. Recomputed only for a new day or ~2 km away.
  _skyApply() {
    this.sky.setOn({ sun: this.S.sunSky !== false, path: !!this.S.sunPath });
    this._skyPath(true);
  }

  _skyPath(force = false) {
    if (!this.S.sunPath || !this.sky) return;
    const en = this.eng.frame.toEN(this.eng.camera.position);
    let p;
    try { p = d96ToWgs84(en.E, en.N); } catch { p = { lat: 46.05, lon: 14.51 }; }
    const ms = this.sunClock.at(), conv = convergence(p.lat, p.lon);
    const c = toLj(ms), key = `${c.y}-${c.mo}-${c.d}|${Math.round(p.lat * 50)}|${Math.round(p.lon * 50)}`;
    if (force || key !== this._skyKey) {
      this._skyKey = key;
      this.sky.setPath(sunPath(ms, p.lat, p.lon).points.map((q) => ({ az: q.azimuth - conv, alt: q.altitude, hour: q.hour })));
    }
    const s = sunPosition(ms, p.lat, p.lon), m = [Math.round((s.azimuth - conv) * 10), Math.round(s.altitude * 10)].join();
    if (force || m !== this._skyMark) { this._skyMark = m; this.sky.setMarker(s.azimuth - conv, s.altitude); }
  }

  _sunPlayApply() {
    const P = this.S.sunPlay, c = this.sunClock;
    c.setSpeed(+P.speed || 1);
    if (P.on) { this.sunLive = true; c.play(); } else c.pause();
    this._sunGo();                       // playing: the timer (new speed); paused: the sun and the clock line once
  }

  _sunGo() {
    this._sunHow = this._opened ? "glide" : "jump";
    this.sunPlay.start();                // the first update comes at once, those of the timer follow
    this._sunHow = "";
  }

  _sunManual() {
    this.sunPlay.stop();
    this.sunLive = false;
    this.eng.moveSun(this.S.sun, null, this._opened ? "hand" : "jump");
    this.panel?.setSunClock({ ms: this.sunClock.at(), live: false });
    this._skyPath();
  }

  _sunAt(ms) {
    if (!Number.isFinite(ms)) return;
    this.sunClock.set(ms);
    this.sunLive = true;
    this._sunGo();
  }

  // A mod that moves the sun (Nočno nebo, Prave sence) borrows it: the sun of before is written down (S.sunWas, saved, so that it also comes back
  // after a reload) and returns when the last borrower goes off (modview.js). A hand on the panel's own sun ends the loan: that sun stays.
  _sunKeep(was) { if (this.test) this.S.sunWas = was; else this.set("sunWas", was); }

  _sunLend(id) {
    const was = this.S.sunWas || { live: this.sunLive || !!this.S.sunPlay.on, ms: this.sunClock.at(), t: Date.now(), on: !!this.S.sunPlay.on, speed: this.S.sunPlay.speed, by: [] };
    if (!was.by.includes(id)) this._sunKeep({ ...was, by: [...was.by, id] });
  }

  _sunBack(id) {
    const was = this.S.sunWas;
    if (!was?.by.includes(id)) return;
    const by = was.by.filter((x) => x !== id);
    this._sunKeep(by.length ? { ...was, by } : null);
    if (by.length) return;
    if (this.test) { Object.assign(this.S.sunPlay, { on: was.on, speed: was.speed }); this._sunPlayApply(); }
    else for (const k of ["speed", "on"]) if (this.S.sunPlay[k] !== was[k]) this.set(`sunPlay.${k}`, was[k]);
    if (was.live) this._sunAt(was.on ? was.ms + (Date.now() - was.t) * was.speed : was.ms); else this._sunManual();
    this.panel?.refresh(this._ui());
  }

  // after a start: a mod that was switched off while this view was not open gives the sun back now; a clock that only stood is not kept over a start
  _sunBorrowers() {
    const was = this.S.sunWas;
    if (was && (!Array.isArray(was.by) || !was.by.length)) { this._sunKeep(null); return; }
    if (was?.live && !was.on) this._sunKeep({ ...was, live: false });
    for (const id of was?.by || []) if (!extensionNow(id)) this._sunBack(id);
  }

  // ------------------------------------------------------------------ page parts
  _buildUi() {
    const act = (name, arg) => this._act(name, arg);
    const hand = () => { if (this.S.sunWas) this._sunKeep(null); };
    this.panel = buildPanel({ S: this.S, t,
      set: (k, v) => { if (k === "sun" || k.startsWith("sunPlay")) hand(); this.set(k, v); },
      act: (name, arg) => { if (name === "sunnow" || name === "sunat") hand(); act(name, arg); } });
    this.docks = createDocks({ panel: this.panel, t, show: () => { if (this.panel.hidden) this.set("panel", true); }, hide: () => this.set("panel", false), need: () => this.fab.need("panel"),
      hushed: (mod) => this.collections.hushed(mod), float: () => this.el, toRow: (mod) => !!this.collections?.toRow(mod), lit: (id) => !!this.fab.button(id)?.classList.contains("on") });
    // the right column of buttons as in FAP MAP 2.0 (web/shell/fab.js); ⚙ opens the shared Nastavitve
    const icons = { search: "search", layers: "layers", poi: "pin", legend: "legend", panel: "mountain", mods: null, overview: "home", low: "plane" };
    this.fab = createFab({ viewId: "3d", host: this.el, state: this.state, t, shown: BASIC_3D,
      buttons: Object.entries(icons).map(([id, icon]) => (icon ? { id, icon, label: t(`terrain3d.rail.${id}`), onClick: () => act(id) }
        : { id, text: "🧩", label: t("modi.button"), onClick: () => this.collections.toggle() })),
      onMod: (b) => this.docks.entry(b), onGone: (id) => this.docks.leave(id), onSettings: () => openSettingsPanel({ host: this.el, fab: this.fab, state: this.state, t, id: "t3-settings" }) });
    this.collections = createCollections({ viewId: "3d", host: this.el, fab: this.fab, docks: () => this.docks, bus: this.bus, api: this.api, t, state: this.state,
      toast: (m) => this.toast(m), openMenu: (kind) => act(kind, "stay") });
    const rail = this.fab.el;
    rail.classList.add("t3-rail");
    this.mods3d = createMods3d({ view: this, t });
    this.search3d = createSearch3d(this, t);           // 🔍 / Ctrl+K: the map's search, the camera flies there
    this.legend = createLegend({ api: this.api, bus: this.bus, state: this.state, host: this.el, filter3d: true,
      onToggle: (on) => this.fab?.setOn("legend", on), onCount: (n) => this.fab?.setCount("legend", n), openMenu: (kind) => this._act(kind, "stay"),
      parts: () => this._shownParts() });
    // 🏗 Prikaz: the former 🧊 3D menu (buildings, trees, distance, Zmogljivost …) is a tab of the ⛰ 3D teren panel
    this.menu3d = buildMenu3d({ S: this.S, set: (k, v) => (k === "quality" ? this._setQuality(v) : this.set(k, v)), t,
      inline: true, mods: this.mods3d.show,
      onLidar: () => {                                       // own lidar and the download of 0.5 m: a window of the map, at the place the camera is over
        const p = this.eng.frame.toEN(this.controls.cam.position);
        this.bus.emit("view:open", { view: "map", ...(this.controls.cam.position.y < 8000 ? { at: { e: p.E, n: p.N, zoom: 14 } } : {}) });      // from high above (Celota) it is over another country
        this.bus.emit("lidar:open", {});
      } });
    this.panel.tab("show").append(this.menu3d);
    this.panel.tab("under").append(this.mods3d.under);
    this._suggestQuality();
    this.verBarEl = h("div", { class: "t3-verbar", id: "t3-verbar", hidden: true });
    this.splitEl = h("div", { class: "t3-split", id: "t3-split", hidden: true, title: t("terrain3d.versions.drag") },
      h("span", { class: "t3-split-l" }, t("terrain3d.versions.now")), h("span", { class: "t3-split-r" }, ""));
    this.splitEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.splitEl.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = this.el.getBoundingClientRect();
        this.splitX = Math.min(0.98, Math.max(0.02, (ev.clientX - r.left) / r.width));
        this._splitApply();
      };
      const up = () => { this.splitEl.removeEventListener("pointermove", move); this.splitEl.removeEventListener("pointerup", up); };
      this.splitEl.addEventListener("pointermove", move);
      this.splitEl.addEventListener("pointerup", up);
    });
    this._camBar();
    this.el.append(rail, this.panel, this.panel.camBar, this.splitEl, this.verBarEl, h("div", { class: "t3-help" }, t(hasTouch() ? "terrain3d.help_touch" : "terrain3d.help")));
  }

  _camBar() { fitCam(this.panel.camBar, this.state.get("settings").ui); }

  // what is on the terrain besides ▤ Sloji and 📍 Markerji, for 📋 Vklopljeno (shell/legend.js).
  // The drawings and the route are the map's: hidden here, they stay there
  _shownParts() {
    const part = (kind, icon, where, P) => (P?.onMap() || []).map((x) => ({ key: `${kind}:${x.key}`, icon, name: x.name || where, where,
      off: () => P.show(x.key, false), on: () => P.show(x.key, true) }));
    const out = [...[...(this.shownParts?.values() || [])].flatMap((list) => list()), ...part("draw", "✏", t("shown.drawing"), this.drawings)], R = this.route, pin = this.pin?.at;
    if (R?.shown()) out.push({ key: "route", icon: "🧭", name: t("shown.route_name"), where: t("shown.route"), open: () => { if (!R.isOpen()) R.toggle(); },
      off: () => R.show(false), on: () => R.show(true) });
    if (pin) out.push({ key: "pin", icon: "📌", name: t("shown.pin"), off: () => this.pin.hide(), on: () => this.pin.show(pin.E, pin.N, pin.title, pin.info) });
    return out;
  }

  _act(name, arg) {
    const c = this.controls;
    if (name === "layers") {
      this._loadKept().finally(() => openMenu(name, { stay: arg === "stay", state: this.state, api: this.api, t, filter3d: true, anchor: this.el,
        versions3d: { kept: () => this.kept || {}, get: (lid) => this.S.versions?.[lid] || "", set: (lid, v) => this._setVersion(lid, v) } }));
    } else if (name === "poi") openMenu(name, { stay: arg === "stay", state: this.state, api: this.api, t, filter3d: true, anchor: this.el });
    else if (name === "search") this.search3d.toggle();
    else if (name === "legend") this.legend.toggle();
    else if (name === "panel") this.set("panel", arg ?? !this.S.panel);
    else if (name === "overview") this._overview();
    else if (name === "low") this._low();
    else if (name === "mode") c.setMode(arg);
    else if (name === "noclip") c.setNoclip(arg);
    else if (name === "sunnow") this._sunAt(Date.now());
    else if (name === "sunat") this._sunAt(arg);
    else if (this.ext.acts.has(name)) this.ext.acts.get(name)(arg);   // an extension's action
    else if (name === "fit") {
      const en = this.eng.frame.toEN(this.eng.camera.position), r = this.terrain.visibleRange(en.E, en.N);
      if (r) { this.S.analysis.h0 = Math.floor(r[0] / 50) * 50; this.set("analysis.h1", Math.ceil(r[1] / 50) * 50); }
    }
  }

  _wireInput() {
    let down = null;
    this.canvas.addEventListener("pointerdown", (e) => { if (e.isPrimary === false) down = null; else if (e.button === 0) down = [e.clientX, e.clientY, performance.now()]; });
    this.canvas.addEventListener("pointerup", (e) => {       // a short click (not a drag) pins the spot
      if (e.button !== 0 || !down) return;
      const [x, y, t0] = down;
      down = null;
      if (e.fapHandled) return;                              // a measuring or picking click (tools3d.js)
      if (Math.hypot(e.clientX - x, e.clientY - y) > (e.pointerType === "touch" ? 12 : 5) || performance.now() - t0 > 600) return;
      const g = pickGround(this.eng, this.heightAt, e.clientX, e.clientY);
      if (g) this.pin.show(g.E, g.N);
    });
  }

  _wireBus() {
    const b = this.bus;
    window.addEventListener("pagehide", () => this._saveLeaving());
    this.off = [
      b.on("view:open", ({ view, at }) => { if (view === "3d" && at) this._goTo(at); }),
      b.on("layers:changed", () => { this._imagerySource(); this.mods3d?.sync(); }),
      b.on("settings:changed", ({ key }) => { if (key === "map") this._imagerySource(); if (key === "ui") { this._camBar(); this._hud(); } }),
      b.on("poi:changed", ({ categories }) => { this.poi.setActive(categories || []); }),
      b.on("pin", (p) => { if (p.from !== "3d" && this.state.get("view") === "3d") this._goTo(p); }),
      b.on("lidar:uploads", () => this._clssReload()),          // CLSS areas downloaded / deleted / cache limit
      b.on("workshop:installed", () => {     // 🧩 Modi: objects, and layer (drape) / marker mods, 3D looks
        this.workshop.load().then(() => this.mods3d?.refresh());
        this._looks();
        this._readLayers();
        this._markers();
      }),
    ];
  }

  // ------------------------------------------------------------------ moving
  _goTo(at) {
    let E = at.e, N = at.n;
    if (!Number.isFinite(E) && Number.isFinite(at.lat)) ({ e: E, n: N } = wgs84ToD96(at.lat, at.lon));
    if (Number.isFinite(E)) this._flyTo({ e: E, n: N, h: at.h, title: at.title });
  }

  _flyTo({ e, n, h: hh, title = "" }) {
    const go = () => {
      const z = hh ?? this.heightAt(e, n) ?? 500, f = this.eng.frame;
      this.controls.setMode("free");
      this.controls.look(f.toWorld(e + 140, n - 400, z + 300), f.toWorld(e, n, z), 40);
      this.pin.show(e, n, title);
      return { at: this.eng.camera.position.clone(), yaw: this.controls.yaw, pitch: this.controls.pitch };
    };
    const jump = this._jump = (this._jump || 0) + 1, from = go();
    // again once the terrain there is loaded, unless the user moved on or a newer jump came
    setTimeout(() => { if (jump === this._jump && this._still(from) && this.heightAt(e, n) !== null) go(); }, 2500);
  }

  // is the camera still as a jump left it? Terrain that arrives higher than the camera lifts it (controls.js update):
  // straight up and close to the ground, that is not the user
  _still({ at, yaw, pitch }) {
    const c = this.controls, p = this.eng.camera.position;
    if (c.mode !== "free" || c.yaw !== yaw || c.pitch !== pitch || Math.hypot(p.x - at.x, p.z - at.z) >= 1 || p.y < at.y - 1) return false;
    if (p.y < at.y + 1) return true;
    const en = this.eng.frame.toEN(p), g = this.heightAt(en.E, en.N);
    return g !== null && en.z < g + 50;
  }

  _overview() {
    this.controls.setMode("free");
    this.controls.look(new Vector3(0, 95000 * this.eng.frame.exag, 120000), new Vector3(0, 0, 5000), 3000);
  }

  // a place with terrain for the tools that need one: under the camera, else in the middle of the view, else the middle
  // of Slovenia (the start view stands outside the terrain)
  overLand() {
    const at = this.eng.frame.toEN(this.eng.camera.position);
    if (this.heightAt(at.E, at.N) !== null) return at;
    const r = this.canvas.getBoundingClientRect();
    return pickGround(this.eng, this.heightAt, r.left + r.width / 2, r.top + r.height / 2) || { E: 500000, N: 100000 };
  }

  _low() {
    const en = this.overLand(), f = this.eng.frame, E = en.E - 1200, N = en.N - 1500;
    const go = () => {
      const z = this.heightAt(en.E, en.N) ?? 500;
      const c = Math.max(z, this.heightAt(E, N) ?? z) + 190;        // over a hill in between, not in it
      this.controls.look(f.toWorld(E, N, c), f.toWorld(en.E, en.N, z), 40);
      return this.eng.camera.position.clone();
    };
    const from = go();
    setTimeout(() => { if (this.eng.camera.position.distanceTo(from) < 1) go(); }, 2500);   // the fine terrain is there now
  }

  _toMap(a) {
    this.bus.emit("pin", { lat: a.lat, lon: a.lon, e: a.E, n: a.N, h: a.z ?? undefined, from: "3d" });
    this.bus.emit("view:open", { view: "map", at: { lat: a.lat, lon: a.lon, zoom: 16 } });
  }

  _pickLabel(it, g) {
    let info = Array.isArray(it.info) ? it.info : it.info ? [it.info] : [], name = it.name;   // a source may give several lines
    if (it.tags) {                                              // a marker from OpenStreetMap: the same rows as on the map (shared/osmtags.js)
      const what = kindName(it.tags) || it.kind;
      info = [tagRows(it.tags, it.name)];
      if (it.name === it.kind || it.name.toLowerCase() === what?.toLowerCase()) name = what; else if (what) info.unshift(what);
    } else if (it.rows) info = [it.rows, ...info];
    else info = info.map((x) => infoRows(x) || x);              // point files and marker mods: "key: value · key: value"
    this.pin.show(it.E, it.N, it.title || `${g.icon} ${name}`.trim(), info);
  }

  // ------------------------------------------------------------------ the interface for the cave parts
  _interface() {
    if (this._iface) return this._iface;
    const world = this.eng.world, f = this.eng.frame;
    this._iface = {
      addObject: async (id, obj, placement, { current } = {}) => {
        const h0 = placement.h_mode === "terrain" ? await terrainHeight(placement.e, placement.n) : placement.h;
        if (current && !current()) return false;           // a newer load or move of this id won meanwhile
        if (!Number.isFinite(h0)) throw new Error("no height for the object");
        this._iface.removeObject(id);
        placeGroup(obj, f, placement, h0);
        world.add(obj);
        this.objects.set(id, obj);
        this.eng.markDirty();
        return true;
      },
      removeObject: (id, obj) => {                           // with obj: only when that object is still the one shown
        const o = this.objects.get(id);
        if (o && (!obj || o === obj)) { world.remove(o); this.objects.delete(id); this.eng.markDirty(); }
      },
      flyTo: (at) => this._flyTo(at),
      pick: (x, y) => { const g = pickGround(this.eng, this.heightAt, x, y); return g && { e: g.E, n: g.N, h: g.z }; },
      flyToObject: (obj, { through = false } = {}) => {
        const box = new Box3().setFromObject(obj), c = box.getCenter(new Vector3()), r = Math.max(10, box.getSize(new Vector3()).length());
        // see-through ground only for what lies under it (a cave); a building stands on it (2026-12-24: »Leti tja« at a
        // building left the whole terrain blue and without trees, also after a restart)
        const en = f.toEN(c), ground = this.heightAt(en.E, en.N), under = through || (ground !== null && f.toWorld(en.E, en.N, ground).y > c.y);
        if (under && this.S.terrainOpacity > 0.5) this.set("terrainOpacity", 0.35);
        this.controls.setMode("orbit");
        this.controls.look(c.clone().add(new Vector3(r * 0.8, r * 0.9, r * 0.8)), c, Math.max(3, r / 5));
      },
      stats: () => ({ fps: this.eng.fps, ratio: this.eng.ratio, maxRatio: this.eng.maxRatio, quality: this.S.quality, ...this.terrain.stats, range: this.S.range, trees: { ...this.trees.stats },
        buildings: { ...this.buildings.stats }, bridges: { ...this.bridges.stats }, rails: { ...this.rails.stats }, roads: { ...this.roads.stats }, landTex: { ...this.landTex.stats }, look: { ...this.lookState }, tunnels: { ...this.tunnels.stats }, workshop: { ...this.workshop.stats },
        renderer: { calls: this.eng.renderer.info.render.calls, triangles: this.eng.renderer.info.render.triangles,
          ...this.eng.renderer.info.memory },
        objects: [...this.objects.keys()], camera: this.eng.frame.toEN(this.eng.camera.position) }),
    };
    return this._iface;
  }

  toast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { this.toastEl.hidden = true; }, 4000);
  }

  pause() { if (this._saveT) this._save(); this.weather?.pause(); this.sunPlay?.stop(); this.eng?.stop(); if (this.controls) { this.controls.enabled = false; this.controls.releaseAll(); } }
  resume() {
    this.weather?.resume();
    if (this.controls) this.controls.enabled = true;
    this.eng?.start();
    if (this.S.sunPlay.on) this.sunPlay?.start();
    if (this.drapable?.size) this._loadKept();       // the map may have kept or deleted versions meanwhile
  }
}
