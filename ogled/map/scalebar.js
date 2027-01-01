// The scale of the map (user 1. 1. 2027: »merilo je miniaturno, dodajmo slider, opcijo za še do 9 istih oken zraven, oz. fully custom«). One field = the box
// with a number inside, as it always was; 2 to 10 fields = a printed scale bar, two colours in turn, 0, 100, 200 … m above it.
// Its length is always a distance on the map (measured in the middle of the picture, with the same distance() as the measuring tool); the slider
// makes it longer, thicker and its letters larger, nothing is stretched. It looks for a free place at its edge of the map: never over the buttons,
// the row of views or the sources; fields that do not fit get a shorter step.
// Settings: settings.mapScale in the shared state, drawn by scalepanel.js. Empty = one field, a little larger on a phone.
//
// Contract:
//   createScaleBar({map, el, state, bus, t, onOpen}) -> {el, now() -> the last plan | null, watch(fn) -> off, refresh()}
//   pure, tested in node (tests/test_scalebar.py):
//   DEFAULTS, LIMITS, PLACES;  cleanScale(raw) -> a full setting
//   niceStep(m) -> the largest 1, 2, 5 · 10ⁿ that is not over m
//   plan({cfg, mPerPx, room, base: {w, font}, measure(text, font)}) -> {step, fields, px (one field), left, width, font, k, bar, inside, auto, labels: [{at, text}]}
//        left = room before the 0 for its number; width = the whole; auto = the typed field length does not fit at this zoom
//   heightOf(plan, cfg) -> px;  settle({cfg, W, H, mPerPx, base, measure, blocks}) -> {y, l, r, h (kept free)} | null
//   freeSpot({W, H, h, want, place, blocks: [{l, t, r, b}]}) -> {y, l, r}

import { h, clear } from "../shell/dom.js";
import { scale } from "../shell/uisize.js";
import { isPhone } from "../shell/phone.js";
import { distance } from "./panel.js";

export const PLACES = ["bl", "bm", "br", "tl", "tm", "tr"];
export const LIMITS = { size: [70, 300], fields: [1, 10], height: [50, 300], step: [1, 500000] };
export const DEFAULTS = { size: 100, fields: 1, height: 100, step: 0, a: "", b: "", labels: "all", unit: "auto", place: "bl" };
export const COLOURS = { a: "#111827", b: "#ffffff" };            // of the fields, when none is chosen
const LABELS = ["all", "ends", "none"], UNITS = ["auto", "m", "km"];
const EDGE = 6, GAP = 6, PAD = 5, LEAST = 6;                      // LEAST: a field of fewer px is not a field any more

// ------------------------------------------------------------------ pure
export function cleanScale(raw) {
  const r = raw && typeof raw === "object" ? raw : {}, D = DEFAULTS;
  const num = (k, whole = true) => { const v = r[k], [lo, hi] = LIMITS[k]; return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, whole ? Math.round(v) : v)) : D[k]; };
  const one = (k, list) => (list.includes(r[k]) ? r[k] : D[k]), colour = (k) => (/^#[0-9a-f]{6}$/i.test(r[k]) ? r[k] : "");
  return { size: num("size"), fields: num("fields"), height: num("height"), step: r.step > 0 ? num("step", false) : 0, a: colour("a"), b: colour("b"),
    labels: one("labels", LABELS), unit: one("unit", UNITS), place: one("place", PLACES) };
}

const STEPS = [5, 2, 1];
export function niceStep(m) {
  const p = 10 ** Math.floor(Math.log10(m) + 1e-9);
  return +(STEPS.find((k) => k * p <= m * (1 + 1e-9)) * p).toPrecision(1);
}

const number = (v) => { const [a, b] = String(+v.toFixed(4)).split("."); return a.replace(/\B(?=(\d{3})+$)/g, ".") + (b ? `,${b}` : ""); };

// the numbers over the ends of the fields; those that would touch each other are left out, the last one (with the unit) always stays
function numbers({ cfg, step, n, px, font, measure }) {
  if (cfg.labels === "none") return [];
  const km = cfg.unit === "km" || (cfg.unit === "auto" && step >= 1000), text = (i) => number(km ? (i * step) / 1000 : i * step);
  const make = (i) => { const s = i === n ? `${text(i)} ${km ? "km" : "m"}` : text(i); return { i, at: i * px, text: s, w: measure(s, font) }; };
  const apart = (a, b) => b.at - b.w / 2 - (a.at + a.w / 2) >= font * 0.4;
  const last = make(n), first = make(0);
  if (cfg.labels === "all") for (const j of [1, 2, 5]) {
    const mid = [];
    for (let i = j; i < n; i += j) mid.push(make(i));
    if (n % j && mid.length > 2 && !apart(mid.at(-1), last)) mid.pop();         // 7 fields: 0 2 4 7
    const row = [first, ...mid, last];
    if (mid.length && row.every((x, k) => !k || apart(row[k - 1], x))) return row;
  }
  return apart(first, last) ? [first, last] : [last];
}

