// One way back for all mods (user 28. 12. 2026: »da, pa lahko tudi gumb za vse skupaj«): the ↶ ↷ on top of the window 🧩 Modi. Written down are a switch, a
// slider of a layer, and every new step of a mod's own row ↶ ↷ (steps.js); a step of a mod is taken back by the mod itself. Nothing is kept over a reload.
//
// Contract:
//   record({id, text, undo(), redo()})       something was done; undo / redo may return a promise, false = it did not happen (the entry stays where it is), null = it no longer can (the entry goes)
//   forget(id)                               the mod is removed: nothing of it can be taken back any more
//   back() / forward() -> the entry or null  the newest one of all mods
//   can() -> {undo, redo, last: text | ""}
//   stepsOf(id) -> the steps.js row of a running mod, or null;  .used: it has had a step (or has a history of its content, which is only in its own ↶ ↷, not in the common one)
//   stepsFor(id, name, S, make) -> host.steps of that mod: make(tool) = createSteps, S = its scope (modscope.js)
//   onHistory(fn) -> off()                   fn(): something of the above has changed

import { t } from "./texts.js";

export const KEEP = 100;
const rows = new Map(), ears = new Set();
let done = [], undone = [], busy = null;                               // busy: the entry that is being taken back or put back
const tell = () => { for (const fn of [...ears]) fn(); };
export function onHistory(fn) { ears.add(fn); return () => ears.delete(fn); }

export function record(entry) {
  done = [...done, entry].slice(-KEEP);
  undone = [];
  tell();
}
export function forget(id) {
  const others = (e) => e.id !== id;
  done = done.filter(others); undone = undone.filter(others);
  tell();
}
export const can = () => ({ undo: !busy && done.length > 0, redo: !busy && undone.length > 0, last: done.at(-1)?.text || "" });

async function go(from, to, how) {
  const e = from().at(-1);
  if (!e || busy) return null;
  busy = e;
  tell();
  let ok = false, gone = false;
  try { const r = await e[how](); gone = r === null; ok = r !== false && !gone; } catch (err) { console.error("modhistory", err); }
  busy = null;
  if (ok || gone) {
    const list = from(), i = list.indexOf(e);
    if (i >= 0) list.splice(i, 1);
    if (ok && (how === "redo" || i === list.length)) to().push(e);       // something new was done meanwhile: then there is no way forward
  }
  tell();
  return ok ? e : null;
}
export const back = () => go(() => done, () => undone, "undo");
export const forward = () => go(() => undone, () => done, "redo");

export const stepsOf = (id) => rows.get(id) || null;
export const stepsFor = (id, name, S, make) => (tool) => {
  const heard = (what) => {
    if (busy?.steps === row) return;                                   // the common ↶ ↷ drives it
    if (what === "new") { row.used = true; record({ id, steps: row, text: t("modi.step", { name }), undo: async () => { if (!row.can(true).undo) return null; await row.undo(true); }, redo: async () => { if (!row.can(true).redo) return null; await row.redo(true); } }); return; }
    // taken back or put back in the mod itself: its newest entry goes over to the other list
    const [from, to] = what === "back" ? [done, undone] : [undone, done], i = from.findLastIndex((e) => e.steps === row);
    if (i >= 0) to.push(...from.splice(i, 1));
    tell();
  };
  const row = make({ ...tool, heard });
  row.used = !!row.hasOwn;
  rows.set(id, row);
  S.own(() => {
    if (rows.get(id) === row) rows.delete(id);
    const others = (e) => e.steps !== row;
    done = done.filter(others); undone = undone.filter(others);
    tell();
  });
  return row;
};
