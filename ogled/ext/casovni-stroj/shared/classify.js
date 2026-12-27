// What a picture of the ground shows, as an estimate (mod »Časovni stroj«): forest, open land, built-up land or
// water, read from the colours of an orthophoto. Pure (node test, and the analysis worker).
//
// This is an ESTIMATE from colours and texture, not a map: the panel says so ("ocena iz barv posnetka"). Old GURS
// photos are often black and white, so a picture with almost no colour is read by brightness and texture alone:
// forest is dark and rough, water dark and smooth, built-up land the brightest part of the picture.
// Today's land is read from the app's own land cover (OpenStreetMap, 4 m) and the GURS buildings (fromLandcover).
//
// Contract:
//   CLS = {NONE, GOZD, ODPRTO, POZIDANO, VODA}
//   classifyImage(rgba, w, h) -> {cls: Uint8Array(w·h), gray: bool}     rgba: Uint8ClampedArray (ImageData.data)
//   fromLandcover(classes, buildingsRgba?) -> Uint8Array   app land cover numbers (1 travnik, 2 njive, 3 gozd,
//                                                         4 voda, 5 asfalt) + opaque building pixels = POZIDANO
//   areas(cls, cellM2) -> {gozd, odprto, pozidano, voda, known} in hectares
//   change(before, after) -> Uint8Array   CHG.NONE / LOSS (forest gone) / GROWTH (new forest) / BUILT (newly built)
//   changeAreas(chg, cellM2) -> {loss, growth, built} in hectares
//   paint(chg, out: Uint8ClampedArray (rgba)) -> out   the change colours (see COLOURS), see-through elsewhere

export const CLS = Object.freeze({ NONE: 0, GOZD: 1, ODPRTO: 2, POZIDANO: 3, VODA: 4 });
export const CHG = Object.freeze({ NONE: 0, LOSS: 1, GROWTH: 2, BUILT: 3 });
export const COLOURS = Object.freeze({ [CHG.LOSS]: [229, 72, 77, 170], [CHG.GROWTH]: [48, 164, 108, 160], [CHG.BUILT]: [245, 165, 36, 190] });

const R = 2;                          // the box around a pixel for its mean and roughness (5 × 5)

// sums over (2R+1)² boxes from summed-area tables: mean and standard deviation per pixel (edges: the part inside)
function boxStats(v, w, h) {
  const W = w + 1, s1 = new Float64Array(W * (h + 1)), s2 = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let a = 0, b = 0;
    for (let x = 0; x < w; x++) {
      const q = v[y * w + x];
      a += q; b += q * q;
      s1[(y + 1) * W + x + 1] = s1[y * W + x + 1] + a;
      s2[(y + 1) * W + x + 1] = s2[y * W + x + 1] + b;
    }
  }
  const mean = new Float32Array(w * h), sd = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), n = (y1 - y0) * (x1 - x0);
      const A = s1[y1 * W + x1] - s1[y0 * W + x1] - s1[y1 * W + x0] + s1[y0 * W + x0];
      const B = s2[y1 * W + x1] - s2[y0 * W + x1] - s2[y1 * W + x0] + s2[y0 * W + x0];
      const m = A / n;
      mean[y * w + x] = m;
      sd[y * w + x] = Math.sqrt(Math.max(0, B / n - m * m));
    }
  }
  return { mean, sd };
}

// Otsu's threshold of values 0..255 (only where ok[i])
export function otsu(v, ok) {
  const hist = new Float64Array(256);
  let n = 0;
  for (let i = 0; i < v.length; i++) if (ok[i]) { hist[Math.max(0, Math.min(255, Math.round(v[i])))]++; n++; }
  if (!n) return 128;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, at = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; at = t; }
  }
  return at;
}

function percentile(v, ok, p) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < v.length; i++) if (ok[i]) { hist[Math.max(0, Math.min(255, Math.round(v[i])))]++; n++; }
  let c = 0;
  for (let t = 0; t < 256; t++) { c += hist[t]; if (c >= n * p) return t; }
  return 255;
}

