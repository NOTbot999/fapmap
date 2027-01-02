// Shared state of the page: active base map and layers, POI categories, settings, current view.
// Parts read it with get() and listen to changes with subscribe() or to the bus events.
// Setters that change map content also send the matching bus event, so map and 3D stay in step.
//
// Contract:
//   state.get(key)                       keys: view, base, overlays, poi, settings
//   state.subscribe(key, fn) -> off      fn(newValue, oldValue)
//   state.setView(view)
//   state.setLayers({base, overlays})    -> bus "layers:changed"
//   state.setPoi(categories)             -> bus "poi:changed"
//   state.setSetting(key, value)         -> bus "settings:changed"
//   state.isNew()                        load() found no saved state (web/shell/firststate.js)
//   cleanState(saved) -> only the parts of a right shape
//   state.load() / state.save()          kept in /api/store/ui/state (saved 1 s after the last change)
// Two windows: a save writes only what this window changed since its last save (base, overlays, poi, every setting by its
// key) into the state stored now, so the last save does not undo the other window's changes; the same thing changed in both:
// the last save wins ("rev" in the document: saved by the other one between the read and the write -> 409, read again).
// The window closes before that second is over: only the changed parts go on the way out and the server puts them into the
// state stored then (POST /api/store/ui/state/changes), so what another window saved stays. A window keeps showing its own state; the other's changes come at its next start.
// A saved state that cannot be read (an error other than 404) is not "nothing saved": load() asks 3 times, then the page
// starts with the defaults and nothing is saved until it is read (asked every 3 s). Then what is stored comes to the
// page and wins: a setting changed meanwhile was made from the defaults, so the two cannot be put together safely.

import { bus as defaultBus } from "./bus.js";
import { api as defaultApi } from "./api.js";
import { sendLeaving } from "./leaving.js";

const DEFAULTS = { view: "map", base: "gurs_dof", overlays: [], poi: [], settings: {} };
const STORE_PATH = "/api/store/ui/state", STORED = `${STORE_PATH}?missing=null`;        // null, no red 404 in the console, when nothing was saved yet

// A saved state of a wrong shape (null, text instead of a list …) must never keep the map or the page from opening
// (break test 22. 12. 2026): such parts are left out, the rest is kept.
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
export function cleanState(s) {
  const out = {};
  if (!isObj(s)) return out;
  if (typeof s.base === "string" && s.base) out.base = s.base;
  if (Array.isArray(s.overlays)) out.overlays = s.overlays.filter((o) => isObj(o) && typeof o.id === "string");
  if (Array.isArray(s.poi)) out.poi = s.poi.filter((c) => typeof c === "string");
  if (isObj(s.settings)) out.settings = Object.fromEntries(Object.entries(s.settings).filter(([, v]) => v !== null));
  return out;
}

