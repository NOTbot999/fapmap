// The real maps of the game: around an empty field while it is drawn on, and under the solution. Made by tools/make_narisi_karte.py, they lie beside this file, so nobody else is asked for them.
//
// Contract:
//   const K = createKarte(base (address of the folder karte2/), onload())      onload() says that there is more to draw
//   K.draw(g, {px, k, W, H, q}, name, part) -> bool      name: a key of KARTE; part: [e0, n0, e1, n1], only this much of it. Draws what has come so far; false: nothing yet
//   K.again()      what could not be loaded is asked for once more when it is next needed
//   RIM      how far around its field a map with names is shown (of the width of the field): farther out it could name what is asked later
//   KARTE[name] = {m (metres a pixel), names (has written names), by (who made it, stands on the sheet)}
export const KARTE = {
  satelit: { m: 50, names: false, by: "Satelit: Copernicus Sentinel-2, 2019–2025, predelano" }, nema: { m: 50, names: false, by: "OpenFreeMap © OpenMapTiles, podatki © OpenStreetMap" },
  osm: { m: 50, names: true, by: "© sodelavci OpenStreetMap" },
  dtk: { m: 100, names: true, by: "Topografska karta: GURS, GeoHub (CC BY 4.0)" }, relief: { m: 100, names: false, by: "Relief: Copernicus © DLR, Airbus; vode © OpenStreetMap" },
};
export const RIM = 0.25;
const BOX = [360000, 16000, 640000, 212000], SIDE = 560, WHOLE = 200;
export function createKarte(base, onload) {
  const have = new Map();
  const image = (path) => {
    if (!have.has(path)) { const el = new Image(), x = { el, ready: false }; have.set(path, x); el.onload = () => { x.ready = true; onload(); }; el.onerror = () => { x.failed = true; }; el.src = new URL(`${path}.webp`, base).href; }
    const x = have.get(path); return x.ready ? x.el : null;
  };
  const draw = (g, { px, k, W, H, q }, name) => {
    const [x0, y0] = px([BOX[0], BOX[3]]), wide = BOX[2] - BOX[0], high = BOX[3] - BOX[1], whole = image(`${name}/o`), side = SIDE * KARTE[name].m, s = side * k, parts = [];
    let gap = true;                                                          // the picture of the whole is needed: it is sharp enough, or a part has not come yet
    if (WHOLE * k * q >= 2) { gap = false; for (let i = Math.max(0, Math.floor(-x0 / s)); i < wide / side && x0 + i * s < W; i++) for (let j = Math.max(0, Math.floor(-y0 / s)); j < high / side && y0 + j * s < H; j++) { const el = image(`${name}/${i}_${j}`); if (el) parts.push([el, x0 + i * s, y0 + j * s]); else gap = true; } }
    if (gap && !whole) return false;
    if (gap) {                                                               // only what is seen of it
      const c = whole.naturalWidth / (wide * k), a = Math.max(0, -x0), b = Math.max(0, -y0), w = Math.min(W, x0 + wide * k) - x0 - a, h = Math.min(H, y0 + high * k) - y0 - b;
      if (w > 0 && h > 0) g.drawImage(whole, a * c, b * c, w * c, h * c, x0 + a, y0 + b, w, h);
    }
    for (const [el, x, y] of parts) g.drawImage(el, x, y, s + 0.5, s + 0.5);
    return true;
  };
  return {
    again() { for (const [path, x] of have) if (x.failed) have.delete(path); },
    draw(g, v, name, part) {
      if (!part) return draw(g, v, name);
      const [x0, y0] = v.px([part[0], part[3]]), [x1, y1] = v.px([part[2], part[1]]);
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); const drawn = draw(g, v, name); g.restore(); return drawn;
    },
  };
}
