// Velikost besedila in menijev (user 25. 12. 2026: »Velikost texta, oziroma povecava celotnega menija, nastavitev in napisov
// po celotni aplikaciji, dodaj gumb za to opcijo.«): the button Aa (an ordinary one of the button column of Zemljevid and Slovenija 3D,
// in the strip on top of the other views) and the first part of Nastavitve make the whole interface 80–200 %.
//
// How: CSS `zoom` on <html>, because every font, gap and width of the app and of 170 mods is in px. So all that anybody ever
// puts on the page grows without knowing about it. Two things are set back by 1/k (shell.css, "Velikost"): the map
// (.leaflet-container) and the picture of Slovenija 3D (.t3-canvas); k · 1/k is exactly 1 in Chromium for every step, so tiles and
// terrain keep their pixels, sharpness and speed. Inside the map the popups, tooltips, HTML markers and controls get the zoom
// again (web/map/leaflet.js keeps them on their place), canvas markers and grid names count with scale(). Not chosen: zoom on
// each container of the interface (what a mod adds beside them would stay small) and the browser's own zoom (a page cannot set it, and it blurs the map).
// At 100 % nothing of this is on the page: no zoom, no class, no changed style sheet.
//
// What the browser says then (Chromium 128 and later, measured in Edge 159):
//   getBoundingClientRect(), clientX/Y, innerWidth, elementFromPoint   px of the WINDOW
//   offset*, client*, scroll*, offsetX/Y, getComputedStyle, ResizeObserver, style.left …   the element's OWN px (window px / zoom)
//   So a ratio (x / rect.width) and a pick on the map or in 3D are right as they are; only window px written into a style have to
//   be divided: boxOf(el) and pointOf(event, el) below give both in own px. windows.js, fab.js, flow.js … count with them.
//   vw, vh and @media (max-width) do not know about zoom: a window of 100vh would be twice as high as the screen. adapt() divides
//   them in every style sheet of the page, also in those of the mods and in those that come later.
//
// Kept in settings.ui.textSize (80–200, shared state, user folder); shell.js applies it before the first view is drawn.
//
// Contract:
//   STEPS;  cleanSize(raw) -> one of STEPS (100 for nonsense);  nextSize(size, ±1);  sizeOf(settings)
//   applySize(raw) -> the size;  scale() -> 0.8 … 2, what is applied now;  zoomOf(el) -> the zoom of that element (1 in the map)
//   boxOf(el, z = zoomOf(el)) -> its box in own px (at 100 % the DOMRect itself);  pointOf(event, el) -> {x, y} in the px of el
//   scaleUnits(css, k), scaleMedia(text, k)   the pure parts of adapt(), tested in node (tests/test_ui_size.py)
//   sizeControls({state, t}) -> − 100 % + »Običajna velikost«;  sizeButton({state, t, cls}) -> Aa, opens the small window

import { h } from "./dom.js";
import { bigTips } from "./uitips.js";

export const STEPS = [80, 90, 100, 110, 125, 150, 175, 200];
const NORMAL = 100, EDGE = 6;

// ------------------------------------------------------------------ pure
export function cleanSize(raw) {
  const v = typeof raw === "number" && Number.isFinite(raw) ? raw : NORMAL;
  return STEPS.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) ? s : best), NORMAL);
}
export const nextSize = (size, dir) => STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(cleanSize(size)) + dir))];
export const sizeOf = (settings) => cleanSize(settings?.ui?.textSize);

const round = (v) => +v.toFixed(4), UNITS = /\d[dsl]?v(?:w|h|min|max)\b/;
export const scaleUnits = (css, k) => css.replace(/(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))([dsl]?v(?:w|h|min|max))\b/g, (_, n, unit) => `${round(n / k)}${unit}`);
export const scaleMedia = (text, k) => (/width|height/.test(text) ? text.replace(/(\d+\.?\d*|\.\d+)px/g, (_, n) => `${round(n * k)}px`) : text);

