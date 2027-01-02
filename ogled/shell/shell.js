// The shell: top bar, view switching, placeholders for views not built yet, update bar.
// Opens the view from ?view=<id> (one view only, like the named exes) or #<id>, else "map".
// The active UI theme mod (🧩 Modi, "videz") is applied at the start and again after every mod change
// (bus "workshop:installed"): web/library/theme.js, only allow-listed colours and a font size. Subscribed mods update
// themselves 20 s after the start and every 30 minutes (web/library/autoupdate.js).
// The "i" button (and bus "view:open" {view: "info"}, and #info / #viri at the start) opens the info window as a
// modal dialog over the current view (web/shell/info.js); only ?view=info shows it as a page of its own.
// Switching views hides the old view at once, even while the new one is still loading, and a view is mounted
// only once even when it is asked for again during its mount (user report 2026-12-11: a second "i" left an
// orphaned, see-through copy over every tab).
// The views are a pill (user direction 2026-12-11, as the search bubble of FAP MAP 2.0): in Zemljevid and Slovenija 3D
// it floats over the top of the view and the views button of the right column shows / hides it (settings.ui.pillHidden,
// web/shell/fab.js); the other views (no button column) keep it in a slim strip on top, always shown. The look of the
// whole app (see-through, blur, neon underglow; settings.ui.look) is applied here: web/shell/look.js, as is the size of the
// text and the whole interface (settings.ui.textSize, the button Aa): web/shell/uisize.js.
// Extensions (code mods, docs/EXTENSIONS.md) add their views before the first view opens, and later when a mod is
// switched on; a mod switched off takes them away (setViewHost, web/shared/extensions.js).

import { bus } from "../shared/bus.js";
import { state } from "../shared/state.js";
import { api } from "../shared/api.js";
import { loadTexts, t, has } from "../shared/texts.js";
import { extensionViews, extensionsError, attachHooks, scopeOf, setViewHost } from "../shared/extensions.js";
import { scopedBase } from "../shared/modscope.js";
import { VIEWS, VIEW_IDS, addViews, removeViews } from "./views.js";
import { barState, camShown, camTop } from "./viewbars.js";
import { h, clear } from "./dom.js";
import { loadTheme } from "../library/theme.js";
import { showLine, start as startModUpdates } from "../library/autoupdate.js";
import { startAccount } from "../shared/racun.js";
import { startPacks } from "../shared/terrainpacks.js";
import { openInfo } from "./info.js";
import { fitPhone, phoneRoad, seedFirst, settleFirst, guideWaits } from "./firststate.js";
import { startPhone } from "./phone.js";
import { openTour } from "./guide.js";
import { startF11 } from "./f11.js";
import { onUpdate, openUpdate, startUpdates, updateNow, versionName } from "./update.js";
import { fabs } from "./fab.js";
import { startSelecting } from "./selecting.js";
import { applyLook } from "./look.js";
import { openWindows, startWindows } from "./windows.js";
import { applySize, sizeButton } from "./uisize.js";
import { bindWords } from "../shared/markinfo.js";

const mounted = new Map();          // view id -> {el, mod}
const mounting = new Map();         // view id -> promise of {el, mod} while its module loads and mounts
let current = null;
let wanted = null;                  // the view asked for last: a slow mount that finishes later must not win
let soloMode = false;
const FLOAT_VIEWS = new Set(["map", "3d"]);     // views with a button column: the pill floats there and can be hidden

function viewFromUrl() {
  const q = new URLSearchParams(location.search).get("view");
  if (q && VIEW_IDS.includes(q)) return { view: q, solo: true };
  const hash = location.hash.slice(1);
  return { view: VIEW_IDS.includes(hash) ? hash : "map", solo: false };
}

