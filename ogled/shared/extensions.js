// Extensions (code mods, docs/EXTENSIONS.md) as the page sees them: their views, hook modules, bus events and texts.
// The server lists them at /api/core/extensions (app/core/extensions.py) and serves their files under /ext/{id}/.
// Since 24. 12. 2026 they come and go while the page runs (syncMods): a mod switched off is taken down wholly (its
// detach(), then everything it registered: modscope.js), one switched on is loaded anew from a fresh address
// (/ext/{id}/@2/…: the browser keeps every module it has read with its values, so the old address would give the old state).
//
// Contract:
//   await loadExtensions() -> [ext]   the extensions running on this page now (read once, then kept in step by syncMods);
//                                     an extension with an error, or one switched off in 🧩 Modi (off: true; safe start),
//                                     is left out; its events are added to the bus and its text files merged into texts
//   extensionNow(id) -> ext | null    the same, one of them at once: also ticked (its own switch), via (the switched-on collections it runs with) and guest (opened in the window Modi without its tick)
//   extensionsError() -> "" or why the list could not be read (asked 3 times); the shell says so and offers to load the page again
//   extensionViews() -> [{id, module (absolute URL), label, order, ext}]
//   await attachHooks(host, hostApi) -> [{ext, value}]   imports every extension's hook module for that host
//        ("terrain3d", "map", "library", "shell") and calls its attach(hostApi); one that fails is logged and skipped.
//        The host is remembered: mods switched on later are attached to it too
//   await attachNow(id, host)   one running mod is attached to that host now, before its turn (or its attach is waited for)
//   await needsReload([id]) -> [id]   of these extensions (now switched on) the ones this page does not have, whole or in part:
//        not started live, or with a hook that failed; a new load of the page is offered for them
//   hookErrors() -> [{id, host, error}]   the hook modules that failed on this page (the mod Zdravje slojev in modov)
//   hookCount(host) -> number of extensions with a hook for that host
//   await modsChanged([{id, version, enabled, type}], {asked: [ids]}) -> result of syncMods      after every install, removal and
//        switch, instead of emitting "workshop:installed" oneself: the code mods follow first, then the event goes out for
//        one mod or a collection, and once for all the others ({id: "*", type: "all", switched}), so a layer or marker kind of
//        a mod is there before the lists are read. asked: the mods whose unsaved work the person has agreed to lose (unsavedBy);
//        any other one with unsaved work goes on as it is and comes back in kept
//   await syncMods({asked: [ids], again: [ids]}) -> {on: [{id, error}], off: [{id, clean}], kept: [id]}   clean: false = a part of an older mod
//        (a hook module without detach) or a failed cleanup may still be there until the page is loaded again
//        again: these running mods are ended and started anew on this page (↻ in the window Modi); nothing changes on the server or in what they have kept
//   await unsavedBy([{id, enabled}]) -> [{id, name, text}]   what would be lost by these switches (also in the mods that a
//        switched-on one replaces): asked before, a mod's own unsaved() -> text
//   setViewHost({changed(views), remove(id) -> bool clean, unsaved(id) -> text})   the shell: views of mods come and go;  scopeOf(id) -> its scope;  runningNow() -> [{ext, scope}] all of them at once
//   dependsOn(id) -> [{id, name}]   the running mods that use this one (mod.json "needs")
//   switchedOff(bus, onChange(id, off)) -> Set   the extensions switched off in 📦 Moji modi during this page's life
//        (bus "workshop:installed" {type: "extension"}, or one event for many: {type: "all", switched: [{id, type, enabled}]});
//        kept for older mods, the app itself does not need it any more

import { bus } from "./bus.js";
import { mergeTexts } from "./texts.js";
import { createScope, scopedBase } from "./modscope.js";

let loaded = null, listError = "", turns = 0, queue = Promise.resolve(), viewHost = null;
const running = new Map();                    // id -> {ext, base, scope, hosts: Map(host -> {mod, value, done})}
const hosts = new Map();                      // host -> its API, from the time it asked for its hooks
export const extensionsError = () => listError;
let failed = [];
export const hookErrors = () => failed.slice();
export const setViewHost = (v) => { viewHost = v; };
export const extensionNow = (id) => running.get(id)?.ext || null;
export const scopeOf = (id) => running.get(id)?.scope || null;
export const runningNow = () => [...running.values()].map((r) => ({ ext: r.ext, scope: r.scope }));

const WAIT_MS = 10000;                        // a mod that never finishes its attach or detach holds nobody longer
const atMost = (p) => Promise.race([p, new Promise((done) => setTimeout(done, WAIT_MS, "late"))]);
const mark = (e) => JSON.stringify([e.version, e.code, e.hooks, e.views, e.texts]);

