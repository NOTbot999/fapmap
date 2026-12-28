// The border of Slovenia on the map (/api/map/border, app/map/border.py): the frame around the country (frame.js) and
// overlays whose source draws opaque white past the border (LIDAR senčenje of GURS): their tiles are cut along it.
//
// Contract:
//   askBorder(api) -> Promise<{rings: [[[lat, lon], ...], ...], sea: [[lat, lon], ...]}>   asked once; after a failure again
//   cutAtBorder(layer, api)     a Leaflet tile layer: every tile shows only Slovenia without the sea; without the border
//                               the layer stays as it is
//   pure, tested in node (tests/test_map_border.py):
//   prepare({rings, sea}) -> {land: [flat x, y …], sea}      web mercator, the whole world 0 … 1
//   cutPath(shape, x0, y0, size, world) -> null (all inside) | "" (nothing inside) | SVG path in the tile's own pixels
//       x0, y0: the tile's corner, size: its side, world: the side of the whole world, all in pixels

const asked = new WeakMap();

export function askBorder(api) {
  if (!asked.has(api)) {
    const p = Promise.resolve(api.get("/api/map/border"));
    asked.set(api, p);
    p.catch(() => asked.delete(api));
  }
  return asked.get(api);
}

const flat = (ring) => ring.flatMap(([lat, lon]) => {
  const s = Math.sin(lat * Math.PI / 180);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
});
export const prepare = ({ rings, sea }) => ({ land: rings.map(flat), sea: flat(sea || []) });

// one ring cut to the box lo … hi on both axes (Sutherland–Hodgman)
function cut(pts, lo, hi) {
  for (const [axis, at, sign] of [[0, lo, 1], [0, hi, -1], [1, lo, 1], [1, hi, -1]]) {
    const out = [];
    for (let i = 0, n = pts.length; i < n; i += 2) {
      const j = (i + n - 2) % n, a = (pts[j + axis] - at) * sign, b = (pts[i + axis] - at) * sign;
      if ((a >= 0) !== (b >= 0)) {
        const t = a / (a - b);
        out.push(pts[j] + (pts[i] - pts[j]) * t, pts[j + 1] + (pts[i + 1] - pts[j + 1]) * t);
      }
      if (b >= 0) out.push(pts[i], pts[i + 1]);
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}

function area(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + n - 2) % n; a += p[j] * p[i + 1] - p[i] * p[j + 1]; }
  return Math.abs(a / 2);
}

export function cutPath(shape, x0, y0, size, world) {
  const lo = -1, hi = size + 1, full = (hi - lo) ** 2;          // a pixel over the edge: no thin lines between the tiles
  const local = (ring) => cut(ring.map((v, i) => v * world - (i % 2 ? y0 : x0)), lo, hi);
  const land = shape.land.map(local), sea = local(shape.sea), sum = (list) => list.reduce((s, p) => s + area(p), 0);
  const dry = sum(land), wet = area(sea);
  if (dry - wet < 0.5) return "";
  if (wet < 0.5 && dry > full - 0.5) return null;
  return [...land, sea].filter((p) => p.length > 4)
    .map((p) => `M${p.map((v) => v.toFixed(1)).join(" ")}Z`).join("");
}

export function cutAtBorder(layer, api) {
  let shape = null;
  const dress = (tile, c) => {
    const size = layer.getTileSize().x, d = cutPath(shape, c.x * size, c.y * size, size, 256 * 2 ** c.z);
    tile.style.clipPath = d === null ? "" : d ? `path(evenodd, "${d}")` : "inset(100%)";
  };
  layer.on("tileloadstart", (e) => { if (shape) dress(e.tile, e.coords); });
  const ask = () => askBorder(api).then((d) => {
    if (shape) return;
    shape = prepare(d);
    for (const t of Object.values(layer._tiles || {})) dress(t.el, t.coords);
  }).catch(() => {});                                            // asked again after the next move to another zoom
  layer.on("loading", () => { if (!shape) ask(); });
  ask();
}