function topBar(solo, soloView) {
  const bar = document.getElementById("topbar");
  clear(bar);
  bar.append(h("div", { class: "brand" }, t("app.title"), h("span", { class: "sub" }, t("app.subtitle"))));
  const nav = h("nav", { class: "views view-pill", "aria-label": "Pogledi" });
  const { hidden } = barState(state.get("settings").ui, "views");
  for (const v of VIEWS) {
    if (v.id === "info") continue;
    if (solo && v.id !== soloView) continue;
    if (!solo && hidden.has(v.id) && v.id !== "map") continue;
    nav.append(h("button", { class: "view-btn", dataset: { view: v.id }, type: "button",
      onclick: () => bus.emit("view:open", { view: v.id }) }, viewName(v), v.ext ? h("i", { class: "view-mod", title: t("views.from_mod") }, "MOD") : ""));
  }
  nav.append(h("span", { class: "pill-sep", "aria-hidden": "true" }));
  // in Zemljevid and Slovenija 3D it stands in the button column (fab.js)
  if (!(solo && FLOAT_VIEWS.has(soloView))) nav.append(sizeButton({ state, t, cls: "info-btn pill-aa" }));
  nav.append(h("button", { class: "info-btn", dataset: { view: "info" }, type: "button", title: t("views.info_title"),
    "aria-label": t("views.info_title"), "aria-haspopup": "dialog",
    onclick: () => bus.emit("view:open", { view: "info" }) }, t("views.info")));
  bar.append(nav);
}

export function viewName(v) {
  return has(`views.${v.id}`) ? t(`views.${v.id}`) : (v.label || v.id);
}

// floating pill (map, 3D) or the slim strip (the other views and the one-view exes); hidden only when floating
function applyPill(viewId = wanted || current) {
  const ui = state.get("settings").ui || {};
  const floating = !soloMode && FLOAT_VIEWS.has(viewId);
  document.body.classList.toggle("pill-float", floating);
  document.body.classList.toggle("pill-off", floating && barState(ui, "views").off);
  document.body.classList.toggle("no-f11", !!ui.f11Hidden);          // ⚙ Nastavitve → Na zaslonu (uisettings.js)
  document.body.classList.toggle("no-coords", !!ui.coordsHidden);
  document.body.classList.toggle("cam-top", viewId === "3d" && camTop(ui) && camShown(ui));      // what stands under the views moves down
}

function placeholder(v) {
  return h("div", { class: "placeholder" },
    h("h1", {}, t("placeholder.title", { view: viewName(v) })),
    h("p", {}, t("placeholder.text", { phase: v.phase })),
    h("p", { class: "muted" }, t("placeholder.phase_note")));
}

async function mountView(v) {
  const main = document.getElementById("views");
  const el = h("section", { class: "view", id: `view-${v.id}`, dataset: { view: v.id } });
  // loaded in the background (view:prepare): not seen over the shown view, but it keeps its size (Leaflet measures it at its start)
  if (wanted !== v.id) el.style.visibility = "hidden";
  main.append(el);
  let mod = null;
  if (v.module) {
    try {
      mod = await import(v.module);
      const scope = v.ext && scopeOf(v.ext);              // a mod's view: what it registers goes with the mod
      await mod.mount(el, { bus, state, api, ...(scope ? scopedBase({ bus, state, api }, scope) : {}) });
    } catch (err) {
      console.error(`view ${v.id} failed to load`, err);
      el.append(h("div", { class: "placeholder", role: "alert", style: "position:relative;z-index:1000" },
        h("p", { class: "error" }, t("placeholder.failed", { view: viewName(v), error: String(err?.message || err) })),
        h("button", { type: "button", class: "b-btn", onclick: () => location.reload() }, t("placeholder.retry"))));
    }
  } else {
    el.append(placeholder(v));
  }
  const m = { el, mod };
  mounted.set(v.id, m);
  mounting.delete(v.id);
  el.style.visibility = "";
  if (wanted !== v.id) {              // the user moved on while this view loaded (user report 2026-12-11: 3D lagging
    el.hidden = true;                 // under the map): keep it hidden and stopped
    if (mod && typeof mod.hide === "function") mod.hide();
  }
  return m;
}

