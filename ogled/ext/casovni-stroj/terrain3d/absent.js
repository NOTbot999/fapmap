// Which of today's 3D buildings were not there yet in the year of the old photo (mod »Časovni stroj«, 23. 12. 2026): from
// the year of construction in the GURS real estate cadastre (/api/terrain/buildings/years, app/terrain/kataster.py). The
// old photos are mostly black and white: telling a house from a meadow by its picture found only a fifth of the new
// houses (measured on 566 houses near Velenje), the cadastre knows the year of practically every one.
// A building without a year (a shed OSM draws and the cadastre does not have) goes with the nearest one that has it,
// up to NEAR m away; without one it stays.
//
// Contract:
//   hideAfter(year {from, to}) -> the year whose later buildings are hidden
//   absentOf(years, rings, year) -> Uint8Array   1 = built after `year` (pure, node test); years: 0 = not known
//   const A = createAbsent({fetchBin, onFail})   fetchBin(url) -> {status, buf}; onFail() when a tile got no years (no
//                                                internet, GURS does not answer): its buildings all stay
//   A.ask(year) -> the function for Buildings.setAbsent (web/terrain3d/buildings.js); years are kept per tile

export const NEAR = 40;
// the rule the texts state: hidden is what was built after the last year of the photo (1990–1996: after 1996)
export const hideAfter = (year) => year.to;

export function absentOf(years, rings, year) {
  const n = rings.length, out = new Uint8Array(n), mid = new Float64Array(n * 2), grid = new Map();
  const cell = (x, y) => `${Math.floor(x / NEAR)}_${Math.floor(y / NEAR)}`;
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0;
    for (const p of rings[i]) { x += p[0]; y += p[1]; }
    mid[i * 2] = x / rings[i].length; mid[i * 2 + 1] = y / rings[i].length;
    if (!years[i]) continue;
    const k = cell(mid[i * 2], mid[i * 2 + 1]);
    if (grid.has(k)) grid.get(k).push(i); else grid.set(k, [i]);
  }
  for (let i = 0; i < n; i++) {
    let built = years[i];
    if (!built) {
      let best = NEAR;
      const x = mid[i * 2], y = mid[i * 2 + 1];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        for (const j of grid.get(cell(x + a * NEAR, y + b * NEAR)) || []) {
          const d = Math.hypot(mid[j * 2] - x, mid[j * 2 + 1] - y);
          if (d < best) { best = d; built = years[j]; }
        }
      }
    }
    if (built > year) out[i] = 1;
  }
  return out;
}

export function createAbsent({ fetchBin, onFail = () => {}, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)) }) {
  const tiles = new Map();                                       // key -> Promise<Int16Array | null>
  async function load(key) {
    for (let i = 0; i < 40; i++) {
      const r = await fetchBin(`/api/terrain/buildings/years/${key}.bin`).catch(() => null);
      if (r?.status === 200) return new Int16Array(r.buf);
      if (r?.status !== 202) break;                              // 202: the app is still asking GURS
      await wait(3000);
    }
    tiles.delete(key);                                           // asked again with the next year or opening
    onFail();
    return null;
  }
  return {
    ask: (year) => async ({ key, rings }) => {
      if (!tiles.has(key)) tiles.set(key, load(key));
      const years = await tiles.get(key);
      return years?.length === rings.length ? absentOf(years, rings, year) : null;
    },
  };
}