export function loadExtensions() {
  if (!loaded) loaded = load();
  return loaded.then(() => [...running.values()].map((r) => r.ext));
}

async function readList() {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch("/api/core/extensions");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).extensions || [];
    } catch (err) {
      if (k === 3) throw err;
      await new Promise((done) => setTimeout(done, 300));
    }
  }
}
const wanted = (list) => list.filter((e) => !e.error && !e.off);        // off: switched off in 🧩 Modi

async function load() {
  let list = [];
  try { list = wanted(await readList()); } catch (err) {
    console.error("extensions not loaded", err);
    listError = String(err?.message || err);
  }
  await beginAll(list);
}

// all text files are asked for at once (one after another they held the first view back) and merged in the list's order
async function beginAll(list) {
  const runs = list.map((e) => {
    const run = { ext: e, base: turns ? `${e.base}@${turns}/` : e.base, scope: createScope(e.id), hosts: new Map() };
    const texts = (e.texts || []).map((rel) => fetch(e.base + rel).then((r) => (r.ok ? r.json() : null))
      .catch((err) => { console.error(`extension ${e.id}: texts ${rel}`, err); return null; }));
    return { run, texts };
  });
  for (const { run, texts } of runs) {
    running.set(run.ext.id, run);
    try { bus.register(run.ext.events || []); } catch (err) { console.error(`extension ${run.ext.id}: events`, err); }
    for (const p of texts) {
      const words = await p;
      if (words) run.scope.own(mergeTexts(words));
    }
  }
  return runs.map((r) => r.run);
}

const viewsOf = (run) => (run.ext.views || []).map((v) => ({ ...v, module: run.base + v.module, ext: run.ext.id }));
export async function extensionViews() {
  await loadExtensions();
  return [...running.values()].flatMap(viewsOf);
}

export function switchedOff(theBus, onChange = () => {}) {
  const off = new Set();
  theBus.on("workshop:installed", (ev = {}) => {
    for (const { id, type, enabled } of ev.switched || [ev]) {
      if (type !== "extension" || !id) continue;
      const now = enabled === false;
      if (now === off.has(id)) continue;
      if (now) off.add(id); else off.delete(id);
      onChange(id, now);
    }
  });
  return off;
}

export async function needsReload(ids) {
  const here = new Set((await loadExtensions()).map((e) => e.id));
  return ids.filter((id) => !here.has(id) || failed.some((f) => f.id === id));
}

export async function hookCount(host) {
  return (await loadExtensions()).filter((e) => e.hooks?.[host]).length;
}

// the file of a hook, asked for ahead (attachHooks); a failed one is reported in attachOne, when its turn comes
function fetchHook(run, host) {
  const loading = import(run.base + run.ext.hooks[host]);
  loading.catch(() => {});
  return loading;
}

function attachOne(run, host, ahead = null) {
  const e = run.ext, rel = e.hooks?.[host], hostApi = hosts.get(host);
  if (!rel || !run.scope.live) return null;
  if (run.hosts.has(host)) return run.hosts.get(host).done;
  const rec = { mod: null, value: null };
  run.hosts.set(host, rec);
  rec.done = (async () => {
    try {
      rec.mod = await (ahead || fetchHook(run, host));
      if (!run.scope.live) return null;
      // a host may give each extension its own API (forExtension), e.g. to mark the extension's menu switches
      const api = typeof hostApi?.forExtension === "function" ? hostApi.forExtension(e, run.scope) : { ...hostApi, ...scopedBase(hostApi || {}, run.scope) };
      if (typeof rec.mod.attach === "function") rec.value = await run.scope.run(() => rec.mod.attach(api));
      return { ext: e.id, value: rec.value };
    } catch (err) {
      if (!run.scope.live) return null;                       // switched off while it was still loading
      if (!rec.mod && await gone(e)) return null;               // the server has closed its files already: this page is told next
      console.error(`extension ${e.id}: ${host} hook failed`, err);
      failed.push({ id: e.id, host, error: String(err?.message || err) });
      return null;
    }
  })();
  return rec.done;
}

export async function attachHooks(host, hostApi) {
  await loadExtensions();
  hosts.set(host, hostApi);
  const out = [];
  // the modules load at once; attach() still runs one after another, in the list's order. A mod switched off before its
  // turn has a scope that is not live any more: attachOne leaves it out
  const found = [...running.values()].filter((r) => r.ext.hooks?.[host] && !r.hosts.has(host)).map((run) => ({ run, ahead: fetchHook(run, host) }));
  for (const { run, ahead } of found) out.push(await attachOne(run, host, ahead));
  return out.filter(Boolean);
}

// one mod at once, not in its turn: a tool of the map another mod asks for (web/map/view.js _startTool)
export async function attachNow(id, host) {
  const run = running.get(id);
  return run && hosts.has(host) ? attachOne(run, host) : null;
}

