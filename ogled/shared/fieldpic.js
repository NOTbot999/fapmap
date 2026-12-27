// A picture over the map whose every point is counted from a place in D96 (a field over the whole country, cells of 250 m …).
//
// Contract:
//   fieldPicture(L, [e0, n0, e1, n1] (D96/TM), px (width), colour(e, n, out, at)) -> Leaflet image layer      colour writes r, g, b, a (0 … 255) into out from at on
import { wgs84ToD96, d96ToWgs84 } from "/shared/coords.js";

const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), back = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
export function fieldPicture(L, [e0, n0, e1, n1], px, colour, options = {}) {
  const c = [[e0, n0], [e0, n1], [e1, n0], [e1, n1]].map(([e, n]) => d96ToWgs84(e, n)), west = Math.min(...c.map((p) => p.lon)), east = Math.max(...c.map((p) => p.lon)), south = Math.min(...c.map((p) => p.lat)), north = Math.max(...c.map((p) => p.lat));
  const y1 = merc(north), y0 = merc(south), py = Math.max(1, Math.round(px * (y1 - y0) / ((east - west) * Math.PI / 180))), canvas = document.createElement("canvas");
  canvas.width = px; canvas.height = py;
  const g = canvas.getContext("2d"), img = g.createImageData(px, py);
  for (let r = 0, k = 0; r < py; r++) {
    const lat = back(y1 - (r + 0.5) / py * (y1 - y0));
    for (let i = 0; i < px; i++, k += 4) { const p = wgs84ToD96(lat, west + (i + 0.5) / px * (east - west)); colour(p.e, p.n, img.data, k); }
  }
  g.putImageData(img, 0, 0);
  return L.imageOverlay(canvas.toDataURL("image/png"), [[south, west], [north, east]], { interactive: false, opacity: 0.8, ...options });
}
