// What »Nad meglo« keeps between starts (user\store\nad-meglo\prefs.json through /api/store, docs/EXTENSIONS.md): the
// hand-set height, the radius and the drawing choices. The fog itself is not kept: tomorrow's is another one.
// A test page (?test=1) keeps nothing.
//
// Contract: const K = createKeep({api, sandbox})   await K.load() -> {} | prefs, never throws
//   K.save(prefs) -> Promise<bool>   one after another, only after the load; a failed load never lets a save overwrite

const KEY = "/api/store/nad-meglo/prefs";

export function createKeep({ api, sandbox = false }) {
  let loaded = null, ok = false, queue = Promise.resolve();
  const load = () => (loaded ||= (async () => {
    if (sandbox) return {};
    try {
      const p = await api.get(`${KEY}?missing=null`);
      ok = true;
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch (err) {
      ok = err?.status === 404;
      if (!ok) console.error("nad-meglo: saved settings", err);
      return {};
    }
  })());
  const save = (prefs) => (queue = queue.then(async () => {
    await load();
    if (sandbox || !ok) return false;
    try { await api.put(KEY, prefs); return true; } catch { return false; }
  }));
  return { load, save };
}
