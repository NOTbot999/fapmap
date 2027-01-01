// The picture of a mod in the frame of its kind (user 26. 12. 2026: »ikona je samo oblika oziroma okvir«): a layer in the outline of Slovenia, points in a
// pin, terrain in a mountain, a tool in a gear, a 3D object in a cube, a look in a drop, a cave in its mouth, a game in a gamepad. Inside is the mod's own preview picture, or
// its icon on a see-through one-colour ground. A modpack is no frame but a pile of cards (user 26. 12. 2026: »5 v vrsto … enobarvni in naj ponazorijo mode ki so v zbirki«): on the top one a small sign in one colour for each of its mods, in the shape of its kind, and in the corner how many there are. A small blue mark says that the mod is signed by the app's owner.
//
// Contract (no texts here: the page gives the title):
//   KINDS = ["pack", "layer", "point", "terrain", "object", "tool", "look", "cave", "game"]
//   kindOf(row) -> one of KINDS      row.kind (mod.json "kind", or what the server read from its content) comes first
//   KIND_COLOUR[kind] -> "#rrggbb"
//   official(row) -> true: signed by the owner (every mod with code or of the app itself; the person's own collection is not)
//   framed(row, {src, kinds, icon, size, title, tight, seal}) -> <svg class="mod-frame" data-kind>     kinds: a modpack: the kind of each of its mods (null: not known);
//                                tight: without the empty edge around the shape and as big as its box (the cards), size is not used; seal: how big the blue mark is there (.6)

export const KINDS = ["pack", "layer", "point", "terrain", "object", "tool", "look", "cave", "game"];
const BY_TYPE = { layer: "layer", markers: "point", theme: "look", look3d: "look", cave: "cave", collection: "pack",
  building: "object", tree: "object", viaduct: "object", bridge: "object", house_plan: "object", other: "object" };
export const KIND_COLOUR = { pack: "#fbbf24", layer: "#22c55e", point: "#fb7185", terrain: "#d6a273", object: "#a78bfa", tool: "#38bdf8", look: "#f472b6", cave: "#c4b5a0", game: "#fb923c" };

// 100 × 100; the outline of Slovenia is data/map/border.json to about 3 km
export const SHAPES = {
  layer: "M13.8 72.7L17.1 73.2L19.5 71.1L16 66.5L10.3 63.8L11.8 56.7L8.5 57.3L7 55.6L12.6 48.8L5.6 47.4L4.4 43.6L10.8 37.9L13.4 37.9L14.2 34.5L24.9 36.2L26.9 38.3L34.4 37.8L38.3 40.9L39.2 38.3L45.5 35.3L46.9 31.4L49.4 30.3L50.1 31.6L51.8 29.5L62.4 29.3L64.9 31L67.5 27.8L74.4 26.5L80.1 29.1L78.6 21.9L85.4 20L88.7 21.4L87.9 25L91.1 27.4L90.1 29.9L96 36.4L89.5 33.1L85.9 35.5L87.7 40.4L80.8 39.9L79.6 43.4L73.2 45.5L72.6 47.6L69.1 47.3L67.7 50.2L71.6 54.4L71 62.5L66.1 62.5L58.1 67.6L60 69.7L60.9 68L62.4 70.6L58.7 72.5L61.8 77.3L60.7 78.6L55.5 80L48.7 75.6L45.4 78.5L38.3 69.7L35.9 75.2L32.7 77.3L25.7 77.7L21.8 75.8L21.3 78.5L17.5 79.7L15.5 78L12.3 78.9L4 73.7L11.1 71.1Z",
  point: "M50 96C44 82 16 62 16 38A34 34 0 1 1 84 38C84 62 56 82 50 96Z",
  terrain: "M4 90L30 34L42 52L62 12L96 90Z",
  tool: gear(8, 47, 38),
  object: "M50 5L89 27V73L50 95L11 73V27Z",
  look: "M50 5C62 24 84 42 84 62A34 34 0 1 1 16 62C16 42 38 24 50 5Z",
  cave: "M8 92V56C8 26 28 8 50 8C74 8 92 28 92 56V92H72L64 80L52 92L40 82L30 92Z",
  game: "M28 24H72C88 24 96 42 97 64C98 82 84 86 76 74L70 66H30L24 74C16 86 2 82 3 64C4 42 12 24 28 24Z",
  pack: "M17 20H83Q89 20 89 26V80Q89 86 83 86H17Q11 86 11 80V26Q11 20 17 20Z",
};
// the shape without the empty edge: the place of the picture in it
const BOX = { layer: [4, 19, 93, 62], point: [16, 4, 68, 92], terrain: [4, 11, 92, 80], tool: [3, 3, 94, 94], object: [11, 5, 78, 90], look: [16, 5, 68, 91], cave: [8, 8, 84, 84], game: [3, 24, 94, 58], pack: [3, 4, 94, 93] };
// where the picture's middle is and how big an icon fits
const MIDDLE = { layer: [47, 53, 27], point: [50, 38, 34], terrain: [58, 62, 34], tool: [50, 50, 38], object: [50, 50, 40], look: [50, 62, 34], cave: [50, 50, 38], game: [50, 46, 32], pack: [50, 53, 38] };

