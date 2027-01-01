// The tool »Urejevalnik 3D« in Slovenija 3D (mod urejevalnik-3d; user 21. 12. 2026: "mod za postavitev na mapo …
// mod za urejanje postavitve in teksture, ter ostalih stvari za edit 3D iteme/objekte na zemljevidu"). The 🛠 rail
// button opens the panel:
//   ➕ Dodaj   the catalogues (the mod »Predmeti 3D« through globalThis.fapmap3dCatalogs, and the installed object
//              mods of the workshop, GET /api/workshop/objects) by category, with a search; a click on an item, then
//              clicks on the terrain place it (1:1), a ghost follows the mouse; ⚡ V vrsto: click the points of a line,
//              Enter / dvoklik ends: the objects stand in equal spans with wires between them (power lines)
//   ✏ Uredi   the selected object: drag it with the left mouse, turn, height above the ground, size (1:1 back),
//              every part (slot) its texture and colour, name, duplicate, delete, fly to it
//   📋 Seznam  every placed object (click: select and fly), show / hide all, export / import a .json, clear all
// One tool with »Peskovnik« (user 21. 12.: "peskovnik in 3D urejevalnik sta lahko skupno orodje"): every tool in
// globalThis.fapmap3dTools.tools ({label, mount(el), unmount()}, e.g. Peskovnik) of »Teren in voda« itself (ORDER) is a tab of
// this panel (»🏖 Teren»); other mods (💥 Udar, 🚆 Vlaki) keep their own windows (user 21. 12.);
// the editor itself is there as {open(tab), close(), toggle(tab)} so Peskovnik's button and panel can open it.
// Texture packs (2026-12-21, catalogue "packs": Klasično, Staro, Sodobno): ✏ Uredi sets one on the selected object
// (every part's texture, colours back to none); ➕ Dodaj has the pack new objects get.
// Handles and the right-click menu (user 26. 12. 2026: "tool for XYZ, rotation and scale change of 3D objects when you
// right click and select it … also add lock, duplicate, cut, mirror options in right click menu"): the selected object has
// the handles of rocice.js (move, turn, size; ✏ Uredi › Ročice says which) and exact numbers in ✏ Uredi; a short right
// click on an object selects it and opens the menu (lock, duplicate, cut, paste, mirror, delete), also while the panel is
// closed. A right click anywhere else does what it did before; only after a cut it offers »Prilepi sem«. A dragged right
// button still looks around. A locked object is not moved, turned, sized or removed (also not by clearing all or an import).
// Keys while an object is selected (and no field has the focus): arrows move 0.5 m (Shift 5 m) on the grid,
// Q / E turn 5° (Shift 45°), PgUp / PgDn height 0.5 m, Delete removes, Ctrl+Z undoes, Ctrl+D duplicates, Ctrl+X cuts,
// Ctrl+V puts it where the mouse is, Esc lets go.
// »Uredi tudi ostale objekte« (user 21. 12. 2026: "mod za 3D objekte lahko premika tudi ostale objekte ce uporabnik to
// izbere"; a switch in ✏ Uredi, off by default): a click on a building of the map (OSM) selects it like a placed object,
// to move, turn, lift, size or remove (Delete) with the same mouse and keys. The core hides the building in its tile
// and the editor draws a copy of it where it is now (web/terrain3d/buildings.js pick / hide / extract); the change is
// an object of the scene (cat "osm", scene.js), saved with it. »Ponastavi« puts the building back as it was (also all
// at once in 📋 Seznam); with »Pokaži predmete« off the map shows its buildings as they were.
// An object whose mod is off (or gone) stays in the scene and is saved as it was: 📋 Seznam and ✏ Uredi say its name and that the mod is off, with a
// link to it in 🧩 Modi (27. 12. 2026: it was »? grajski-stolp« and »Nalagam …« for ever); switched on again, the object stands where it was.
// The scene and the panel's choices are kept in the app's user folder (keep.js: /api/store/urejevalnik-3d, not the
// window's temporary profile) and come back at the next start; heights follow the terrain as
// its finer tiles arrive (each object stands on the lowest ground under its footprint, plus its own height).
//
// Contract: const U = createUrejevalnik(host); U.open(); U.close(); U.toggle()
//   test mode (host.test): globalThis.__urejevalnik = U with U.place(itemKey, E, N, patch) -> uid, U.select(uid),
//   U.edit(patch), U.row(itemKey, [{E, N}], span) -> [uid], U.undo(), U.redo(), U.remove(uid), U.state(), await U.ready(),
//   U.catalog() -> [{key, name, …}], U.scene (createScene), U.others(on) the switch, U.grab(ray) -> uid | null (a
//   building of the map the ray meets, as a click with the switch on), U.reset(uid) a building back as it was,
//   U.lock(uid, on), U.cut(uid), U.paste(E, N) -> uid | null, U.mirror(uid, axis 0 | 1 | 2), U.handles() (rocice.js)

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { loadGlb } from "/terrain3d/glb.js";
import { Box3, BoxHelper, BufferGeometry, Color, DoubleSide, Group, Line, LineBasicMaterial, MeshLambertMaterial,
  Raycaster, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, Vector3 } from "/terrain3d/three.js";
import { needLink } from "/shared/modlink.js";
import { createKeep } from "./keep.js";
import { AXIS_COLOURS, createRocice, quatOf } from "./rocice.js";
import { copyOf, corners, createScene, EXTRA, footprint, isPlain, joinRows, localToWorld, mergeDocs, midOf, restDh, rowPositions, wireCurve } from "./scene.js";

const RAD = Math.PI / 180;
const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toString().replace(".", ",");

const FIRST = { cat: "", newPack: "klasicno", shown: true, others: false, handles: "pvm" };   // the panel's choices of a new user
const HELD = ["E", "N", "dh", "heading", "scale", "rx", "ry", "sx", "sy", "sz"];        // what a locked object keeps
const SIZES = ["sx", "sy", "sz"];
// the signs of »Predmeti 3D« have one mod for each group; every other object of it has its own, predmet-<item>
const SIGN_MODS = { "crka-velika": "predmet-crke-velike", "crka-mala": "predmet-crke-male", stevilka: "predmet-stevilke", simbol: "predmet-znaki" };
const plain = (id) => { const s = String(id).replace(/[-_:]+/g, " ").trim(); return s.charAt(0).toUpperCase() + s.slice(1); };      // "grajski-stolp" -> "Grajski stolp"
const okHandles = (v) => (typeof v === "string" ? ["p", "v", "m"].filter((k) => v.includes(k)).join("") : "pvm");

