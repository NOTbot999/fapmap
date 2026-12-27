// What »Časovni stroj« keeps between starts: the panel's choices and the user's »zgodbe kraja« (stories of a place),
// in the app's user folder through /api/store (user\store\casovni-stroj\prefs.json and zgodbe.json; the pattern of
// mods/urejevalnik-3d/web/terrain3d/keep.js, docs/EXTENSIONS.md "What a mod keeps between starts"). The page's
// localStorage does not survive a restart of the app window, so it is never the place for the user's work.
// A test page (?test=1) keeps both in localStorage only and never reads or writes the user folder.
//
// The 3D view and the map import this same module (/ext/casovni-stroj/shared/keep.js), so they share one copy:
// a story added on the map is at once in 3D, and the other way round (onChange).
//
// Contract:
//   const keep = createKeep({ api, local, sandbox })        api: {get, put} (web/shared/api.js)
//   await keep.load() -> {prefs: {}, stories: [story]}       asked once, never throws
//   keep.prefs() / keep.stories()                           what is loaded now (copies)
//   await keep.setPrefs(patch) -> true when saved           merged into the prefs
//   await keep.addStory({E, N, title, text, year}) -> story | null
//   await keep.updateStory(id, patch) -> true; await keep.removeStory(id) -> true
//   keep.onChange(fn(what: "prefs" | "stories")) -> off()
//   saves wait for load() and go one after another: an early or a slow save never overwrites a newer one; when the
//   saved ones could not be read, nothing is saved in this page (false / null), so they are never overwritten
//   a story is added, changed or removed in the list as it is stored at that moment (web/shared/keep.js update): a second
//   window of the app may have saved its own stories since this one read them (review 25. 12.: they were erased)
//   cleanStory(x) -> story | null     (pure: what a story may hold; node test)
//   sharedKeep(api) -> the one keep of the page (made on first use; sandbox on a ?test=1 page)

import { createKeep as sharedStore } from "/shared/keep.js";

const AREA = "/api/store/casovni-stroj";
export const LOCAL = { prefs: "fapmap.casovni-stroj.test.prefs", stories: "fapmap.casovni-stroj.test.zgodbe" };
export const MAX_STORIES = 500;
const isObj = (d) => !!d && typeof d === "object" && !Array.isArray(d);
const pageStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const txt = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);

export function cleanStory(x) {
  if (!isObj(x)) return null;
  const E = +x.E, N = +x.N;
  if (!Number.isFinite(E) || !Number.isFinite(N) || E < 300000 || E > 700000 || N < -10000 || N > 250000) return null;
  const title = txt(x.title, 80);
  if (!title) return null;
  const year = x.year === null || x.year === undefined || x.year === "" ? null : Math.round(+x.year);
  return {
    id: /^[a-z0-9]{6,24}$/.test(String(x.id || "")) ? String(x.id) : newId(),
    E: Math.round(E * 10) / 10, N: Math.round(N * 10) / 10, title, text: txt(x.text, 2000),
    year: Number.isFinite(year) && year >= 1000 && year <= 2100 ? year : null,
    made: Number.isFinite(+x.made) ? +x.made : Date.now(),
  };
}

function newId() {
  return (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).slice(0, 16);
}
// a stored story without a usable id (a file written by hand) gets the same one at every reading, so it can be changed
function idOf(s) {
  if (!isObj(s) || /^[a-z0-9]{6,24}$/.test(String(s.id || ""))) return s;
  let n = 5381;
  for (const c of JSON.stringify([s.id, s.E, s.N, s.title, s.made])) n = (n * 33 + c.charCodeAt(0)) >>> 0;
  return { ...s, id: `old${n.toString(36).padStart(7, "0")}` };
}