function gear(teeth, out, inn) {
  const p = [], step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    for (const [f, r] of [[-0.32, inn], [-0.2, out], [0.2, out], [0.32, inn]]) {
      const a = (i + f) * step - Math.PI / 2;
      p.push(`${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`);
    }
  }
  return `M${p.join("L")}Z`;
}

export function kindOf(row) {
  const r = row || {};
  if (r.type === "collection" || r.set || (r.members || []).length) return "pack";
  if (KINDS.includes(r.kind)) return r.kind;
  if (r.permission === "caves") return "cave";
  return BY_TYPE[r.type] || "tool";
}

export const official = (row) => row?.source !== "own" && (row?.type === "extension" || row?.source === "pre");

let made = 0;
const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
  e.append(...kids.filter(Boolean));
  return e;
}

// the signs on the top card: 5 beside each other (user 26. 12. 2026), up to 4 rows, the places that are left are faint dots. More mods than places: every kind
// keeps its share
function signs(kinds) {
  const cols = 5, rows = 4, step = 14.4, s = 11.8, rank = (k) => (KINDS.includes(k) ? KINDS.indexOf(k) : 9), left = 50 - (cols * step) / 2, top = 53 - (rows * step) / 2;
  let all = [...kinds].sort((a, b) => rank(a) - rank(b));
  if (all.length > cols * rows) {
    const have = new Map(), give = new Map(), part = (k) => give.get(k) / have.get(k);
    for (const k of all) have.set(k, (have.get(k) || 0) + 1);
    for (const [k, n] of have) give.set(k, Math.max(1, Math.floor(n * cols * rows / all.length)));
    for (let left = cols * rows - [...give.values()].reduce((a, b) => a + b); left; left -= Math.sign(left)) {
      const k = [...have.keys()].reduce((a, b) => (left > 0 ? part(b) < part(a) : give.get(b) > give.get(a)) ? b : a);
      give.set(k, give.get(k) + Math.sign(left));
    }
    all = [...give].flatMap(([k, n]) => Array(n).fill(k));
  }
  return Array.from({ length: cols * rows }, (_, i) => {
    const cx = left + (i % cols + .5) * step, cy = top + (Math.floor(i / cols) + .5) * step, k = all[i], there = i < all.length;
    if (!SHAPES[k]) return el("circle", { cx, cy, r: there ? s * .32 : 1, fill: "#94a3b8", "fill-opacity": there ? 1 : .28, "data-sign": there ? "" : null });
    const [bx, by, bw, bh] = BOX[k], f = (k === "layer" ? 1.12 : 1) * s / Math.max(bw, bh);
    return el("path", { d: SHAPES[k], fill: KIND_COLOUR[k], "data-sign": k, transform: `translate(${(cx - (bx + bw / 2) * f).toFixed(2)} ${(cy - (by + bh / 2) * f).toFixed(2)}) scale(${f.toFixed(4)})` });
  });
}

