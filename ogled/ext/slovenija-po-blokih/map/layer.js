// The placed pixels on the map: one canvas over it. Near: the columns seen from above, one picture for each piece, laid down along the D96 grid (which is turned a little
// against the map). Far: a dot for each group of pieces. The cell under the finger or the mouse and, near, the lines of the grid are drawn here too.
//
// Contract:
//   const V = createLayer(ctx, S) -> {draw(), cellAt(latlng) -> [x, y], onScreen([x, y]) -> px in the map, aim({x, y, colour | null} | null), stop()}      colour null = the frame only (taking away)
//   NEAR = the zoom from which pixels are drawn (below: dots);  PLACE = the zoom from which a pixel can be hit
import { d96ToWgs84, wgs84ToD96 } from "/shared/coords.js";
import { SIDE, boxOf, cellOf } from "../core/grid.js";
import { COLOURS } from "../core/palette.js";

export const NEAR = 16, PLACE = 21.5;
const LINES = 22.5, DOT = 34;

export function createLayer({ L, map, signal }, S) {
  if (!map.getPane("bloki")) { const p = map.createPane("bloki"); p.style.zIndex = 445; p.style.pointerEvents = "none"; }
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d"), pictures = new Map();
  canvas.className = "bloki-map leaflet-zoom-hide";
  map.getPane("bloki").append(canvas);
  let goal = null, frame = 0, dead = false;

  const picture = (key) => {
    if (pictures.has(key)) return pictures.get(key);
    const c = document.createElement("canvas"), p = c.getContext("2d");
    c.width = c.height = SIDE;
    const img = p.createImageData(SIDE, SIDE);
    let n = 0, sx = 0, sy = 0;
    for (const [k, b] of S.W.tops(key)) {
      const x = k % SIDE, y = SIDE - 1 - Math.floor(k / SIDE), o = (y * SIDE + x) * 4, q = COLOURS[b.c] || COLOURS[0];       // the first row of a picture is the north
      img.data[o] = q[0]; img.data[o + 1] = q[1]; img.data[o + 2] = q[2]; img.data[o + 3] = 255;
      n++; sx += x + 0.5; sy += y + 0.5;
    }
    p.putImageData(img, 0, 0);
    c.count = n; c.mid = n ? [sx / n / 10, sy / n / 10] : null;                // the middle of what is drawn, m from the north west corner
    pictures.set(key, c);
    return c;
  };
  // where a place lies on the canvas. Leaflet rounds the points of a layer to whole px, which at 4 px a cell would be seen: so from project()
  let at0 = null;
  const px = (e, n) => { const w = d96ToWgs84(e, n), p = map.project([w.lat, w.lon], map.getZoom()); return [p.x - at0.x, p.y - at0.y]; };
  // the axes of the grid near a place: its corner and one metre east and north (straight over so short a way)
  const axes = (e, n, m) => { const o = px(e, n), a = px(e + m, n), b = px(e, n + m); return { o, u: [(a[0] - o[0]) / m, (a[1] - o[1]) / m], v: [(b[0] - o[0]) / m, (b[1] - o[1]) / m] }; };
  const seen = () => {
    const b = map.getBounds(), c = [b.getSouthWest(), b.getSouthEast(), b.getNorthWest(), b.getNorthEast()].map((p) => wgs84ToD96(p.lat, p.lng));
    return [Math.min(...c.map((p) => p.e)), Math.min(...c.map((p) => p.n)), Math.max(...c.map((p) => p.e)), Math.max(...c.map((p) => p.n))];
  };

  const spot = (x, y, r, q) => {
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = `rgb(${q.map(Math.round).join()})`; g.fill();
    g.lineWidth = 3; g.strokeStyle = "#17181c"; g.stroke(); g.lineWidth = 1.5; g.strokeStyle = "#fff"; g.stroke();
  };
  function draw() {
    frame = 0;
    if (dead) return;
    const size = map.getSize(), dpr = Math.min(window.devicePixelRatio || 1, 2), z = map.getZoom();
    if (!size.x || !size.y) return;
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    if (canvas.width !== Math.round(size.x * dpr) || canvas.height !== Math.round(size.y * dpr)) { canvas.width = Math.round(size.x * dpr); canvas.height = Math.round(size.y * dpr); canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    at0 = map.getPixelBounds().min;
    const box = seen(), on = [...S.list.keys()].filter((k) => { const b = boxOf(k); return b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1]; });
    canvas.dataset.shown = String(on.length);
    if (z < NEAR) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const groups = new Map();
      for (const k of on) { const b = boxOf(k), [x, y] = px((b[0] + b[2]) / 2, (b[1] + b[3]) / 2), id = `${Math.floor(x / DOT)}_${Math.floor(y / DOT)}`, s = S.list.get(k), q = groups.get(id) || [0, 0, 0, 0, 0, 0]; [x, y, s[1], s[2], s[3]].forEach((v, i) => { q[i + 1] += v * s[0]; }); q[0] += s[0]; groups.set(id, q); }
      for (const [n, ...q] of groups.values()) {
        const [x, y, r, gr, b] = q.map((v) => v / n);
        spot(x, y, Math.min(11, 4 + Math.log10(n) * 1.6), [r, gr, b]);
      }
      return;
    }
    S.want(on);
    if (pictures.size > 150) for (const k of [...pictures.keys()]) if (!on.includes(k)) pictures.delete(k);
    g.imageSmoothingEnabled = z < 20;                                // small: the mean of the cells, near: sharp edges
    for (const k of on) {
      if (!S.W.has(k)) continue;
      const b = boxOf(k), { o, u, v } = axes(b[0], b[3], 25.6), s = 0.1 * dpr, c = picture(k);              // the north west corner; down the picture = south
      if (!c.mid) continue;
      // too small to be seen as it is: a dot, as from afar
      if (Math.sqrt(c.count) * Math.hypot(...u) * 0.1 < 5) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        spot(o[0] + u[0] * c.mid[0] - v[0] * c.mid[1], o[1] + u[1] * c.mid[0] - v[1] * c.mid[1], 4, S.list.get(k).slice(1, 4));
        continue;
      }
      g.setTransform(u[0] * s, u[1] * s, -v[0] * s, -v[1] * s, o[0] * dpr, o[1] * dpr);
      g.drawImage(c, 0, 0);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (z >= LINES && goal !== null) {
      const { o, u, v } = axes(Math.floor(box[0]), Math.floor(box[1]), 20), X = Math.ceil((box[2] - Math.floor(box[0])) * 10), Y = Math.ceil((box[3] - Math.floor(box[1])) * 10), P = (a, b) => [o[0] + u[0] * a / 10 + v[0] * b / 10, o[1] + u[1] * a / 10 + v[1] * b / 10];
      if (X * Y < 400000) for (const [width, colour, step] of [[0.5, "rgba(255,255,255,.35)", 1], [1, "rgba(255,255,255,.7)", 10]]) {
        g.beginPath();
        for (let i = 0; i <= X; i += step) { g.moveTo(...P(i, 0)); g.lineTo(...P(i, Y)); }
        for (let i = 0; i <= Y; i += step) { g.moveTo(...P(0, i)); g.lineTo(...P(X, i)); }
        g.lineWidth = width; g.strokeStyle = colour; g.stroke();
      }
    }
    if (goal && z >= PLACE) {
      const { o, u, v } = axes(goal.x / 10, goal.y / 10, 1), c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => [o[0] + (u[0] * a + v[0] * b) / 10, o[1] + (u[1] * a + v[1] * b) / 10]);
      g.beginPath(); c.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath();
      if (goal.colour) { g.globalAlpha = 0.8; g.fillStyle = goal.colour; g.fill(); g.globalAlpha = 1; }
      g.lineJoin = "round"; g.lineWidth = 4; g.strokeStyle = "#17181c"; g.stroke(); g.lineWidth = 2; g.strokeStyle = goal.colour ? "#fff" : "#ff6b5c"; g.stroke();
    }
  }
  const ask = () => { frame ||= requestAnimationFrame(draw); };
  map.on("moveend zoomend viewreset resize", ask);
  map.on("move", ask);
  const off = S.on((key) => { if (key) pictures.delete(key); ask(); });
  ask();
  return { draw: ask, onScreen: ([x, y]) => { const w = d96ToWgs84((x + 0.5) / 10, (y + 0.5) / 10), p = map.latLngToContainerPoint([w.lat, w.lon]); return [p.x, p.y]; }, cellAt: (ll) => { const p = wgs84ToD96(ll.lat, ll.lng); return cellOf(p.e, p.n); },
    // {…} the cell, false = the tool is open but nothing is aimed at, null = closed
    aim(x) { goal = x; ask(); }, get goal() { return goal; },
    stop() { dead = true; cancelAnimationFrame(frame); off(); map.off("moveend zoomend viewreset resize", ask); map.off("move", ask); canvas.remove(); } };
}