export function plan({ cfg, mPerPx, room, base, measure }) {
  const k = cfg.size / 100, font = Math.max(9, base.font * k), n = cfg.fields;
  const bar = Math.max(3, Math.round(font * 0.72 * (cfg.height / 100)));
  const make = (step) => {
    const px = step / mPerPx, labels = numbers({ cfg, step, n, px, font, measure });
    const inside = n === 1 && (!labels.length || labels.at(-1).w + 2 * PAD + 4 <= px);
    const left = inside ? 0 : Math.max(PAD, ...labels.map((x) => x.w / 2 - x.at + 3)), right = inside ? 0 : Math.max(PAD, ...labels.map((x) => x.at + x.w / 2 - n * px + 3));
    return { step, fields: n, px, left, width: left + n * px + right, font, k, bar, inside, labels: labels.map(({ at, text }) => ({ at, text })) };
  };
  if (cfg.step) { const p = make(cfg.step); if (p.px >= LEAST && p.width <= room) return { ...p, auto: false }; }
  let step = niceStep(base.w * k * mPerPx), p = make(step);
  while (p.width > room && p.px > LEAST) p = make(step = niceStep(step * 0.99));
  return { ...p, auto: !!cfg.step };
}

// a free row at the top or bottom edge, as near to the edge as it can be, with at least `want` px between what stands there; else the widest one
export function freeSpot({ W, H, h: high, want, place, blocks }) {
  const low = place[0] === "b", side = place[1];
  const rows = [low ? H - EDGE - high : EDGE, ...blocks.map((o) => (low ? o.t - GAP - high : o.b + GAP))].filter((y) => y >= EDGE && y <= H - EDGE - high).sort((a, b) => (low ? b - a : a - b));
  let best = null;
  for (const y of rows) {
    const gaps = [];
    let l = EDGE;
    for (const o of blocks.filter((q) => q.t < y + high + GAP - 0.5 && q.b > y - GAP + 0.5).sort((a, b) => a.l - b.l)) { if (o.l - GAP > l) gaps.push({ y, l, r: o.l - GAP }); l = Math.max(l, o.r + GAP); }
    if (W - EDGE > l) gaps.push({ y, l, r: W - EDGE });
    const fit = gaps.filter((g) => g.r - g.l >= want), off = (g) => Math.max(0, g.l - W / 2, W / 2 - g.r);
    if (fit.length) return side === "l" ? fit[0] : side === "r" ? fit.at(-1) : fit.sort((a, b) => off(a) - off(b))[0];
    for (const g of gaps) if (!best || g.r - g.l > best.r - best.l + 0.5) best = g;
  }
  return best;
}

export const heightOf = (p, cfg) => Math.ceil(p.inside ? Math.max(p.font * 1.2 + 4, p.bar * 2) : p.bar + 2 * PAD + (cfg.labels === "none" ? 0 : p.font * 1.25));

// the free place for the scale as it will be there: a narrow place can make the step shorter and put the number over the box, which is higher then
export function settle({ cfg, W, H, mPerPx, base, measure, blocks }) {
  const want = Math.min((cfg.fields * base.w * cfg.size) / 100 + 40, (W - 2 * EDGE) * 0.6), make = (room) => heightOf(plan({ cfg, mPerPx, room, base, measure }), cfg);
  for (let high = make(W - 2 * EDGE), k = 0; ; k++) {
    const spot = freeSpot({ W, H, h: high, want, place: cfg.place, blocks });
    if (!spot) return null;
    const real = make(spot.r - spot.l);
    if (real <= high || k === 3) return { ...spot, h: high };
    high = real;
  }
}

// ------------------------------------------------------------------ on the map
// what the scale keeps clear of; the two windows with its settings too (on a phone they lie over the bottom): what is being set is seen
const BLOCKS = ".fab-col, .leaflet-control-attribution, .m-net-off, #m-panel-scale, #m-panel-settings";

