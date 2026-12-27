// The small button »F11 v okno« in the top right corner, only while the app covers the whole screen (user 26. 12. 2026). The app opens so (app/main.py
// open_window), and there a window has no frame and no ×. A click does the same as the key: a page cannot leave the browser's own fullscreen by itself, so
// the app's server gives the key to the window (app/core/window.py). Where it cannot (the page in an ordinary browser), the button says to press the key.
//
// Contract:
//   isFull(win) -> bool                 the window covers the whole screen (F11 or started so)
//   startF11({t, api}, win) -> element  the button; <body> has the class is-full while it is shown. Texts f11.* (web/shared/sl.json)
// Styles: shell.css .f11-btn; the button column stands under it.
import { h } from "./dom.js";

export const isFull = (win = window) => win.matchMedia("(display-mode: fullscreen)").matches || win.innerHeight >= win.screen.height;

export function startF11({ t, api }, win = window) {
  const text = h("span", {});
  const el = h("button", { type: "button", class: "f11-btn", title: t("f11.title"), "aria-label": t("f11.title"), onclick: async () => {
    el.blur?.();
    const r = await api.post("/api/core/window/f11", {}).catch(() => null);
    if (!r?.ok) text.textContent = t("f11.press");
  } }, h("kbd", {}, "F11"), text);
  const show = () => { const full = isFull(win); el.hidden = !full; win.document.body.classList.toggle("is-full", full); if (!full) text.textContent = t("f11.window"); };
  text.textContent = t("f11.window");
  show();
  win.addEventListener("resize", show);
  win.matchMedia("(display-mode: fullscreen)").addEventListener("change", show);
  win.document.body.append(el);
  return el;
}