async function show(viewId) {
  const v = VIEWS.find((x) => x.id === viewId);
  if (!v) return;
  const main = document.getElementById("views");
  wanted = viewId;
  applyPill(viewId);
  // every other view goes at once: a view still mounting, and the one shown so far (a slow mount must not leave it
  // on screen under or over the new one)
  for (const el of main.querySelectorAll(":scope > section.view")) {
    if (el.dataset.view === viewId) el.style.visibility = "";      // was being loaded in the background
    if (el.dataset.view !== viewId && !mounted.has(el.dataset.view)) el.hidden = true;
  }
  for (const [id, m] of mounted) {
    if (id !== viewId && !m.el.hidden) {
      m.el.hidden = true;
      if (m.mod && typeof m.mod.hide === "function") m.mod.hide();
    }
  }
  let m = mounted.get(viewId);
  if (!m) {
    if (!mounting.has(viewId)) mounting.set(viewId, mountView(v));
    m = await mounting.get(viewId);
    if (wanted !== viewId) return;
  }
  if (m.el.hidden) {
    m.el.hidden = false;
    if (m.mod && typeof m.mod.show === "function") m.mod.show();
  }
  current = viewId;
  markActive();
  state.setView(viewId);
  document.title = `${viewId === "info" ? t("views.info_title") : viewName(VIEWS.find((x) => x.id === viewId) || { id: viewId })} – ${t("app.title")}`;
}

function markActive() {
  for (const b of document.querySelectorAll("#topbar [data-view]")) {
    b.classList.toggle("active", b.dataset.view === current);
    b.setAttribute("aria-pressed", String(b.dataset.view === current));
  }
}

// The bar of /api/core/update (shell/update.js; SPEC G: "A green bar announces a new version. Messages show once."): a version
// closed with ✕ stays closed until a newer one comes; each manifest message is shown once (its id is remembered in
// /api/store/ui/updates = {closed: version, messages: [ids]}). Fixed after the code review of 2026-12-13 (messages were
// never shown and the bar came back every 30 min).
const UPDATES_KEY = "/api/store/ui/updates";
let updatesSeen = null;

async function updateBar() {
  const u = updateNow();
  if (!u) return;
  if (!updatesSeen) {                          // not read: asked at the next check, never written over
    try { updatesSeen = (await api.get(`${UPDATES_KEY}?missing=null`)) || {}; } catch { return; }
  }
  const save = () => api.put(UPDATES_KEY, updatesSeen).catch(() => {});
  const seen = new Set(updatesSeen.messages || []), name = (x) => x.id || x.version;
  const messages = (u.messages || []).filter((m) => m && m.id && !seen.has(m.id));
  const update = u.update && name(u.update) !== updatesSeen.closed ? u.update : null;
  const bar = document.getElementById("updatebar");
  const room = (px) => document.documentElement.style.setProperty("--updatebar-h", px);   // the floating pill moves below
  if (!update && !messages.length) {
    if (bar.dataset.version) { bar.hidden = true; delete bar.dataset.version; room("0px"); }      // it is no longer waiting
    return;
  }
  if (update && bar.dataset.version === name(update) && !messages.length) return;            // it stands there already
  clear(bar);
  if (update) {
    bar.dataset.version = name(update);
    bar.append(h("span", {}, "⬆ ", h("b", {}, t("update.available", { version: versionName(update) }))));
    if (update.made || update.download) bar.append(h("button", { type: "button", class: "up-go", onclick: openUpdate }, t(update.made || u.self?.ready ? "update.install" : "update.download")));
  }
  for (const m of messages) bar.append(h("span", { class: "update-msg" }, m.text));
  if (messages.length) {                       // shown = seen: it does not come back at the next check
    updatesSeen.messages = [...seen, ...messages.map((m) => m.id)].slice(-200);
    save();
  }
  bar.append(h("button", { type: "button", class: "up-close", onclick: () => {
    bar.hidden = true;
    delete bar.dataset.version;
    room("0px");
    for (const f of fabs.values()) f.place?.();
    if (update) { updatesSeen.closed = name(update); save(); }
  } }, t("update.close")));
  bar.hidden = false;
  room(`${bar.offsetHeight}px`);
  for (const f of fabs.values()) f.place?.();
}

// "Na voljo je nova različica": the code stamp of /api/core/status changes when the page files change or the app
// restarts; an open window then offers to reload instead of silently showing the old look.
const CODE_CHECK_MS = 60 * 1000;
let codeSeen = null, codeBar = null, codeLast = 0;

async function codeStamp() {
  try {
    const st = await api.get("/api/core/status");
    showRescued(st.store_rescued || []);
    return st.code || null;
  } catch { return null; }
}