export function createKeep({ api, local = pageStorage(), sandbox = false }) {
  const read = (k) => { try { return JSON.parse(local?.getItem(k) || "null"); } catch { return null; } };
  const write = (k, v) => { try { local.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  async function get(key) {
    for (let i = 0; ; i++) {
      try { return await api.get(`${AREA}/${key}?missing=null`); } catch (err) {
        if (err?.status === 404) return null;
        if (i >= 2) throw err;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  const put = (key, value) => api.put(`${AREA}/${key}`, value).then(() => true, () => false);
  const listeners = new Set();
  const tell = (what) => { for (const fn of listeners) { try { fn(what); } catch (err) { console.error(err); } } };
  let prefs = {}, stories = [], failed = false;
  // a list (not an object) stored by hand is read as {stories: list}
  const kept = sandbox ? null : sharedStore({ id: "casovni-stroj", key: "zgodbe", local: null,
    api: { get: (p) => api.get(p).then((d) => (Array.isArray(d) ? { stories: d } : d)), put: (p, v) => api.put(p, v) } });
  const cleanList = (doc) => {
    const list = Array.isArray(doc?.stories) ? doc.stories : Array.isArray(doc) ? doc : [];
    const out = [], ids = new Set();
    for (const s of list.slice(0, MAX_STORIES)) {
      const c = cleanStory(idOf(s));
      if (c && !ids.has(c.id)) { ids.add(c.id); out.push(c); }
    }
    return out;
  };

  async function loadAll() {
    let p = null, s = null;
    if (sandbox) { p = read(LOCAL.prefs); s = read(LOCAL.stories); } else {
      s = kept.load();                                   // never throws; not read: kept saves nothing until it is
      try { [p, s] = await Promise.all([get("prefs"), s]); } catch (err) {
        s = await s;
        // not read (the server busy or starting): saving now would overwrite the saved choices with the first ones
        failed = true;
        console.error("casovni-stroj: saved", err);
      }
    }
    prefs = isObj(p) ? p : {};
    stories = cleanList(s);
    return { prefs: { ...prefs }, stories: stories.map((x) => ({ ...x })) };
  }

  let loaded = null, queue = Promise.resolve();
  const load = () => (loaded ||= loadAll().catch((err) => { failed = true; console.error("casovni-stroj: load", err); return { prefs: {}, stories: [] }; }));
  const inTurn = (fn) => (queue = queue.then(fn, fn));
  // fn(the stories as they are stored now) -> the new list, or null: nothing to save. -> true when saved; only then
  // the page's list changes (with it come the stories of another window)
  async function change(fn) {
    let next = null;
    const ok = sandbox ? !!(next = fn(stories)) && write(LOCAL.stories, { version: 1, stories: next })
      : await kept.update((doc) => { next = fn(cleanList(doc)); return next ? { ...doc, version: 1, stories: next } : doc; });
    if (ok && next) stories = next;
    return ok && !!next;
  }

  return {
    load,
    prefs: () => ({ ...prefs }),
    stories: () => stories.map((x) => ({ ...x })),
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    setPrefs: (patch) => inTurn(async () => {
      await load();
      prefs = { ...prefs, ...(isObj(patch) ? patch : {}) };
      tell("prefs");
      return sandbox ? write(LOCAL.prefs, prefs) : failed ? false : put("prefs", prefs);
    }),
    addStory: (x) => inTurn(async () => {
      await load();
      const c = cleanStory({ ...x, id: undefined, made: Date.now() });
      if (!c) return null;
      const ok = await change((list) => (list.length < MAX_STORIES ? [...list, c] : null));     // not saved: not on the list, so a second try adds it once
      tell("stories");
      return ok ? { ...c } : null;
    }),
    updateStory: (id, patch) => inTurn(async () => {
      await load();
      const here = stories.find((s) => s.id === id);
      if (!here) return false;
      const ok = await change((list) => {
        const was = list.find((s) => s.id === id), c = cleanStory({ ...(was || here), ...patch, id, made: here.made });
        if (!c) return null;
        return was ? list.map((s) => (s === was ? c : s)) : [...list, c];     // removed in another window meanwhile: what was just written stays
      });
      tell("stories");
      return ok;
    }),
    removeStory: (id) => inTurn(async () => {
      await load();
      if (!stories.some((s) => s.id === id)) return false;
      const ok = await change((list) => list.filter((s) => s.id !== id));
      tell("stories");
      return ok;
    }),
  };
}

let shared = null;
export function sharedKeep(api) {
  if (!shared) {
    const sandbox = new URLSearchParams(globalThis.location?.search || "").get("test") === "1";
    shared = createKeep({ api, sandbox });
  }
  return shared;
}