// ------------------------------------------------------------------ measuring
let now = 1;
export const scale = () => now;
export const zoomOf = (el) => (el?.currentCSSZoom > 0 ? el.currentCSSZoom : 1);

export function boxOf(el, z = zoomOf(el)) {
  const r = el.getBoundingClientRect();
  return z === 1 ? r : { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z };
}
export function pointOf(ev, el) {
  const z = zoomOf(el);
  return { x: ev.clientX / z, y: ev.clientY / z };
}

// ------------------------------------------------------------------ style sheets: vw, vh and the widths in @media
// Property by property: the whole text of a rule written back loses parts of a shorthand with var() (seen in .legend-panel).
const own = new WeakMap();                        // rule -> what its author wrote: the condition, or [[property, value, priority]] (gone with its sheet)
function adapt(sheet) {
  let rules;
  try { rules = sheet?.cssRules; } catch { return; }      // a sheet of another address: not readable
  for (const r of rules || []) {
    if (r.styleSheet) adapt(r.styleSheet);                // @import
    const cond = r.media, css = r.style;
    if (cond && (own.has(r) || /px/.test(cond.mediaText))) {
      if (!own.has(r)) own.set(r, cond.mediaText);
      cond.mediaText = scaleMedia(own.get(r), now);
    } else if (css && (own.has(r) || UNITS.test(css.cssText))) {
      if (!own.has(r)) own.set(r, [...css].map((p) => [p, css.getPropertyValue(p), css.getPropertyPriority(p)]).filter(([, v]) => UNITS.test(v)));
      for (const [p, v, prio] of own.get(r)) css.setProperty(p, scaleUnits(v, now), prio);
    }
    if (r.cssRules?.length) adapt(r);
  }
}

let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  document.addEventListener("load", (e) => { if (now !== 1 && e.target.sheet) adapt(e.target.sheet); }, true);      // a part or a mod loads its css
  new MutationObserver((list) => {
    if (now !== 1) for (const m of list) for (const n of m.addedNodes) if (n.tagName === "STYLE") adapt(n.sheet);
  }).observe(document.head, { childList: true });
  // the row of views goes into more lines when it does not fit: what stands under it (--pill-space) moves down
  const bar = document.getElementById("topbar"), root = document.documentElement;
  if (bar) new ResizeObserver(() => root.style.setProperty("--pill-h", `${bar.offsetHeight + 10}px`)).observe(bar);
}

export function applySize(raw) {
  const size = cleanSize(raw), k = size / 100, root = document.documentElement;
  if (k === now) return size;
  now = k;
  root.classList.toggle("ui-sized", k !== 1);
  if (k === 1) { root.style.zoom = ""; for (const p of ["--ui-k", "--ui-back"]) root.style.removeProperty(p); } else {
    root.style.zoom = String(k);
    root.style.setProperty("--ui-k", String(k));
    root.style.setProperty("--ui-back", String(1 / k));
    watch();
  }
  for (const s of document.styleSheets) adapt(s);
  bigTips(() => now !== 1);
  window.dispatchEvent(new CustomEvent("fapmap:ui-size", { detail: { scale: k } }));      // the maps (leaflet.js) and mods that draw names on a canvas
  // the room for the map, the windows and the columns has changed, as when the window is made smaller
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  return size;
}

