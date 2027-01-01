// The small button »F11 v okno« in the top right corner, only while the app covers the whole screen (user 26. 12. 2026). The app opens so (app/main.py
// open_window), and there a window has no frame and no ×. A click does the same as the key: a page cannot change its window, so the app's server does it
// (app/core/window.py). Where it cannot (the page in an ordinary browser), the button says to press the key.
// In the app's own window the key F11 is taken from the browser too: its fullscreen slides a bar over our buttons when the mouse is on top (28. 12. 2026).
//
// Contract:
//   isFull(win) -> bool                 the window covers the whole screen (F11 or started so)
//   startF11({t, api}, win) -> element  the button; <body> has the class is-full while it is shown. Texts f11.* (web/shared/sl.json)
// Styles: shell.css .f11-btn; the button column stands under it.
import { h } from "./dom.js";

export const isFull = (win = window) => win.matchMedia("(display-mode: fullscreen)").matches || win.innerHeight >= win.screen.height - 1;          // (rounded with a scaled desktop)

export function startF11({ t, api }, win = window) {
  const text = h("span", {}), full = win.matchMedia("(display-mode: fullscreen)");
  let own = false, asked = false, left = -1e9;                          // own: the server changes the window; left: when the browser's own fullscreen ended
  const ask = async (how) => !!(await api.post("/api/core/window/f11", { how }).catch(() => null))?.ok;
  const change = async () => {
    if (asked) return true;
    asked = true;
    let ok = await ask(full.matches ? "key" : "");
    if (!ok && own) { own = false; ok = await ask("key"); }             // the key is the browser's from here on
    asked = false;
    return ok;
  };
  const el = h("button", { type: "button", class: "f11-btn", title: t("f11.title"), "aria-label": t("f11.title"), onclick: async () => {
    el.blur?.();
    if (!(await change())) text.textContent = t("f11.press");
  } }, h("kbd", {}, "F11"), text);
  const show = () => { const on = isFull(win); el.hidden = !on; win.document.body.classList.toggle("is-full", on); if (!on) text.textContent = t("f11.window"); };
  text.textContent = t("f11.window");
  show();
  win.addEventListener("resize", show);
  full.addEventListener("change", () => { if (!full.matches) left = performance.now(); show(); });
  if (win.matchMedia("(display-mode: standalone)").matches || full.matches) {            // a window of its own, not a tab
    api.get("/api/core/window/f11").then((r) => { own = !!r?.ok; }).catch(() => {});
    win.addEventListener("keydown", (e) => {
      if (e.key !== "F11" || !own || full.matches || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      if (!e.repeat && performance.now() - left > 500) change();
    }, { capture: true });
    let later = 0;
    const fit = (ms) => { clearTimeout(later); later = setTimeout(() => { if (own && isFull(win) && !full.matches) ask("fit"); }, ms); };
    win.screen.addEventListener?.("change", () => { clearTimeout(later); later = setTimeout(() => { if (own) ask("fit"); }, 1000); });     // another resolution or screen
    win.addEventListener("focus", () => { fit(250); setTimeout(() => { if (win.document.hasFocus?.()) fit(0); }, 1200); });     // in front again: nothing stays over it
  }
  win.document.body.append(el);
  return el;
}
