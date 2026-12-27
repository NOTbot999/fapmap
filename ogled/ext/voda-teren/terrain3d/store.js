// Where »Teren in voda« keeps the user's work between starts: the app's user folder (user\store\voda-teren\<key>.json
// through /api/store, docs/EXTENSIONS.md "What a mod keeps between starts"), never only the window's localStorage,
// which is deleted with the window's temporary profile.
//
// A value of an older mod that kept it in localStorage (Peskovnik's edits and prefs, Gladina's, Kaplja's and Reka's
// prefs) is taken over once: when the user folder answers that it has nothing under the key yet, the old
// localStorage key is read, saved here and the localStorage copy removed. A test page (host.test) uses localStorage
// only and never the user folder.
//
// The choices of a panel are one value (get, putSoon: the last one stays). What the user made (terrain, lakes, objects) is a
// kept document: more windows of the app may change it, so a save puts only what changed in this window into what is stored
// now (`rev` in the document, ?rev= on the PUT, 409 = another window saved meanwhile: read again), and nothing is written
// before the stored one was read once. (Until 1.5.0 each window wrote all it knew, over the work of the other one.)
//
// Contract:
//   const S = createStore({ api, sandbox, local, signal })     signal: host.signal (the mod is switched off)
//   await S.get(key, { old: "<localStorage key>", strict }) -> value | null
//          when the user folder does not answer: strict = throws (the caller must not save over it), otherwise the
//          old localStorage value (or null)
//   S.put(key, value) -> Promise<bool>   saves go one after another (a later save never loses to an earlier one)
//   S.putSoon(key, value, ms = 400)      the last value of a burst only; when the window closes before that, it is sent on the way out
//   S.old(k) -> the localStorage copy of an older mod | null;   S.forget(k)   (a test page: neither);   S.flush() what waits is saved now
//   const K = S.kept(key, { old, join })      join(was, mine, stored) -> what to store; was: what this window knew as stored
//          (null: all of `mine` is new, all of `stored` stays);  old: for a test page only
//   await K.load(onFail) -> value | null      asks again every few seconds until the user folder answers; onFail() after the first failure
//   K.took(value)                             what this window shows of the loaded value: only what differs from it later is a change of the user
//   await K.save(get) -> bool                 get() -> all this window has;   K.saveSoon(get, ms, done(ok))
//   joinLists(was, mine, stored, id(x)) -> [x]    join for a list of things with a name

export const AREA = "voda-teren";
const AGAIN_MS = 3000;
const pageStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const revNo = (d) => +(/^r(\d+)_/.exec(d?.rev || "")?.[1] || 0);              // how many saves the document has seen

export function joinLists(was, mine, stored, id) {
  const J = JSON.stringify, old = new Map((was || []).map((x) => [id(x), J(x)])), here = new Map((mine || []).map((x) => [id(x), x])), out = [];
  for (const x of stored || []) {
    const k = id(x), m = here.get(k);
    if (m ? J(m) === old.get(k) : !old.has(k)) out.push(x); else if (m) out.push(m);      // not touched here, or new elsewhere: as stored; not here any more: deleted here
    here.delete(k);
  }
  for (const [k, x] of here) if (J(x) !== old.get(k)) out.push(x);            // the rest is new here (one deleted elsewhere and not touched here stays deleted)
  return out;
}

