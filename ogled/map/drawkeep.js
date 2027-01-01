// Keeps the drawing of ✏ Risanje in the user store so that no work is lost (break test 22. 12. 2026,
// docs/testi/2026-12-22_porocilo_lomljenje.md): written only after the stored one was read, at once after every change
// (one save at a time), tried again every few seconds after a failure, put together with what another window saved
// (409: the stored "rev" is not the one read; drawmerge.js), and sent on the way out when the window closes.
//
// Contract: keepDrawing({api, uid, blank, get, set, shown, copied, say, T}) -> {load, save, sane, take, unread}
//   get() / set(doc)   the drawing shown now;   blank() -> an empty one;   uid(prefix) -> a new id
//   shown()            the drawing was replaced or merged: draw it again;   copied() = a map was added to Moje karte
//   say(key, values?, ms?)  a message of map.draw;   T(key) -> its text
//   load()             reads the stored drawing; changes made meanwhile are added to it
//   save()             the drawing was changed;   unread() -> the stored drawing is not known yet: what is shown is not all of it
//   sane(stored)       -> a drawing that can be drawn, or null;   take(d) shows a copy of d
// "rev" = "r<number of saves>_<random>": a stored document with a lower number is an older one (the server put the last
// good copy in the place of a damaged file, app/core/store.py), so the drawing of this window wins as a whole.
// "was" = the revs before it, the newest first: when the answer to a save was lost and another window has saved since,
// it tells that this window's save is in there, so what the other window then deleted does not come back.
// Two windows with different maps open: the map drawn in last is the current one, the other one is kept in Moje karte
// "(drugo okno)" before it is replaced, and each window says so once.

import { mergeDrawing, changesOf } from "./drawmerge.js";
import { HEX, cleanFeature } from "./geoio.js";
import { sendLeaving } from "../shared/leaving.js";

const STORE = "/api/store/map/drawing";
const BEFORE = "/api/store/map/drawing_prej";       // the map replaced last (read by app/map/drawing.py)
const CHANGES = "/api/map/drawing/changes";
const RETRY_MS = 3000;
const WAS_MAX = 30, SENT_MAX = 5;

const revNo = (rev) => +(/^r(\d+)_/.exec(rev || "")?.[1] || 0);