export function classifyImage(rgba, w, h) {
  const n = w * h, lum = new Float32Array(n), sat = new Float32Array(n), exg = new Float32Array(n), ok = new Uint8Array(n);
  let satSum = 0, okN = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
    if (a < 128) continue;
    ok[i] = 1; okN++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    sat[i] = mx ? (mx - mn) / mx : 0;
    exg[i] = 2 * g - r - b;
    satSum += sat[i];
  }
  const cls = new Uint8Array(n);
  if (!okN) return { cls, gray: false };
  const gray = satSum / okN < 0.07;
  const L = boxStats(lum, w, h), E = gray ? null : boxStats(exg, w, h);
  const dark = otsu(L.mean, ok), bright = percentile(L.mean, ok, 0.92);
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    const m = L.mean[i], sd = L.sd[i];
    if (gray) {
      if (m < dark && sd < 3 && m < 70) cls[i] = CLS.VODA;                 // dark and smooth
      else if (m < dark && sd >= 4) cls[i] = CLS.GOZD;                    // dark and rough (tree crowns, shadows)
      else if (m >= bright && m > 150) cls[i] = CLS.POZIDANO;             // the brightest part: roofs, roads
      else cls[i] = CLS.ODPRTO;
      continue;
    }
    const g = E.mean[i], r = rgba[i * 4], b = rgba[i * 4 + 2];
    if (b > r + 12 && b >= rgba[i * 4 + 1] && m < 150 && sd < 8) cls[i] = CLS.VODA;
    else if (g > 6 && m < 110 && (sd >= 4 || m < 80)) cls[i] = CLS.GOZD;  // green, dark, crowns
    else if (g > 6) cls[i] = CLS.ODPRTO;                                     // green and light: meadows, fields
    else if (sat[i] < 0.16 && m > 120) cls[i] = CLS.POZIDANO;                // grey and light: roofs, asphalt
    else if (m < 60 && g > 0) cls[i] = CLS.GOZD;                             // very dark green-ish: deep forest shade
    else cls[i] = CLS.ODPRTO;                                                // bare soil, ploughed fields
  }
  return { cls, gray };
}

const LC = [CLS.NONE, CLS.ODPRTO, CLS.ODPRTO, CLS.GOZD, CLS.VODA, CLS.POZIDANO];

export function fromLandcover(classes, buildings = null) {
  const out = new Uint8Array(classes.length);
  for (let i = 0; i < classes.length; i++) {
    out[i] = LC[classes[i]] ?? CLS.NONE;
    if (buildings && buildings[i * 4 + 3] >= 128) out[i] = CLS.POZIDANO;
  }
  return out;
}

export function areas(cls, cellM2) {
  const c = [0, 0, 0, 0, 0];
  for (let i = 0; i < cls.length; i++) c[cls[i]]++;
  const ha = (k) => Math.round(c[k] * cellM2 / 100) / 100;               // m² -> ha, two decimals
  const known = c[CLS.GOZD] + c[CLS.ODPRTO] + c[CLS.POZIDANO] + c[CLS.VODA];
  return { gozd: ha(CLS.GOZD), odprto: ha(CLS.ODPRTO), pozidano: ha(CLS.POZIDANO), voda: ha(CLS.VODA),
    known: Math.round(known * cellM2 / 100) / 100 };
}

// both pictures must know the pixel; water that is water in either is left out (rivers move, reservoirs fill)
export function change(before, after) {
  const out = new Uint8Array(before.length);
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = after[i];
    if (!a || !b || a === CLS.VODA || b === CLS.VODA) continue;
    if (a === CLS.GOZD && b !== CLS.GOZD) out[i] = b === CLS.POZIDANO ? CHG.BUILT : CHG.LOSS;
    else if (a !== CLS.GOZD && b === CLS.GOZD) out[i] = CHG.GROWTH;
    else if (a !== CLS.POZIDANO && b === CLS.POZIDANO) out[i] = CHG.BUILT;
  }
  return out;
}

export function changeAreas(chg, cellM2) {
  const c = [0, 0, 0, 0];
  for (let i = 0; i < chg.length; i++) c[chg[i]]++;
  const ha = (k) => Math.round(c[k] * cellM2 / 100) / 100;
  return { loss: ha(CHG.LOSS), growth: ha(CHG.GROWTH), built: ha(CHG.BUILT) };
}

export function paint(chg, out) {
  for (let i = 0; i < chg.length; i++) {
    const c = COLOURS[chg[i]];
    if (c) out.set(c, i * 4); else out.set([0, 0, 0, 0], i * 4);
  }
  return out;
}
