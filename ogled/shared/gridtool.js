// The first half of every »square of terrain« tool of the collection Atelje Slovenija: choose the middle on the map, choose the size, see the
// square, read the heights (grid.js). The mod only draws what it makes from them.
//
// Contract:
//   squareTool(M, {sizes: [m …], size, count: () -> cells on a side, onGrid(grid | null)}) -> {els: [Element …] for M.body, st: {at, size, e, n, grid},
//   edge: the outer cells have their middles on the sides of the square, so what is made of the middles measures exactly the square
//        place(at?) -> Promise, setSize(m), reread()}
//   drop: the square lies lower than the chosen point, by this share of its side (a poster with words at the bottom); st.e, st.n are its middle
//   Texts of the mod used: pick, picking, size.  Shared texts: atelje.reading, atelje.no_terrain, atelje.failed.
//   st.grid is what readGrid gives; null while there is none. A place outside Slovenia says so and keeps the window working.
import { btn, row, field, choice, num, note } from "/shared/modkit.js";
import { wgs84ToD96, d96ToWgs84 } from "/shared/coords.js";
import { readGrid } from "/shared/grid.js";

export const dateNow = () => new Date().toLocaleDateString("sl-SI");
export function squareTool(M, { sizes, size, count, onGrid, edge = false, drop = 0 }) {
  const { T, layer, host: { L, api, map, t } } = M, st = { at: null, size, e: 0, n: 0, grid: null };
  const km = (m) => (m < 1000 ? `${num(m)} m` : `${num(m / 1000, m % 1000 ? 1 : 0)} km`);
  let job = 0, square = null;
  const gap = note("");
  const pick = choice(sizes.map((m) => [m, km(m)]), size, (v) => setSize(+v), T("size"));
  const corners = () => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => { const p = d96ToWgs84(st.e + x * st.size / 2, st.n + y * st.size / 2); return [p.lat, p.lon]; });
  async function place(at) {
    const p = Array.isArray(at) ? at : await M.pick(T("picking"));
    if (!p) return;
    const d = wgs84ToD96(...p);
    Object.assign(st, { at: p, e: d.e, n: d.n - drop * st.size });
    await reread(true);
  }
  function setSize(m) { st.n += drop * (st.size - m); st.size = m; pick.value = String(m); return st.at ? reread(true) : null; }
  async function reread(zoom = false) {
    if (!st.at) return;
    const my = ++job;
    st.grid = null;
    square ||= L.polygon([], { color: "#f59e0b", weight: 3, fillOpacity: 0.08, interactive: false }).addTo(layer);
    square.setLatLngs(corners());
    if (zoom) map.fitBounds(square.getBounds(), { paddingTopLeft: [370, 40], paddingBottomRight: [70, 40] });
    M.say(t("atelje.reading")); gap.textContent = ""; onGrid(null);
    try {
      const k = count(), g = await readGrid(api, { e: st.e, n: st.n, size: edge ? st.size * k / (k - 1) : st.size, count: k });
      if (my !== job) return;
      st.grid = g; M.say();
      if (g.holes) gap.textContent = t("atelje.holes", { p: num(Math.max(1, Math.round(100 * g.holes / g.h.length))) });
      onGrid(g);
    } catch (e) { if (!e.empty) console.error("gridtool", e); if (my === job) M.say(t(e.empty ? "atelje.no_terrain" : "atelje.failed"), true); }
  }
  return { els: [row(btn(T("pick"), () => place(), { primary: true })), field(T("size"), pick), gap], st, place, setSize, reread };
}