export function createState({ bus = defaultBus, api = defaultApi, persist = true } = {}) {
  let data = structuredClone(DEFAULTS);
  const subs = new Map();
  let timer = null;
  let unread = false;                         // the saved state is there but was not read yet
  let changed = new Set();                    // not saved yet: "base", "overlays", "poi", "settings/<key>"
  let saving = Promise.resolve();             // one save after another
  let ready = false;                          // the stored state was read once
  let fresh = false;                          // load() found nothing saved
  let sent = new Set();                       // the names of a save without an answer yet
  const leaving = new Set();                  // the saves of a closing page, without an answer yet (the page may come back): {names, doubt, answer}
  const allLeft = async () => { while (leaving.size) await Promise.all([...leaving].map((x) => x.answer)); };
  const mark = (name, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) changed.add(name); };

  function get(key) {
    if (!(key in data)) throw new Error(`unknown state key: ${key}`);
    return structuredClone(data[key]);
  }

  function subscribe(key, fn) {
    if (!subs.has(key)) subs.set(key, new Set());
    subs.get(key).add(fn);
    return () => subs.get(key).delete(fn);
  }

  function set(key, value) {
    const old = data[key];
    data[key] = structuredClone(value);
    if (key !== "view" && key !== "settings") mark(key, old, value);
    for (const fn of [...(subs.get(key) || [])]) fn(structuredClone(value), old);
    if (persist && key !== "view") scheduleSave();
  }

  function scheduleSave(ms = 1000) {
    clearTimeout(timer);
    timer = setTimeout(() => save().catch((e) => { console.warn("state not saved", e); if (unread || !(e.status < 500) || e.status === 409) scheduleSave(3000); }), ms);
  }

  async function readLate() {
    let old = {};
    try { old = cleanState(await api.get(STORED)); } catch (e) { if (e.status !== 404) throw e; }
    if (!unread) return;                      // another save has read it meanwhile
    unread = false;
    for (const [k, v] of Object.entries(old.settings || {})) setSetting(k, v);
    if (old.base || old.overlays) setLayers({ base: old.base, overlays: old.overlays });
    if (old.poi) setPoi(old.poi);
  }

  const save = () => (saving = saving.catch(() => {}).then(write));

  async function write() {
    if (unread) await readLate();
    for (let k = 1; ; k++) {
      await allLeft();
      if (!changed.size) return;
      try { return await writeOnce(); } catch (e) { if (e.status !== 409 || k === 5) throw e; }
    }
  }

  // the stored state with the changed parts of this window put in, under a new rev
  function joined(doc, names) {
    const pick = (k) => (names.has(k) || !(k in doc) ? data[k] : doc[k]);
    const settings = { ...(doc.settings || data.settings) };      // not there any more: deleted in another window
    for (const k of names) if (k.startsWith("settings/")) settings[k.slice(9)] = data.settings[k.slice(9)];
    return { format: "fapmap-ui-state", version: 1, rev: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, base: pick("base"), overlays: pick("overlays"), poi: pick("poi"), settings };
  }

  async function writeOnce() {
    let doc = {}, rev = "";
    try {
      const stored = await api.get(STORED);
      doc = cleanState(stored);
      if (typeof stored?.rev === "string") rev = stored.rev;
    } catch (e) { if (e.status !== 404) throw e; }
    ready = true;
    if (leaving.size) { await allLeft(); return writeOnce(); }      // closed and came back meanwhile: never past that save
    const now = changed;                      // what changes from here on belongs to the next save
    changed = new Set();
    const next = joined(doc, now);
    sent = now;
    try {
      await api.put(`${STORE_PATH}?rev=${encodeURIComponent(rev)}`, next);
      sent = new Set();
    } catch (e) {
      await allLeft();                        // saved by the closing page meanwhile: now is empty
      sent = new Set();
      changed = new Set([...now, ...changed]);
      throw e;
    }
  }

  // the page closes: no time to read first. A save still on its way may not arrive any more, so its parts go too
  function leave() {
    const now = sent, names = new Set([...now, ...changed]);
    if (unread || !ready || !names.size) return;
    const doc = { settings: {} };
    for (const k of names) if (k.startsWith("settings/")) doc.settings[k.slice(9)] = data.settings[k.slice(9)] ?? null; else doc[k] = data[k];
    changed = new Set();                      // a page that comes back (the back button) must not write them again later
    // the same thing in two of them without an answer: which one the server gets last is not known, so it is written once more
    const mine = { names, doubt: false };
    for (const x of leaving) if ([...names].some((k) => x.names.has(k))) x.doubt = mine.doubt = true;
    leaving.add(mine);
    mine.answer = sendLeaving(`${STORE_PATH}/changes`, "POST", doc).then((r) => { if (!r.ok || mine.doubt) throw r; now.clear(); })
      .catch(() => { changed = new Set([...names, ...changed]); scheduleSave(); }).finally(() => { leaving.delete(mine); });
  }
  if (persist) globalThis.addEventListener?.("pagehide", leave);

  async function load() {
    for (let k = 1; ; k++) {
      try {
        const stored = await api.get(STORED), doc = cleanState(stored);
        Object.assign(data, doc);
        ready = true;
        fresh = stored === null;
        return;
      } catch (e) {
        if (e.status === 404) { ready = fresh = true; return; }
        if (k < 3) { await new Promise((r) => setTimeout(r, 300)); continue; }
        console.warn("state not loaded", e);
        unread = true;
        if (persist) scheduleSave(3000);
        return;
      }
    }
  }

  function setLayers({ base = data.base, overlays = data.overlays } = {}) {
    set("base", base);
    set("overlays", overlays);
    bus.emit("layers:changed", { base, overlays });
  }
  function setPoi(categories) {
    set("poi", categories);
    bus.emit("poi:changed", { categories });
  }
  function setSetting(key, value) {
    mark(`settings/${key}`, data.settings[key], value);
    set("settings", { ...data.settings, [key]: value });
    bus.emit("settings:changed", { key, value });
  }

  return {
    get, subscribe, load, save, isNew: () => fresh,
    setView(view) { set("view", view); },
    setLayers, setPoi, setSetting,
  };
}

export const state = createState();
export default state;