// A damaged file of the user's own data was found (app/core/store.py): said once per file while the page is open
let rescuedSaid = 0;
function showRescued(list) {
  if (list.length <= rescuedSaid) return;
  const fresh = list.slice(rescuedSaid);
  rescuedSaid = list.length;
  document.getElementById("rescuedbar")?.remove();
  const bar = h("div", { id: "rescuedbar", class: "code-bar restart-bar", role: "alert" },
    h("span", {}, fresh.every((r) => r.note === "tools_moved") ? "🧩 " : "⚠ ", fresh.map((r) => r.note ? t(`update.${r.note}`, { file: r.kept || "" }) : t(r.restored ? "update.rescued" : "update.damaged", { file: `${r.area}/${r.kept}` })).join(" ")),
    h("button", { type: "button", class: "code-close", title: t("update.close"), "aria-label": t("update.close"), onclick: () => bar.remove() }, "×"));
  document.body.append(bar);
}

// The list of the mods with code could not be read (extensions.js asked 3 times): without this the mods are missing in silence
function modsBar() {
  const bar = h("div", { id: "modsbar", class: "code-bar restart-bar", role: "alert" }, h("span", {}, "⚠ ", t("update.mods_failed")),
    h("button", { type: "button", class: "code-reload", onclick: () => location.reload() }, t("update.reload")),
    h("button", { type: "button", class: "code-close", title: t("update.close"), "aria-label": t("update.close"), onclick: () => bar.remove() }, "×"));
  document.body.append(bar);
}

export async function checkCode() {
  codeLast = Date.now();
  const code = await codeStamp();
  if (!code) return false;
  if (codeSeen === null) { codeSeen = code; return false; }
  if (code === codeSeen || codeBar) return code !== codeSeen;
  codeBar = h("div", { id: "codebar", class: "code-bar", role: "status" },
    h("span", {}, t("update.new_code")),
    h("button", { type: "button", class: "code-reload", onclick: () => location.reload() }, t("update.reload")),
    h("button", { type: "button", class: "code-close", title: t("update.close"), "aria-label": t("update.close"),
      onclick: () => { codeBar.remove(); codeBar = null; codeSeen = code; document.body.classList.remove("has-codebar"); } }, "×"));
  document.body.append(codeBar);
  document.body.classList.add("has-codebar");      // the map's "Brez povezave" pill moves up above it (shell.css)
  return true;
}

// "Znova zaženi aplikacijo" (user 2026-12-14: say so clearly, in every view). Since 24. 12. 2026 mods start and stop while
// the app runs; only a new version of a mod whose older Python code already ran waits: /api/workshop/mods restart: true
let restartBar = null;

export async function checkRestart() {
  let names = [];
  try {
    const m = await api.get("/api/workshop/mods");
    names = [...(m.items || []), ...(m.extensions || [])].filter((r) => r.restart).map((r) => r.name || r.id);
  } catch { return false; }
  restartBar?.remove();
  restartBar = null;
  if (!names.length) return false;
  const list = names.length > 5 ? `${names.slice(0, 4).join(", ")} ${t("update.and_more", { n: names.length - 4 })}` : names.join(", ");
  restartBar = h("div", { id: "restartbar", class: "code-bar restart-bar", role: "status" },
    h("span", {}, "⟳ ", t("update.restart", { list })),
    h("button", { type: "button", class: "code-close", title: t("update.close"), "aria-label": t("update.close"),
      onclick: () => { restartBar.remove(); restartBar = null; } }, "×"));
  document.body.append(restartBar);
  return true;
}

function watchCode() {
  checkCode();
  setTimeout(codeStamp, 5000);          // the views have read their files by now: was one of them damaged?
  setInterval(checkCode, CODE_CHECK_MS);
  window.addEventListener("focus", () => { if (Date.now() - codeLast > 5000) checkCode(); });
}

