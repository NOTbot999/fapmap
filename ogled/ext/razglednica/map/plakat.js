// »Razglednica«: the poster of a place: its roads, railway, waters, forest and houses as a picture, the name below. Drawn on a canvas, the same code for the look, the PNG and the test.
//
// Contract:
//   STYLES = {id: colours};   SHAPES = {id: {w, h (px)}}
//   widthOf(type) -> px on a picture 1080 wide of a square of 7500 m | 0 (not drawn);   groupOf(type) -> "main" | "mid" | "small" | "faint"
//   spaced(g, text, x, y, {size, gap, most}) -> size used      letters set apart, in the middle around x, smaller when they would be wider than most
//   coords(lat, lon) -> "46,155° N   15,053° E"
//   LOOK = everything the person can set, as it is at first; cleanLook(any) -> a whole LOOK (what is not right is as at first);   randomLook(rnd) -> LOOK with own colours
//        {style: one of STYLES | "own", roads, houses, forest, glow (strengths), water, rails, paths, where (the coordinates), second (shown or not), letters, gap (× the name), colours: {paper, main, small, water, house, ink}}
//        family: one of FAMILIES[style] | "" (the style's own), shade: -1 … 1 (the ground darker or lighter), paint: {any of OWN: colour} (changed by the person in any style)
//        face: one of FACES | "" (the letters of the computer); made, brand, logo, link: the signature at the bottom left (»narejeno z«, FAP MAP, its sign, the address)
//   FACES: {id: {name, file (web/pisave, OFL), weight, k (size), gap (x the spacing), own (small letters stay)}}; who draws loads the file first as the font family `rz-<id>`;   draw(..., {mark: the picture of the sign})
//        contours: 0 none | -1 by itself | metres between them, hills: 0 … 2 (shaded relief), marks: [kinds of MARKS]      they need data.heights {h, count} (rows from the north-west, the middles of the cells) and data.marks {kind: [{e, n, name}]}
//   stepOf(low, high) -> metres between the contours that suit such a relief;   MARKS: the kinds of points a poster can show, their ids are those of /api/map/poi/<id>
//   swatches(look, kind) -> five colours that go with the look
//   coloursOf(look) -> {...the colours that are painted, fixed: bool}      fixed: the words would not be read on that ground, so they are lighter or darker than chosen;   contrast(a, b) -> 1 … 21
//   DROP: the words cover the bottom, so the square lies lower than the chosen place (gridtool.js drop)
//   withDpi(png bytes, dpi) -> bytes that say how large the picture is on paper
//   draw(g, {w, h}, {e, n, size (the square, m: as high as the picture)}, {roads, water, rails, houses, forest, lakes}, {title, line, place, foot, ...LOOK})
//        roads [{pts, type}], water [{pts, k}], rails [{pts}], houses [{ring}] in D96; forest, lakes {px, on} of the square (atlas.js)
import { contour } from "/shared/contour.js";
export const SHAPES = { objava: { w: 1080, h: 1350 }, a4: { w: 2480, h: 3508 } };
export const STYLES = {
  neon: { paper: "#0a0818", forest: "#120f2b", house: "#3b3080", lake: "#0d3550", water: "#1f7fa6", main: "#ff3f9a", mid: "#2ee6dc", small: "#2f7fb8", faint: "#243a6b", rail: "#b48cff", ink: "#f4f0ff", soft: "#8f86c4", glow: 1 },
  sepija: { paper: "#efe3cb", forest: "#e3d3b1", house: "#b99768", lake: "#b9c0ae", water: "#93a497", main: "#6b2f17", mid: "#8a5230", small: "#a97c52", faint: "#cbb088", rail: "#4a3524", ink: "#4b2a17", soft: "#8c6b4a", old: 1 },
  crnobelo: { paper: "#ffffff", forest: "#f1f1f1", house: "#bdbdbd", lake: "#c4c4c4", water: "#b5b5b5", main: "#000000", mid: "#1c1c1c", small: "#5a5a5a", faint: "#b9b9b9", rail: "#000000", ink: "#000000", soft: "#6a6a6a" },
  nocno: { paper: "#0d1626", forest: "#0a111d", house: "#34507a", lake: "#12304f", water: "#1d4a76", main: "#ffd27a", mid: "#e8a94e", small: "#8d7448", faint: "#33415a", rail: "#7e93b5", ink: "#fbe9c4", soft: "#8798b5", glow: 0.45 },
  modrotisk: { paper: "#123f7a", forest: "#164785", house: "#4a7ab8", lake: "#0e3464", water: "#7fb0e0", main: "#ffffff", mid: "#eaf3ff", small: "#a9c9ec", faint: "#5484bd", rail: "#ffffff", ink: "#ffffff", soft: "#a9c9ec" },
  zlato: { paper: "#0b0a08", forest: "#12100b", house: "#3a2f18", lake: "#1b1a17", water: "#4d4535", main: "#ffd97a", mid: "#e0b04a", small: "#9c7a34", faint: "#4a3c1e", rail: "#cdb880", ink: "#f3d489", soft: "#a08a55", glow: 0.25 },
};
const WIDTH = { motorway: 8, trunk: 7, primary: 6, secondary: 4.6, tertiary: 3.4, unclassified: 2.2, residential: 2.4, living_street: 2.4, pedestrian: 1.8, service: 1, track: 0.8 };
const bare = (t) => String(t || "").replace(/_link$/, "");
export const widthOf = (t) => (WIDTH[bare(t)] || 0) * (/_link$/.test(t) ? 0.65 : 1);
export const groupOf = (t) => (["motorway", "trunk", "primary"].includes(bare(t)) ? "main" : ["secondary", "tertiary"].includes(bare(t)) ? "mid" : ["service", "track"].includes(bare(t)) ? "faint" : "small");
export const coords = (lat, lon) => `${lat.toFixed(3).replace(".", ",")}° N   ${lon.toFixed(3).replace(".", ",")}° E`;
export const DROP = 0.1;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), mix = (a, b, t) => { const p = hex(a), q = hex(b); return `#${p.map((v, i) => Math.round(v + (q[i] - v) * Math.max(0, Math.min(1, t))).toString(16).padStart(2, "0")).join("")}`; };
const light = (c) => hex(c).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// the same colour, moved towards white or black until it is read on that ground
function readable(ink, paper, least) {
  const to = contrast("#ffffff", paper) > contrast("#000000", paper) ? "#ffffff" : "#000000";
  let c = ink;
  for (let t = 0.1; contrast(c, paper) < least && t < 1.05; t += 0.1) c = mix(ink, to, t);
  return c;
}
export const OWN = ["paper", "main", "small", "water", "house", "ink"];
const COLOURS = { paper: "#14213d", main: "#fca311", small: "#8fb8de", water: "#2a6f97", house: "#41547a", ink: "#ffffff" };
// the same style in another colour: [main roads, middle roads] and, when it changes too, the ground; the rest follows from them
export const FAMILIES = {
  neon: { roza: ["#ffd23f", "#ff4fa8"], zelena: ["#f8ff5a", "#3dff8f"], oranzna: ["#ff3f6e", "#ff9d2e"], vijolicna: ["#39e6ff", "#b06bff"] },
  sepija: { rdeca: ["#7a1f1a", "#a4483a"], zelena: ["#2f4a2b", "#5d7a4a"], modra: ["#23405e", "#4d6f8f"], crna: ["#1f1a16", "#4a4038"] },
  crnobelo: { modra: ["#0b2f66", "#1f4f94"], rdeca: ["#7d1020", "#a92a3a"], zelena: ["#0f4a2c", "#2a7048"], negativ: ["#ffffff", "#e2e2e2", "#101010"] },
  nocno: { srebrna: ["#ffffff", "#b9c8de"], jantarna: ["#ff9f43", "#e0702c"], zelena: ["#b8ffcf", "#5fc98a"], roza: ["#ffc2dd", "#d97ba8"] },
  modrotisk: { zelena: ["#ffffff", "#e4f5ea", "#14523a"], vinska: ["#ffffff", "#fbe6ea", "#5c1a2c"], siva: ["#ffffff", "#e9edf1", "#2f3943"], vijolicna: ["#ffffff", "#ede6fb", "#3b2a6b"] },
  zlato: { srebro: ["#f2f5f8", "#b4bec8"], baker: ["#ffb088", "#cf7446"], rozato: ["#ffd0c4", "#d99a8b"], smaragd: ["#9ff0c8", "#3f9f74"] },
};
export const FACES = {
  // (woff files; ".bin" because a signed mod may not hold ".woff", library/extpack.py EXTS)
  oswald: { name: "Oswald", file: "oswald.bin", weight: 500, k: 1.05, gap: 0.8 },
  bebas: { name: "Bebas Neue", file: "bebas.bin", weight: 400, k: 1.25, gap: 0.6 },
  bodoni: { name: "Bodoni Moda", file: "bodoni.bin", weight: 600, k: 1, gap: 0.7 },
  grotesk: { name: "Space Grotesk", file: "grotesk.bin", weight: 500, k: 1, gap: 0.8 },
  caveat: { name: "Caveat", file: "caveat.bin", weight: 700, k: 1.6, gap: 0.05, own: true },
};
export const ADDRESS = "notbot999.github.io/fapmap";
export const MARKS = ["peak", "viewpoint", "church", "castle", "museum", "waterfall", "spring", "train_station"], CONTOURS = [0, -1, 5, 10, 20, 50, 100];
export const stepOf = (low, high) => [2, 5, 10, 20, 50, 100].find((s) => (high - low) / s <= 22) || 200;
const RANGE = { hills: [0, 2], shade: [-1, 1], roads: [0.5, 3], houses: [0, 2], forest: [0, 2], glow: [0, 2], letters: [0.5, 1.6], gap: [0, 2] }, TICKS = ["water", "rails", "paths", "where", "second", "made", "brand", "logo", "link"];
export const LOOK = { style: "neon", roads: 1.3, houses: 1, forest: 1, glow: 1, water: true, rails: true, paths: true, where: true, second: true, made: false, brand: true, logo: true, link: false, contours: 0, hills: 0, marks: [], face: "", letters: 1, gap: 1, family: "", shade: 0, paint: {}, colours: COLOURS };
export function cleanLook(v) {
  const o = v && typeof v === "object" ? v : {}, out = { ...LOOK, marks: MARKS.filter((k) => Array.isArray(o.marks) && o.marks.includes(k)), contours: CONTOURS.includes(o.contours) ? o.contours : 0, paint: {}, style: o.style === "own" || Object.hasOwn(STYLES, o.style ?? "") ? o.style : LOOK.style, colours: { ...COLOURS } };
  for (const [k, [a, b]] of Object.entries(RANGE)) if (typeof o[k] === "number" && Number.isFinite(o[k])) out[k] = Math.max(a, Math.min(b, o[k]));
  for (const k of TICKS) if (typeof o[k] === "boolean") out[k] = o[k];
  for (const k of OWN) for (const part of ["colours", "paint"]) if (/^#[0-9a-f]{6}$/i.test(o[part]?.[k])) out[part][k] = o[part][k].toLowerCase();
  if (typeof o.face === "string" && Object.hasOwn(FACES, o.face)) out.face = o.face;
  if (typeof o.family === "string" && Object.hasOwn(FAMILIES[out.style] || {}, o.family)) out.family = o.family;
  return out;
}
export function coloursOf(look) {
  let C = STYLES[look.style];
  if (!C) {
    const c = look.colours;
    C = { paper: c.paper, main: c.main, small: c.small, water: c.water, house: c.house, ink: c.ink, forest: mix(c.paper, c.ink, 0.06), lake: mix(c.paper, c.water, 0.6), mid: mix(c.small, c.main, 0.5), faint: mix(c.paper, c.small, 0.4), rail: mix(c.paper, c.ink, 0.7), soft: mix(c.paper, c.ink, 0.7), glow: light(c.paper) < 0.2 ? 0.6 : 0 };
  }
  const f = FAMILIES[look.style]?.[look.family], p = look.paint || {};
  if (f) { const g = f[2] || C.paper; C = { ...C, paper: g, main: f[0], mid: f[1], small: mix(g, f[1], 0.6), faint: mix(g, f[1], 0.28), house: mix(g, f[1], 0.3), rail: mix(g, f[0], 0.7), ...(f[2] ? { forest: mix(g, f[1], 0.07), lake: mix(g, f[1], 0.2), water: mix(g, f[1], 0.45), ink: f[0], soft: mix(g, f[0], 0.7) } : {}) }; }
  const ground = p.paper || C.paper, paper = mix(ground, look.shade < 0 ? "#000000" : "#ffffff", Math.abs(look.shade || 0) * 0.45);
  // what lies flat on the ground goes with it
  if (paper !== C.paper) { const t = (c, a) => mix(paper, c, a); C = { ...C, forest: mix(paper, C.ink, 0.06), lake: t(C.water, 0.5), faint: t(C.small, 0.4), house: t(C.house, 0.85), paper }; }
  if (p.main) C = { ...C, main: p.main };
  if (p.small) C = { ...C, small: p.small, mid: mix(p.small, C.main, 0.35), faint: mix(C.paper, p.small, 0.4) };
  if (p.water) C = { ...C, water: p.water, lake: mix(C.paper, p.water, 0.6) };
  if (p.house) C = { ...C, house: p.house };
  if (p.ink) C = { ...C, ink: p.ink, soft: mix(C.paper, p.ink, 0.7) };
  const strong = (c, t) => (t <= 1 ? mix(C.paper, c, t) : mix(c, C.ink, (t - 1) * 0.45)), ink = readable(C.ink, C.paper, 4.5), soft = readable(C.soft, C.paper, 3);
  return { ...C, house: strong(C.house, look.houses), forest: strong(C.forest, look.forest), ink, soft, fixed: ink !== C.ink, glow: (C.glow || 0) * look.glow, white: look.style === "neon" && light(C.paper) < 0.2 };
}
const turn = (c, by, light1 = 0) => {                         // the colour on another place of the colour wheel
  const [r, g, b] = hex(c).map((v) => v / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = Math.max(0.05, Math.min(0.95, (hi + lo) / 2 + light1)), s = d ? Math.max(0.25, d / (1 - Math.abs(hi + lo - 1) || 1)) : 0.55;
  const h0 = !d ? 210 : hi === r ? 60 * ((g - b) / d) : hi === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4), h = ((h0 + by) % 360 + 360) % 360, f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
export function swatches(look, kind) {
  const c = coloursOf({ ...look, houses: 1, shade: kind === "paper" ? 0 : look.shade, paint: { ...look.paint, [kind]: undefined } })[kind];
  return [c, turn(c, 45), turn(c, 120), turn(c, 200), turn(c, 290)];
}
export function randomLook(rnd = Math.random) {
  const hsl = (h, s, l) => { const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }; return `#${f(0)}${f(8)}${f(4)}`; };
  const h = rnd() * 360, dark = rnd() < 0.7, near = (h + 25 + rnd() * 50) % 360, far = (h + 150 + rnd() * 60) % 360, one = (a, b) => Math.round((a + rnd() * (b - a)) * 10) / 10;
  const colours = dark ? { paper: hsl(h, 0.45, 0.09), main: hsl(far, 0.9, 0.62), small: hsl(near, 0.55, 0.6), water: hsl((h + 10) % 360, 0.6, 0.38), house: hsl(near, 0.35, 0.32), ink: hsl(far, 0.5, 0.93) }
    : { paper: hsl(h, 0.45, 0.93), main: hsl(far, 0.75, 0.32), small: hsl(near, 0.35, 0.42), water: hsl((h + 180) % 360, 0.4, 0.66), house: hsl(near, 0.3, 0.72), ink: hsl(far, 0.55, 0.16) };
  return cleanLook({ ...LOOK, style: "own", colours, roads: one(0.8, 2), houses: one(0.6, 1.6), forest: one(0, 1.4), glow: one(0, 1.6), letters: one(0.8, 1.15), gap: one(0.5, 1.5), paths: rnd() < 0.7 });
}
const FONT = '"Segoe UI", "Helvetica Neue", system-ui, sans-serif';

export function spaced(g, text, x, y, { size, gap = 0.3, most = Infinity, weight = 300, font = FONT }) {
  const s = [...text];
  if (!s.length) return size;
  const wide = (z) => { g.font = `${weight} ${z}px ${font}`; return s.reduce((n, c) => n + g.measureText(c).width, 0) + (s.length - 1) * gap * z; };
  let z = size, w = wide(z);
  if (w > most) { z *= most / w; w = wide(z); }
  g.textAlign = "left";
  let at = x - w / 2;
  for (const c of s) { g.fillText(c, at, y); at += g.measureText(c).width + gap * z; }
  return z;
}

// the cells of a square as a soft shape: small first, then stretched
function cells(g, c, colour, x, y, side, make) {
  if (!c) return;
  const k = make(c.px, c.px), q = k.getContext("2d"), im = q.createImageData(c.px, c.px), [r, gg, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  for (let i = 0; i < c.on.length; i++) if (c.on[i]) { im.data[i * 4] = r; im.data[i * 4 + 1] = gg; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = 255; }
  q.putImageData(im, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(k, x, y, side, side);
}

// the light from the north-west, and the lines of equal height; every fifth is stronger
function relief(g, { h: v, count }, look, C, { w, h, u, x, make }) {
  if (look.hills) {
    const c = make(count, count), p = c.getContext("2d"), im = p.createImageData(count, count), step = look.metres || 1;
    for (let r = 0; r < count; r++) for (let q = 0; q < count; q++) {
      const at = (a, b) => v[Math.max(0, Math.min(count - 1, a)) * count + Math.max(0, Math.min(count - 1, b))], s = Math.max(-1, Math.min(1, ((at(r, q + 1) - at(r, q - 1)) + (at(r + 1, q) - at(r - 1, q))) / (4 * step) * -1.1)), i = (r * count + q) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = s < 0 ? 255 : 0; im.data[i + 3] = Math.min(255, Math.abs(s) * 120 * look.hills);
    }
    p.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(c, x, 0, h, h);
  }
  if (!look.contours) return;
  const low = v.reduce((a, b) => Math.min(a, b), Infinity), high = v.reduce((a, b) => Math.max(a, b), -Infinity), step = look.contours > 0 ? look.contours : stepOf(low, high), k = h / count;
  g.strokeStyle = mix(C.paper, C.ink, 0.34);
  for (let z = Math.ceil(low / step) * step, i = 0; z < high && i < 400; z += step, i++) {
    g.lineWidth = (Math.round(z / step) % 5 ? 0.9 : 2) * u; g.beginPath();
    for (const line of contour(v, count, z + 1e-4)) line.forEach(([a, b], j) => (j ? g.lineTo : g.moveTo).call(g, x + a * k, b * k));
    g.stroke();
  }
}
// EDGE: what a printer may cut off a picture printed over the whole sheet (4 mm on the first print of the user, 29. 12. 2026) and a little more: 5.8 mm on A4. A name that would reach into it moves inward,
// as long as it still lies under its sign
const EDGE = 30;
// signs of our own with a name; a sign or a name that would lie on another one is left out, peaks and castles go first
function points(g, list, C, { w, h, u }) {
  const taken = [], free = (b) => !taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]), s = 11 * u;
  g.textAlign = "center"; g.lineJoin = "round"; g.font = `600 ${17 * u}px ${FONT}`;
  for (const p of list.sort((a, b) => MARKS.indexOf(a.k) - MARKS.indexOf(b.k) || (b.up || 0) - (a.up || 0))) {
    const { x, y } = p, box = [x - s * 1.3, y - s * 1.3, x + s * 1.3, y + s * 1.3];
    if (x < (EDGE + 14) * u || x > w - (EDGE + 14) * u || y < (EDGE + 14) * u || y > h - 370 * u || !free(box)) continue;
    taken.push(box);
    g.beginPath();
    if (p.k === "peak") { g.moveTo(x, y - s); g.lineTo(x + s, y + s * 0.8); g.lineTo(x - s, y + s * 0.8); }
    else if (p.k === "church") for (const [a, b, c, d] of [[-0.22, -1, 0.44, 2], [-0.75, -0.5, 1.5, 0.44]]) g.rect(x + a * s, y + b * s, c * s, d * s);
    else if (p.k === "castle") for (const [a, b, c, d] of [[-0.9, -0.3, 1.8, 1.2], [-0.9, -0.9, 0.45, 0.7], [-0.22, -0.9, 0.45, 0.7], [0.45, -0.9, 0.45, 0.7]]) g.rect(x + a * s, y + b * s, c * s, d * s);
    else if (p.k === "spring" || p.k === "waterfall") { g.moveTo(x, y - s); g.quadraticCurveTo(x + s * 1.2, y + s * 0.5, x, y + s); g.quadraticCurveTo(x - s * 1.2, y + s * 0.5, x, y - s); }
    else if (p.k === "museum" || p.k === "train_station") g.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6);
    else g.arc(x, y, s * 0.8, 0, 7);
    g.closePath(); g.strokeStyle = C.paper; g.lineWidth = 5 * u; g.stroke(); g.fillStyle = C.ink; g.fill();
    if (p.k === "viewpoint" || p.k === "train_station") { g.beginPath(); g.arc(x, y, s * 0.36, 0, 7); g.fillStyle = C.paper; g.fill(); }
    const text = String(p.name || "").slice(0, 28), wide = g.measureText(text).width / 2, top = y + s * 1.31, mid = Math.max(EDGE * u + wide, Math.min(w - EDGE * u - wide, x)), under = [mid - wide, top, mid + wide, top + 21 * u];
    if (!text || Math.abs(mid - x) > wide || !free(under)) continue;
    taken.push(under);
    g.strokeText(text, mid, top + 16 * u); g.fillStyle = C.ink; g.fillText(text, mid, top + 16 * u);
  }
}
export function draw(g, { w, h }, { e, n, size }, { roads = [], water = [], rails = [], houses = [], forest = null, lakes = null, heights = null, marks = {} }, { style = "neon", title = "", line = "SLOVENIJA", place = "", foot = "© OpenStreetMap", mark = null, ...more } = {},
  make = (a, b) => Object.assign(document.createElement("canvas"), { width: a, height: b })) {
  const look = cleanLook({ ...LOOK, roads: 1, ...more, style }), C = coloursOf(look), u = w / 1080, k = h / size, x0 = w / 2 - e * k, y0 = h / 2 + n * k, fat = u * Math.sqrt(7500 / size), bold = fat * look.roads, way = (pts) => { g.moveTo(x0 + pts[0][0] * k, y0 - pts[0][1] * k); for (let i = 1; i < pts.length; i++) g.lineTo(x0 + pts[i][0] * k, y0 - pts[i][1] * k); };
  const lines = (list, colour, width) => { if (!list.length) return; g.beginPath(); for (const x of list) way(x.pts); g.strokeStyle = colour; g.lineWidth = width; g.stroke(); };
  g.save();
  g.fillStyle = C.paper; g.fillRect(0, 0, w, h);
  cells(g, forest, C.forest, w / 2 - h / 2, 0, h, make);
  if (look.water) cells(g, lakes, C.lake, w / 2 - h / 2, 0, h, make);
  g.lineCap = g.lineJoin = "round";
  if (heights) relief(g, heights, { ...look, metres: size / heights.count }, C, { w, h, u, x: w / 2 - h / 2, make });
  if (look.water) for (const x of water) lines([x], C.water, Math.max(0.9 * fat, Math.min(9 * fat, (x.k || 0.4) * 2.5 * k)));
  g.beginPath(); for (const x of houses) if (x.ring.length > 2) { way(x.ring); g.closePath(); }
  g.fillStyle = C.house; g.fill();
  // from the smallest road to the largest, so the large ones lie on top; a glow under them where the style has one
  const of = new Map();
  for (const r of roads) { const t = widthOf(r.type); if (t && (look.paths || groupOf(r.type) !== "faint") && r.pts.length > 1) { const key = `${groupOf(r.type)} ${t}`; of.set(key, [...(of.get(key) || []), r]); } }
  const order = [...of].map(([key, list]) => { const [group, t] = key.split(" "); return { group, t: +t, list }; }).sort((a, b) => a.t - b.t);
  if (C.glow) {
    g.globalCompositeOperation = "lighter";
    for (const { group, t, list } of order) if (group !== "faint") for (const [m, a] of [[7, 0.05], [4.2, 0.09], [2.4, 0.16]]) { g.globalAlpha = Math.min(1, a * C.glow * (group === "small" ? 0.6 : 1)); lines(list, C[group], t * m * bold); }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  }
  if (look.rails) { lines(rails, C.rail, 2.4 * fat); g.setLineDash([5 * fat, 6 * fat]); g.lineCap = "butt"; lines(rails, C.paper, 1.1 * fat); g.setLineDash([]); g.lineCap = "round"; }
  for (const { group, t, list } of order) lines(list, C[group], t * bold);
  if (C.white && C.glow) { g.globalAlpha = 0.75; for (const { group, t, list } of order) if (group === "main" || group === "mid") lines(list, "#ffffff", t * 0.28 * bold); g.globalAlpha = 1; }
  points(g, look.marks.flatMap((kind) => (marks[kind] || []).map((p) => ({ ...p, k: kind, x: x0 + p.e * k, y: y0 - p.n * k }))), C, { w, h, u });
  // the picture goes over into the paper, where the words stand
  const rgb = [1, 3, 5].map((i) => parseInt(C.paper.slice(i, i + 2), 16)).join(","), fade = (a, b, from, to) => { const f = g.createLinearGradient(0, a, 0, b); f.addColorStop(0, `rgba(${rgb},${from})`); f.addColorStop(1, `rgba(${rgb},${to})`); g.fillStyle = f; g.fillRect(0, Math.min(a, b), w, Math.abs(b - a) + 1); };
  const foot0 = h - 330 * u;
  fade(foot0 - 170 * u, foot0 + 60 * u, 0, 1); g.fillStyle = C.paper; g.fillRect(0, foot0 + 60 * u, w, h); fade(0, 130 * u, 0.85, 0);
  if (C.old) {                                                // old paper: darker towards the corners
    const v = g.createRadialGradient(w / 2, h * 0.45, h * 0.25, w / 2, h * 0.45, h * 0.75);
    v.addColorStop(0, "rgba(120,80,30,0)"); v.addColorStop(1, "rgba(120,80,30,.26)"); g.fillStyle = v; g.fillRect(0, 0, w, h);
  }
  g.textBaseline = "alphabetic"; g.fillStyle = C.ink;
  const face = FACES[look.face];
  spaced(g, face?.own ? title : title.toLocaleUpperCase("sl"), w / 2, h - 172 * u, { size: 104 * u * look.letters * (face?.k || 1), gap: 0.3 * look.gap * (face?.gap ?? 1), most: w * 0.88, weight: face?.weight || 600, font: face ? `"rz-${look.face}", ${FONT}` : FONT });
  g.strokeStyle = C.main; g.lineWidth = 3 * u; g.lineCap = "butt"; g.beginPath(); g.moveTo(w / 2 - 46 * u, h - 136 * u); g.lineTo(w / 2 + 46 * u, h - 136 * u); g.stroke();
  if (look.second) spaced(g, line, w / 2, h - 92 * u, { size: 27 * u, gap: 0.5, most: w * 0.8, weight: 400 });
  g.fillStyle = C.soft; if (look.where) spaced(g, place, w / 2, h - 54 * u, { size: 21 * u, gap: 0.12, most: w * 0.8, weight: 400 });
  g.font = `400 ${14 * u}px ${FONT}`; g.textAlign = "right"; g.fillText(foot, w - 26 * u, h - 20 * u);
  // the signature, as small as the source; »narejeno z« alone says nothing
  g.textAlign = "left";
  let at = 26 * u;
  const word = (s) => { g.fillText(s, at, h - 20 * u); at += g.measureText(s).width + 6 * u; }, sign = look.logo && mark;
  if (look.made && (look.brand || look.link || sign)) word("narejeno z");
  if (sign) { const high = 28 * u, wide = high * (mark.width / mark.height); g.drawImage(mark, at, h - 20 * u - high * 0.72, wide, high); at += wide + 6 * u; }
  if (look.brand) word("FAP MAP");
  if (look.link) word(look.brand ? `· ${ADDRESS}` : ADDRESS);
  g.restore();
}

export function withDpi(png, dpi) {
  const crc = (b) => { let c = 0xffffffff; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; };
  const part = new Uint8Array(21), v = new DataView(part.buffer), m = Math.round(dpi / 0.0254);
  v.setUint32(0, 9); part.set([112, 72, 89, 115], 4); v.setUint32(8, m); v.setUint32(12, m); part[16] = 1; v.setUint32(17, crc(part.subarray(4, 17)));
  const at = 33, out = new Uint8Array(png.length + 21);        // right after the head (IHDR) of the picture
  out.set(png.subarray(0, at)); out.set(part, at); out.set(png.subarray(at), at + 21);
  return out;
}
