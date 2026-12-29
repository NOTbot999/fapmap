// Two layers of drawings (user 29. 12. 2026: »Lahko javni in moj layer«), each with its switch in ▤ Sloji and its colour; both may be on:
//   mine(ctx, {api, t}, opacity)       »Moje risbe«: the games finished in this browser (igra/moje.js) and, in the app, what was drawn in the mod itself. They stay here.
//   everybody(ctx, {t}, opacity)       »Narisana Slovenija«: narisana.json, the drawings that players handed over AND the owner confirmed (tools/make_narisana.py). Nothing is read from the receiver.
//   -> a Leaflet layer with setOpacity
import { h } from "/shell/dom.js";
import { d96ToWgs84 } from "/shared/coords.js";
import { PLACE, createMoje } from "../igra/moje.js";
import { checked, kindOf, pairs, together } from "../map/model.js";

export const MINE = "#e11d48", ALL = "#1d4ed8";
const ll = ([e, n]) => { const p = d96ToWgs84(e, n); return [p.lat, p.lon]; };
export const nameOf = (key, T) => (key === "meja" ? T("border") : key.slice(key.indexOf(":") + 1).replace(/#\d+$/, ""));      // (#4: which part of a border)
const dayOf = (day) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? day.split("-").reverse().map(Number).join(". ") : "");

// one canvas for both layers: of two, the upper one would take every click from the lower
let pen = null;
function sheet({ L }, opacity) {
  pen ||= L.canvas({ pane: "vectors", padding: 0.3 });
  const g = L.layerGroup(), drawn = []; let op = opacity;
  const put = (key, strokes, { colour, weight, share = 1 }, bind) => {
    for (const s of strokes) {
      const p = pairs(s).map(ll), style = { color: colour, weight, opacity: share * op, renderer: pen };
      const x = kindOf(key) === "point" ? L.circleMarker(p[0], { ...style, radius: 5, fillColor: colour, fillOpacity: 0.7 * share * op }) : kindOf(key) === "ring" && strokes.length === 1 ? L.polygon(p, { ...style, fill: false }) : L.polyline(p, style);
      drawn.push([x, share]); bind?.(x); x.addTo(g);
    }
  };
  g.setOpacity = (v) => { op = v; for (const [x, share] of drawn) x.setStyle({ opacity: share * op, fillOpacity: 0.7 * share * op }); };
  return { g, put, wipe() { drawn.length = 0; g.clearLayers(); } };
}
// the page of the game stands beside Online map; from the app it is on the site
const game = () => (/\/ogled\//.test(location.pathname) ? new URL(location.pathname.replace(/\/ogled\/.*$/, "/igra/"), location.origin).href : "https://notbot999.github.io/fapmap/igra/");

export function mine(ctx, { api, t }, opacity = 1) {
  const T = (k, v) => t(`narisislovenijo.${k}`, v), { g, put, wipe } = sheet(ctx, opacity), here = createMoje(); let on = false, told = false, job = 0;
  async function paint() {
    const my = ++job, kept = here.all();
    // what was drawn in the window of the mod in the app
    const doc = await api.get("/api/store/narisi-slovenijo/prefs?missing=null").catch(() => null), own = checked({ drawings: (Array.isArray(doc?.drawings) ? doc.drawings : []).filter((d) => d?.own === true) });
    if (my !== job || !on) return;
    wipe();
    for (const [list, local] of [[kept, true], [own, false]]) for (const d of list) for (const [key, strokes] of Object.entries(d.things)) put(key, strokes, { colour: MINE, weight: 3 }, (x) => x.bindTooltip(h("span", {}, nameOf(key, T)), { sticky: true }).bindPopup(() => card(d, key, local)));
    if (!told) { told = true; ctx.toast?.(kept.length + own.length ? T("mine_n", { n: kept.length + own.length }) : T("mine_none"), 7000); }
  }
  function card(d, key, local) {
    let sure = "";
    const twice = (what, fn) => { const b = h("button", { type: "button", class: "m-btn", onclick: () => { if (sure !== what) { sure = what; b.textContent = T(`${what}_sure`); return; } if (!fn()) ctx.toast?.(T("mine_shut"), 7000); ctx.map.closePopup(); paint(); } }, T(what)); return b; };
    return h("div", {}, h("b", {}, nameOf(key, T)), h("div", {}, T("mine_card", { day: dayOf(d.day) })),
      local ? h("div", { class: "m-row" }, twice("mine_drop", () => here.remove(d.id)), twice("mine_clear", () => here.clear())) : h("small", {}, T("mine_app")));
  }
  const news = (e) => { if (e.key === PLACE || e.key === null) paint(); };          // a game finished in another tab
  g.on("add", () => { on = true; addEventListener("storage", news); paint(); }); g.on("remove", () => { on = false; job++; removeEventListener("storage", news); });
  return g;
}

export function everybody(ctx, { t }, opacity = 1) {
  const T = (k, v) => t(`narisislovenijo.${k}`, v), { g, put, wipe } = sheet(ctx, opacity); let on = false, told = false;
  g.on("add", async () => {
    on = true; let list = null;
    try { const r = await fetch(new URL("../narisana.json", import.meta.url), { cache: "no-cache" }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const doc = await r.json(); list = checked({ drawings: (doc.drawings || []).map((d, i) => ({ id: `risba${i}`, name: "", day: "", things: d?.things })) }); } catch (e) { console.warn("narisi-slovenijo", e); }
    if (!on) return;
    if (!list) { ctx.toast?.(T("all_failed"), 7000); return; }
    wipe();
    // every drawing thin, over them the one line of all
    if (list.length > 1) for (const d of list) for (const [key, strokes] of Object.entries(d.things)) put(key, strokes, { colour: ALL, weight: 1.5, share: 0.35 });
    for (const [key, x] of Object.entries(together(list).things)) put(key, [x.line], { colour: ALL, weight: 3.5 }, (o) => o.bindTooltip(h("span", {}, `${nameOf(key, T)} · ${T("all_times", { n: x.n })}`), { sticky: true }).bindPopup(() => h("div", {}, h("b", {}, nameOf(key, T)), h("div", {}, T("all_card", { n: list.length })), h("a", { href: game(), target: "_blank", rel: "noopener" }, T("all_play")))));
    if (!told) { told = true; ctx.toast?.(T(list.length ? "all_n" : "all_none", { n: list.length }), 9000); }
  });
  g.on("remove", () => { on = false; });
  return g;
}
