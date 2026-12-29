// The first half of every »square of terrain« tool of the collection Atelje Slovenija: choose the middle on the map, choose the size, see the
// square, read the heights (grid.js). The mod only draws what it makes from them.
//
// Contract:
//   squareTool(M, {sizes: [m …], size, count: () -> cells on a side, onGrid(grid | null)}) -> {els: [Element …] for M.body, st: {at, size, e, n, grid},
//   edge: the outer cells have their middles on the sides of the square, so what is made of the middles measures exactly the square
//        place(at?) -> Promise, setSize(m), reread()}
//   drop: the square lies lower than the chosen point, by this share of its side (a poster with words at the bottom); st.e, st.n are its middle
//   move: the words of a handle in the middle of the square: the mouse or a finger moves it without choosing the place again; it is read when it is let go
//   free: {min, max, label}: any size in metres can be typed too
//   Texts of the mod used: pick, picking, size.  Shared texts: atelje.reading, atelje.no_terrain, atelje.failed.
//   st.grid is what readGrid gives; null while there is none. A place outside Slovenia says so and keeps the window working.
import { btn, row, field, choice, num, note, h } from "/shared/modkit.js";
import { wgs84ToD96, d96ToWgs84 } from "/shared/coords.js";
import { readGrid } from "/shared/grid.js";

export const dateNow = () => new Date().toLocaleDateString("sl-SI");
export function squareTool(M, { sizes, size, count, onGrid, edge = false, drop = 0, move = "", free = null }) {
  const { T, layer, host: { L, api, map, t } } = M, st = { at: null, size, e: 0, n: 0, grid: null };
  const km = (m) => (m < 1000 ? `${num(m)} m` : `${num(m / 1000, m % 1000 ? (m % 100 ? 2 : 1) : 0)} km`);
  let job = 0, square = null, grip = null;
  const gap = note("");
  const pick = choice(sizes.map((m) => [m, km(m)]), size, (v) => setSize(+v), T("size"));
  const typed = free && h("input", { type: "number", min: free.min, max: free.max, step: 10, value: size, inputmode: "numeric", "aria-label": free.label, onchange: () => { const m = Math.round(Math.max(free.min, Math.min(free.max, Number(typed.value) || st.size))); typed.value = m; if (m !== st.size) setSize(m); } });
  const corners = () => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => { const p = d96ToWgs84(st.e + x * st.size / 2, st.n + y * st.size / 2); return [p.lat, p.lon]; });
  async function place(at) {
    const p = Array.isArray(at) ? at : await M.pick(T("picking"));
    if (!p) return;
    const d = wgs84ToD96(...p);
    Object.assign(st, { at: p, e: d.e, n: d.n - drop * st.size });
    await reread(true);
  }
  function setSize(m) { st.n += drop * (st.size - m); st.size = m; if (![...pick.options].some((o) => o.value === String(m))) pick.prepend(h("option", { value: m }, km(m))); pick.value = String(m); if (typed) typed.value = m; return st.at ? reread(true) : null; }
  async function reread(zoom = false) {
    if (!st.at) return;
    const my = ++job;
    st.grid = null;
    square ||= L.polygon([], { color: "#f59e0b", weight: 3, fillOpacity: 0.08, interactive: false }).addTo(layer);
    square.setLatLngs(corners());
    if (move && !grip) {
      const mid = (p) => { const d = wgs84ToD96(p.lat, p.lng); Object.assign(st, { e: d.e, n: d.n }); square.setLatLngs(corners()); };
      grip = L.marker([0, 0], { draggable: true, autoPan: true, bubblingMouseEvents: true, title: move, alt: move, zIndexOffset: 1000, icon: L.divIcon({ className: "gt-grip", html: "✥", iconSize: [40, 40] }) }).addTo(layer);
      grip.on("drag", () => mid(grip.getLatLng()));
      grip.on("dragend", () => { mid(grip.getLatLng()); const p = d96ToWgs84(st.e, st.n + drop * st.size); st.at = [p.lat, p.lon]; reread(); });
    }
    if (grip) { const p = d96ToWgs84(st.e, st.n); grip.setLatLng([p.lat, p.lon]); }
    // a phone: the window lies over the lower part of the map, the buttons at the right
    const { x, y } = map.getSize?.() || { x: 1000, y: 800 };
    if (zoom) map.fitBounds(square.getBounds(), x < 700 ? { paddingTopLeft: [12, 64], paddingBottomRight: [64, Math.round(y * 0.64)] } : { paddingTopLeft: [370, 40], paddingBottomRight: [70, 40] });
    M.say(t("atelje.reading")); gap.textContent = ""; onGrid(null);
    try {
      const k = count(), g = await readGrid(api, { e: st.e, n: st.n, size: edge ? st.size * k / (k - 1) : st.size, count: k });
      if (my !== job) return;
      st.grid = g; M.say();
      if (g.holes) gap.textContent = t("atelje.holes", { p: num(Math.max(1, Math.round(100 * g.holes / g.h.length))) });
      onGrid(g);
    } catch (e) { if (!e.empty) console.error("gridtool", e); if (my === job) M.say(t(e.empty ? "atelje.no_terrain" : "atelje.failed"), true); }
  }
  return { els: [row(btn(T("pick"), () => place(), { primary: true })), field(T("size"), pick), ...(typed ? [field(free.label, typed)] : []), gap], st, place, setSize, reread };
}
