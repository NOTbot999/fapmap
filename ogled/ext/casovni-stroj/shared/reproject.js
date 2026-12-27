// A picture of a D96/TM square (row 0 = north) turned into a picture of its WGS84 bounds, for a Leaflet image overlay
// on the map (mod »Časovni stroj«). The grid of D96/TM is turned against the meridians (up to ~1,5° in Slovenia), so
// the square is not a lat/lon box: every pixel of the new picture asks where it is in D96/TM. The conversion is done
// on a coarse grid (STEP) and interpolated in between. Pure (node test).
//
// Contract:
//   boundsOf(box, toWgs) -> {south, west, north, east}          toWgs(e, n) -> {lat, lon}
//   reproject(src, box, bounds, W, H, toD96) -> Uint8ClampedArray(W·H·4)   src: rgba of box.px × box.px;
//        toD96(lat, lon) -> {e, n}; outside the square see-through

const STEP = 16;

export function boundsOf({ e0, n0, s }, toWgs) {
  const c = [[e0, n0], [e0 + s, n0], [e0, n0 + s], [e0 + s, n0 + s]].map(([e, n]) => toWgs(e, n));
  return { south: Math.min(...c.map((p) => p.lat)), north: Math.max(...c.map((p) => p.lat)),
    west: Math.min(...c.map((p) => p.lon)), east: Math.max(...c.map((p) => p.lon)) };
}

export function reproject(src, { e0, n0, s, px }, b, W, H, toD96) {
  const out = new Uint8ClampedArray(W * H * 4);
  const gw = Math.ceil(W / STEP) + 1, gh = Math.ceil(H / STEP) + 1;
  const ge = new Float64Array(gw * gh), gn = new Float64Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const u = Math.min(W, i * STEP), v = Math.min(H, j * STEP);
      const p = toD96(b.north - (v / H) * (b.north - b.south), b.west + (u / W) * (b.east - b.west));
      ge[j * gw + i] = p.e; gn[j * gw + i] = p.n;
    }
  }
  for (let y = 0; y < H; y++) {
    const gy = (y + 0.5) / STEP, j = Math.min(gh - 2, Math.floor(gy)), fy = gy - j;
    for (let x = 0; x < W; x++) {
      const gx = (x + 0.5) / STEP, i = Math.min(gw - 2, Math.floor(gx)), fx = gx - i;
      const k = j * gw + i;
      const e = (ge[k] * (1 - fx) + ge[k + 1] * fx) * (1 - fy) + (ge[k + gw] * (1 - fx) + ge[k + gw + 1] * fx) * fy;
      const n = (gn[k] * (1 - fx) + gn[k + 1] * fx) * (1 - fy) + (gn[k + gw] * (1 - fx) + gn[k + gw + 1] * fx) * fy;
      const sx = Math.floor(((e - e0) / s) * px), sy = Math.floor(((n0 + s - n) / s) * px);
      if (sx < 0 || sy < 0 || sx >= px || sy >= px) continue;
      const a = (sy * px + sx) * 4, o = (y * W + x) * 4;
      out[o] = src[a]; out[o + 1] = src[a + 1]; out[o + 2] = src[a + 2]; out[o + 3] = src[a + 3];
    }
  }
  return out;
}