export function createStore({ api, sandbox = false, local = pageStorage(), signal }) {
  const read = (k) => { try { return JSON.parse(local?.getItem(k) || "null"); } catch { return null; } };
  const write = (k, v) => { try { local.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const forget = (k) => { try { local?.removeItem(k); } catch { /* no storage */ } };
  const testKey = (key) => `fapmap.voda-teren.${key}`;

  async function fetchKey(area, key) {
    for (let i = 0; ; i++) {
      try { return await api.get(`/api/store/${area}/${key}?missing=null`); } catch (err) {
        if (err?.status === 404) return null;
        if (i >= 2) throw err;
        await pause(400);
      }
    }
  }
  let queue = Promise.resolve();
  const inTurn = (fn) => (queue = queue.then(fn, fn));
  const put = (key, value) => inTurn(() => (sandbox ? write(testKey(key), value)
    : api.put(`/api/store/${AREA}/${key}`, value).then(() => true, () => false)));

  async function get(key, { old = null, strict = false } = {}) {
    if (sandbox) {
      const v = read(testKey(key));
      return v ?? (old ? read(old) : null);
    }
    let v = null;
    try { v = await fetchKey(AREA, key); } catch (err) {
      console.error(`voda-teren: ${key}`, err);
      if (strict) throw err;
      return old ? read(old) : null;
    }
    if (v !== null && v !== undefined) { if (old) forget(old); return v; }
    if (old) {
      v = read(old);
      if (v !== null && (await put(key, v))) forget(old);
      return v;
    }
    return null;
  }

  // what waits a moment for the next change: key -> {run() saves it now, leave() -> [address, value] for a window that closes}
  const waits = new Map();
  function later(key, ms, run, leave) {
    clearTimeout(waits.get(key)?.timer);
    const w = { leave, run() { clearTimeout(w.timer); if (waits.get(key) === w) waits.delete(key); return run(); } };
    w.timer = setTimeout(w.run, ms);
    waits.set(key, w);
  }
  const putSoon = (key, value, ms = 400) => later(key, ms, () => put(key, value), () => [`/api/store/${AREA}/${key}`, value]);
  const flush = () => { for (const w of [...waits.values()]) w.run(); };
  let send = null;                       // an app before leaving.js: the last moment before the window closes is not saved, as until now
  if (!sandbox) import("/shared/leaving.js").then((m) => { send = m.sendLeaving; }).catch(() => {});
  globalThis.addEventListener?.("pagehide", () => {
    if (sandbox) { flush(); return; }
    for (const w of waits.values()) { const x = send && w.leave(); if (x) { clearTimeout(w.timer); send(x[0], "PUT", x[1]).catch(() => {}); } }
    waits.clear();
  }, { signal });

  function kept(key, { old = null, join }) {
    const url = `/api/store/${AREA}/${key}`;
    let last, was = null, sending = "";           // last: the stored document as read or written last (undefined: not read yet)
    const next = (mine, known) => ({ ...join(known, mine, last), rev: `r${revNo(last) + 1}_${Math.random().toString(36).slice(2, 10)}` });
    const to = (...revs) => `${url}?rev=${encodeURIComponent([...new Set(revs)].join(","))}`;
    const save = (make) => inTurn(async () => {
      const mine = make();
      if (sandbox) return write(testKey(key), mine);
      if (last === undefined) return false;
      const seen = revNo(last);
      try {
        for (let i = 1; ; i++) {
          // nothing there any more, or an older one than this window saw: the server put the last good copy in the place of a damaged file, so nobody deleted what is missing in it
          const doc = next(mine, last === null || revNo(last) < seen ? null : was);
          try {
            sending = doc.rev;
            await api.put(to(last?.rev || ""), doc);
            last = doc; was = mine;
            return true;
          } catch (err) {
            if (err?.status !== 409 || i === 5) throw err;
            last = (await fetchKey(AREA, key)) ?? null;
          } finally { sending = ""; }
        }
      } catch (err) { console.error(`voda-teren: ${key} not saved`, err); return false; }
    });
    return {
      async load(onFail = null) {
        for (let told = false; ; ) {
          try { last = (await get(key, { old: sandbox ? old : null, strict: true })) ?? null; return last; } catch (err) {
            if (signal?.aborted) throw err;
            if (!told) onFail?.();
            told = true;
            await pause(AGAIN_MS);
          }
        }
      },
      took(value) { was = value; },
      save,
      saveSoon: (make, ms, done) => later(key, ms, () => save(make).then((ok) => { done?.(ok); return ok; }),
        () => (last === undefined ? null : [to(last?.rev || "", ...(sending ? [sending] : [])), next(make(), was)])),
    };
  }
  return { get, put, putSoon, kept, flush, old: (k) => (sandbox ? null : read(k)), forget: (k) => { if (!sandbox) forget(k); } };
}
