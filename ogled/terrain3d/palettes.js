// Relief colours of the terrain (vertex colours): 5 palettes, with hue, saturation and lightness changes.
// Contract:
//   PALETTES {id: {rock}}           ids: zelena, siva, temna, topo, pesek (names in sl.json "terrain3d.palette.*")
//   reliefColour(palette, h, slope, out) writes r, g, b (0..1) into out[0..2]
//   reliefColourer(palette) -> colour(h, slope, out, i): the same, fast, for every vertex of a patch
//     palette = {name, hue (deg), sat (1 = as is), light (1 = as is)}; slope = |gradient| (rise / run)

import { Color } from "./three.js";

const H_LOW = 250, H_RANGE = 1300;           // the colour ramp spans 250 … 1550 m (most of Slovenia)
const STEPS = 512;
const ROCK = new Color(0.55, 0.53, 0.5);     // steep slopes turn grey-brown in "rock" palettes
const ROCK_SLOPE = 0.9;

const stops = (list) => (t, c) => {
  let i = 0;
  while (i < list.length - 2 && t > list[i + 1][0]) i++;
  const [t0, a] = list[i], [t1, b] = list[i + 1], k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  c.setRGB(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
};

export const PALETTES = {
  zelena: { rock: true, ramp: (t, c) => c.setHSL(0.27 - 0.17 * t, 0.35 - 0.15 * t, 0.30 + 0.25 * t) },
  siva: { rock: false, ramp: (t, c) => c.setRGB(0.56, 0.56, 0.57) },
  temna: { rock: false, ramp: (t, c) => c.setRGB(0.15 + 0.07 * t, 0.15 + 0.07 * t, 0.16 + 0.07 * t) },
  topo: { rock: true, ramp: stops([[0, [0.38, 0.58, 0.33]], [0.3, [0.80, 0.78, 0.52]], [0.6, [0.62, 0.47, 0.32]], [1, [0.96, 0.96, 0.96]]]) },
  pesek: { rock: true, ramp: stops([[0, [0.74, 0.66, 0.50]], [1, [0.93, 0.88, 0.78]]]) },
};

const tables = new Map();

// colour table of a palette (built once per setting: no HSL maths per vertex)
function table(pal) {
  const key = `${pal.name}|${pal.hue}|${pal.sat}|${pal.light}`;
  let lut = tables.get(key);
  if (lut) return lut;
  const P = PALETTES[pal.name] || PALETTES.zelena, c = new Color(), hsl = {};
  lut = new Float32Array(STEPS * 3);
  for (let q = 0; q < STEPS; q++) {
    P.ramp(q / (STEPS - 1), c);
    if (pal.hue || pal.sat !== 1 || pal.light !== 1) {
      c.getHSL(hsl);
      c.setHSL((hsl.h + pal.hue / 360 + 1) % 1, Math.min(1, hsl.s * pal.sat), Math.min(1, hsl.l * pal.light));
    }
    lut[q * 3] = c.r; lut[q * 3 + 1] = c.g; lut[q * 3 + 2] = c.b;
  }
  tables.set(key, lut);
  return lut;
}

export function normalisePalette(p = {}) {
  return { name: PALETTES[p.name] ? p.name : "zelena", hue: +p.hue || 0, sat: p.sat ?? 1, light: p.light ?? 1 };
}

const _c = new Color();
// the same colours as reliefColour for many vertices: the table and the rock switch are looked up once
// (engine core step 2: reliefColour per vertex built a string key 15 876 times per terrain patch)
//   const colour = reliefColourer(palette); colour(h, slope, out, i) writes r, g, b into out[i..i+2]
export function reliefColourer(pal) {
  const lut = table(pal), rock = (PALETTES[pal.name] || PALETTES.zelena).rock;
  const rr = ROCK.r, rg = ROCK.g, rb = ROCK.b, top = STEPS - 1;
  return (h, slope, out, o) => {
    const x = (h - H_LOW) / H_RANGE, i = Math.round((x < 0 ? 0 : x > 1 ? 1 : x) * top) * 3;
    let r = lut[i], g = lut[i + 1], b = lut[i + 2];
    if (rock && slope > ROCK_SLOPE) {
      const a = Math.min(1, (slope - ROCK_SLOPE) * 1.5);
      r += (rr - r) * a; g += (rg - g) * a; b += (rb - b) * a;
    }
    out[o] = r; out[o + 1] = g; out[o + 2] = b;
  };
}

export function reliefColour(pal, h, slope, out) {
  const lut = table(pal);
  const i = Math.round(Math.min(1, Math.max(0, (h - H_LOW) / H_RANGE)) * (STEPS - 1)) * 3;
  _c.setRGB(lut[i], lut[i + 1], lut[i + 2]);
  if ((PALETTES[pal.name] || PALETTES.zelena).rock && slope > ROCK_SLOPE) _c.lerp(ROCK, Math.min(1, (slope - ROCK_SLOPE) * 1.5));
  out[0] = _c.r; out[1] = _c.g; out[2] = _c.b;
}
