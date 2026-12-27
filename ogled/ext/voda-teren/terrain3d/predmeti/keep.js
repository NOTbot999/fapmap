// Where »Urejevalnik 3D« keeps its scene and the panel's choices: the app's user folder, through /api/store
// (user\store\urejevalnik-3d\scene.json and prefs.json), so they are there at the next start of the app.
//
// Until 1.2.1 they were in the page's localStorage. The app window's browser profile is a temporary folder, deleted
// when the window closes (app/main.py new_window_profile), so everything placed was gone at the next start (found
// 21. 12. 2026: two huts placed, window closed, app started again -> "Postavljenih: 0").
// A scene still in localStorage (a window open since before the update, the app opened in a normal browser) is taken
// over once: its objects are added to the saved scene (the same uid: the localStorage one wins, it is what that window
// showed last) and the old copy is removed when the save went through.
// A test page (?test=1, host.test) keeps both in localStorage as before and never touches the user folder: recorders
// and browser checks place objects of their own, and those must not land in the user's scene.
//
// Contract:
//   const keep = createKeep({ api, local, sandbox, signal })
//          api: {get, put} of the page (web/shared/api.js); local: a Storage (default: the page's localStorage, null
//          when there is none); sandbox: true = localStorage only (a test page); signal: host.signal
//   await keep.load(onFail) -> { scene: doc | null, prefs: {} }     asked until the user folder answers (onFail() after the first failure): what is
//          stored, and what older mods left; nothing is saved before that
//   keep.saveScene(get, done(ok))   get() -> the scene now; soon, only what changed here is put into the stored one (store.js kept: two windows never
//          delete each other's objects). Call it only when the loaded scene is shown;  keep.flush() what waits, now
//   await keep.savePrefs(obj) -> true when it is saved      after load(), one after another

import { createStore } from "../store.js";
import { joinScenes, mergeDocs, tidy } from "./scene.js";

// since »Teren in voda« 1.0.0 (one mod of Urejevalnik 3D, Peskovnik, Gladina, Kaplja and Reka, 21. 12. 2026) the area
// is the new mod's; what Urejevalnik 3D 1.2.2 saved in its own area is read once when the new one has nothing yet
const AREA = "/api/store/voda-teren";
const OLD_AREA = "/api/store/urejevalnik-3d";
export const OLD_SCENE = "fapmap.urejevalnik3d.scene";       // the localStorage keys of 1.0.0–1.2.1
export const OLD_PREFS = "fapmap.urejevalnik3d.prefs";
const isScene = (d) => !!d && d.version === 1 && Array.isArray(d.objects);
const isObj = (d) => !!d && typeof d === "object" && !Array.isArray(d);
const pageStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function createKeep({ api, local = pageStorage(), sandbox = false, signal }) {
  const S = createStore({ api, local, sandbox, signal }), K = S.kept("scene", { join: joinScenes });
  const read = (k) => { try { return JSON.parse(local?.getItem(k) || "null"); } catch { return null; } };
  const write = (k, v) => { try { local.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const forget = (k) => { try { local?.removeItem(k); } catch { /* no storage */ } };
  // not saved yet = null (?missing=null: no red 404 in the console; an app before 21. 12. answers 404)
  async function get(key, area = AREA) {
    for (let i = 0; ; i++) {
      try { return await api.get(`${area}/${key}?missing=null`); } catch (err) {
        if (err?.status === 404) return null;
        if (i >= 2) throw err;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  const put = (key, value) => api.put(`${AREA}/${key}`, value).then(() => true, () => false);

  async function loadAll(onFail) {
    const oldScene = read(OLD_SCENE), oldPrefs = read(OLD_PREFS);
    if (sandbox) return { scene: isScene(oldScene) ? oldScene : null, prefs: isObj(oldPrefs) ? oldPrefs : {} };
    const stored = await K.load(onFail);
    let prefs = await get("prefs"), scene = isScene(stored) ? tidy(stored) : null;
    K.took(scene);
    if (!scene) {                                     // nothing yet: Urejevalnik 3D 1.2.2's copy (asked by the scene alone: a saved choice of the panel hid it for good)
      const [s2, p2] = await Promise.all([get("scene", OLD_AREA), get("prefs", OLD_AREA)]);
      if (isScene(s2)) { scene = tidy(s2); await K.save(() => scene); }
      if (isObj(p2) && !isObj(prefs)) { prefs = p2; await put("prefs", p2); }
    }
    if (isScene(oldScene)) {
      if (oldScene.objects.length) {
        scene = tidy(scene ? mergeDocs(scene, oldScene) : oldScene);
        if (await K.save(() => scene)) forget(OLD_SCENE);
      } else forget(OLD_SCENE);
    }
    if (!isObj(prefs)) {
      prefs = isObj(oldPrefs) ? oldPrefs : {};
      if (isObj(oldPrefs) && (await put("prefs", prefs))) forget(OLD_PREFS);
    } else forget(OLD_PREFS);
    return { scene, prefs };
  }

  // a read that fails (the server is busy, a file is held) is asked again until it comes: what is stored is never written over unread
  let loaded = null, queue = Promise.resolve(), testT = 0;
  const load = (onFail = null) => (loaded ||= (async () => {
    for (;;) {
      try { return await loadAll(onFail); } catch (err) {
        if (signal?.aborted) return { scene: null, prefs: {} };              // the mod went off meanwhile
        console.error("voda-teren: saved scene", err);
        onFail?.();
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  })());
  const inTurn = (fn) => (queue = queue.then(fn, fn));

  return {
    load, flush: S.flush,
    saveScene(make, done) {
      if (!sandbox) { K.saveSoon(make, 300, done); return; }
      clearTimeout(testT);
      testT = setTimeout(() => done?.(write(OLD_SCENE, make())), 300);
    },
    savePrefs: (obj) => inTurn(async () => { await load(); return sandbox ? write(OLD_PREFS, obj) : put("prefs", obj); }),
  };
}