export function createUrejevalnik(host) {
  const { view } = host;
  const eng = view.eng;
  const T = (k, v) => host.t(`urejevalnik.${k}`, v);
  const sc = createScene();
  const keep = createKeep({ api: host.api, sandbox: !!host.test, signal: host.signal });
  const st = { fresh: null, tab: "add", ...FIRST, q: "", mode: null, item: null, sel: null, saved: true, unread: false,
    rowPts: [], span: null, drag: null, editBurst: -1e9, clip: null };
  const cats = new Map();            // catalogue id -> {id, name, base, doc}
  const items = new Map();           // "<cat>/<item>" -> {key, cat, id, name, icon, category, url, slots, wires, span_m, size_m, desc}
  const textures = new Map();        // texture id -> {id, name, url, size_m, for, cat}
  const models = new Map();          // model url -> Promise<{group, box}>
  const broken = new Set();          // model urls that could not be read
  const seen = new Map();            // "<cat>/<item>" -> {name, icon} of all objects of the catalogues read in this window, also of the mods that are off
  const texCache = new Map();        // texture id -> Texture
  const nodes = new Map();           // uid -> Group in the scene
  const root = new Group();
  root.name = "Urejevalnik 3D";
  eng.world.add(root);
  const wiresGroup = new Group();
  root.add(wiresGroup);
  let panel = null, els = {}, ghost = null, ghostKey = null, selBox = null, groundT = null, rowLine = null;
  const ready = [];

  if (!document.querySelector("link[data-urejevalnik]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/voda-teren/terrain3d/predmeti/urejevalnik.css", dataset: { urejevalnik: "1" } }));
  }
  const choices = () => ({ cat: st.cat, newPack: st.newPack, shown: st.shown, others: st.others, handles: st.handles });
  const keepPrefs = () => keep.savePrefs(choices());
  // buildings of the map (»Uredi tudi ostale objekte«): the core's API, the objects that stand for them
  const bld = () => (typeof view.buildings?.pick === "function" ? view.buildings : null);   // an older core: none
  const isOsm = (o) => o?.cat === "osm";
  const rings = new Map();           // uid -> the building's footprint from its centre [[dE, dN] …]
  const hiddenNow = new Set();       // building ids the core hides for us
  // the textures of a pack on an item: {tex: {slot: id | null}} or null (no such pack: the item's own defaults)
  const packOf = (it, pid) => (it?.packs || []).find((k) => k.id === pid) || null;
  const packTex = (it, pid) => { const k = packOf(it, pid); return k && pid !== "klasicno" ? { ...k.tex } : {}; };
  // which pack an object wears now (its textures equal a pack's, no colours), else null
  function packNow(o) {
    const it = items.get(`${o.cat}/${o.item}`);
    if (!it?.packs?.length || Object.keys(o.tint || {}).length) return null;
    for (const k of it.packs) {
      if (Object.keys(k.tex).every((sl) => texOf(o, sl) === k.tex[sl])) return k.id;
    }
    return null;
  }

  // ------------------------------------------------------------------ catalogues
  async function addCatalog(entry) {
    if (cats.has(entry.id)) return;
    const mine = { ...entry, doc: null };
    cats.set(entry.id, mine);
    try {
      const r = await fetch(entry.url);
      if (!r.ok) throw new Error(String(r.status));
      const doc = await r.json();
      if (cats.get(entry.id) !== mine) return;             // taken out or offered anew in the meantime
      mine.doc = doc;
      for (const t of doc.textures || []) textures.set(t.id, { ...t, url: entry.base + t.file, cat: entry.id });
      const catName = new Map((doc.categories || []).map((c) => [c.id, c.name]));
      for (const it of doc.items || []) {
        seen.set(`${entry.id}/${it.id}`, { name: it.name, icon: it.icon || "📦" });
        if (entry.only && !entry.only(it)) continue;       // only the objects of the mods that are on (mods/predmeti-3d parts.js)
        items.set(`${entry.id}/${it.id}`, { key: `${entry.id}/${it.id}`, cat: entry.id, id: it.id, name: it.name, icon: it.icon || "📦",
          category: catName.get(it.category) || it.category || entry.name, url: entry.base + it.model, slots: it.slots || [],
          wires: it.wires || null, span_m: it.span_m || null, size_m: it.size_m || null, desc: it.description || "",
          glyph: typeof it.glyph === "string" ? it.glyph : null, rowAxis: it.row_axis === "x" || it.id === "ograja" ? "x" : "z", packs: Array.isArray(it.packs) ? it.packs : [] });
      }
    } catch (err) {
      mine.failed = true;
      console.error("urejevalnik-3d: catalogue", entry.id, err);
    }
    rebuildSoon();
    paint();
  }
  let shopRead = false, shopTurn = 0;
  async function addWorkshop() {
    const turn = ++shopTurn;
    try {
      const doc = await host.api.get("/api/workshop/objects");
      if (turn !== shopTurn) return;                       // a mod was switched in the meantime: the later answer counts
      const here = new Set((doc.objects || []).map((o) => `workshop/${o.id}`));
      for (const [k, it] of [...items]) {                  // its mod was switched off: as in dropCatalog
        if (it.cat !== "workshop" || here.has(k)) continue;
        items.delete(k); models.delete(it.url); broken.delete(it.url);
        for (const o of sc.objects) if (`${o.cat}/${o.item}` === k) drop(o.uid);
      }
      for (const o of doc.objects || []) {
        if (!o.model) continue;
        seen.set(`workshop/${o.id}`, { name: o.name || o.id, icon: "🧩" });
        items.set(`workshop/${o.id}`, { key: `workshop/${o.id}`, cat: "workshop", id: o.id, name: o.name || o.id, icon: "🧩",
          category: T("cat_workshop"), url: o.model, slots: [], wires: null, span_m: null, size_m: null, desc: "", rowAxis: "z" });
      }
    } catch { /* no workshop objects */ }
    shopRead = true;
    rebuildSoon();
    paint();
  }
  const reg = (globalThis.fapmap3dCatalogs ||= { list: [], on: new Set() });
  const onCatalog = (e) => { ready.push(addCatalog(e)); };
  reg.on.add(onCatalog);
  for (const e of reg.list) ready.push(addCatalog(e));
  // a catalogue mod was switched off: its objects are not shown (they stay in the scene, and come back with it)
  const dropCatalog = (id) => {
    if (!cats.delete(id)) return;
    for (const [k, it] of [...items]) if (it.cat === id) { items.delete(k); models.delete(it.url); broken.delete(it.url); }
    for (const [k, t] of [...textures]) if (t.cat === id) { textures.delete(k); texCache.get(k)?.dispose(); texCache.delete(k); }
    for (const o of sc.objects) if (o.cat === id) drop(o.uid);
    rebuildAll(); paint();
  };
  (reg.off ||= new Set()).add(dropCatalog);
  ready.push(addWorkshop());
  host.bus?.on?.("workshop:installed", () => { mods = null; modsTurn++; startWait(); addWorkshop(); });

  // ------------------------------------------------------------------ objects whose mod is off
  // The mods that are here, also those that are off: asked for only when 📋 Seznam, ✏ Uredi or the menu shows an object that no catalogue has now.
  let mods = null, modsTurn = 0, modsAsked = -1;             // mods: id -> row of GET /api/workshop/mods; null = not known yet
  // a mod that was switched on just now offers its catalogue a moment later: until then its objects are on their way, not lost
  const START_WAIT = 4000;
  let startTimer = null;
  function startWait() { clearTimeout(startTimer); startTimer = setTimeout(() => { startTimer = null; if (st.tab === "edit") paintEdit(); else paint(); }, START_WAIT); }
  async function askMods() {
    if (modsAsked === modsTurn) return;
    const turn = modsAsked = modsTurn, got = new Map();
    try {
      const m = await host.api.get("/api/workshop/mods?local=1");
      for (const r of [...(m?.shelf || []), ...(m?.items || []), ...(m?.extensions || [])]) got.set(r.id, r);
    } catch { /* no answer: only that the mod is off is told */ }
    if (turn !== modsTurn) return askMods();                 // a mod was switched in the meantime: asked again
    mods = got;
    if (st.tab === "edit") paintEdit(); else paint();
  }
  // -> {row, own}: the mod that brings this object (own: it brings only this one or its group of signs), row null = there is no such mod here; null = not known yet
  function modOf(o) {
    if (!mods) { askMods(); return null; }
    if (o.cat === "workshop") return { row: mods.get(String(o.item).split(":")[0]) || null, own: true };
    const sign = Object.keys(SIGN_MODS).find((k) => String(o.item).startsWith(`${k}-`));
    const row = o.cat === "predmeti-3d" && mods.get(sign ? SIGN_MODS[sign] : `predmet-${o.item}`);
    return row ? { row, own: true, rest: sign ? String(o.item).slice(sign.length + 1) : "" } : { row: mods.get(o.cat) || null, own: false };
  }
  const runs = (r) => (r.type === "extension" ? r.active === true : r.source !== "shelf" && r.enabled !== false);
  // why an object is not in the landscape: "off" | "gone" (no such mod here) | "lost" (its mod is on, but the model cannot be read); "" = it is, or it is on its way
  function lackOf(o) {
    if (isOsm(o)) return "";
    const key = `${o.cat}/${o.item}`, it = items.get(key), c = cats.get(o.cat);
    if (it) return broken.has(it.url) ? "lost" : "";
    if (c ? !c.doc && !c.failed : o.cat === "workshop" && !shopRead) return "";
    const m = modOf(o);
    if (!m) return "";
    if (m.row) return !runs(m.row) ? "off" : !c && startTimer ? "" : "lost";
    return mods.size ? "gone" : "off";
  }
  const lookupOf = (o) => items.get(`${o.cat}/${o.item}`) || seen.get(`${o.cat}/${o.item}`);
  function kindName(o) {                                     // what it is, without the name the person gave it
    if (isOsm(o)) return T("osm_name");
    const it = lookupOf(o), m = it ? null : modOf(o);
    if (it) return it.name;
    if (!m?.own || !m.row?.name) return plain(o.item);
    return m.rest ? `${m.row.name} (${m.rest.replace(/-/g, " ")})` : m.row.name;
  }
  const iconOf = (o) => (isOsm(o) ? (o.gone ? "🏚" : "🏠") : lookupOf(o)?.icon || modOf(o)?.row?.icon || "❔");
  const lackText = (o, lack) => {
    const row = lack === "off" && modOf(o)?.row;
    return h("div", { class: "ur-msg" }, T(`away_${lack}`), row ? " " : null,
      row ? needLink(host.bus, { id: row.id, name: row.name || row.id, have: false }, h) : null);
  };

  // ------------------------------------------------------------------ models and textures
  function model(url) {
    if (!models.has(url)) {
      models.set(url, loadGlb(url).then((group) => {
        group.traverse((m) => { if (m.isMesh) m.userData.slot = m.material?.name || "osnova"; });
        const box = new Box3().setFromObject(group);
        return { group, box };
      }).catch((err) => { models.delete(url); throw err; }));      // the next time it is asked for again
    }
    return models.get(url);
  }
  function texture(id) {
    const t = textures.get(id);
    if (!t) return null;
    if (!texCache.has(id)) {
      const tex = new TextureLoader().load(t.url, () => eng.markDirty());
      tex.wrapS = tex.wrapT = RepeatWrapping;
      tex.colorSpace = SRGBColorSpace;
      tex.repeat.set(1 / (t.size_m || 1), 1 / (t.size_m || 1));
      tex.anisotropy = 4;
      texCache.set(id, tex);
    }
    return texCache.get(id);
  }
  const slotsOf = (it) => new Map((it?.slots || []).map((s) => [s.id, s]));
  function texOf(o, slot) {
    if (o.tex && slot in o.tex) return o.tex[slot];
    return slotsOf(items.get(`${o.cat}/${o.item}`)).get(slot)?.texture ?? null;
  }
  function materialFor(o, mesh) {
    const slot = mesh.userData.slot, orig = mesh.userData.orig || mesh.material;
    const tid = texOf(o, slot), tint = o.tint?.[slot];
    const map = tid ? texture(tid) : null;
    if (!map && !tint) return orig;
    const mat = map
      ? new MeshLambertMaterial({ map, color: new Color(tint || "#ffffff"), side: DoubleSide })
      : orig.clone();
    if (!map && tint) { mat.vertexColors = false; mat.color = new Color(tint); }
    mat.userData.own = true;
    return mat;
  }

  // 🎨 the texture painted in the mod »Risalnik« (globalThis.fapmapRisalnik, mods/risalnik/web/objects/paint.js) over the look the object
  // has here. Without that mod, or when the texture was deleted, the object keeps its own look and its paint comes back with them.
  const painter = () => globalThis.fapmapRisalnik || null;
  let paintTurn = 0;
  const lookOf = (o) => JSON.stringify([o.tex, o.tint, painter() && o.paint ? [o.paint, paintTurn] : null]);
  function wear(o, node) {
    node.userData.look = lookOf(o);
    node.userData.rzPaint = null;
    if (o.paint) painter()?.dress(node, o.paint, boxes.get(o.uid));
  }
  function repaint() { paintTurn++; for (const o of sc.objects) if (o.paint && nodes.has(o.uid)) refresh(o); }      // a texture was changed or deleted
  const onPainter = () => { painter()?.on.add(repaint); repaint(); };
  window.addEventListener("fapmap:risalnik", onPainter);
  painter()?.on.add(repaint);
  async function paintObject(uid) {
    const o = sc.get(uid), node = nodes.get(uid), P = painter();
    if (!P || !o || !node) return;
    if (st.mode) setMode(null);
    listen(false);                                      // the keys belong to the drawing window
    let got = null;
    try {
      got = await P.paint({ name: o.name || (isOsm(o) ? T("osm_name") : items.get(`${o.cat}/${o.item}`)?.name) || o.item, node, box: boxes.get(uid), paint: o.paint || null,
        uses: sc.objects.filter((x) => o.paint && x.paint === o.paint).length, model: isOsm(o) ? "osm" : `${o.cat}/${o.item}` });
    } catch (err) { console.error("urejevalnik-3d: paint", err); host.toast?.(T("paint_failed")); } finally { if (panel) listen(true); }
    if (got && sc.get(uid) && (sc.get(uid).paint || null) !== got.paint) editOf(uid, { paint: got.paint });
  }

  // ------------------------------------------------------------------ the objects in the scene
  const boxes = new Map();           // uid -> model box (local metres)
  // a building of the map keeps its true height while the terrain is stretched (buildings.js, uExag): its box is lower then
  function boxNow(uid) {
    const b = boxes.get(uid), x = eng.frame.exag || 1;
    if (!b || x === 1 || !nodes.get(uid)?.userData.osm) return b;
    const c = b.clone(); c.min.y /= x; c.max.y /= x;
    return c;
  }
  function groundOf(o) {
    const b = boxNow(o.uid), ring = rings.get(o.uid);
    const kx = Math.abs(o.sx || 1), ky = Math.abs(o.sy || 1);
    const pts = b && !isPlain(o) ? [{ E: o.E, N: o.N }, ...corners(o, b)] : ring ? [{ E: o.E, N: o.N }, ...ring.map(([x, y]) => localToWorld(o, [x, 0, -y], 0))]
      : b ? footprint(o.E, o.N, o.heading, o.scale, { x0: b.min.x * kx, x1: b.max.x * kx, z0: b.min.z * ky, z1: b.max.z * ky }) : [{ E: o.E, N: o.N }];
    let g = null;
    for (const p of pts) { const z = view.heightAt(p.E, p.N); if (z !== null && z !== undefined && (g === null || z < g)) g = z; }
    return g;
  }
  function baseH(o) {
    const g = groundOf(o);
    return (g ?? view.heightAt(o.E, o.N) ?? 0) + (o.dh || 0);
  }
  function placeNode(o, node) {
    const H = baseH(o), s = o.scale || 1;
    if (isPlain(o)) {
      node.position.copy(eng.frame.toLocal(o.E, o.N, H));
      node.rotation.set(0, -(o.heading || 0) * RAD, 0);
    } else {                                            // tilted or mirrored about its middle: where the model's zero is then
      const p = localToWorld(o, [0, 0, 0], H, midOf(boxNow(o.uid)));
      node.position.copy(eng.frame.toLocal(p.E, p.N, p.z));
      node.quaternion.copy(quatOf(o));
    }
    node.scale.set(s * (o.sx || 1), s * (o.sz || 1), s * (o.sy || 1));
    node.userData.H = H; node.userData.exag = eng.frame.exag;
  }
  function freeMaterials(node) {
    node.traverse((m) => { if (m.isMesh && m.material?.userData?.own) m.material.dispose(); });
  }
  // the buildings the scene stands for are hidden in the core (all back while the objects are not shown)
  function syncHidden() {
    const B = bld();
    if (!B) return;
    const want = new Set(st.shown ? sc.objects.filter(isOsm).map((o) => o.item) : []);
    for (const id of [...hiddenNow]) if (!want.has(id)) { B.hide(id, false); hiddenNow.delete(id); }
    for (const id of want) if (!hiddenNow.has(id)) { B.hide(id, true); hiddenNow.add(id); }
  }
  function buildOsm(o) {
    syncHidden();
    drop(o.uid);
    if (o.gone) { if (st.sel === o.uid) showSel(); eng.markDirty(); return; }
    const got = bld()?.extract(o.item);
    if (!got) return;                                 // its tile is not loaded yet: again with the heights (regroundAll)
    const node = got.group;
    node.name = o.name || T("osm_name");
    node.userData.uid = o.uid;
    node.userData.osm = true;
    node.traverse((m) => { if (m.isMesh) m.userData.uid = o.uid; });
    rings.set(o.uid, got.ring);
    boxes.set(o.uid, new Box3().setFromObject(node));
    nodes.set(o.uid, node);
    placeNode(o, node);
    node.visible = osmShown();
    root.add(node);
    wear(o, node);
    if (st.sel === o.uid) { showSel(); paintEdit(); }          // ✏ Uredi knows its parts, height and measures only now
    eng.markDirty();
  }
  const osmShown = () => st.shown && bld()?.on !== false;     // also off with the map's buildings
  async function build(o) {
    if (isOsm(o)) return buildOsm(o);
    const it = items.get(`${o.cat}/${o.item}`);
    if (!it) return;                                  // its catalogue is not (yet) here
    let got;
    try { got = await model(it.url); if (broken.delete(it.url) && st.tab === "list") paint(); } catch (err) {
      console.error("urejevalnik-3d: model", it.url, err);
      broken.add(it.url);
      if (st.tab === "list") paint(); else if (st.sel === o.uid) paintEdit();
      return;
    }
    if (!sc.get(o.uid)) return;
    const old = nodes.get(o.uid);
    if (old) { freeMaterials(old); root.remove(old); }
    const node = got.group.clone();
    node.name = o.name || it.name;
    node.userData.uid = o.uid;
    node.userData.model = `${o.cat}/${o.item}`;       // went: the same model stays in the scene
    node.traverse((m) => {
      if (!m.isMesh) return;
      m.userData.orig = m.userData.orig || m.material;
      m.material = materialFor(o, m);
      m.userData.uid = o.uid;
    });
    boxes.set(o.uid, got.box);
    placeNode(o, node);
    node.visible = st.shown;
    root.add(node);
    nodes.set(o.uid, node);
    wear(o, node);
    if (st.sel === o.uid) { showSel(); paintEdit(); }          // ✏ Uredi knows its parts, height and measures only now
    if (o.line) wiresSoon();
    eng.markDirty();
  }
  function refresh(o) {                                 // the same model: place and paint again
    const node = nodes.get(o.uid);
    const same = node?.userData.look === lookOf(o);      // only moved: the materials stay
    if (!node || (isOsm(o) && (o.gone || !same))) return build(o);
    placeNode(o, node);
    if (isOsm(o)) { node.name = o.name || T("osm_name"); if (st.sel === o.uid) showSel(); eng.markDirty(); return; }
    node.name = o.name || items.get(`${o.cat}/${o.item}`)?.name || "";
    if (!same) node.traverse((m) => {
      if (!m.isMesh) return;
      const was = m.material;
      m.material = materialFor(o, m);
      if (was !== m.material && was?.userData?.own) was.dispose();
    });
    if (!same) wear(o, node);
    if (st.sel === o.uid) showSel();
    if (o.line) wiresSoon();
    eng.markDirty();
  }
  function drop(uid) {
    const node = nodes.get(uid);
    if (node) { freeMaterials(node); root.remove(node); nodes.delete(uid); if (node.userData.osm) bld()?.dispose(node); }
    boxes.delete(uid);
    rings.delete(uid);
  }
  // Many objects come at once (a saved scene, its catalogues): the whole scene is built and the wires are drawn once
  // before the next frame (settle, an engine tick), not once for every object. Who reads them first calls settle.
  let wiresDue = false, rebuildDue = false;
  function wiresSoon() { wiresDue = true; eng.markDirty(); }
  function rebuildSoon() { rebuildDue = true; eng.markDirty(); }
  function settle() {
    if (rebuildDue) rebuildAll();
    if (wiresDue) drawWires();
    return false;
  }
  eng.onTick(settle);
  function rebuildAll() {
    rebuildDue = false;
    for (const uid of [...nodes.keys()]) if (!sc.get(uid)) drop(uid);
    syncHidden();
    for (const o of sc.objects) build(o);
    wiresSoon();
  }

  // the wires of the rows: between the wire points of neighbouring objects
  const wireMat = new LineBasicMaterial({ color: new Color(0x2b2f33) });
  // The lines of the last drawing are used again in their order (a wire is like any other wire): one whose ends did
  // not move keeps its points, a moved one gets new numbers in the same buffer, and only what is left over goes.
  // While a pole is dragged this runs every frame, and making every wire of every row anew was most of its cost.
  function drawWires() {
    wiresDue = false;
    const had = [...wiresGroup.children];
    let used = 0;
    for (const l of sc.lines) {
      if (!l.wires) continue;
      const objs = l.uids.map((u) => sc.get(u)).filter(Boolean);
      for (let i = 0; i < objs.length - 1; i++) {
        const a = objs[i], b = objs[i + 1];
        const wa = items.get(`${a.cat}/${a.item}`)?.wires, wb = items.get(`${b.cat}/${b.item}`)?.wires;
        const na = nodes.get(a.uid), nb = nodes.get(b.uid);
        if (!wa || !wb || !na || !nb) continue;
        // the nearer ends: a turned pole keeps its wires on the same side
        const n = Math.min(wa.length, wb.length);
        for (let k = 0; k < n; k++) {
          const ma = midOf(boxNow(a.uid)), mb = midOf(boxNow(b.uid));
          const pa = localToWorld(a, wa[k], na.userData.H, ma);
          const kb = sameSide(a, b, wa, wb, k, ma, mb);
          const pb = localToWorld(b, wb[kb], nb.userData.H, mb);
          const curve = wireCurve([pa.E, pa.z, pa.N], [pb.E, pb.z, pb.N]);
          const pts = curve.map(([E, z, N]) => eng.frame.toLocal(E, N, z));
          let line = had[used++];
          const pos = line?.geometry.attributes.position;
          if (pos && pos.count === pts.length) {
            let same = true;
            for (let i = 0; i < pts.length && same; i++) same = pos.getX(i) === Math.fround(pts[i].x) && pos.getY(i) === Math.fround(pts[i].y) && pos.getZ(i) === Math.fround(pts[i].z);
            if (!same) {
              pts.forEach((q, i) => pos.setXYZ(i, q.x, q.y, q.z));
              pos.needsUpdate = true;
              line.geometry.computeBoundingSphere();
            }
          } else if (line) {
            line.geometry.dispose();
            line.geometry = new BufferGeometry().setFromPoints(pts);
          } else {
            line = new Line(new BufferGeometry().setFromPoints(pts), wireMat);
            wiresGroup.add(line);
          }
          line.visible = st.shown;
        }
      }
    }
    for (const c of had.slice(used)) { wiresGroup.remove(c); c.geometry.dispose(); }
    eng.markDirty();
  }
  function sameSide(a, b, wa, wb, k, ma, mb) {       // the wire point of b nearest to a's point k (after a's turn)
    const pa = localToWorld(a, wa[k], 0, ma);
    let best = k, bd = Infinity;
    for (let j = 0; j < wb.length; j++) {
      const pb = localToWorld(b, wb[j], 0, mb);
      const d = Math.hypot(pa.E - a.E - (pb.E - b.E), pa.N - a.N - (pb.N - b.N)) + Math.abs(wa[k][1] - wb[j][1]) * 10;
      if (d < bd) { bd = d; best = j; }
    }
    return best;
  }

  // heights follow the terrain as its finer tiles arrive
  function regroundAll() {
    let moved = false;
    for (const o of sc.objects) {
      const node = nodes.get(o.uid);
      if (!node && isOsm(o) && !o.gone) { buildOsm(o); continue; }  // its tile came
      if (!node) continue;
      if (node.userData.osm && node.visible !== osmShown()) { node.visible = osmShown(); moved = true; }
      const H = baseH(o);
      if (Math.abs(H - (node.userData.H ?? H)) > 0.05 || (node.userData.osm && node.userData.exag !== eng.frame.exag)) { placeNode(o, node); moved = true; }
    }
    if (moved) { wiresSoon(); if (st.sel) showSel(); eng.markDirty(); }
  }
  groundT = setInterval(() => { if (sc.objects.length && st.shown) regroundAll(); }, 2500);

  // ------------------------------------------------------------------ selection
  const selMat = new LineBasicMaterial({ color: new Color(0xffd23a), depthTest: false, transparent: true });
  function showSel() {
    if (selBox) { root.remove(selBox); selBox.geometry.dispose(); selBox = null; }
    const node = st.sel && nodes.get(st.sel);
    if (node) {
      selBox = new BoxHelper(node, 0xffd23a);
      selBox.material = selMat;
      selBox.renderOrder = 10;
      root.add(selBox);
      // BoxHelper is in world coordinates of the scene; root sits in the world group: undo the parents' transform
      selBox.matrixAutoUpdate = false;
      root.updateMatrixWorld(true);
      selBox.matrix.copy(root.matrixWorld).invert();
    }
    showHandles();
    eng.markDirty();
  }
  // the handles stand at the middle of the selected object; none on a locked one or while the panel is closed
  let grips = null;
  function middle(o) { return localToWorld(o, midOf(boxNow(o.uid)), nodes.get(o.uid)?.userData.H ?? baseH(o), midOf(boxNow(o.uid))); }
  function showHandles() {
    const o = st.sel && sc.get(st.sel), node = o && nodes.get(o.uid), b = o && boxNow(o.uid);
    if (!panel || mounted || !b || !node?.visible || o.lock || o.gone || !st.handles) { grips?.show(null); return; }
    grips ||= createRocice({ eng });
    grips.parts(st.handles);
    const k = (o.scale || 1) / 2, r = Math.hypot((b.max.x - b.min.x) * (o.sx || 1), (b.max.y - b.min.y) * (o.sz || 1), (b.max.z - b.min.z) * (o.sy || 1)) * k;
    grips.show({ o, mid: middle(o), r });
  }
  // a number typed but not confirmed yet still belongs to the object selected until now
  function flushField() { if (panel && st.sel) document.activeElement?.flush?.(); }
  function setHandles(v) { st.handles = okHandles(v); keepPrefs(); showHandles(); paint(); }
  function select(uid) {
    flushField();
    sliding = false;
    dropFresh(uid);
    if (uid !== st.sel) st.editBurst = -1e9;
    st.sel = uid && sc.get(uid) ? uid : null;
    if (st.sel) st.tab = "edit";
    showSel();
    paint();
  }

  // ------------------------------------------------------------------ changes (each one an undo step) and saving
  // after the kept scene came back and was joined: a save before that would hold only the new objects
  function saveSoon() { joined.then(() => keep.saveScene(() => sc.toJSON(), (ok) => { st.saved = ok; paintFoot(); })); }
  // one undo step; a building of the map only selected so far (st.fresh) becomes a change now, so the step goes
  // back to the map as it was
  function snap() {
    const o = st.fresh && sc.get(st.fresh);
    st.fresh = null;
    if (!o) { sc.snapshot(); return; }
    sc.remove(o.uid);
    sc.snapshot();
    sc.add(o).uid = o.uid;
  }
  // a building only selected, never changed, is not kept (it stands as on the map)
  function dropFresh(keepUid = null) {
    const uid = st.fresh;
    if (!uid || uid === keepUid) return;
    st.fresh = null;
    sc.remove(uid);
    drop(uid);
    syncHidden();
  }
  function change(fn, burst = false) {
    const now = performance.now();
    if (!burst || now - st.editBurst > 800 || st.fresh) snap();
    st.editBurst = burst ? now : -1e9;                    // the next move after another change is a step of its own
    const r = fn();
    saveSoon();
    return r;
  }
  function place(key, E, N, patch = {}) {
    const it = items.get(key);
    if (!it) return null;
    const o = change(() => sc.add({ cat: it.cat, item: it.id, E, N, heading: 0, scale: 1, dh: 0, tex: packTex(it, st.newPack), ...patch }));
    build(o);
    return o.uid;
  }
  let toldAt = 0;
  function isLocked(o) {                                // says so, at most every 1.5 s (a held key)
    if (!o?.lock) return false;
    const now = performance.now();
    if (now - toldAt > 1500 || !toldAt) { toldAt = now; host.toast?.(T("locked_note")); }
    return true;
  }
  function edit(patch, burst = false) {
    const o = st.sel && sc.get(st.sel);
    if (!o) return null;
    if (HELD.some((k) => k in patch) && isLocked(o)) return null;
    change(() => sc.update(o.uid, patch), burst);
    const now = sc.get(o.uid);                         // the first change of a building of the map makes a new record (snap)
    refresh(now);
    paintEdit();
    return now;
  }
  function removeObj(uid) {
    const o = sc.get(uid);
    if (!o || isLocked(o)) return;
    if (isOsm(o)) {                                     // a building of the map: kept as removed (Ponastavi brings it back)
      if (o.gone) return;
      change(() => sc.update(uid, { gone: true }));
      drop(uid);
      if (st.sel === uid) st.sel = null;
      showSel(); paint();
      return;
    }
    change(() => sc.remove(uid));
    drop(uid);
    if (st.sel === uid) st.sel = null;
    showSel();
    wiresSoon();
    paint();
  }
  // a building of the map back as it was (the object out of the scene)
  function resetOsm(uid) {
    const o = sc.get(uid);
    if (!isOsm(o) || isLocked(o)) return;
    change(() => sc.remove(uid));
    drop(uid);
    syncHidden();
    if (st.sel === uid) st.sel = null;
    showSel(); paint();
  }
  function resetAllOsm() {
    const list = sc.objects.filter((o) => isOsm(o) && !o.lock);
    if (!list.length) { isLocked(sc.objects.find((o) => isOsm(o) && o.lock)); return; }
    if (panel && !confirm(T("osm_reset_all_ask", { n: list.length }))) return;
    change(() => { for (const o of list) sc.remove(o.uid); });
    for (const o of list) drop(o.uid);
    syncHidden();
    if (st.sel && !sc.get(st.sel)) st.sel = null;
    showSel(); paint();
  }
  // a building of the map the ray meets becomes an object of the scene (where it stands, as it is) -> uid | null
  function grabBuilding(ray, ground = null) {
    const hit = bld()?.pick(ray);
    if (!hit) return null;
    if (ground) {                                       // behind a hill: the ground is nearer than the building
      const c = eng.frame.toEN(eng.camera.position), d = (p) => Math.hypot(p.E - c.E, p.N - c.N, p.z - c.z);
      if (d(ground) < d(hit.at) - 1) return null;
    }
    const had = sc.objects.find((o) => isOsm(o) && o.item === hit.id);
    if (had) return had.gone ? null : had.uid;
    dropFresh();
    const o = sc.add({ cat: "osm", item: hit.id, E: hit.E, N: hit.N, heading: 0, scale: 1, dh: 0 });
    st.fresh = o.uid;                                  // kept with its first change (snap)
    build(o);
    return o.uid;
  }
  function setOthers(on) {
    st.others = !!on;
    if (!st.others && isOsm(sc.get(st.sel))) select(null);   // off: the keys no longer move a building of the map
    keepPrefs();
    paint();
  }
  function duplicate() {
    const o = st.sel && sc.get(st.sel);
    if (!o || isOsm(o)) return null;
    const b = boxes.get(o.uid), d = Math.max(3, ((b ? b.max.x - b.min.x : 2) * o.scale * Math.abs(o.sx || 1)) + 1);    // beside it, along its x
    const uid = place(`${o.cat}/${o.item}`, o.E + d * Math.cos(o.heading * RAD), o.N - d * Math.sin(o.heading * RAD),
      copyOf(o));
    select(uid);
    return uid;
  }
  // ✂ out of the scene into st.clip; »Prilepi« puts a copy of it on the ground at (E, N), as often as wanted
  function cut(uid = st.sel) {
    const o = uid && sc.get(uid);
    if (!o || isOsm(o) || isLocked(o)) return false;
    st.clip = { key: `${o.cat}/${o.item}`, patch: copyOf(o) };
    removeObj(uid);
    host.toast?.(T("cut_done"));
    return true;
  }
  function paste(E, N) {
    if (!st.clip) return null;
    const uid = place(st.clip.key, E, N, st.clip.patch);
    if (uid) select(uid); else host.toast?.(T("paste_none"));
    return uid;
  }
  function editOf(uid, patch) { if (st.sel !== uid) select(uid); return edit(patch); }
  const setLock = (uid, on) => editOf(uid, { lock: !!on });
  const mirror = (uid, axis) => editOf(uid, { [SIZES[axis]]: -(sc.get(uid)?.[SIZES[axis]] || 1) });
  function undo() {
    if (st.fresh) {                                     // only selected: letting it go is the undo
      if (st.sel === st.fresh) st.sel = null;
      dropFresh(); showSel(); paint();
      return true;
    }
    return went(sc.undo());
  }
  function redo() {
    if (st.fresh) { if (st.sel === st.fresh) st.sel = null; dropFresh(); }      // only selected: not a part of the steps
    return went(sc.redo());
  }
  function went(ok) {                                  // the scene is another one: drawn and saved again
    if (!ok) return false;
    st.editBurst = -1e9;
    // An object that is in both scenes with the same model keeps its node and is only placed and painted again
    // (refresh); a removed one, a map building and one with another model are built anew. Making every model of a big
    // scene anew on each step back or forward made the whole scene blink and wait.
    rebuildDue = false;
    for (const [uid, node] of [...nodes]) {
      const o = sc.get(uid);
      if (!o || node.userData.osm || isOsm(o) || node.userData.model !== `${o.cat}/${o.item}`) drop(uid);
    }
    syncHidden();
    for (const o of sc.objects) { if (nodes.has(o.uid)) refresh(o); else build(o); }
    wiresSoon();
    if (st.sel && !sc.get(st.sel)) st.sel = null;
    showSel();
    saveSoon();
    paint();
    return true;
  }
  // ↶ ↷ 🗑 ↺ (the app's row, web/shared/steps.js; an older app has none) of ➕ Dodaj, ✏ Uredi, 📋 Seznam; every tool tab has its
  // own at the same place. ↶ ↷ go through the changes of the scene (own); 🗑 lets go of the item and the selected object,
  // the placed ones have »Počisti vse«, which asks
  function setChoices(x) {
    st.cat = x.cat; st.newPack = x.newPack;
    if (x.others !== st.others) setOthers(x.others);
    if (x.shown !== st.shown) setShown(x.shown);
    if (x.handles !== undefined && x.handles !== st.handles) setHandles(x.handles);
    keepPrefs(); paint();
  }
  const steps = host.steps?.({ get: choices, set: setChoices, first: FIRST,
    own: { undo: () => undo(), redo: () => redo(), can: () => ({ undo: !!st.fresh || sc.canUndo, redo: sc.canRedo }) },
    clear: () => { setMode(null); dropFresh(); st.sel = null; showSel(); paint(); }, isClear: () => !st.mode && !st.sel });
  function row(key, points, span) {
    const it = items.get(key);
    if (!it || points.length < 2) return [];
    const pos = rowPositions(points, span || it.span_m || 50, { axis: it.rowAxis });
    const uids = change(() => {
      const made = pos.map((p) => sc.add({ cat: it.cat, item: it.id, E: p.E, N: p.N, heading: p.heading, tex: packTex(it, st.newPack) }));
      if (made.length > 1) sc.addLine(it.id, made.map((o) => o.uid), !!it.wires);
      return made.map((o) => o.uid);
    });
    for (const u of uids) build(sc.get(u));
    wiresSoon();
    paint();
    return uids;
  }
  function setPack(pid) {
    const o = st.sel && sc.get(st.sel), it = o && items.get(`${o.cat}/${o.item}`), k = packOf(it, pid);
    if (!k) return null;
    return edit({ tex: { ...k.tex }, tint: {} });
  }
  function setShown(on) {
    st.shown = !!on;
    keepPrefs();
    for (const n of nodes.values()) n.visible = n.userData.osm ? osmShown() : st.shown;
    for (const w of wiresGroup.children) w.visible = st.shown;
    syncHidden();
    if (st.shown) regroundAll();
    showHandles();
    eng.markDirty();
    paint();
  }
  function clearAll() {                                // the placed objects; buildings of the map have »Ponastavi«
    const list = sc.objects.filter((o) => !isOsm(o) && !o.lock);
    if (!list.length) { isLocked(sc.objects.find((o) => !isOsm(o) && o.lock)); return; }
    if (panel && !confirm(T("clear_ask", { n: list.length }))) return;
    change(() => { for (const o of list) sc.remove(o.uid); });
    for (const o of list) drop(o.uid);
    if (!sc.get(st.sel)) st.sel = null;
    showSel(); wiresSoon(); paint();
  }
  function exportFile() {
    const blob = new Blob([JSON.stringify(sc.toJSON(), null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "predmeti-3d.json" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function importFile() {
    const inp = h("input", { type: "file", accept: ".json,application/json" });
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      if (f.size > 20 * 1048576) { host.toast(T("import_big")); return; }
      let doc = null;
      try { doc = JSON.parse(await f.text()); } catch { /* not JSON */ }
      const tmp = createScene();
      if (!tmp.load(doc)) { host.toast(T("import_bad")); return; }
      change(() => {
        // what is in the scene already (the same object, the same building of the map) is replaced, not doubled
        const held = new Set(sc.objects.filter((o) => o.lock).map((o) => (isOsm(o) ? o.item : o.uid)));       // locked here: stays as it is
        const osm = new Map(tmp.objects.filter((o) => isOsm(o) && !held.has(o.item)).map((o) => [o.item, o.uid]));
        for (const o of [...sc.objects]) if (isOsm(o) && osm.has(o.item) && osm.get(o.item) !== o.uid) { sc.remove(o.uid); drop(o.uid); }
        for (const o of tmp.objects) {
          if (held.has(o.uid) || (isOsm(o) && osm.get(o.item) !== o.uid)) continue;
          const old = sc.get(o.uid);
          if (old) { drop(o.uid); for (const k of ["gone", ...EXTRA]) delete old[k]; Object.assign(old, o, { line: old.line }); }     // its place in a row stays
          else sc.add({ ...o, line: null }).uid = o.uid;
        }
        const rows = [...sc.lines];
        for (const l of tmp.lines) {
          // a row the scene has already, whole or in part: one row of both, so no object and no wire is lost
          let uids = l.uids;
          for (const k of rows) {
            if (!k.uids.some((u) => uids.includes(u))) continue;
            const both = joinRows(k.uids, uids);
            if (both) { uids = both; k.uids = []; } else k.uids = k.uids.filter((u) => !uids.includes(u));
          }
          sc.addLine(l.item, uids, l.wires);
        }
        sc.tidyRows();
      });
      if (st.sel && !sc.get(st.sel)) st.sel = null;
      rebuildAll();
      host.toast(T("import_ok", { n: tmp.objects.length }));
      paint();
    };
    inp.click();
  }
  function flyTo(uid) {
    const node = nodes.get(uid);
    if (node) host.iface?.flyToObject?.(node);
    else { const o = sc.get(uid); if (o) host.iface?.flyTo?.({ e: o.E, n: o.N }); }
  }

  // ------------------------------------------------------------------ the mouse
  const at = (e) => pickGround(eng, view.heightAt, e.clientX, e.clientY);
  function rayOf(e) {
    const rect = eng.canvas.getBoundingClientRect();
    const rc = new Raycaster();
    rc.setFromCamera(new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), eng.camera);
    return rc;
  }
  function hitObject(e, ground = undefined) {          // ground: the point of the ground under the mouse; what is behind it is not hit
    const rc = rayOf(e);
    const c = eng.frame.toEN(eng.camera.position), dist = (p) => Math.hypot(p.E - c.E, p.N - c.N, p.z - c.z);
    // buildings of the map only with the switch on (the scene may have them from before)
    const hits = rc.intersectObjects([...nodes.values()].filter((n) => n.visible && (st.others || !n.userData.osm)), true);
    if (ground && hits.length && dist(ground) < dist(eng.frame.toEN(hits[0].point)) - 1) return null;
    for (const x of hits) { let o = x.object; while (o && !o.userData.uid) o = o.parent; if (o?.userData.uid) return o.userData.uid; }
    return null;
  }
  async function setGhost(key) {
    if (ghost) { root.remove(ghost); ghost.traverse((m) => { if (m.isMesh) m.material.dispose(); }); ghost = null; }
    ghostKey = key;
    const it = key && items.get(key);
    if (!it) return;
    const got = await model(it.url).catch(() => null);
    if (!got || ghostKey !== key) return;
    ghost = got.group.clone();
    ghost.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.45; m.material.depthWrite = false; } });
    ghost.visible = false;
    root.add(ghost);
  }
  function moveGhost(p) {
    if (!ghost) return;
    if (!p) { ghost.visible = false; eng.markDirty(); return; }
    ghost.position.copy(eng.frame.toLocal(p.E, p.N, view.heightAt(p.E, p.N) ?? p.z));
    ghost.visible = true;
    eng.markDirty();
  }
  function drawRowLine(extra) {
    if (rowLine) { root.remove(rowLine); rowLine.geometry.dispose(); rowLine = null; }
    const pts = [...st.rowPts, ...(extra ? [extra] : [])];
    if (pts.length > 1) {
      rowLine = new Line(new BufferGeometry().setFromPoints(pts.map((p) => eng.frame.toLocal(p.E, p.N, (view.heightAt(p.E, p.N) ?? 0) + 2))), selMat);
      rowLine.renderOrder = 10; rowLine.frustumCulled = false;
      root.add(rowLine);
    }
    eng.markDirty();
  }
  function setMode(mode, key = null) {
    st.mode = mode; st.item = key; st.rowPts = [];
    drawRowLine(null);
    setGhost(mode ? key : null);
    eng.canvas.classList.toggle("ur-placing", !!mode);
    paint();
  }
  function endRow() {
    if (st.rowPts.length > 1) {
      const uids = row(st.item, st.rowPts, st.span);
      host.toast(T("row_done", { n: uids.length }));
    }
    setMode(null);
  }
  const onDown = (e) => {
    if (e.button !== 0 || mounted) return;
    const grip = !st.mode && st.sel ? grips?.pick(rayOf(e)) : null;
    if (grip) {
      e.stopPropagation(); e.preventDefault();
      grips.begin(grip, rayOf(e).ray, e.clientX, e.clientY);
      st.drag = { uid: st.sel, grip, mid: middle(sc.get(st.sel)), moved: false, x: e.clientX, y: e.clientY };
      return;
    }
    if (st.mode) {
      const p = at(e);
      if (!p) return;
      e.stopPropagation(); e.preventDefault();
      if (st.mode === "place") { const uid = place(st.item, p.E, p.N); select(uid); st.tab = "add"; paint(); }
      else if (st.mode === "row") {
        const last = st.rowPts[st.rowPts.length - 1];       // a second click at the same place (a double click) ends
        if (last && Math.hypot(last.E - p.E, last.N - p.N) < 1.5) { endRow(); return; }
        st.rowPts.push({ E: p.E, N: p.N });
        drawRowLine(null);
        paint();
      }
      return;
    }
    const uid = hitObject(e) || (st.others && st.shown ? grabBuilding(rayOf(e).ray, at(e)) : null);
    if (!uid) return;
    e.stopPropagation(); e.preventDefault();
    select(uid);
    const o = sc.get(uid), p = at(e);
    if (o && p && !o.lock) st.drag = { uid, dE: o.E - p.E, dN: o.N - p.N, moved: false };
  };
  const onMove = (e) => {
    st.mouse = [e.clientX, e.clientY];
    if (st.drag?.grip) { e.stopPropagation(); dragGrip(e); return; }
    if (st.drag) {
      e.stopPropagation();
      const p = at(e);
      let o = sc.get(st.drag.uid);
      if (!p || !o) return;
      if (!st.drag.moved) { snap(); st.drag.moved = true; o = sc.get(o.uid); }
      sc.update(o.uid, { E: p.E + st.drag.dE, N: p.N + st.drag.dN });
      refresh(o);
      return;
    }
    if (grips && !st.mode && !e.buttons) grips.hover(st.sel ? grips.pick(rayOf(e)) : null);
    if (st.mode === "place") moveGhost(at(e));
    else if (st.mode === "row" && st.rowPts.length) { const p = at(e); if (p) drawRowLine({ E: p.E, N: p.N }); }
  };
  const UNIT = { move: (v) => `${num(v, 2)} m`, turn: (v) => `${num(v)}°`, size: (v) => `${num(v, 2)}×` };
  function dragGrip(e) {
    const d = st.drag;
    let o = sc.get(d.uid);
    if (!o || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3)) return;
    const got = grips.drag(rayOf(e).ray, e.clientX, e.clientY, e.shiftKey);
    if (!got) return;
    if (!d.moved) { snap(); d.moved = true; o = sc.get(d.uid); }
    sc.update(o.uid, got.patch);
    if (got.keepMid) {                                  // the model's zero may stand beside its middle: turned about the middle
      const m = middle(o);
      sc.update(o.uid, { E: o.E + d.mid.E - m.E, N: o.N + d.mid.N - m.N });
    }
    refresh(o);
    const { kind, axis, value } = got.text;
    if (!els.tip) { els.tip = h("div", { class: "ur-tip" }); view.el.append(els.tip); }
    const box = view.el.getBoundingClientRect();
    els.tip.textContent = `${axis === null ? T("all_axes") : "XYZ"[axis]}  ${kind !== "size" && value > 0 ? "+" : ""}${UNIT[kind](value)}`;
    els.tip.style.left = `${e.clientX - box.left + 18}px`; els.tip.style.top = `${e.clientY - box.top - 26}px`;
  }
  // ---- the right button: a short click on an object opens the menu, a drag stays the view's own (controls.js, tools3d.js)
  // other mods add their entries: fapmap3dTools.menu.set(id, (o) => [{id, label, run(), off}] | null), o a copy of the object
  let rdown = null, menu = null;
  const menuMore = ((globalThis.fapmap3dTools ||= { tools: new Map() }).menu ||= new Map());
  const busy = () => ["t3-measuring", "t3-picking"].some((c) => eng.canvas.classList.contains(c));
  const onRDown = (e) => { rdown = e.button === 2 && !busy() ? [e.clientX, e.clientY, performance.now()] : null; };
  const onRUp = (e) => {
    const d = rdown;
    if (e.button !== 2 || !d) return;
    rdown = null;
    if (mounted || !st.shown || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 5 || performance.now() - d[2] > 600) return;
    if (!sc.objects.length && !st.clip && !(panel && st.others)) return;
    const p = at(e);
    let uid = hitObject(e, p);
    if (!uid && panel && st.sel && grips?.pick(rayOf(e))) uid = st.sel;
    if (!uid && panel && st.others) uid = grabBuilding(rayOf(e).ray, p);
    if (!uid && panel && nodes.get(st.sel)?.visible) {   // the hole of a letter: the selected object is meant, if it is not behind the ground
      const ray = rayOf(e).ray, box = new Box3().setFromObject(nodes.get(st.sel)), hit = !box.containsPoint(ray.origin) && ray.intersectBox(box, new Vector3()),
        c = eng.frame.toEN(ray.origin), d = (q) => Math.hypot(q.E - c.E, q.N - c.N, q.z - c.z);
      if (hit && !(p && d(p) < d(eng.frame.toEN(hit)) - 1)) uid = st.sel;
    }
    if (!uid && !(st.clip && p)) return;
    e.fapHandled = true;
    if (st.mode) setMode(null);
    if (uid) { if (!panel) open("edit"); select(uid); }
    openMenu(e.clientX, e.clientY, uid, p);
  };
  function closeMenu() { menu?.remove(); menu = null; window.removeEventListener("pointerdown", offMenu, true); window.removeEventListener("keydown", escMenu, true); }
  const offMenu = (e) => { if (!menu?.contains(e.target)) closeMenu(); };
  const escMenu = (e) => { if (e.key === "Escape") { closeMenu(); e.preventDefault(); e.stopImmediatePropagation(); } };
  function openMenu(x, y, uid, p) {
    closeMenu();
    const o = uid && sc.get(uid), osm = isOsm(o), item = (k, fn, { off = false, key = "" } = {}) =>
      h("button", { type: "button", class: "ur-mi", role: "menuitem", disabled: off, dataset: { do: k }, onclick: () => { closeMenu(); fn(); } }, T(`menu_${k}`), key ? h("kbd", {}, key) : null);
    const pasteAt = () => paste(p.E, p.N);
    menu = h("div", { class: "ur-menu", role: "menu" },
      o ? h("div", { class: "ur-mt" }, (o.lock ? "🔒 " : "") + (o.name || kindName(o))) : null,
      o ? item("edit", () => { st.tab = "edit"; paint(); }) : null,
      o ? item(o.lock ? "unlock" : "lock", () => setLock(uid, !o.lock)) : null,
      o && !osm ? item("duplicate", () => duplicate(), { key: "Ctrl+D" }) : null,
      o && !osm ? item("cut", () => cut(uid), { off: !!o.lock, key: "Ctrl+X" }) : null,
      st.clip && p ? item("paste", pasteAt, { key: "Ctrl+V" }) : null,
      o ? h("div", { class: "ur-mrow" }, h("span", {}, T("mirror")), ...[0, 1, 2].map((i) => {
        const b = h("button", { type: "button", class: "ur-btn", disabled: !!o.lock, title: T(`mirror_${"xyz"[i]}`), dataset: { do: `mirror-${"xyz"[i]}` }, onclick: () => { closeMenu(); mirror(uid, i); } }, "XYZ"[i]);
        b.style.color = AXIS_COLOURS[i];
        return b;
      })) : null,
      ...(o ? [...menuMore.values()].flatMap((fn) => fn({ ...o, tex: { ...o.tex }, tint: { ...o.tint } }) || []) : []).map((x) =>
        h("button", { type: "button", class: "ur-mi", role: "menuitem", disabled: !!x.off, dataset: { do: x.id || "" }, onclick: () => { closeMenu(); x.run(); } }, x.label)),
      osm ? item("reset", () => resetOsm(uid), { off: !!o.lock }) : null,
      o ? item("delete", () => removeObj(uid), { off: !!o.lock, key: "Delete" }) : null);
    menu.addEventListener("contextmenu", (e) => e.preventDefault());
    view.el.append(menu);
    const box = view.el.getBoundingClientRect(), m = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x - box.left, box.width - m.width - 6))}px`;
    menu.style.top = `${Math.max(4, Math.min(y - box.top, box.height - m.height - 6))}px`;
    window.addEventListener("pointerdown", offMenu, true);
    window.addEventListener("keydown", escMenu, true);
  }
  eng.canvas.addEventListener("pointerdown", onRDown, true);
  eng.canvas.addEventListener("pointerup", onRUp, true);
  const onUp = (e) => {
    if (!st.drag || e.button !== 0) return;
    if (st.drag.grip) { grips.end(); els.tip?.remove(); els.tip = null; }
    e.stopPropagation();
    if (st.drag.moved) { saveSoon(); paintEdit(); }
    st.drag = null;
  };
  const onKey = (e) => {
    if (!panel || mounted || !eng.canvas.clientWidth) return;      // 3D is hidden: the keys belong to the open view
    const tag = (e.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const k = e.key, big = e.shiftKey;
    if (k === "Escape" && menu) { closeMenu(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (k === "Escape") { if (st.mode) setMode(null); else select(null); e.stopPropagation(); return; }
    if (k === "Enter" && st.mode === "row") { endRow(); e.stopPropagation(); return; }
    if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "Z")) { undo(); e.preventDefault(); e.stopPropagation(); return; }
    if ((e.ctrlKey || e.metaKey) && (k === "v" || k === "V") && st.clip) {
      const p = st.mouse && pickGround(eng, view.heightAt, ...st.mouse);
      if (p) paste(p.E, p.N);
      e.preventDefault(); e.stopPropagation(); return;
    }
    const o = st.sel && sc.get(st.sel);
    if (!o || o.gone) return;
    const step = big ? 5 : 0.5;
    const moves = { ArrowUp: [0, step], ArrowDown: [0, -step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    let done = true;
    if (moves[k]) edit({ E: o.E + moves[k][0], N: o.N + moves[k][1] }, true);
    else if (k === "q" || k === "Q") edit({ heading: o.heading - (big ? 45 : 5) }, true);
    else if (k === "e" || k === "E") edit({ heading: o.heading + (big ? 45 : 5) }, true);
    else if (k === "PageUp") edit({ dh: o.dh + step }, true);
    else if (k === "PageDown") edit({ dh: o.dh - step }, true);
    else if (k === "Delete") removeObj(o.uid);
    else if ((e.ctrlKey || e.metaKey) && (k === "d" || k === "D")) duplicate();
    else if ((e.ctrlKey || e.metaKey) && (k === "x" || k === "X")) cut();
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  };
  function listen(on) {
    const c = eng.canvas;
    c.removeEventListener("pointerdown", onDown, true);
    c.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("keydown", onKey, true);
    if (on) {
      c.addEventListener("pointerdown", onDown, true);
      c.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("keydown", onKey, true);
    }
  }

  // ------------------------------------------------------------------ the panel
  const btn = (text, onclick, title = null, cls = "ur-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
  const ownTabs = ["add", "edit", "list"];
  // only the tools of »Teren in voda« itself, in this order (user 21. 12.: other mods such as 💥 Udar and 🚆 Vlaki are not
  // part of it and keep their own window)
  const ORDER = ["peskovnik", "gladina", "kaplja", "reka"];
  const extTools = () => ORDER.filter((id) => tools.get(id)?.mount).map((id) => [id, tools.get(id)]);
  let mounted = null;                                  // the id of the tool tab shown in the body
  function unmountTool() { if (mounted) { tools.get(mounted)?.unmount(); mounted = null; } }
  function paintTabs() {
    const all = [...ownTabs.map((k) => [k, T(`tab_${k}`)]), ...extTools().map(([id, x]) => [id, x.label])];
    // one row: the icon above a short word (user 21. 12.: two rows of tabs were hard to read)
    els.tabRow.replaceChildren(...all.map(([tab, label]) => {
      const [ico, ...rest] = String(label).split(" ");
      const b = btn("", () => { st.tab = tab; paint(); }, label, "ur-btn ur-tab" + (st.tab === tab ? " on" : ""));
      b.replaceChildren(h("span", { class: "ur-tab-ico" }, ico), h("span", { class: "ur-tab-nm" }, rest.join(" ") || ico));
      b.dataset.tab = tab;
      return b;
    }));
  }
  function paint() {
    if (!panel) return;
    if (!ownTabs.includes(st.tab) && !(ORDER.includes(st.tab) && tools.get(st.tab)?.mount)) st.tab = "add";   // only its own tools
    paintTabs();
    if (ownTabs.includes(st.tab)) {
      unmountTool();
      els.tab.replaceChildren(st.tab === "add" ? addTab() : st.tab === "edit" ? editTab() : listTab());
      if (els.own.parentNode !== els.body) els.body.replaceChildren(els.own);
      steps?.note();
    } else if (mounted !== st.tab) {                    // a tool's own panel inside ours (mounted once)
      unmountTool();
      mounted = st.tab;                                 // before setMode: it paints again
      if (st.mode) setMode(null);
      const holder = h("div", { class: "ur-tool" });
      els.body.replaceChildren(holder);
      tools.get(st.tab).mount(holder);
    }
    els.msg.textContent = st.mode === "place" ? T("hint_place", { name: items.get(st.item)?.name || "" })
      : st.mode === "row" ? T("hint_row", { name: items.get(st.item)?.name || "", n: st.rowPts.length }) : "";
    paintFoot();
    showHandles();
  }
  // alone after a save: the tab is not built anew while somebody types in it
  function paintFoot() {
    if (!panel) return;
    const nOsm = sc.objects.filter(isOsm).length;
    els.foot.textContent = (st.unread ? T("unread") + " " : st.saved ? "" : T("not_saved") + " ") + T("count", { n: sc.objects.length - nOsm })
      + (nOsm ? " " + T("osm_count", { n: nOsm }) : "");
  }
  // the tab is built anew: the number field one stands in keeps the focus and what was typed into it meanwhile
  let anew = false, sliding = false;                   // sliding: a slider or a colour is being dragged, it must stay the same element
  const paintEdit = () => {
    if (!panel || st.tab !== "edit") return;
    if (sliding) {
      const o = sc.get(st.sel);
      for (const f of o ? els.tab.querySelectorAll("[data-num]") : []) if (["heading", "dh", "scale"].includes(f.dataset.num)) f.value = f.defaultValue = num(o[f.dataset.num], 3);
      return;
    }
    const was = document.activeElement, k = was?.dataset?.num, all = k && was.selectionStart === 0 && was.selectionEnd === was.value.length;
    anew = true;
    try { paint(); } finally { anew = false; }
    const f = k && els.tab.querySelector(`[data-num="${k}"]`);
    if (!f) return;
    f.focus();
    if (all) { f.select(); return; }
    f.value = was.value;
    f.setSelectionRange(was.selectionStart, was.selectionEnd);
  };

  // no object is on: the packs of objects that are here, each switched on with one click (28. 12. 2026: »Namesti Predmeti 3D« named a mod that 🧩 Modi does not list)
  let turning = false;
  function packBox() {
    if (!mods) askMods();
    const packs = [...(mods?.values() || [])].filter((r) => String(r.id).startsWith("paket-predmeti-") && r.ships !== "shelf" && r.enabled === false);
    return h("div", { class: "ur-note" }, T(!mods ? "loading" : packs.length ? "no_catalog" : "no_packs"),
      h("div", { class: "ur-rowflex" }, packs.map((r) => btn(`${r.icon || "📦"} ${T("pack_on", { name: r.name || r.id })}`, () => packOn(r), null, "ur-btn ur-main"))));
  }
  async function packOn(row) {
    if (turning) return;
    turning = true; paint();
    try { await (await import("/shared/modswitch.js")).switchMod(host.api, row, true, { rows: [...mods.values()] }); }
    catch (err) { host.toast?.(String(err?.message || err)); }
    // its catalogue is offered a moment later (parts.js)
    setTimeout(() => { turning = false; mods = null; modsTurn++; if (st.tab === "add" && !items.size) paint(); }, 2500);
  }

  function addTab() {
    const list = [...items.values()];
    if (!list.length) return cats.size || turning ? h("div", { class: "ur-note" }, T("loading")) : packBox();
    const groups = [...new Set(list.map((i) => i.category))];
    if (st.cat && !groups.includes(st.cat)) st.cat = "";
    const q = st.q.trim().toLowerCase();
    const shown = list.filter((i) => (!st.cat || i.category === st.cat)
      && (!q || (i.glyph ? i.glyph.toLowerCase() === q || (q.length > 1 && i.name.toLowerCase().includes(q)) : i.name.toLowerCase().includes(q))));
    const search = h("input", { class: "ur-input", type: "search", placeholder: T("search"), value: st.q,
      oninput: () => { st.q = search.value; const pos = search.selectionStart; paint(); const s = els.body.querySelector("input[type=search]"); s?.focus(); s?.setSelectionRange(pos, pos); } });
    const catSel = h("select", { class: "ur-input", onchange: () => { st.cat = catSel.value; keepPrefs(); paint(); } },
      h("option", { value: "" }, T("all")), ...groups.map((g) => h("option", { value: g, selected: g === st.cat }, g)));
    // letters, digits and symbols: small tiles with the sign itself, by their groups
    const signs = groups.map((g) => [g, shown.filter((i) => i.glyph && i.category === g)]).filter(([, l]) => l.length).map(([g, l]) => h("div", {},
      h("div", { class: "ur-lab" }, g), h("div", { class: "ur-signs" }, ...l.map((it) => {
        const on = st.item === it.key && st.mode === "place";
        return h("button", { class: "ur-sign" + (on ? " on" : ""), type: "button", "aria-label": it.name, dataset: { item: it.id },
          title: it.name + (it.size_m ? ` (${num(it.size_m[0])} × ${num(it.size_m[1])} m)` : ""), onclick: () => setMode(on ? null : "place", it.key) }, it.glyph);
      }))));
    const grid = h("div", { class: "ur-grid" }, ...shown.filter((i) => !i.glyph).map((it) => {
      const size = it.size_m ? `${num(it.size_m[0])} × ${num(it.size_m[2])} m, ${num(it.size_m[1])} m` : "";
      const on = st.item === it.key && st.mode === "place";
      return h("div", { class: "ur-item" + (on ? " on" : ""), title: it.desc },
        h("button", { class: "ur-pick", type: "button", onclick: () => setMode(on ? null : "place", it.key) },
          h("span", { class: "ur-ico" }, it.icon), h("span", { class: "ur-nm" }, it.name), h("span", { class: "ur-sz" }, size)),
        it.span_m ? btn("⚡", () => { st.span = it.span_m; setMode(st.mode === "row" && st.item === it.key ? null : "row", it.key); }, T("row_title", { m: it.span_m }),
          "ur-btn ur-row" + (st.mode === "row" && st.item === it.key ? " on" : "")) : null);
    }));
    const packSel = h("select", { class: "ur-input", title: T("new_pack_title"), onchange: () => { st.newPack = packSel.value; keepPrefs(); } },
      ...[["klasicno", T("pack_klasicno")], ["staro", T("pack_staro")], ["sodobno", T("pack_sodobno")]]
        .map(([v, nm]) => h("option", { value: v, selected: v === st.newPack }, nm)));
    const parts = [h("div", { class: "ur-rowflex" }, catSel, search),
      h("div", { class: "ur-rowflex" }, h("span", { class: "ur-lab" }, T("new_pack")), packSel), grid, ...signs];
    if (st.mode === "row") {
      const span = h("input", { class: "ur-input ur-small", type: "number", min: "2", max: "1000", step: "1", value: String(st.span || 50),
        onchange: () => { st.span = Math.max(2, Math.min(1000, +span.value || 50)); } });
      parts.push(h("div", { class: "ur-rowflex" }, h("label", { class: "ur-lab" }, T("span")), span, btn(T("row_end"), () => endRow(), null, "ur-btn ur-main"),
        btn(T("cancel"), () => setMode(null))));
    }
    return h("div", {}, ...parts);
  }

  function slider(label, value, min, max, step, fmt, onInput, extra = []) {
    const out = h("span", { class: "ur-val" }, fmt(value));
    const r = h("input", { type: "range", class: "ur-range", min: String(min), max: String(max), step: String(step), value: String(value),
      oninput: () => { sliding = true; out.textContent = fmt(+r.value); onInput(+r.value); }, onchange: () => { sliding = false; paintEdit(); } });
    return h("div", { class: "ur-field" }, h("label", { class: "ur-lab" }, label), h("div", { class: "ur-rowflex" }, r, out, ...extra));
  }
  function othersSwitch() {
    if (!bld()) return null;                            // a core without the API for buildings (before 21. 12. 2026)
    const box = h("input", { type: "checkbox", checked: st.others, onchange: () => setOthers(box.checked) });
    return h("label", { class: "ur-check", title: T("others_title") }, box, T("others"));
  }
  // which handles there are, and the exact numbers: place, turn, size, each along X, Y, Z
  function handleRow() {
    return h("div", { class: "ur-rowflex" }, h("span", { class: "ur-lab ur-inl" }, T("handles")), ...["p", "v", "m"].map((k) => {
      const b = btn(T(`handles_${k}`), () => setHandles(st.handles.includes(k) ? st.handles.replace(k, "") : st.handles + k), T("handles_title"), "ur-btn" + (st.handles.includes(k) ? " on" : ""));
      b.dataset.do = `handles-${k}`;
      return b;
    }));
  }
  function numbers(o) {
    const field = (k, value, step, min, max, patch) => {
      const text = num(value, 3), read = (t) => (/^\s*[-+]?(\d+[.,]?\d*|[.,]\d+)\s*$/.test(t) ? parseFloat(t.replace(",", ".")) : NaN);
      let had = text;
      const done = () => {
        if (anew || f.value === had) return;              // the tab is only built anew, or nothing was changed
        const v = read(had = f.value);
        // after the focus went on to the next field
        setTimeout(() => {
          if (Number.isFinite(v) && sc.get(o.uid) && st.sel === o.uid) edit(patch(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)))); else paintEdit();
        }, 0);
      };
      const f = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", class: "ur-input ur-num", value: text, dataset: { num: k }, onchange: done, onblur: done,
        onkeydown: (e) => {
          if (e.key === "Enter") f.blur();
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          f.value = num((read(f.value) || 0) + (e.key === "ArrowUp" ? step : -step), 3);
          done();
        } });
      f.flush = () => { const v = read(f.value); if (f.value !== had && Number.isFinite(v)) { had = f.value; edit(patch(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)))); } };
      return f;
    };
    const own = (k) => field(k, Math.abs(o[k] || 1), 0.1, 0.05, 20, (v) => ({ [k]: o[k] < 0 ? -v : v }));
    const head = (i) => { const e = h("b", {}, "XYZ"[i]); e.style.color = AXIS_COLOURS[i]; return e; };
    const flip = h("div", { class: "ur-rowflex" }, h("span", { class: "ur-lab ur-inl" }, T("mirror")), ...SIZES.map((k, i) => {
      const b = btn("XYZ"[i], () => mirror(o.uid, i), T(`mirror_${"xyz"[i]}`), "ur-btn" + (o[k] < 0 ? " on" : ""));
      b.dataset.do = `flip-${"xyz"[i]}`;
      return b;
    }), btn(T("straight"), () => edit({ rx: 0, ry: 0, sx: 1, sy: 1, sz: 1 }), T("straight_title")));
    const b = boxes.get(o.uid), s = o.scale || 1, now = b && [(b.max.x - b.min.x) * Math.abs(o.sx || 1), (b.max.z - b.min.z) * Math.abs(o.sy || 1), (b.max.y - b.min.y) * Math.abs(o.sz || 1)];
    return h("div", { class: "ur-field" }, h("div", { class: "ur-nums" }, h("span", {}), head(0), head(1), head(2),
      h("span", { class: "ur-lab" }, T("num_place")), field("E", o.E, 0.5, null, null, (v) => ({ E: v })), field("N", o.N, 0.5, null, null, (v) => ({ N: v })), field("dh", o.dh, 0.1, null, null, (v) => ({ dh: v })),
      h("span", { class: "ur-lab" }, T("num_turn")), field("rx", o.rx || 0, 5, null, null, (v) => ({ rx: v })), field("ry", o.ry || 0, 5, null, null, (v) => ({ ry: v })), field("heading", o.heading, 5, null, null, (v) => ({ heading: v })),
      h("span", { class: "ur-lab" }, T("num_size")), own("sx"), own("sy"), own("sz"),
      h("span", { class: "ur-lab" }, T("num_all")), field("scale", s, 0.1, 0.05, 20, (v) => ({ scale: v }))),
      now ? h("div", { class: "ur-muted" }, T("num_metres", { x: num(now[0] * s, 2), y: num(now[1] * s, 2), z: num(now[2] * s, 2) })) : null,
      flip,
      b && (o.rx || o.ry) ? h("div", { class: "ur-rowflex" }, btn(T("on_ground"), () => edit({ dh: restDh(o, b) }), T("on_ground_title"))) : null);
  }
  const shape = (o) => [o.lock ? h("div", { class: "ur-msg" }, T("locked_note")) : handleRow(), held(o, numbers(o),
      slider(T("heading"), Math.round(o.heading), 0, 359, 1, (v) => `${Math.round(v)}°`, (v) => edit({ heading: v }, true),
        [btn("↺15", () => edit({ heading: o.heading - 15 })), btn("↻15", () => edit({ heading: o.heading + 15 }))]),
      slider(T("height"), o.dh, -10, 60, 0.1, (v) => `${num(v)} m`, (v) => edit({ dh: v }, true), [btn("0", () => edit({ dh: 0 }))]),
      slider(T("scale"), o.scale, 0.1, 5, 0.05, (v) => `${num(v, 2)}×`, (v) => edit({ scale: v }, true), [btn("1:1", () => edit({ scale: 1 }))]))];
  const lockBtn = (o) => { const b = btn(T(o.lock ? "menu_unlock" : "menu_lock"), () => setLock(o.uid, !o.lock), T("lock_title"), "ur-btn" + (o.lock ? " on" : "")); b.dataset.do = "lock"; return b; };
  // what a locked object keeps is shown, but not changed
  const held = (o, ...list) => h("fieldset", { class: "ur-held", disabled: !!o.lock }, ...list);
  function osmTab(o) {
    const node = nodes.get(o.uid), H = node?.userData.H;
    const name = h("input", { class: "ur-input", value: o.name, placeholder: T("osm_name"), maxlength: "80",
      onchange: () => edit({ name: name.value.slice(0, 80) }) });
    const head = [othersSwitch(),
      h("div", { class: "ur-title" }, h("span", { class: "ur-ico" }, o.gone ? "🏚" : "🏠"),
        h("b", {}, (o.name || T("osm_name")) + (o.gone ? " " + T("osm_gone") : ""))),
      h("div", { class: "ur-muted" }, T("where", { e: Math.round(o.E), n: Math.round(o.N), h: H !== undefined ? num(H) : "?" })),
      h("div", { class: "ur-rowflex" }, steps ? null : btn(T("undo"), () => undo(), null, "ur-btn"), btn(T("fly"), () => flyTo(o.uid)),
        btn(T("osm_reset"), () => resetOsm(o.uid), T("osm_reset_title")), o.gone ? null : lockBtn(o),
        o.gone ? null : btn(T("delete"), () => removeObj(o.uid), null, "ur-btn ur-del"))];
    if (o.gone) return h("div", {}, ...head, h("p", { class: "ur-help" }, T("osm_gone_help")));
    if (!node) head.push(h("div", { class: "ur-muted" }, T("loading")));
    return h("div", {}, ...head,
      h("div", { class: "ur-field" }, h("label", { class: "ur-lab" }, T("name")), name),
      ...shape(o),
      h("p", { class: "ur-help" }, T("osm_help")));
  }
  function editTab() {
    const o = st.sel && sc.get(st.sel);
    if (!o) return h("div", {}, othersSwitch(), h("div", { class: "ur-note" }, T(st.others ? "no_selection_others" : "no_selection")));
    if (isOsm(o)) return osmTab(o);
    const it = items.get(`${o.cat}/${o.item}`), lack = lackOf(o);
    const name = h("input", { class: "ur-input", value: o.name, placeholder: kindName(o), maxlength: "80",
      onchange: () => edit({ name: name.value.slice(0, 80) }) });
    const node = nodes.get(o.uid);
    const slotIds = [];
    node?.traverse((m) => { if (m.isMesh && !slotIds.includes(m.userData.slot)) slotIds.push(m.userData.slot); });
    const known = slotsOf(it);
    const texList = [...textures.values()];
    const slotRows = slotIds.map((sl) => {
      const cur = texOf(o, sl);
      const kind = sl === "les_brun" ? "les" : sl;
      const sorted = [...texList.filter((t) => t.for === kind), ...texList.filter((t) => t.for !== kind)];
      const sel = h("select", { class: "ur-input ur-tex", onchange: () => edit({ tex: { ...o.tex, [sl]: sel.value || null } }) },
        h("option", { value: "", selected: !cur }, T("no_texture")),
        ...sorted.map((t) => h("option", { value: t.id, selected: t.id === cur }, t.name)));
      const col = h("input", { type: "color", class: "ur-color", value: o.tint?.[sl] || "#ffffff", title: T("colour"),
        oninput: () => { sliding = true; edit({ tint: { ...o.tint, [sl]: col.value } }, true); }, onchange: () => { sliding = false; paintEdit(); } });
      const reset = btn("↺", () => { const tint = { ...o.tint }, tex = { ...o.tex }; delete tint[sl]; delete tex[sl]; edit({ tint, tex }); }, T("slot_reset"));
      return h("div", { class: "ur-slot" }, h("span", { class: "ur-slotname" }, known.get(sl)?.name || sl), sel, col, reset);
    });
    const H = node?.userData.H;
    return h("div", {}, othersSwitch(),
      h("div", { class: "ur-title" }, h("span", { class: "ur-ico" }, iconOf(o)), h("b", {}, o.name || kindName(o))),
      lack ? lackText(o, lack) : null,
      h("div", { class: "ur-muted" }, T("where", { e: Math.round(o.E), n: Math.round(o.N), h: H !== undefined ? num(H) : "?" })
        + (o.line ? " · " + T("in_row") : "")),
      h("div", { class: "ur-rowflex" }, steps ? null : btn(T("undo"), () => undo(), null, "ur-btn"), btn(T("fly"), () => flyTo(o.uid)),
        btn(T("duplicate"), () => duplicate()), btn(T("menu_cut"), () => cut(o.uid)), lockBtn(o), btn(T("delete"), () => removeObj(o.uid), null, "ur-btn ur-del")),
      h("div", { class: "ur-field" }, h("label", { class: "ur-lab" }, T("name")), name),
      ...shape(o),
      it?.packs?.length ? h("label", { class: "ur-lab" }, T("packs")) : null,
      it?.packs?.length ? h("div", { class: "ur-rowflex" }, ...it.packs.map((k) =>
        btn(k.name, () => setPack(k.id), T("pack_title"), "ur-btn" + (packNow(o) === k.id ? " on" : "")))) : null,
      lack ? null : h("label", { class: "ur-lab" }, T("parts")),
      lack ? null : slotRows.length ? h("div", {}, ...slotRows) : h("div", { class: "ur-muted" }, T("loading")),
      h("p", { class: "ur-help" }, T("help_edit")));
  }

  function listTab() {
    const shown = h("input", { type: "checkbox", checked: st.shown, onchange: () => setShown(shown.checked) });
    const rows = sc.objects.map((o) => {
      const lack = lackOf(o), nm = (o.name || kindName(o)) + (isOsm(o) && o.gone ? " " + T("osm_gone") : "");
      return h("div", { class: "ur-li" + (st.sel === o.uid ? " on" : ""), onclick: () => { select(o.uid); flyTo(o.uid); } },
        h("span", { class: "ur-ico" }, iconOf(o)),
        h("span", { class: "ur-nm" }, nm, lack ? h("span", { class: "ur-away" }, T(`away_${lack}_tag`)) : null),
        o.lock || o.line ? h("span", { class: "ur-tag" }, (o.lock ? "🔒" : "") + (o.line ? "⚡" : "")) : null,
        h("span", { class: "ur-sz" }, `${Math.round(o.E)}, ${Math.round(o.N)}`));
    });
    return h("div", {},
      h("div", { class: "ur-rowflex" }, h("label", { class: "ur-check" }, shown, T("shown"))),
      h("div", { class: "ur-list" }, ...(rows.length ? rows : [h("div", { class: "ur-note" }, T("empty"))])),
      h("div", { class: "ur-rowflex" }, steps ? null : btn(T("undo"), () => undo()), btn(T("export"), () => exportFile()), btn(T("import"), () => importFile()),
        btn(T("clear"), () => clearAll(), null, "ur-btn ur-del")),
      sc.objects.some(isOsm) ? h("div", { class: "ur-rowflex" }, btn(T("osm_reset_all"), () => resetAllOsm(), T("osm_reset_title"))) : null,
      h("p", { class: "ur-help" }, T("help_list")));
  }

  function buildPanel() {
    els.tabRow = h("div", { class: "ur-rowflex ur-tabs" });
    els.body = h("div", { class: "ur-body" });
    els.tab = h("div", {});
    els.own = h("div", { class: "ur-own" }, els.tab);          // the three own tabs under their row of steps
    els.msg = h("div", { class: "ur-msg" });
    els.foot = h("div", { class: "ur-muted" });
    panel = h("div", { class: "ur-panel" },
      h("div", { class: "ur-head" }, h("b", {}, T("title")), btn("✕", () => close(), T("close"), "ur-btn ur-x")),
      els.tabRow,
      els.msg, els.body, els.foot);
    steps?.into(els.own);
    paint();
    return panel;
  }

  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "urejevalnik-3d") close(); }, { signal: host.signal });
  function open(tab = null) {
    if (tab) st.tab = tab;
    if (panel) { paint(); return; }
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "urejevalnik-3d" }));
    view.el.append(buildPanel());
    listen(true);
  }
  function close() {
    closeMenu();                                       // »Prilepi sem« is there without the panel too
    if (!panel) return;
    flushField();
    setMode(null);
    if (st.drag?.moved) saveSoon();
    st.drag = null; grips?.end();
    listen(false);
    dropFresh();
    els.tip?.remove();
    st.sel = null; showSel();                          // not select(): it paints, and a paint would mount the tool again
    unmountTool();
    panel.remove(); panel = null; els = {};
  }

  const tools = (globalThis.fapmap3dTools ||= { tools: new Map() }).tools;
  tools.set("urejevalnik-3d", { paint: paintObject, unpaint: (uid) => editOf(uid, { paint: null }), open: (tab) => open(tab), close: () => close(), toggle: (tab) => (panel && (!tab || st.tab === tab) ? close() : open(tab)) });
  // the mod is switched off: what waits is saved, the scene comes back when it is on again
  host.own?.(() => {
    clearInterval(groundT); close(); tools.delete("urejevalnik-3d");
    joined.then(() => keep.flush());
    clearTimeout(startTimer); eng.canvas.removeEventListener("pointerdown", onRDown, true); eng.canvas.removeEventListener("pointerup", onRUp, true);
    grips?.dispose(); grips = null;
    window.removeEventListener("fapmap:risalnik", onPainter); painter()?.on.delete(repaint);
    reg.on.delete(onCatalog); reg.off.delete(dropCatalog);
    for (const uid of [...nodes.keys()]) drop(uid);
    for (const id of hiddenNow) bld()?.hide(id, false);            // the buildings of the map stand again as they were
    hiddenNow.clear();
    for (const t of texCache.values()) t.dispose();
  });

  // the scene and the panel's choices of the last time come back (keep.js); what was placed before they arrived stays
  const joined = keep.load(() => { st.unread = true; paint(); }).then(({ scene, prefs }) => {
    st.unread = false;
    if (typeof prefs.cat === "string") st.cat = prefs.cat;
    if (typeof prefs.newPack === "string") st.newPack = prefs.newPack;
    st.shown = prefs.shown !== false;
    st.others = prefs.others === true;
    if ("handles" in prefs) st.handles = okHandles(prefs.handles);
    if (scene && sc.load(sc.objects.length ? mergeDocs(scene, sc.toJSON()) : scene)) rebuildSoon();
    paint();
  });
  ready.push(joined);

  return {
    open, close, toggle: (tab) => (panel ? close() : open(tab)), tab: () => st.tab,
    place, select, edit, row, undo, redo, pack: setPack, packNow: (uid) => { const o = sc.get(uid); return o ? packNow(o) : null; },
    newPack: (pid) => { st.newPack = pid; }, remove: removeObj, duplicate, shown: setShown, scene: sc,
    others: setOthers, grab: (ray) => { const uid = grabBuilding(ray); if (uid) select(uid); return uid; }, reset: resetOsm,
    paint: paintObject, lock: setLock, cut, paste, mirror, handles: () => grips,
    ready: async () => { await Promise.all(ready); settle(); await Promise.all([...models.values()]).catch(() => null); settle(); },
    catalog: () => [...items.values()].map((i) => ({ key: i.key, name: i.name, category: i.category, span_m: i.span_m, slots: i.slots })),
    state: () => (settle(), { open: !!panel, tab: st.tab, mode: st.mode, sel: st.sel, shown: st.shown, others: st.others, objects: sc.objects.length,
      hidden: [...hiddenNow],
      lines: sc.lines.length, wires: wiresGroup.children.length, nodes: nodes.size, items: items.size, textures: textures.size,
      heights: sc.objects.map((o) => nodes.get(o.uid)?.userData.H ?? null) }),
  };
}