export async function start() {
  try {
    await loadTexts();
  } catch (err) {
    document.body.textContent = "FAP MAP 3.0: " + err;
    return;
  }
  await phoneRoad(api);                                  // may switch on a mod: before they are read
  try { addViews(await extensionViews()); } catch (err) { console.error("extension views", err); }
  if (extensionsError()) modsBar();
  await attachHooks("shell", { bus, api, state });       // e.g. the mod Jame's marker source and search (sources.js)
  const { view, solo } = viewFromUrl();
  await state.load();
  startPhone();
  if (!solo) await seedFirst(state, api);                 // a window of one view (Slovenija 3D.exe) has no guide, so no first look either
  fitPhone(state);
  settleFirst(state);
  applySize(state.get("settings").ui?.textSize);            // before anything is drawn: no jump
  bindWords(state);
  loadTheme(api, document.documentElement.style);
  bus.on("workshop:installed", () => loadTheme(api, document.documentElement.style));
  // the views of mods come and go with them (web/shared/extensions.js); one view alone (solo) shows no pill to change
  const bar = () => { topBar(solo, view); markActive(); applyPill(); };
  setViewHost({
    changed: (list) => { addViews(list); bar(); codeSeen = null; checkCode(); },      // this page follows: no "Osveži"
    unsaved: (ext) => VIEWS.filter((v) => v.ext === ext).map((v) => mounted.get(v.id)?.mod?.unsaved?.()).find(Boolean) || "",
    async remove(ext) {
      let clean = true;
      const gone = removeViews(ext);
      if (gone.some((v) => v.id === wanted || v.id === current)) bus.emit("view:open", { view: "map" });
      for (const v of gone) {
        const m = mounted.get(v.id) || await mounting.get(v.id)?.catch(() => null);
        mounted.delete(v.id);
        mounting.delete(v.id);
        if (!m) continue;
        try { if (typeof m.mod?.unmount === "function") await m.mod.unmount(); else clean = false; } catch (err) { clean = false; console.error(`view ${v.id}`, err); }
        m.el.remove();
      }
      bar();
      return clean;
    },
  });
  startModUpdates({ bus, api, t });                          // subscribed mods update themselves (🧩 Modi, autoupdate.js)
  startAccount({ api });                                     // the private mods of a FAP account, when there is one
  startPacks({ bus, api, t, line: showLine });               // the terrain of mods: its downloads and the 3D that follows
  bus.on("workshop:installed", ({ type } = {}) => { if (type === "extension" || type === "all") setTimeout(checkRestart, 300); });
  checkRestart();
  startWindows({ root: document.getElementById("views"), state, t });     // movable windows with tabs (windows.js)
  startF11({ t, api });
  startSelecting();
  soloMode = solo;
  applyLook(document.documentElement.style, state.get("settings").ui?.look);
  topBar(solo, view);
  bus.on("settings:changed", ({ key }) => {
    if (key !== "ui") return;
    applySize(state.get("settings").ui?.textSize);
    applyLook(document.documentElement.style, state.get("settings").ui?.look);
    openWindows()?.recolour();
    topBar(solo, view); markActive(); applyPill();
    for (const f of fabs.values()) f.place?.();                // the button F11 and the line with the coordinates have come or gone
  });
  // a view loaded in the background, kept hidden (Slovenija 3D's 🧭 needs the map's Navigacija to compute the ways)
  bus.on("view:prepare", ({ view: v }) => {
    const x = VIEWS.find((y) => y.id === v);
    if (x && !mounted.has(v) && !mounting.has(v)) mounting.set(v, mountView(x));
  });
  bus.on("view:open", ({ view: v }) => {
    if (!VIEW_IDS.includes(v)) return;
    if (v === "info" && !(solo && view === "info")) { openInfo(api); return; }   // a dialog: the view stays
    if (!solo) history.replaceState(null, "", `#${v}`);
    show(v);
  });
  // #info / #viri at the start: the map with the info window (Viri in licence for #viri) open over it
  const startInfo = solo ? null : location.hash === "#viri" ? "sources" : view === "info" ? "welcome" : null;
  bus.emit("view:open", { view: view === "info" && !solo ? "map" : view });
  if (startInfo) openInfo(api, { tab: startInfo });
  else if (!solo && guideWaits(state)) openTour({ state, t });
  onUpdate(updateBar);
  startUpdates({ api, bus, t, line: showLine });
  watchCode();
  document.body.dataset.ready = "1";
}

start();
