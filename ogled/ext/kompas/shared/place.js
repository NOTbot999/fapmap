// Where the compass stands: in the middle under the row of views (#topbar), wherever that row ends now (a big text, a phone, the row hidden).
// The messages and the search that stand there go under it (kompas.css, --kompas-end).
//
// Contract: under(host element, el, signal) -> {place()}     place() after el was shown, hidden or made bigger
import { h } from "/shell/dom.js";

const HELP = 540;                                       // so far from the left edge reaches the line with the keys (.t3-help)

export function style() {
  if (!document.querySelector("link[data-kompas]")) document.head.append(h("link", { rel: "stylesheet", href: "/ext/kompas/shared/kompas.css", dataset: { kompas: "1" } }));
}

export function under(host, el, signal) {
  const bar = document.querySelector("#topbar");
  function place() {
    const box = host.getBoundingClientRect(), b = bar?.getBoundingClientRect();
    if (!box.width) return;                                                     // another view is in front
    const low = b && b.height && b.bottom > box.top ? b.bottom - box.top : 0;
    el.style.top = `${Math.round(low + 6)}px`;
    host.style.setProperty("--kompas-end", el.hidden ? "0px" : `${Math.round(low + 6 + el.offsetHeight + 6)}px`);
    host.classList.toggle("kompas-here", !el.hidden);
    host.classList.toggle("kompas-wide", (box.width - el.offsetWidth) / 2 < HELP);
  }
  const seen = new ResizeObserver(place);
  seen.observe(host);
  if (bar) seen.observe(bar);
  signal?.addEventListener("abort", () => { seen.disconnect(); host.classList.remove("kompas-here", "kompas-wide"); host.style.removeProperty("--kompas-end"); el.remove(); });
  return { place };
}
