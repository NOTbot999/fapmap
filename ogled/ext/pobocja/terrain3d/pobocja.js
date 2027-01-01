// »Nevarna pobočja« in Slovenija 3D: three pictures of the slopes, painted on the ground of a square (4, 8 or 16 km) around a chosen place:
//   snow  slopes of 30–45°, where snow slides are possible by the shape alone, the ground below them, and which parts of the user's tours cross
//         such a slope or go below it;   rock  walls and how far a falling stone could come;   soil  where running water takes the most soil.
// For learning only: it does not know snow, weather, today's danger, loose stones, dams or kinds of soil, and the panel says so in every picture.
// The counting runs in worker.js; the picture goes through the core's place for a mod's draped picture (uExt).
// Settings (3D settings, key pobocja): what, size, careful, strength.
//
// Contract: createPobocja(host) -> {open(), close(), toggle(), show(what), clear(), state()}

import { h, clear as empty } from "/shell/dom.js";
import { switchedOff } from "/shared/extensions.js";
import { pickGround } from "/terrain3d/pick.js";
import { ribbon } from "/terrain3d/route3d.js";
import { BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, Group, LinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace } from "/terrain3d/three.js";
import { SIZES, boxAt, cover, heights, tours, wider, freeHeights } from "./ground.js";
import { runs, sections } from "./slopes.js";

export const PAINT = {
  snow: { 1: [255, 221, 51, 205], 2: [255, 140, 0, 215], 3: [220, 20, 30, 225], reach: [70, 130, 255, 120] },
  rock: { 1: [255, 150, 40, 140], 3: [150, 20, 90, 225] },
  soil: { 1: [255, 235, 120, 130], 2: [235, 150, 40, 170], 3: [165, 50, 20, 210] },
};
const LEGEND = { snow: ["1", "2", "3", "reach"], rock: ["3", "1"], soil: ["1", "2", "3"] };
const KINDS = Object.keys(PAINT);
const MAX_ROWS = 12, MARGIN = { snow: 3500, rock: 2000, soil: 500 }, REDRAWS = 10;              // m around the square that are counted too (snow from 1500 m higher slides 3500 m); so often a tour waits for its ground
const GAIN = 1.4;                                                  // the core's shader paints uExtOn · 1.4