// ------------------------------------------------------------------ − 100 % +
export function sizeControls({ state, t, moved = () => {} }) {
  const T = (k) => t(`ui.size_${k}`), at = () => sizeOf(state.get("settings"));
  const set = (size, btn) => {
    if (size === at()) return;
    const was = btn.getBoundingClientRect();
    state.setSetting("ui", { ...(state.get("settings").ui || {}), textSize: size });
    moved(btn, was);
  };
  const B = (id, text, label, go) => h("button", { type: "button", class: "ui-btn ui-size-btn", dataset: { size: id }, title: label, "aria-label": label, onclick: (e) => set(go(), e.currentTarget) }, text);
  const less = B("less", "−", T("less"), () => nextSize(at(), -1)), more = B("more", "+", T("more"), () => nextSize(at(), 1));
  const normal = h("button", { type: "button", class: "ui-btn", dataset: { size: "normal" }, onclick: (e) => set(NORMAL, e.currentTarget) }, T("normal"));
  const value = h("output", { class: "ui-size-val", "aria-live": "polite" });
  const el = h("div", { class: "ui-size", role: "group", "aria-label": T("title") }, less, value, more, normal);
  let seen = false;
  const paint = () => {
    if (el.isConnected) seen = true; else if (seen) { off(); return; }      // drawn anew by its owner
    const s = at();
    value.textContent = `${s} %`;
    less.disabled = s === STEPS[0]; more.disabled = s === STEPS.at(-1); normal.disabled = s === NORMAL;
  };
  const off = state.subscribe("settings", paint);
  paint();
  return el;
}

// in Nastavitve: the pressed button stays under the mouse, the panel scrolls instead
export function scrollBack(btn, was) {
  for (let p = btn.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    p.scrollTop += (btn.getBoundingClientRect().top - was.top) / zoomOf(p);
    return;
  }
}

// ------------------------------------------------------------------ Aa and its small window
let win = null;
export function closeSizeWindow() { win?.close(); }

export function sizeButton({ state, t, cls }) {
  const label = t("ui.size_title");
  return h("button", { type: "button", class: cls, title: label, "aria-label": label, "aria-haspopup": "dialog", dataset: { uiSizeBtn: "" },
    onclick: (e) => { const again = win; closeSizeWindow(); if (!again) openSizeWindow(e.currentTarget, { state, t }); } }, h("span", { class: "ui-aa" }, "Aa"));
}

function openSizeWindow(anchor, { state, t }) {
  const put = (x, y) => {                         // own px of the window; always whole on the screen
    const z = zoomOf(el);
    el.style.left = `${Math.max(EDGE, Math.min(x, innerWidth / z - el.offsetWidth - EDGE))}px`;
    el.style.top = `${Math.max(EDGE, Math.min(y, innerHeight / z - el.offsetHeight - EDGE))}px`;
  };
  // the pressed button stays under the mouse, so it can be pressed again and again (− and + at the ends: the window stands at the right edge)
  const stay = (btn, was) => {
    const z = zoomOf(el), a = boxOf(btn), b = boxOf(el);
    put(b.left + (was.left + was.width / 2) / z - (a.left + a.width / 2), b.top + (was.top + was.height / 2) / z - (a.top + a.height / 2));
  };
  const el = h("div", { class: "ui-size-win", role: "dialog", "aria-label": t("ui.size_title") },
    h("div", { class: "ui-size-head" }, h("b", {}, t("ui.size_title")),
      h("button", { type: "button", class: "ui-size-x", title: t("ui.close"), "aria-label": t("ui.close"), onclick: () => win.close() }, "×")),
    sizeControls({ state, t, moved: stay }), h("small", {}, t("ui.size_help")));
  const out = (e) => { if (!el.contains(e.target) && !e.target.closest?.("[data-ui-size-btn]")) win.close(); };
  const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); win.close(); anchor.focus?.(); } };
  const fit = () => { const b = boxOf(el); put(b.left, b.top); };
  document.body.append(el);
  const r = boxOf(anchor, zoomOf(el)), column = !!anchor.closest(".fab-col"), left = r.left - el.offsetWidth - 10;
  if (column) put(left < EDGE ? r.right + 10 : left, r.top); else put(r.right - el.offsetWidth, r.bottom + 8);
  document.addEventListener("pointerdown", out, true);
  document.addEventListener("keydown", esc, true);
  window.addEventListener("resize", fit);
  win = { close() {
    el.remove();
    document.removeEventListener("pointerdown", out, true);
    document.removeEventListener("keydown", esc, true);
    window.removeEventListener("resize", fit);
    win = null;
  } };
  el.querySelector("[data-size=more]:not(:disabled), [data-size=less]")?.focus({ preventScroll: true });
}