export function keepDrawing({ api, uid, blank, get, set, shown, copied, say, T }) {
  let base = structuredClone(get());          // the drawing as last read or saved (with its "rev")
  let ready = false;                          // the stored drawing was read: only then may it be written
  let dirty = false, saving = null, reading = Promise.resolve(), failed = "", loadT = null, saveT = null;
  const mine = new Set();                     // revs sent by this window: an answer may be lost although it was saved
  let sent = [];                              // the drawings sent since base without an answer, the newest last
  const told = new Set();                     // maps of another window the user was told about

  function sane(d) {
    if (!d || !Array.isArray(d.features)) return null;
    const layers = (Array.isArray(d.layers) ? d.layers : []).filter((l) => l && typeof l.id === "string");
    const out = { ...blank(), ...d, layers: layers.length ? layers.map((l) => (HEX.test(l.color || "") ? l : { ...l, color: "#f59e0b" })) : blank().layers };      // the colour goes into HTML
    if (!out.layers.some((l) => l.id === out.active)) out.active = out.layers[0].id;
    out.features = [];
    const odd = [], ids = new Set();          // odd: cannot be drawn, kept in the file, never thrown away
    d.features.forEach((f, i) => {
      const good = cleanFeature(f);
      if (!good) { if (f) odd.push(f); return; }
      let id = good.id;                       // every id once; a missing one is made from the place in the list, so two
      if (!id || ids.has(id)) {               // windows reading the same stored drawing give it the same id (merge)
        id = `${id || "f"}_n${i}`;
        while (ids.has(id)) id += "_";
      }
      out.features.push(id === good.id ? good : { ...good, id });
      ids.add(id);
    });
    if (odd.length) out.unshown = [...(Array.isArray(d.unshown) ? d.unshown : []), ...odd];
    return out;
  }

  function show(d) { const { rev, was, ...doc } = d; set(doc); }
  const take = (d) => show(structuredClone(d));

  // one reading after another: two at once could take an older drawing over a newer one
  const load = () => (reading = reading.then(read));

  async function read() {
    clearTimeout(loadT);
    ready = false;                            // what is drawn while it is being read is added after it (absorb)
    await saving;
    try {
      const theirs = sane(await api.get(`${STORE}?missing=null`));
      if (theirs && dirty) await absorb(theirs);
      else if (theirs) { base = theirs; sent = []; take(theirs); }
    } catch {                                 // not read: nothing is written over it, asked again
      if (!failed) say("not_loaded");
      failed = "load";
      loadT = setTimeout(load, RETRY_MS);
      return;
    }
    if (failed === "load") failed = "";
    ready = true;
    shown();
    if (dirty) pump();
  }

  // the stored drawing and this window's changes put together
  async function absorb(theirs) {
    const last = sent.findLast((d) => Array.isArray(theirs.was) && theirs.was.includes(d.rev));
    if (last) base = last;                    // it was saved after all, and the other window went on from it
    const fresh = isFresh();
    if (mine.has(theirs.rev)) {               // this window's own save: everything of it is already in the drawing
    } else if (!fresh && theirs.id !== get().id) {        // another map is open in the other window: kept in Moje karte
      const key = `${String(theirs.id).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 50)}_okno2`;    // as other_key in app/map/drawing.py
      if (theirs.features.length) {           // not kept -> an error: then nothing is written over it either
        await api.put(`/api/store/mymaps/${key}`, { ...theirs, id: key, title: `${theirs.title} (${T("other_window")})` });
        copied();
        if (!told.has(theirs.id)) say("other_map", { title: theirs.title }, 9000);
        told.add(theirs.id);
      }
    } else if (fresh || revNo(theirs.rev) >= revNo(base.rev)) show(mergeDrawing(base, get(), theirs, { fresh }));
    base = structuredClone(theirs);
    sent = [];
  }

  // nothing was stored when this window read it, and nothing has been saved by it
  const isFresh = () => !base.rev && !base.features.length;

  function save() {
    dirty = true;
    pump();
  }

  function pump() {
    if (ready && !saving) saving = write().finally(() => { saving = null; if (dirty && !failed) pump(); });
  }

  let revTop = 0, before = null;
  const nextRev = () => {
    revTop = Math.max(revTop, revNo(base.rev)) + 1;
    return uid(`r${revTop}`);
  };

  // the drawing to send; the same one again (with its rev) when nothing changed since a try without an answer
  function toSend() {
    const was = [base.rev, ...(Array.isArray(base.was) ? base.was : [])].filter(Boolean).slice(0, WAS_MAX);
    const now = JSON.parse(JSON.stringify({ ...get(), was })), last = sent.at(-1);
    if (last && JSON.stringify({ ...last, rev: undefined }) === JSON.stringify(now)) return last;
    now.rev = nextRev();
    mine.add(now.rev);
    sent = [...sent, now].slice(-SENT_MAX);
    return now;
  }

  async function write() {
    clearTimeout(saveT);
    while (dirty) {
      dirty = false;
      const now = toSend();
      try {
        // another map was opened here: the one before it may still be open in another window
        if (base.id !== now.id && base.features.length && before !== base.rev) { await api.put(BEFORE, base); before = base.rev; }
        await api.put(`${STORE}?rev=${encodeURIComponent(base.rev || "")}`, now);
        base = now;
        sent = [];
        if (failed) say("saved_again");
        failed = "";
      } catch (e) {
        dirty = true;
        if (e.status === 409) {
          try {
            const stored = await api.get(`${STORE}?missing=null`), theirs = sane(stored);
            if (theirs) { await absorb(theirs); shown(); continue; }
            const rev = (stored && typeof stored.rev === "string" && stored.rev) || "";
            if (rev !== (base.rev || "")) { base = { ...base, rev }; continue; }   // stored one cannot be drawn: this one is kept
          } catch { /* asked again below */ }
        }
        const why = e.status && e.status !== 409 ? e.message : T("no_answer");
        if (failed !== why) say("not_saved", { error: why }, 8000);
        failed = why;
        if (e.status !== 413 && e.status !== 400) saveT = setTimeout(pump, RETRY_MS);     // too big: only after a change
        return;
      }
    }
  }

  // the window closes while something is not saved yet: the changes (not the whole drawing, which may be far over what
  // the browser still sends then) go on the way out, whatever another window saved; and the browser asks before it closes
  globalThis.addEventListener?.("beforeunload", (e) => { if (dirty || saving) e.preventDefault(); });
  globalThis.addEventListener?.("pagehide", () => {
    if (!(dirty || saving)) return;
    const now = get(), { id, title, description, date, active } = now;
    const docs = [base, ...sent];
    if (id !== base.id && !isFresh()) docs.push({ layers: [], features: [] });       // another map was opened: all of it
    sendLeaving(CHANGES, "POST", { rev: nextRev(), revs: [base, ...sent].map((d) => d.rev || ""), base: isFresh() ? "" : base.id, head: { id, title, description, date, active },
      ...changesOf(docs, now), all_layers: now.layers, other: `${title} (${T("other_window")})` }).catch(() => {});
  }, { capture: true });                      // before the others that save now (leaving.js)

  return { load, save, sane, take, unread: () => !ready };
}
