// A mod's choices kept between starts of the app: one object in the user folder through /api/store/<id>/<key>
// (docs/EXTENSIONS.md "What a mod keeps between starts": the page's localStorage is deleted when the app window closes).
// Used by the collections of small mods (modkit.js keeper), razgled, gladke-ceste, parkour, kamera, iskalnik, tovornjak and the 3D view's own settings; a new mod with a few choices uses this one too.
//
// Contract:
//   const keep = createKeep({api, id, key = "prefs", old = null, take = JSON.parse, sandbox = false, local})
//     old: the localStorage key an older version of the mod used; its value (take(text) -> object) is taken over once,
//     when the user folder has nothing yet, and then removed there
//     sandbox: a test page (host.test): localStorage only (LOCAL(id, key)), the user folder is never read or written
//   await keep.load() -> object      read once, never throws; what save() was given meanwhile is already in it
//   await keep.save(part) -> true when saved      only the changed parts, put into what is stored now (another window may have
//     saved meanwhile; "rev" in the document: saved by it between the read and the write -> 409, read again). Saves go one
//     after another, after the load. When the user folder could not be read, it is read again first and nothing is written
//     (false) while that fails, so an empty object never replaces the kept one; the part waits for the next save
//   await keep.update(fn) -> true when saved      fn(what is stored now, {} when nothing) -> the whole object to store: for lists that
//     more windows or mods add to. fn may be called again when another window saved meanwhile, so it only computes
//   keep.ok() -> false while the user folder could not be read (after load())

const isObj = (d) => !!d && typeof d === "object" && !Array.isArray(d);
const pageStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
export const LOCAL = (id, key = "prefs") => `fapmap.test.${id}.${key}`;

const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const bare = ({ rev, ...doc }) => doc;                              // the choices without the store's mark

export function createKeep({ api, id, key = "prefs", old = null, take = JSON.parse, sandbox = false, local = pageStorage(), pause = 400 }) {
  const url = `/api/store/${id}/${key}`, name = LOCAL(id, key);
  const readLocal = (k, parse) => { try { const s = local?.getItem(k), v = s === null || s === undefined ? null : parse(s); return isObj(v) ? v : null; } catch { return null; } };
  let saved = {}, waiting = {}, unread = false, loaded = null, queue = Promise.resolve();

  async function get() {
    for (let i = 0; ; i++) {
      try { return await api.get(`${url}?missing=null`); } catch (err) {
        if (err?.status === 404) return null;
        if (i >= 2) throw err;
        await new Promise((r) => { setTimeout(r, pause); });
      }
    }
  }
  async function read() {
    if (sandbox) { saved = readLocal(name, JSON.parse) || {}; return; }
    const doc = await get();
    unread = false;
    if (isObj(doc)) { saved = bare(doc); return; }
    const was = old ? readLocal(old, take) : null;
    if (!was) return;
    saved = was;
    try { await api.put(url, was); local.removeItem(old); } catch (err) { console.error(`${id}: take over ${old}`, err); }
  }
  const first = () => (loaded ||= read().catch((err) => { unread = true; console.error(`${id}: load ${key}`, err); }));

  async function write(fn = null) {
    await first();
    if (unread) { try { await read(); } catch { return false; } }
    if (!fn && !Object.keys(waiting).length) return true;             // an earlier save in the queue took this part along
    const part = waiting;
    waiting = {};
    try {
      for (let i = 1; ; i++) {
        const doc = sandbox ? null : await get(), now = { ...(isObj(doc) ? bare(doc) : saved), ...part }, made = fn ? fn(now) : now, next = isObj(made) ? bare(made) : now;
        try {
          if (sandbox) local.setItem(name, JSON.stringify(next));
          else await api.put(`${url}?rev=${encodeURIComponent(doc?.rev ?? "")}`, { ...next, rev: stamp() });
          saved = next;
          return true;
        } catch (err) { if (err?.status !== 409 || i === 5) throw err; }
      }
    } catch (err) {
      waiting = { ...part, ...waiting };
      console.error(`${id}: save ${key}`, err);
      return false;
    }
  }
  return {
    load: () => first().then(() => ({ ...saved, ...waiting })),
    save: (part) => { Object.assign(waiting, part); return (queue = queue.then(() => write(), () => write())); },
    update: (fn) => (queue = queue.then(() => write(fn), () => write(fn))),
    ok: () => !unread,
  };
}