const gone = async (e) => { try { return !wanted(await readList()).some((x) => x.id === e.id); } catch { return false; } };

// everything of one mod goes: what its hooks end themselves (the last one first), its views, then what the scope wrote down
async function finish(run) {
  const { id } = run.ext;
  let clean = true;
  running.delete(id);
  const bad = (err) => { clean = false; console.error(`extension ${id}: switching off`, err); };
  for (const { mod, value, done } of [...run.hosts.values()].reverse()) {
    try {
      if (!mod) continue;
      const end = mod.detach || mod.dispose;
      if (typeof end !== "function") { clean &&= run.scope.whole; await atMost(done); continue; }
      if (await atMost(done) === "late" || await atMost(end(value)) === "late") throw new Error("it did not finish in time");
    } catch (err) { bad(err); }
  }
  try { if (viewHost && (run.ext.views || []).length) {
    const gone = await atMost(viewHost.remove(id));
    if (gone === "late") throw new Error("its view did not finish in time");
    if (!gone) clean = false;
  } } catch (err) { bad(err); }
  if (run.scope.end().length) clean = false;
  if (typeof document !== "undefined") for (const el of document.querySelectorAll(`head link[href*="/ext/${id}/"]`)) el.remove();
  failed = failed.filter((f) => f.id !== id);
  return clean;
}

const askUnsaved = (run) => {
  for (const { mod, value } of run?.hosts.values() || []) {
    try { const text = mod?.unsaved?.(value); if (text) return String(text); } catch (err) { console.error(`extension ${run.ext.id}: unsaved`, err); }
  }
  for (const ask of run?.scope.asks || []) { try { const text = ask(); if (text) return String(text); } catch (err) { console.error(`extension ${run.ext.id}: unsaved`, err); } }
  try { return String(viewHost?.unsaved?.(run?.ext.id) || ""); } catch (err) { console.error("unsaved", err); return ""; }
};

export async function unsavedBy(changes) {
  const list = await readList().catch(() => []), ids = new Set();
  for (const { id, enabled } of changes) {
    if (!enabled) ids.add(id);
    else for (const r of list.find((e) => e.id === id)?.replaces || []) ids.add(r);
  }
  return [...ids].map((id) => ({ id, name: running.get(id)?.ext.name, text: askUnsaved(running.get(id)) })).filter((x) => x.text);
}

export const dependsOn = (id) => [...running.values()].filter((r) => (r.ext.needs || []).some((n) => n.id === id)).map((r) => ({ id: r.ext.id, name: r.ext.name }));

export function syncMods(how = {}) {
  return (queue = queue.then(() => step(how), () => step(how)));
}

async function step({ asked = [], again = [] }) {
  const out = { on: [], off: [], kept: [] };
  await loadExtensions();
  let list;
  try { list = wanted(await readList()); } catch (err) { console.error("extensions not read", err); return out; }
  const want = new Map(list.map((e) => [e.id, e]));
  const sure = new Set(asked);
  for (const run of [...running.values()].reverse()) {
    const { id } = run.ext, e = want.get(id);
    if (e && mark(e) === mark(run.ext) && !again.includes(id)) { Object.assign(run.ext, { ticked: e.ticked, via: e.via, guest: e.guest }); continue; }
    if (!sure.has(id) && askUnsaved(run)) { out.kept.push(id); continue; }        // nobody was asked about this one
    const clean = await finish(run);
    if (!e || run.hosts.size) out.off.push({ id, clean });
  }
  const fresh = list.filter((e) => !running.has(e.id));
  if (fresh.length) turns++;
  const runs = await beginAll(fresh);
  if (runs.length || out.off.length) viewHost?.changed(runs.flatMap(viewsOf));
  for (const run of runs) {
    for (const host of [...hosts.keys()]) await atMost(attachOne(run, host));
    out.on.push({ id: run.ext.id, error: failed.find((f) => f.id === run.ext.id)?.error || "" });
  }
  return out;
}

export async function modsChanged(changes, { asked = [] } = {}) {
  const all = changes.some((c) => c.type === "extension" || c.type === "all" || c.type === "collection");
  const out = all ? await syncMods({ asked }) : { on: [], off: [], kept: [] };
  // one event for many mods: the map, Slovenija 3D, the theme and the mods read their lists once, not once for every mod
  const many = changes.length > 1 && changes[0].type !== "collection" ? changes : changes.slice(1);
  if (many !== changes && changes.length) bus.emit("workshop:installed", changes[0]);
  if (many.length) bus.emit("workshop:installed", { id: "*", version: "", enabled: many[0].enabled, type: "all", switched: many });
  return out;
}
