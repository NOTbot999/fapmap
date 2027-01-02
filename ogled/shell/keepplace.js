// A list of settings that is drawn anew after a click stays where the person was in it (user 1. 1. 2027: »ob vklopu gumba v settings meniju se meni avtomatsko teleportira
// na vrh«): how far it was scrolled, the button that had the focus (the keyboard goes on from it) and the open folds.
//
// Contract:
//   keepPlace(el, draw) -> what draw() gave    el: what is drawn anew (its content, not itself).
//   keepScroll(el, fn) -> what fn() gave       only the scrolling of el and of what is in it; for code that measures it at its full height

const moved = new Set();                       // what was ever scrolled: nobody has to look through the whole page
globalThis.document?.addEventListener?.("scroll", (e) => { if (e.target?.nodeType === 1) moved.add(e.target); }, { capture: true, passive: true });

export function keepScroll(el, fn) {
  const at = [];
  for (const x of moved) {
    if (!x.isConnected) moved.delete(x);
    else if ((x === el || el.contains(x) || x.contains(el)) && (x.scrollTop || x.scrollLeft)) at.push([x, x.scrollTop, x.scrollLeft]);
  }
  try { return fn(); } finally {
    for (const [x, top, left] of at) { if (x.scrollTop !== top) x.scrollTop = top; if (x.scrollLeft !== left) x.scrollLeft = left; }
  }
}

const CAN = "button, input, select, textarea, a[href], summary, [tabindex]";
// what an element is, whoever makes it: its id, its data, its name; without any of these its words
const sign = (e) => [e.tagName, e.id, JSON.stringify({ ...e.dataset }), e.getAttribute?.("aria-label") || (e.id || Object.keys(e.dataset).length ? "" : e.textContent)].join("\n");
const fold = (d) => d.id || d.querySelector("summary")?.textContent || "";

export function keepPlace(el, draw) {
  const was = document.activeElement, inside = !!was && was !== el && !!el.contains?.(was);
  const alike = () => [...el.querySelectorAll(CAN)].filter((e) => sign(e) === key), key = inside && sign(was), then = inside ? alike() : [], no = then.indexOf(was);
  const folds = el.querySelectorAll ? new Map([...el.querySelectorAll("details")].map((d) => [fold(d), d.open])) : new Map();
  return keepScroll(el, () => {
    const out = draw();
    if (folds.size) for (const d of el.querySelectorAll("details")) { const open = folds.get(fold(d)); if (open !== undefined && d.open !== open) d.open = open; }
    // others like it came or went: nobody knows which one it was, and the next key must not switch a wrong one
    if (inside && !el.contains(document.activeElement)) { const all = alike(); if (all.length === then.length) all[no]?.focus({ preventScroll: true }); }
    return out;
  });
}