function pile(row, { kinds, icon, size, title, tight, small, seal }) {
  const c = KIND_COLOUR.pack, d = SHAPES.pack, [bx, by, bw, bh] = BOX.pack, n = kinds.length, text = String(n), hh = small ? 24 : 12, w = hh + (text.length - 1) * hh * .55, x = small ? 0 : 4, y = small ? -1 : 6;      // (left: on the cards the right corners have the ribbon and the blue mark)
  const id = `mf${++made}`, glow = el("linearGradient", { id: `${id}g`, x1: 0, y1: 0, x2: 1, y2: 1 }, el("stop", { offset: 0, "stop-color": c, "stop-opacity": .34 }), el("stop", { offset: 1, "stop-color": c, "stop-opacity": .07 }));
  const card = (turn, more) => el("path", { d, fill: "#17233b", stroke: c, "stroke-width": small ? 3.5 : 1.8, "stroke-linejoin": "round", transform: turn, ...more });
  return el("svg", { class: "mod-frame", viewBox: tight ? `${bx} ${by} ${bw} ${bh}` : "0 0 100 100", width: tight ? "100%" : size, height: tight ? "100%" : size, "data-kind": "pack", "data-pics": 0, role: title ? "img" : null,
    "aria-label": title || null, "aria-hidden": title ? null : "true" },
  title ? el("title", {}, title) : null,
  card("rotate(-7 50 53)", { opacity: .5 }), card("rotate(6 50 53)", { opacity: .75 }), card(null, { "stroke-width": small ? 4 : 2.4 }), el("defs", {}, glow), el("path", { d, fill: `url(#${id}g)` }),
  ...(n ? signs(kinds) : icon ? [el("text", { x: 50, y: 53, "font-size": 38, "text-anchor": "middle", "dominant-baseline": "central" }, icon)] : []),
  n ? el("g", { class: "mod-count" }, el("rect", { x, y, width: w, height: hh, rx: hh / 2, fill: c, stroke: "#0f172a", "stroke-width": small ? 3 : 1.5 }),
    el("text", { x: x + w / 2, y: y + hh / 2 + .3, "font-size": hh * .74, "font-weight": 800, fill: "#1c1917", "text-anchor": "middle", "dominant-baseline": "central" }, text)) : null,
  official(row) ? tick(tight ? `translate(${90 - 86 * seal} ${90 - 86 * seal}) scale(${seal})` : null) : null);
}

const tick = (transform) => el("g", { class: "mod-official", transform }, el("circle", { cx: 86, cy: 86, r: 12, fill: "#2563eb", stroke: "#0f172a", "stroke-width": 3 }),
  el("path", { d: "M80 86L85 91L92 81", fill: "none", stroke: "#fff", "stroke-width": 3.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));

export function framed(row, { src = null, kinds = [], icon = "📦", size = 46, title = "", tight = false, seal = .6 } = {}) {
  const kind = kindOf(row);
  if (kind === "pack") return pile(row, { kinds, icon, size, title, tight, small: !tight && size < 90, seal });
  const d = SHAPES[kind], colour = KIND_COLOUR[kind], id = `mf${++made}`, [x, y, fit] = MIDDLE[kind];
  const text = el("text", { x, y, "font-size": fit, "text-anchor": "middle", "dominant-baseline": "central" }, icon);
  const inside = el("g", { "clip-path": `url(#${id}c)` }, el("rect", { width: 100, height: 100, fill: `url(#${id}g)` }));
  const [bx, by, bw, bh] = BOX[kind];
  if (src) {
    const im = el("image", { href: src, x: bx, y: by, width: bw, height: bh, preserveAspectRatio: "xMidYMid slice" });
    im.addEventListener("error", () => { im.remove(); inside.append(text); });                    // no picture any more: the icon
    inside.append(im);
  } else inside.append(text);
  const mark = tight ? `translate(${(bx + bw - 8 - 86 * seal).toFixed(1)} ${(by + bh - 8 - 86 * seal).toFixed(1)}) scale(${seal})` : null;      // smaller, in the corner of the shape
  return el("svg", { class: "mod-frame", viewBox: tight ? `${bx - 3} ${by - 3} ${bw + 6} ${bh + 6}` : "0 0 100 100", width: tight ? "100%" : size, height: tight ? "100%" : size, "data-kind": kind, "data-pics": src ? 1 : 0, role: title ? "img" : null,
    "aria-label": title || null, "aria-hidden": title ? null : "true" },
  title ? el("title", {}, title) : null,
  el("defs", {}, el("clipPath", { id: `${id}c` }, el("path", { d })),
    el("linearGradient", { id: `${id}g`, x1: 0, y1: 0, x2: 1, y2: 1 }, el("stop", { offset: 0, "stop-color": colour, "stop-opacity": 0.42 }),
      el("stop", { offset: 1, "stop-color": colour, "stop-opacity": 0.1 }))),
  inside, el("path", { d, fill: "none", stroke: colour, "stroke-width": 4, "stroke-linejoin": "round" }),
  official(row) ? tick(mark) : null);
}
