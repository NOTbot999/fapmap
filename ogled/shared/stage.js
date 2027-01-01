// A game of a small mod over the whole window of the app (user 29. 12. 2026 about Velikan: »rad bi čez cel zaslon, tako kot nekatere druge igre«).
// The parts of the mod's window move there and come back, so the game goes on. With CSS only: requestFullscreen does not work for an element everywhere
// (the same as ⛶ in a row of 🧩 Modi, modopen.js; the words are the same too: modi.full …). Styles: modkit.css .mk-stage.
//
// Contract:
//   stage(M, {title, canvas () => the picture, top, side, bottom () => [elements], onSize?()}) -> {btn: the button ⛶ for the mod's window, open() -> bool, close(), isOpen()}
//        top: over the picture on the left (title, bars);  side: on the right (results);  bottom: the buttons of the game
//        onSize: the picture got another size (a 2D canvas sets its width and height; a world of landmodel.js does it by itself)
//        Esc, ✕ and the closing of the mod's window end it: a mod calls close() in its own close()
//   sizeOf(canvas, most = 1600) -> [width, height] in pixels for a 2D canvas that fills its place (pure but for the two sizes it reads)
//   A mod that must also run in an older app reads this file with import(…).catch(() => null) and leaves the button out then.
import { h } from "/shell/dom.js";

export function sizeOf(canvas, most = 1600) {
  const w = canvas.clientWidth || 640, v = canvas.clientHeight || 640, k = Math.min(1, most / Math.max(w, v)) * (Math.max(w, v) < 800 ? 1.5 : 1);
  return [Math.round(w * k), Math.round(v * k)];
}
export function stage(M, { title, canvas, top = () => [], side = () => [], bottom = () => [], onSize = null }) {
  const t = M.host.t;
  let el = null, back = [], watch = null;
  const move = (nodes, into) => { for (const n of nodes) { if (!n) continue; const mark = document.createComment("stage"); n.replaceWith(mark); back.push([mark, n]); into.append(n); } };
  const focus = () => canvas()?.focus({ preventScroll: true });
  const btn = h("button", { type: "button", class: "mk-btn", title: t("modi.full_hint"), onclick: () => open() }, `⛶ ${t("modi.full")}`);
  function open() {
    if (el || !canvas()) return false;
    const a = h("div", { class: "mk-stage-top" }), b = h("div", { class: "mk-stage-side" }), c = h("div", { class: "mk-stage-bottom" });
    el = h("div", { class: "mk-stage", role: "dialog", "aria-label": title, dataset: { noWindow: "1" } });
    move([canvas()], el); move(top(), a); move(side(), b); move(bottom(), c);
    el.append(a, b, c, h("button", { type: "button", class: "mk-btn mk-stage-out", title: "Esc", onclick: () => close() }, `✕ ${t("modi.leave_full")}`));
    // the keys of the app (M, L, R …) do not start here; Escape leaves, and nobody else hears it
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }, true);
    for (const type of ["keydown", "keyup"]) el.addEventListener(type, (e) => e.stopPropagation());
    // a click on a button leaves the keys with the game (a press of Enter or the space bar stays on the button)
    el.addEventListener("click", (e) => { if (e.detail && el && !e.target.closest("input, select, a")) focus(); });
    document.body.append(el);
    if (onSize) { watch = new ResizeObserver(() => { if (el) onSize(); }); watch.observe(canvas()); onSize(); }
    focus();
    return true;
  }
  function close() {
    if (!el) return;
    const was = el; el = null; watch?.disconnect(); watch = null;
    for (const [mark, n] of back.splice(0)) mark.replaceWith(n);
    was.remove(); onSize?.(); if (M.isOpen()) focus();
  }
  M.gone(close);
  return { btn, open, close, isOpen: () => !!el };
}
