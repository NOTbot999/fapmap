// The one row of buttons every mod's panel has (user 24. 12. 2026: »POČISTI, NAPREJ, NAZAJ, restart/reset gumbi za vse mode«):
//   ↶ Nazaj · ↷ Naprej   through the mod's own choices, as many as KEEP steps
//   🗑 Počisti            takes away what the mod drew or found
//   ↺ Ponastavi          the mod's first choices (and Počisti); ↶ Nazaj brings the choices back
// What the user saved (places, paths, placed things) is never deleted by any of them.
//
// A mod only says how its choices are read and put back; the row itself notices a change after every click, key and
// moved slider in the panel. Mods get it from the host, so an older app simply has no row:
//   const steps = host.steps?.({ get, set, first, clear });      (Slovenija 3D: the host, map: ctx)
//   steps?.into(root)                                            after every building of the panel
//
// Contract:
//   createSteps({get, set, first?, partial?, clear?, isClear?, own?}, t) -> {into(root), note(), undo(), redo(), reset(), clear(), can()}
//     get() -> the choices, plain JSON (a mode, sizes, switches; not results, not saved things)
//     set(choices)         puts them back: applies, saves, draws the panel; may return a promise
//     first                the choices of a new user (default: those at the first into())
//     partial: true        `first` names only the choices ↺ puts back, the others stay (something the user saved);
//                          set() then gets just these. With first {}: ↺ changes no choice
//     clear()              takes the drawn things away; may return a promise; none: the button is off;
//                          false = the user said no to its question: ↺ then leaves the choices as they are too
//     isClear() -> bool    nothing is drawn (the button is off)
//     own {undo(), redo(), can() -> {undo, redo}}   a mod with a history of its content (strokes, points): ↶ ↷ drive that one,
//                          and the choices when it has nothing (left) to take back
//     heard("new" | "back" | "forward")   from the app, not from the mod: a new step was written down, or one was taken back or put back (modhistory.js)
//     undo(true) / redo(true) / can(true)   the choices only, past `own` (modhistory.js: what it wrote down was a step of the choices)
//   can() -> {undo, redo, reset, clear}
//   history(first)         the list behind it (pure, tests/test_steps.py): .note(x) .back() .forward() .now() .can()

import { h } from "../shell/dom.js";

export const KEEP = 50;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = (x) => JSON.parse(JSON.stringify(x));

export function history(first) {
  let list = [copy(first)], at = 0;
  return {
    now: () => copy(list[at]),
    note(x) {
      if (same(x, list[at])) return false;
      list = [...list.slice(0, at + 1), copy(x)].slice(-KEEP - 1);
      at = list.length - 1;
      return true;
    },
    back() { if (at > 0) at--; return copy(list[at]); },
    forward() { if (at < list.length - 1) at++; return copy(list[at]); },
    can: () => ({ undo: at > 0, redo: at < list.length - 1 }),
  };
}

export function createSteps({ get, set, first = null, partial = false, clear = null, isClear = null, own = null, heard = () => {} }, t) {
  const T = (k) => t(`steps.${k}`);
  let past = null, start = first && copy(first), watched = null, busy = false, later = 0;
  const button = (id, sign, fn) => h("button", { type: "button", class: "steps-btn", dataset: { step: id }, title: T(`${id}_title`), onclick: (e) => { e.stopPropagation(); fn(); } },
    h("span", { "aria-hidden": "true" }, sign), " ", T(id));
  const B = { undo: button("undo", "↶", () => api.undo()), redo: button("redo", "↷", () => api.redo()),
    clear: button("clear", "🗑", () => api.clear()), reset: button("reset", "↺", () => api.reset()) };
  const el = h("div", { class: "steps-bar", role: "group", "aria-label": T("bar") }, Object.values(B));

  const goal = () => (partial ? { ...get(), ...start } : start);       // where ↺ leads
  const can = (only = false) => ({ undo: !!((!only && own?.can().undo) || past?.can().undo), redo: !!((!only && own?.can().redo) || past?.can().redo), reset: !!start && !same(get(), goal()), clear: !!clear && !isClear?.() });
  function paint() {
    const c = can();
    for (const [k, b] of Object.entries(B)) b.disabled = busy || !(k === "reset" ? c.reset || c.clear : c[k]);
  }
  function note() {
    if (busy || !past) return;
    const fresh = past.note(get());
    paint();
    if (fresh) heard("new");
  }
  // a click may change the choices a little later (a saved file is read, a place is picked)
  const soon = () => { clearTimeout(later); setTimeout(note, 0); later = setTimeout(note, 400); };

  async function run(fn) {
    if (busy) return;
    busy = true;
    paint();
    try { await fn(); } catch (err) { console.error("steps", err); }
    busy = false;
    paint();
  }
  const api = {
    el, note, can, hasOwn: !!own,
    undo: (only = false) => { note(); return run(async () => { if (!only && own?.can().undo) await own.undo(); else if (past?.can().undo) { await set(past.back()); heard("back"); } }); },
    redo: (only = false) => { note(); return run(async () => { if (!only && own?.can().redo) await own.redo(); else if (past?.can().redo) { await set(past.forward()); heard("forward"); } }); },
    clear: () => { note(); return run(async () => { await clear?.(); if (past?.note(get())) heard("new"); }); },
    reset: () => { note(); return run(async () => { if ((await clear?.()) === false) return; if (start && (!partial || !same(get(), goal()))) { if (past?.note(goal())) heard("new"); await set(copy(start)); } }); },
    into(root) {
      if (!root) return api;
      start ||= copy(get());
      past ||= history(get());
      watched?.disconnect();
      const put = () => {
        if (el.parentNode === root) return;
        const head = [...root.children].find((c) => /-head\b/.test(c.className) || c.tagName === "H3");
        if (head) head.after(el); else root.prepend(el);
      };
      put();
      watched = new MutationObserver(put);                   // a panel that draws itself again keeps its row
      watched.observe(root, { childList: true });
      if (!root.dataset.steps) {
        root.dataset.steps = "1";
        for (const ev of ["click", "change", "keyup"]) root.addEventListener(ev, (e) => { if (!el.contains(e.target)) soon(); });
      }
      note();
      paint();
      return api;
    },
  };
  return api;
}
