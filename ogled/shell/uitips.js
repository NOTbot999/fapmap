// The hints of the buttons (title="…") in the size of the interface: the browser draws them itself, always in the same small
// letters, so with another size (uisize.js) the app shows its own instead. At 100 % this file does nothing.
//
// While the mouse is on the element its title is taken away (else both would show) and given back after; a title that the
// owner sets meanwhile wins. Keyboard and screen readers read aria-label or the title as before.
//
// Contract: bigTips(on)   on() -> are they wanted now; called again and again, listens once.  placeTip(box, tip, room) -> {x, y} (pure)

import { h } from "./dom.js";

const WAIT_MS = 450, GAP = 8;

// under the element, above it when there is no room; all in the same px
export function placeTip(box, tip, room) {
  const x = Math.max(4, Math.min(box.left + box.width / 2 - tip.width / 2, room.width - tip.width - 4));
  const below = box.bottom + GAP, above = box.top - GAP - tip.height;
  return { x, y: below + tip.height <= room.height - 4 || above < 4 ? Math.min(below, Math.max(4, room.height - tip.height - 4)) : above };
}

let listening = false;
export function bigTips(on) {
  if (listening || !on()) return;
  listening = true;
  let at = null, text = "", tip = null, timer = 0;
  const end = () => {
    clearTimeout(timer);
    tip?.remove();
    if (at && !at.hasAttribute("title")) at.setAttribute("title", text);
    at = tip = null;
  };
  const show = () => {
    if (!at?.isConnected) { end(); return; }
    tip = h("div", { class: "ui-tip", role: "tooltip" }, text);
    document.body.append(tip);
    const z = tip.currentCSSZoom || 1, r = at.getBoundingClientRect();
    const p = placeTip({ left: r.left / z, top: r.top / z, bottom: r.bottom / z, width: r.width / z }, { width: tip.offsetWidth, height: tip.offsetHeight },
      { width: innerWidth / z, height: innerHeight / z });
    tip.style.left = `${p.x}px`;
    tip.style.top = `${p.y}px`;
  };
  document.addEventListener("pointerover", (e) => {
    const el = e.pointerType === "touch" ? null : e.target.closest?.("[title]");
    if (at && (at === el || at.contains(e.target)) && !(el && el !== at)) return;
    end();
    if (!el || !on() || !el.title?.trim?.()) return;
    at = el; text = el.getAttribute("title");
    el.removeAttribute("title");
    timer = setTimeout(show, WAIT_MS);
  }, true);
  for (const ev of ["pointerdown", "wheel", "keydown", "blur"]) window.addEventListener(ev, () => { clearTimeout(timer); tip?.remove(); tip = null; }, { capture: true, passive: true });
  document.documentElement.addEventListener("pointerleave", end);
}