export function createScaleBar({ map, el: host, state, bus, t, onOpen }) {
  const box = map.getContainer(), wrap = host.querySelector(".m-wrap");
  const el = h("button", { type: "button", class: "m-scale", id: "m-scale", title: t("map.scale.open"), onclick: () => onOpen() });
  box.append(el);
  for (const e of ["click", "dblclick", "mousedown", "pointerdown", "touchstart"]) el.addEventListener(e, (x) => x.stopPropagation(), { passive: true });
  const pen = document.createElement("canvas").getContext("2d"), watchers = new Set();
  const measure = (text, font) => { pen.font = `600 ${font}px ${family}`; return pen.measureText(text).width; };
  let cfg, spot = null, now = null, drawn = "", family = "sans-serif", asked = 0;

  const base = () => { const p = isPhone(); return { w: (p ? 175 : 140), font: (p ? 15 : 12) * scale() }; };
  const settings = () => { cfg = cleanScale(state.get("settings").mapScale); };

  function blocks() {
    const m = box.getBoundingClientRect(), out = [];
    const own = [...host.querySelectorAll(BLOCKS), document.getElementById("topbar")].filter(Boolean);
    if (own.some((o) => /^m-panel-/.test(o.id) && !o.hidden)) own.push(...document.querySelectorAll(".fw-bar"));      // the bar on top of it (windows.js)
    // what floats over the page with a button in it: F11, ⬆ Posodobi, 📝, Franc, messages (not a window over much of the map)
    const loose = [...document.body.children].filter((o) => !own.includes(o) && !o.contains(host) && (o.tagName === "BUTTON" || o.querySelector("button")));
    for (const o of [...own, ...loose]) {
      if (!seen.has(o)) { seen.add(o); sizes.observe(o); if (loose.includes(o)) moves.observe(o, { attributes: true, attributeFilter: ["style", "class", "hidden"] }); }
      const r = o.getBoundingClientRect();
      if (loose.includes(o) && r.width * r.height > m.width * m.height * 0.15) continue;
      if (r.width && r.height && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom) out.push({ l: r.left - m.left, t: r.top - m.top, r: r.right - m.left, b: r.bottom - m.top });
    }
    return out;
  }

  // the place: looked for when something at the edges may have changed, not at every step of a moving map
  function find() {
    const { x: W, y: H } = map.getSize();
    if (!W || !H) return;
    family = getComputedStyle(el).fontFamily;
    spot = settle({ cfg, W, H, mPerPx: metres(), base: base(), measure, blocks: blocks() });
    draw();
  }

  // metres on the map in one px, in the middle of the picture
  function metres() {
    const { x, y } = map.getSize(), half = Math.min(100, x / 2), ll = (at) => { const p = map.containerPointToLatLng([at, y / 2]); return [p.lat, p.lng]; };
    return distance(ll(x / 2 - half), ll(x / 2 + half)) / (2 * half);
  }

  function draw() {
    const size = map.getSize();
    el.hidden = !spot || !size.x;
    if (el.hidden) return;
    const p = now = plan({ cfg, mPerPx: metres(), room: spot.r - spot.l, base: base(), measure });
    const side = cfg.place[1], high = heightOf(p, cfg), low = cfg.place[0] === "b", at = side === "l" ? spot.l : side === "r" ? spot.r - p.width : (size.x - p.width) / 2;
    const x = Math.min(Math.max(at, spot.l), Math.max(spot.l, spot.r - p.width)), y = spot.y + (low ? spot.h - high : 0);
    const key = JSON.stringify([p.step, p.px.toFixed(2), x.toFixed(1), y, p.labels.length, cfg, p.font, high]);
    if (key === drawn) return;
    drawn = key;
    const line = Math.max(1, Math.round(1.5 * p.k)), px = (v) => `${+v.toFixed(2)}px`;
    el.style.cssText = `left:${px(x)};top:${px(y)};width:${px(p.width)};height:${high}px;font-size:${px(p.font)};--line:${line}px;${cfg.a ? `--a:${cfg.a};` : ""}${cfg.b ? `--b:${cfg.b};` : ""}`;
    el.classList.toggle("one", p.inside);
    el.classList.toggle("low", low);
    el.setAttribute("aria-label", `${t("map.scale.title")}: ${told(p)}. ${t("map.scale.open")}`);
    if (p.inside) clear(el).append(h("span", {}, p.labels.at(-1)?.text || ""));
    else clear(el).append(...p.labels.map((q) => h("span", { class: "m-scale-n", style: `left:${px(p.left + q.at)}` }, q.text)),
      h("i", { class: "m-scale-bar", style: `left:${px(p.left)};width:${px(p.px * p.fields)};height:${p.bar}px` },
        Array.from({ length: p.fields }, (_, i) => h("i", { style: `left:${+((i * 100) / p.fields).toFixed(4)}%;width:${+(100 / p.fields).toFixed(4)}%` }))));
    for (const fn of watchers) fn(p);
  }

  const told = (p) => t("map.scale.now", { n: p.fields, step: p.step >= 1000 ? `${number(p.step / 1000)} km` : `${number(p.step)} m` });
  const refresh = () => { if (!asked) asked = requestAnimationFrame(() => { asked = 0; find(); }); };
  const seen = new WeakSet(), sizes = new ResizeObserver(refresh), moves = new MutationObserver(refresh);
  sizes.observe(box);
  for (const o of [wrap, document.body]) new MutationObserver(refresh).observe(o, { childList: true });      // the buttons come after the map, those of the mods later
  new MutationObserver(refresh).observe(wrap.querySelector(".m-panels"), { childList: true });
  settings();
  map.on("move", () => { draw(); if (spot && now && heightOf(now, cfg) > spot.h) refresh(); });
  map.on("zoomend resize", refresh);
  bus.on("settings:changed", ({ key }) => { if (key === "mapScale") { settings(); find(); } else refresh(); });
  window.addEventListener("fapmap:ui-size", refresh);
  window.addEventListener("pointerup", refresh);                                          // the column of buttons or a window was moved
  find();
  return { el, now: () => now, told, refresh, watch(fn) { watchers.add(fn); return () => watchers.delete(fn); } };
}
