// The short guide of a new user (user 25. 12. 2026: »Vodiča ni bilo«): a card in the corner, the map stays seen and usable behind it. It says what
// the big buttons are and turns on the usual ones on request; the whole guide is web/vodic.html. It comes at every start until it is finished or skipped.
//
// Contract:
//   openTour({state, t}) -> the card (an open one is used again)      closeTour()      also from Nastavitve → Navodila (uisettings.js)
//   STEPS: [{id, target?: a CSS selector that gets a ring, act?: (state) -> void, done?: (state) -> bool, only?: () -> bool}]
//     texts: guide.<id>.title, guide.<id>.text, and guide.<id>.act, guide.<id>.acted for a step with a button; title_phone, text_phone: said on a phone (phone.js)
import { h, clear } from "./dom.js";
import { has } from "../shared/texts.js";
import { showBasic } from "./firststate.js";
import { isPhone } from "./phone.js";
import { openGuide, redrawUiSettings } from "./uisettings.js";

const seen = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length) || null;
export const STEPS = [
  { id: "hello" },
  { id: "gear", target: ".fab-gear" },
  { id: "basic", target: ".fab-col", only: () => !isPhone(), act: showBasic, done: (s) => { const x = s.get("settings"); return !x.ui?.pillHidden && !x.fab?.map?.hidden?.includes("layers"); } },
  { id: "views", target: "#topbar .view-pill" },
  { id: "franc", target: ".fr-root", only: () => !!seen(".fr-root") },
  { id: "data" },
];

let open = null;
export const closeTour = () => open?.close();

export function openTour({ state, t }) {
  if (open) return open.el;
  const T = (k, v) => t(`guide.${k}`, v), back = document.activeElement;
  const title = h("h2", { id: "tour-title", tabindex: "-1" }), text = h("p", {}), more = h("div", { class: "tour-more" }), at = h("span", { class: "tour-at" });
  const prev = h("button", { type: "button", class: "ui-btn", id: "tour-prev", onclick: () => go(-1) }, T("prev"));
  const next = h("button", { type: "button", class: "ui-btn tour-main", id: "tour-next", onclick: () => go(1) });
  const skip = h("button", { type: "button", class: "tour-skip", id: "tour-skip", onclick: () => finish() }, T("skip"));
  const el = h("section", { class: "tour", id: "tour", role: "dialog", "aria-labelledby": "tour-title" }, h("div", { class: "tour-head" }, at, skip), title, text, more, h("div", { class: "tour-foot" }, prev, next));
  let i = 0, ring = null;
  const list = () => STEPS.filter((s) => !s.only || s.only());
  let steps = list();

  function mark() {                                       // the target may come later (the map still loads) or be made anew; Franc too
    if (!i) { steps = list(); at.textContent = T("at", { n: 1, of: steps.length }); }
    const now = steps[i].target ? seen(steps[i].target) : null;
    if (now === ring) return;
    ring?.classList.remove("tour-ring");
    ring = now;
    ring?.classList.add("tour-ring");
  }
  function paint(focus = true) {
    const s = steps[i], last = i === steps.length - 1;
    const say = (k) => T(isPhone() && has(`guide.${s.id}.${k}_phone`) ? `${s.id}.${k}_phone` : `${s.id}.${k}`);
    title.textContent = say("title");
    text.textContent = say("text");
    at.textContent = T("at", { n: i + 1, of: steps.length });
    prev.hidden = !i;
    skip.hidden = last;
    next.textContent = T(last ? "end" : "next");
    clear(more);
    if (s.act) {
      if (s.done(state)) more.append(h("p", { class: "tour-ok", role: "status" }, "✓ ", T(`${s.id}.acted`)));
      else more.append(h("button", { type: "button", class: "ui-btn", id: "tour-act", onclick: () => { s.act(state); redrawUiSettings(); paint(); } }, T(`${s.id}.act`)));
    }
    if (last) more.append(h("button", { type: "button", class: "ui-btn", id: "tour-guide", onclick: () => openGuide(state.get("view")) }, T("whole")));
    mark();
    if (focus) title.focus({ preventScroll: true });
  }
  function go(d) {
    if (i + d >= steps.length) { finish(); return; }
    const id = steps[i].id;
    steps = STEPS.filter((s) => s.id === id || !s.only || s.only());      // Franc may have come or gone meanwhile
    i = Math.max(0, Math.min(steps.length - 1, steps.findIndex((s) => s.id === id) + d));
    paint();
  }
  function close() {
    clearInterval(timer);
    off();
    ring?.classList.remove("tour-ring");
    el.remove();
    open = null;
    (back?.isConnected ? back : document.getElementById("ui-tour"))?.focus?.();
  }
  function finish() {
    state.setSetting("guide", { done: true });
    close();
  }
  el.addEventListener("keydown", (e) => {                 // keys pressed here do not move the map
    e.stopPropagation();
    if (e.key === "Escape") finish();
  });
  const off = state.subscribe("settings", () => { if (steps[i].act) paint(false); });
  const timer = setInterval(mark, 400);
  open = { el, close };
  document.body.append(el);
  paint();
  return el;
}