export function createPobocja(host) {
  const { view, S } = host, eng = view.eng, U = view.uniforms, T = (k, v) => host.t(`pobocja.${k}`, v);
  const FIRST = { what: "snow", size: SIZES[1], careful: false, strength: 75 };
  host.defaults({ pobocja: FIRST });
  const P = () => S.pobocja, save = (part) => host.set("pobocja", { ...P(), ...part });
  document.head.append(h("link", { rel: "stylesheet", href: "/ext/pobocja/terrain3d/pobocja.css" }));
  let root = null, worker = null, job = null, got = null, tex = null, picking = false, busy = "", message = "", waiting = null, redraws = 0, want = null, nextId = 1, off = new Set();
  const lines = new Group();
  lines.name = "Nevarna pobočja";
  eng.world.add(lines);
  const none = U.uExt.value;

  // ------------------------------------------------------------------ counting
  function ask(msg, signal) {
    worker ||= new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    const id = nextId++;
    return new Promise((ok, no) => {
      const stop = () => { worker?.terminate(); worker = null; no(signal.reason); };      // a count that is not wanted any more
      signal.addEventListener("abort", stop, { once: true });
      worker.onmessage = ({ data }) => { if (data.id !== id) return; signal.removeEventListener("abort", stop); data.error ? no(new Error(data.error)) : ok(data); };
      worker.onerror = () => { signal.removeEventListener("abort", stop); worker = null; no(new Error("worker")); };
      worker.postMessage({ id, ...msg }, [msg.h.buffer]);
    });
  }

  async function run(E, N) {
    job?.abort(new Error("newer"));
    const my = job = new AbortController(), { what, size, careful } = P();
    message = ""; want = [E, N];
    if (got && got.what !== what) wipe();                            // never one picture under the other's warning
    const say = (text) => { if (job === my) { busy = text; draw(); } };
    try {
      say(T("loading", { p: 0 }));
      const box = boxAt(E, N, size), { box: around, margin } = wider(box, MARGIN[what]), land = what === "soil" ? cover(box) : null;
      land?.catch(() => {});
      const ground = await heights(around, my.signal, (p) => say(T("loading", { p: Math.round(p * 100) })));
      if (ground.missing > 0.98) throw new Error("no_heights");
      const classes = land ? await land : null;
      my.signal.throwIfAborted();
      say(T("counting"));
      const res = await ask({ what, h: ground.h, n: around.n, margin, sp: box.sp, careful, cover: classes }, my.signal);
      const none = res.blank, rim = around.n ** 2 - res.known.length;             // cells without heights: in the square, around it
      const next = { what, E, N, box, careful, missing: none / res.known.length, outside: rim ? (ground.missing * around.n ** 2 - none) / rim : 0, trips: [], failed: 0, ...res };
      if (what === "snow") await onTours(next);
      if (job !== my) return;
      got = next;
      paint();
    } catch (e) {
      if (job !== my) return;
      message = T(["no_heights", "cover", "slow"].includes(e.message) ? e.message : "failed");
    }
    job = null; busy = "";
    draw();
  }

  async function onTours(g) {
    const { list, failed } = await tours(host.api, host.bus);
    g.failed = failed;
    g.trips = list.map((t) => ({ ...t, ...sections(t.line, g.box, g.cls, g.reach, g.known) })).filter((t) => t.on);
  }
  // a new way in 🧭 Navigacija or a new track: the picture stays, the tours are looked at again
  async function recheck() { const g = got; if (g?.what !== "snow" || job) return; await onTours(g); if (g === got && !job) { drawTours(); eng.markDirty(); draw(); } }
  host.bus.on("route:shown", recheck);

  // ------------------------------------------------------------------ the picture on the ground and the tours above it
  function paint() {
    const { n, sp, e0, n1 } = got.box, colours = PAINT[got.what], a = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) { const c = got.cls[i] ? colours[got.cls[i]] : got.reach?.[i] ? colours.reach : null; if (c) a.set(c, i * 4); else a.set(colours[1].slice(0, 3), i * 4); }
    tex?.dispose();
    tex = new DataTexture(a, n, n);
    Object.assign(tex, { colorSpace: SRGBColorSpace, magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
    U.uExt.value = tex;
    U.uExtBox.value.set(e0 - eng.frame.cE, eng.frame.cN - n1, n * sp, n * sp);
    U.uExtOn.value = P().strength / 100 / GAIN;
    redraws = 0;
    drawTours();
    eng.markDirty();
  }
  function wipeLines() { for (const o of [...lines.children]) { o.geometry.dispose(); o.material.dispose(); lines.remove(o); } }
  function drawTours() {
    wipeLines();
    waiting = null;
    const band = (pts, colour, width, order) => {
      const pos = [], idx = [];
      for (const pair of ribbon(pts, width)) {
        const at = pair.map(([E, N]) => { const z = view.heightAt(E, N); return z == null ? null : eng.frame.toLocal(E, N, z + 4); });
        if (at.includes(null)) { if (redraws < REDRAWS) waiting = performance.now() + 1500; continue; }
        const k = pos.length / 3;
        for (const p of at) pos.push(p.x, p.y, p.z);
        if (k >= 2) idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
      if (idx.length < 6) return;
      const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      const o = new Mesh(g, new MeshBasicMaterial({ color: new Color(colour), side: DoubleSide, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, fog: false }));
      o.renderOrder = order; o.frustumCulled = false;
      lines.add(o);
    };
    for (const t of got?.trips || []) { for (const r of runs(t.line)) if (r.length > 1) band(r, "#ffffff", 8, 990); for (const s of t.parts) band(s.pts, s.kind === "cross" ? "#d0101c" : "#2456ff", 14, 991); }
  }
  eng.onTick(() => { if (!waiting || performance.now() < waiting || !got) return false; redraws++; drawTours(); return true; });

  function clear() {
    job?.abort(new Error("cleared"));
    job = want = null; busy = message = "";
    wipe();
    draw();
  }
  function wipe() {
    got = null;
    if (U.uExt.value === tex && tex) { U.uExtOn.value = 0; U.uExt.value = none; }
    tex?.dispose(); tex = null;
    waiting = null;
    wipeLines();
    eng.markDirty();
  }

  // ------------------------------------------------------------------ the place
  const canvas = eng.canvas;
  let downAt = null;
  const onDown = (e) => { if (e.button === 0) downAt = [e.clientX, e.clientY]; };
  const onUp = (e) => {
    if (!downAt || e.button !== 0) return;
    const far = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5;                 // a drag turns the view
    downAt = null;
    if (far) return;
    e.stopPropagation();
    place(e.clientX, e.clientY);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); pick(false); } };
  function pick(on) {
    picking = on; downAt = null;
    for (const [el, name, fn] of [[canvas, "pointerdown", onDown], [canvas, "pointerup", onUp], [window, "keydown", onKey]]) el[on ? "addEventListener" : "removeEventListener"](name, fn, true);
    canvas.classList.toggle("po-picking", on);
    draw();
  }
  function place(x, y) {
    const p = pickGround(eng, view.heightAt, x, y);
    if (!p) { message = T("no_ground"); if (got && got.what !== P().what) wipe(); draw(); return; }          // never one picture under the other's warning
    if (picking) pick(false);
    run(p.E, p.N);
  }
  const middle = () => { const r = canvas.getBoundingClientRect(); place(r.left + r.width / 2, r.top + r.height / 2); };
  const again = () => { if (want) run(...want); else draw(); };

  // ------------------------------------------------------------------ the panel
  const km = (m) => (m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
  function rows() {
    if (!got || got.what !== "snow") return null;
    const left = [got.failed ? h("div", { class: "po-line bad", id: "po-failed" }, T("tours_failed")) : null];
    if (!got.trips.length) return h("div", {}, ...left.filter(Boolean), got.failed ? null : h("div", { class: "po-line small" }, T("no_tours")));
    const sum = (k) => got.trips.reduce((s, t) => s + t[k], 0);
    for (const k of ["out", "blind"]) if (sum(k) >= 5) left.push(h("div", { class: "po-line bad", id: `po-${k}` }, T(`tours_${k}`, { m: km(sum(k)) })));
    const all = got.trips.flatMap((t) => t.parts.map((s) => ({ ...s, name: t.way ? T("way") : t.name }))), out = h("div", { class: "po-list", id: "po-list" });
    out.append(...left.filter(Boolean));
    if (!all.length) { out.append(h("div", { class: "po-line", id: "po-free" }, T("tours_free", { n: got.trips.length }))); return out; }
    all.sort((a, b) => (a.kind === b.kind ? b.m - a.m : a.kind === "cross" ? -1 : 1));
    for (const s of all.slice(0, MAX_ROWS)) out.append(h("button", { type: "button", class: `po-row ${s.kind}`, onclick: () => host.bus.emit("view:open", { view: "3d", at: { e: s.E, n: s.N } }) }, T(s.kind, { name: s.name, m: km(s.m), at: km(s.from) })));
    if (all.length > MAX_ROWS) out.append(h("div", { class: "po-line small" }, T("more", { n: all.length - MAX_ROWS })));
    return out;
  }
  // ↶ ↷ 🗑 ↺ (the app's row for every mod, web/shared/steps.js; an older app has none)
  const steps = host.steps?.({ get: () => ({ ...P() }), first: FIRST, clear, isClear: () => !got && !busy, set: (x) => {
    const counted = ["what", "size", "careful"].some((k) => x[k] !== P()[k]);
    save(x);
    if (counted) again(); else { if (got) U.uExtOn.value = P().strength / 100 / GAIN; eng.markDirty(); draw(); }
  } });
  function draw() {
    if (!root) return;
    const p = P(), btn = (id, text, fn, on = false) => h("button", { type: "button", class: `po-btn${on ? " on" : ""}`, id: `po-${id}`, onclick: fn }, text), shown = got?.what || p.what;
    const swatch = (k) => { const c = PAINT[shown][k]; return h("div", { class: "po-key" }, h("i", { style: `background: rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.max(0.6, c[3] / 255)})` }), T(`${shown}_${k}`)); };
    empty(root).append(...[
      h("div", { class: "po-head" }, h("b", {}, `⚠ ${T("title")}`), btn("close", "✕", close)),
      h("div", { class: "po-tabs" }, ...KINDS.map((k) => btn(k, T(k), () => { save({ what: k }); again(); }, p.what === k))),
      h("div", { class: "po-warn", id: "po-warn" }, T(`${p.what}_warn`)),
      h("div", { class: "po-tabs" }, btn("middle", T("middle"), middle, !got), btn("pick", T(picking ? "pick_now" : "pick"), () => pick(!picking), picking), !steps && (got || busy) ? btn("clear", T("clear"), clear) : null),
      h("div", { class: "po-tabs" }, h("span", {}, T("size")), ...SIZES.map((v) => btn(`s${Math.round(v / 1000)}`, `${Math.round(v / 1000)} km`, () => { save({ size: v }); again(); }, p.size === v))),
      p.what === "rock" ? h("label", { class: "po-check" }, h("input", { type: "checkbox", id: "po-careful", checked: p.careful, onchange: (e) => { save({ careful: e.target.checked }); again(); } }), h("span", {}, T("careful"))) : null,
      busy ? h("div", { class: "po-line", id: "po-busy", role: "status" }, busy) : null,
      message ? h("div", { class: "po-line bad", id: "po-message", role: "alert" }, message) : null,
      got && !busy ? h("div", { class: "po-keys", id: "po-keys" }, ...LEGEND[shown].map(swatch)) : null,
      got && !busy && got.missing > 0.001 ? h("div", { class: "po-line small" }, T("missing", { p: Math.max(1, Math.round(got.missing * 100)) })) : null,
      got && !busy && got.outside > 0.001 ? h("div", { class: "po-line small" }, T("missing_out", { p: Math.max(1, Math.round(got.outside * 100)) })) : null,
      busy ? null : rows(),
      got ? h("label", { class: "po-tabs" }, h("span", {}, T("strength")), h("input", { type: "range", id: "po-strength", min: 20, max: 100, step: 5, value: p.strength, oninput: (e) => { U.uExtOn.value = +e.target.value / 100 / GAIN; eng.markDirty(); }, onchange: (e) => save({ strength: +e.target.value }) })) : null,
      p.what !== "soil" ? h("div", { class: "po-line small", id: "po-cell" }, p.what === "rock" ? T("rock_small", { m: p.size / 1024 }) : T("snow_small", { m: p.size / 1024 })) : null,
      h("div", { class: "po-line small" }, T(`${p.what}_how`)),
    ].filter(Boolean));
  }
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "pobocja") close(); }, { signal: host.signal });
  function open() {
    if (root) return;
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "pobocja" }));
    root = h("div", { class: "po-panel", id: "po-panel", role: "dialog", "aria-label": T("title") });
    (host.panelPlace?.("pobocja") || view.el).append(root);
    draw();
    steps?.into(root);
    recheck();
  }
  function close() { if (picking) pick(false); root?.remove(); root = null; }                  // the picture stays: »Počisti« takes it away
  host.own?.(() => { close(); clear(); worker?.terminate(); worker = null; freeHeights(); });      // the mod is switched off
  function show(what) { if (KINDS.includes(what)) save({ what }); open(); draw(); middle(); }
  off = switchedOff(host.bus, () => { if (off.has("pobocja")) { close(); clear(); } });
  return { open, close, toggle: () => (root ? close() : open()), show, clear, run,
    state: () => ({ busy: !!job, message, what: got?.what, counts: got && Object.fromEntries([1, 2, 3].map((k) => [k, got.cls.reduce((s, v) => s + (v === k), 0)])), trips: got?.trips.map((t) => [t.name, t.parts.length]), missing: got?.missing }) };
}
