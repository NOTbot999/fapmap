// Starts the app's page once its server (streznik.js) stands in this browser. The app asks for everything at "/…"; the worker turns that into the folder this
// page lies in. Only the scripts of workers and other pages (the manual) are asked past it, so their address is
// turned here.
(async () => {
  const base = new URL("./", location.href).pathname, line = document.getElementById("zagon");
  const stop = (text) => { line.textContent = text; };
  if (!("serviceWorker" in navigator) || !window.OffscreenCanvas || !window.CompressionStream) return stop("Ta brskalnik je prestar ali pa je v zasebnem oknu. Odpri stran v novejšem Edgu, Chromu, Firefoxu ali Safariju.");
  const here = (url) => {
    const u = new URL(url, location.href);
    if (u.origin === location.origin && !u.pathname.startsWith(base)) u.pathname = base + u.pathname.slice(1).replace(/^(ext\/[^/]+\/)@\d+\//, "$1");
    return u;
  };
  const Plain = window.Worker, open = window.open;
  // the app for Android opens this page with ?android: there some words are others (tools/make_viewer.py IN_APP). Kept, for the guide too; its web view shares nothing with a browser.
  try { if (new URLSearchParams(location.search).has("android")) localStorage.setItem("fapmap.aplikacija", "android"); } catch { /* nothing can be kept: the words of the page */ }
  let app = false;
  try { app = !!localStorage.getItem("fapmap.aplikacija"); } catch { /* as above */ }
  const ask = window.fetch;
  if (app) window.fetch = (what, ...more) => ask.call(window, what === "/shared/sl.json" ? "/shared/sl-aplikacija.json" : what, ...more);
  window.Worker = class extends Plain { constructor(url, opts) { super(here(url), opts); } };
  window.open = (url, ...more) => open.call(window, url ? here(url).href : url, ...more);
  document.addEventListener("click", (e) => { const a = e.target.closest?.("a[href^='/']"); if (a) a.href = here(a.href).href; }, true);
  try {
    await navigator.serviceWorker.register("streznik.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      const came = await new Promise((ok) => { navigator.serviceWorker.addEventListener("controllerchange", () => ok(true), { once: true }); setTimeout(ok, 3000, false); });
      // a hard reload (Ctrl+F5) goes past the worker: once more, the usual way
      if (!came && !sessionStorage.getItem("ogled-znova")) { sessionStorage.setItem("ogled-znova", "1"); return location.reload(); }
      if (!came && !navigator.serviceWorker.controller) throw new Error("čas je potekel");
    }
    sessionStorage.removeItem("ogled-znova");
  } catch (e) { return stop(`Ogleda ni bilo mogoče zagnati (${e.message}). Osveži stran.`); }
  line.remove();
  // the app's page asks at most four things at once, for the sake of its one small server (web/shared/net.js). Here the answers come from many places: a slow map must
  // not hold up the points and the terrain
  const wide = setInterval(() => { if (window.__fapNet) { window.__fapNet.max = 48; clearInterval(wide); } }, 20);
  // what is opened most (stetje.js), only with the counter; whatever goes wrong there, the map goes on
  if (window.fapmapStej) {
    const tools = { opened() {} };
    addEventListener("fapmap:tool-panel", (e) => tools.opened(e.detail), true);
    const ready = () => new Promise((ok) => { const t = setInterval(() => { if (document.body.dataset.ready) { clearInterval(t); ok(); } }, 200); });
    const names = async () => (await fetch("stanje.json")).json();
    Promise.all([import("/shared/bus.js"), import("/shared/state.js"), import("./stetje.js")])
      .then(([{ bus }, { state }, { watch }]) => watch({ bus, state, win: window, tools, ready, names, count: window.fapmapStej })).catch((e) => console.info("štetje:", e.message));
  }
  document.head.append(Object.assign(document.createElement("script"), { type: "module", src: "/shell/shell.js" }));
  // the counter of visits (make_site.py counter; without it there is no window.umami) takes for present who was heard of in the last 5 minutes; the map is one page for an hour
  setInterval(() => { if (!document.hidden) window.umami?.track("na zemljevidu"); }, 240000);
})();
