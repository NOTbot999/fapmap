// »Hrib na polici«: a square of the terrain, or a drawn area of it, with its houses, as an STL file (or a zip of numbered pieces) for a 3D printer (model.js), with a look at it before it is saved.
import { btn, row, note, slider, choice, check, field, num, saveFile, clear, h } from "/shared/modkit.js";
import { d96ToWgs84, wgs84ToD96 } from "/shared/coords.js";
import { squareTool } from "/shared/gridtool.js";
import { cleanTrack } from "/map/tracks.js";
import { buildingsIn } from "/shared/atlas.js";
import { field as shape, solid, stl, volume, scaleOf, smooth, withHouses, maskOf, filled, part, number, triangles, zipper, around, finerBy, finePiece, inside, NOZZLE } from "./model.js";
import { createView } from "./pogled3d.js";

const W = 640, H = 420, FINE = { quick: 200, fine: 400, most: 800 }, EVEN = { no: 0, some: 0.5, much: 1.5 };      // points on a side; mm in the print
const PARTS = 36, PHONE = 100e6, BIG = 30e6, HOUSES = 2000, FAR = 15000, REAL = 50;       // more pieces are not made; a file over BIG bytes is said; a square up to HOUSES m has houses; at 1 : REAL and larger it is a file in true measures, not a print

export function make(M) {
  const { T, host: { view, api, t } } = M, st = { by: "mm", mm: 120, scale: 10000, times: 1.5, base: 4, name: "", way: null, fine: "quick", even: "no", houses: true, plate: 220, ring: null }, out = h("div", { hidden: true }), info = h("div", {});
  const pic = h("canvas", { class: "mk-pic", width: W, height: H, role: "img", "aria-label": T("look") });
  const sq = squareTool(M, { sizes: [100, 200, 500, 1000, 2000, 4000, 8000, 15000, 30000], size: 4000, edge: true, count: () => FINE[st.fine], onGrid: (g) => { out.hidden = !g; made = null; if (st.ring && sq.st.at !== st.ringAt) st.ring = null; if (g) coming = come(g); } });
  let made = null, job = 0, coming = null, houses = [], ground = null;
  const housesIn = (box) => Promise.all([buildingsIn(box, { ridges: true }), import("/terrain3d/buildroof.js")]).then(([all, R]) => all.map((b) => {
    const ring = R.simplifyRing(R.cleanRing(b.ring), 0.3);
    if (ring.length < 3) return null;
    const p = R.roofPlan(ring, b.height, { top: b.ridge, ridge: b.ridge !== null, hash: R.hash01(ring[0][0], ring[0][1]) });
    return { ring, eaves: Math.max(2, p.eaves ?? b.height), planes: p.planes || [], W: p.rect?.W ?? 0 };
  }).filter(Boolean));
  // a square over HOUSES m: every piece is read once more when it is saved, finer and with its houses
  const large = () => st.houses && sq.st.size > HOUSES && sq.st.size <= FAR && !st.ring && !real();
  // what the person set when the saving began: a slider or a place changed meanwhile must not get into the later pieces
  const frozen = () => ({ g: sq.st.grid, corner: { e: sq.st.e - sq.st.size / 2, n: sq.st.n + sq.st.size / 2 }, per: width() / sq.st.size, even: EVEN[st.even], times: st.times, base: st.base, scale: Math.round(scale()), name: st.name, file: `hrib-${Math.round(sq.st.e)}-${Math.round(sq.st.n)}`, most: matchMedia("(pointer: coarse)").matches ? PHONE : undefined });
  const moved = (j) => { if (sq.st.grid === j.g) return false; M.say(T("changed"), true); return true; };
  async function richer(f, p, some, { g, corner, per, even, times, base, most }) {
    const a = around(p, g, corner, finerBy(f, most), 30 + 4 * even / per), low = g.h.reduce((x, y) => Math.min(x, y), Infinity);
    if (p.r0 >= g.count - 1) return part(f, p);                     // only the lip with the name
    const pts = Array.from({ length: a.cols * a.rows }, (_, i) => [Math.round((a.e + (i % a.cols) * a.step) * 100) / 100, Math.round((a.n - Math.floor(i / a.cols) * a.step) * 100) / 100]), h = new Float64Array(pts.length), finest = Math.max(0, Math.min(5, Math.floor(Math.log2(a.step))));
    for (let i = 0; i < pts.length; i += 5000) (await api.post("/api/terrain/heights", { points: pts.slice(i, i + 5000), finest })).h.forEach((v, j) => { h[i + j] = v ?? low; });
    const near = await housesIn([a.e, a.n - (a.rows - 1) * a.step, a.e + (a.cols - 1) * a.step, a.n]), wide = near.filter((o) => o.W * per >= NOZZLE);
    const x = withHouses({ h: even ? smooth(h, a.cols, even / (f.cell / a.s), a.rows) : h, count: a.cols, rows: a.rows, step: a.step }, a, wide, per);
    some.shown += x.shown; some.left += near.length - wide.length;
    return finePiece(f, g, p, a, x.h, { low, k: per * times, base });
  }
  // the houses of the square and how fine its terrain is
  async function come(g) {
    const my = ++job, { e, n, size } = sq.st;
    houses = []; ground = null;
    paint();
    const [lv, got] = await Promise.all([api.get(`/api/terrain/height?e=${Math.round(e)}&n=${Math.round(n)}`).catch(() => null),
      size > HOUSES ? [] : housesIn([e - size / 2, n - size / 2, e + size / 2, n + size / 2]).catch((err) => { console.error("hrib-na-polici", err); M.say(T("no_houses"), true); return []; })]);
    if (my !== job || sq.st.grid !== g) return;
    ground = Number.isInteger(lv?.level) ? 2 ** lv.level : null; houses = got; made = null;
    paint();
  }
  const width = () => (st.by === "mm" ? st.mm : sq.st.size * 1000 / st.scale), scale = () => scaleOf(sq.st.size, width()), real = () => scale() <= REAL;
  const mm = (v) => (v >= 10000 ? `${num(v / 1000, 1)} m` : `${num(v)} mm`), set = (k, o) => slider({ ...o, value: st[k], oninput: (v) => { st[k] = v; paint(); } }).el;
  const name = h("input", { type: "text", dataset: { choice: "" }, maxlength: 24, placeholder: T("name"), "aria-label": T("name"), oninput: () => { st.name = name.value.trim(); paint(); } });
  const wayBtn = btn(T("way"), () => {
    if (st.way) { st.way = null; M.say(); paint(); return; }
    cutWay();
  });
  // the way of Navigation, or a walked track from the panel »GPX sledi«
  const from = choice([["", T("route")]], "", () => { if (st.way) cutWay(); }, T("way_from"));
  async function tracks() {
    const keys = (await api.get("/api/store/tracks").catch(() => null))?.keys || [], had = from.value;
    clear(from).append(h("option", { value: "" }, T("route")), ...(await Promise.all(keys.map((k) => api.get(`/api/store/tracks/${k}`).then((d) => cleanTrack(d, k)).catch(() => null)))).filter((x) => x?.pts.length > 1).map((x) => h("option", { value: x.id }, x.name || x.id)));
    from.value = had; if (from.selectedIndex < 0) from.value = "";
  }
  async function cutWay() {
    let pts;
    if (from.value) pts = cleanTrack(await api.get(`/api/store/tracks/${from.value}`).catch(() => null), from.value)?.pts.filter((p) => !p.loose).map((p) => [p.lat, p.lon, p.gap === true]);
    else { const r = view.panels.get("route")?.result; pts = r?.alts?.[r.sel]?.pts?.map((p) => [p[0], p[1]]); }
    if (!pts?.length || !sq.st.grid) { M.say(T("no_way"), true); return; }
    st.way = pts;
    M.say(cells().length ? T("way_in") : T("way_out"), !cells().length); paint();
  }
  function cells() {                                         // the cells of the grid under the way
    const { e, n, size } = sq.st, c = sq.st.grid.count, out = new Map(), k0 = sq.st.grid.step, p = st.way.map((x) => { const d = wgs84ToD96(x[0], x[1]); return [(d.e - e + size / 2) / k0 + 0.5, (n + size / 2 - d.n) / k0 + 0.5]; });
    for (let i = 1; i < p.length; i++) {
      if (st.way[i][2]) continue;                          // nothing was recorded here: no line on the hill
      const k = Math.max(1, Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * 2));
      if (k > 100000) continue;
      for (let j = 0; j <= k; j++) { const x = Math.floor(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * j / k), y = Math.floor(p[i - 1][1] + (p[i][1] - p[i - 1][1]) * j / k); if (x >= 0 && y >= 0 && x < c && y < c) out.set(y * c + x, [x, y]); }
    }
    return [...out.values()];
  }
  function label() {                                         // the name as dark and light dots
    if (!st.name) return null;
    const c = h("canvas", { width: 200, height: 18 }), g = c.getContext("2d", { willReadFrequently: true });
    let px = 15;
    do g.font = `700 ${px}px system-ui`; while (g.measureText(st.name).width > 190 && --px > 6);
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff"; g.fillText(st.name, 100, 9.5);
    const d = g.getImageData(0, 0, 200, 18).data;
    return { w: 200, h: 18, on: Uint8Array.from({ length: 3600 }, (_, i) => (d[i * 4 + 3] > 110 ? 1 : 0)) };
  }
  // what a slider moves is counted anew only once for each look
  function build() {
    const g = sq.st.grid, key = JSON.stringify([st, sq.st.size]);
    if (made?.key === key) return made.f;
    const w = width(), cell = w / (g.count - 1), n = { shown: 0, thin: 0 }, north = { e: sq.st.e - sq.st.size / 2, n: sq.st.n + sq.st.size / 2 };
    let hh = EVEN[st.even] ? smooth(g.h, g.count, real() ? EVEN[st.even] * 4 : EVEN[st.even] / cell) : g.h;
    const near = st.ring ? houses.filter((o) => o.ring.some((p) => inside(st.ring, ...p))) : houses;
    if (st.houses && near.length) { const x = withHouses({ h: hh, count: g.count, step: g.step }, north, near, w / sq.st.size); hh = x.h; Object.assign(n, x); }
    const mask = st.ring ? maskOf(st.ring.map(([e, nn]) => [(e - north.e) / g.step, (north.n - nn) / g.step]), g.count) : null;
    const f = shape({ h: hh, count: g.count, step: g.step }, { mm: w, base: real() ? Math.max(st.base, 2000 / scale()) : st.base, times: real() ? 1 : st.times, path: st.way && !real() ? cells() : null, label: real() ? null : label(), mask });
    made = { key, f, houses: n };
    return f;
  }
  // for the look every few points are enough
  function thinner(f) {
    const s = Math.ceil(f.cols / 220);
    if (s < 2) return f;
    const cols = Math.floor((f.cols - 1) / s) + 1, rows = Math.floor((f.rows - 1) / s) + 1, z = new Float64Array(cols * rows);
    const seen = (c, r) => !f.mask || f.mask[Math.min(r, f.rows - 2) * (f.cols - 1) + Math.min(c, f.cols - 2)];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) z[r * cols + c] = seen(c * s, r * s) ? f.z[r * s * f.cols + c * s] : 0;
    return { z, cols, rows, cell: f.cell * s, top: f.top, depth: f.depth };
  }
  // ---- the look in 3D; without WebGL, or when the graphics card takes it away, the picture stays and the reason is said. Saving never depends on it
  const why = note("", "bad"), hint = note(T("turn"));
  let turn = null, view3 = null, starting = null, later3 = 0, full = false, off3 = false;
  const flat = (text) => { whole3(false); view3?.dispose(); view3 = null; stage.hidden = true; pic.hidden = false; why.textContent = text; why.hidden = !text; };
  const stage = h("div", { class: "hp-stage", hidden: true }), bigger = btn(T("bigger"), () => whole3(!full), { id: "hp-big" });
  function whole3(on) {
    if (on === full) return;
    full = on; bigger.textContent = T(on ? "smaller" : "bigger"); stage.classList.toggle("hp-full", on);
    if (on) { stage.popover = "manual"; stage.showPopover(); turn?.focus(); } else { stage.hidePopover?.(); stage.removeAttribute("popover"); }
    view3?.fit();
  }
  addEventListener("keydown", (e) => { if (full && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); whole3(false); } }, { capture: true, signal: M.host.signal });
  function show3(f) {
    clearTimeout(later3);
    if (off3) return;
    later3 = setTimeout(async () => {
      try {
        if (!view3) {
          if (starting) return void (await starting, sq.st.grid && view3 && show3(thinner3()));
          turn = h("canvas", { class: "hp-turn", tabindex: 0, role: "img", "aria-label": T("look3") }); clear(stage).append(turn, h("div", { class: "hp-bar" }, bigger, btn(T("home"), () => view3?.home()))); stage.hidden = false;
          starting = createView(turn, { lost: () => { off3 = true; flat(T("lost_3d")); } });
          view3 = await starting; starting = null;
          if (!M.isOpen()) { flat(""); return; }
        }
        const cols = f.cols - 1, mask = new Uint8Array(cols * (f.rows - 1)); let all = true;
        for (let i = 0; i < mask.length; i++) { const a = Math.floor(i / cols) * f.cols + i % cols; mask[i] = f.z[a] && f.z[a + 1] && f.z[a + f.cols] && f.z[a + f.cols + 1] ? 1 : 0; if (!mask[i]) all = false; }
        view3.show(solid({ ...f, mask: all ? null : mask }), { w: cols * f.cell, d: (f.rows - 1) * f.cell, h: f.top });
        pic.hidden = true; stage.hidden = false; why.hidden = true;
      } catch (err) { starting = null; off3 = true; console.warn("hrib-na-polici 3d", err); flat(T("no_3d")); }
    }, 60);
  }
  const thinner3 = () => { const whole = build(); return thinner(whole); };
  function paint() {
    if (!sq.st.grid) return;
    wayBtn.classList.toggle("on", !!st.way);
    const whole = build(), f = thinner(whole.mask && whole.cols <= 220 ? { ...whole, z: whole.z.map((v, i) => { const c = i % whole.cols, r = i / whole.cols | 0; return whole.mask[Math.min(r, whole.rows - 2) * (whole.cols - 1) + Math.min(c, whole.cols - 2)] ? v : 0; }) } : whole), g = pic.getContext("2d"), k = Math.min(W * 0.94 / (f.cols * f.cell), (H - 30) / (f.depth * 0.55 + f.top)), X = (c) => W / 2 + (c * f.cell - f.cols * f.cell / 2) * k, Y = (r, z) => 14 + f.top * k + r * f.cell * 0.55 * k - z * k;
    g.fillStyle = "#0f1822"; g.fillRect(0, 0, W, H);
    for (let r = 1; r < f.rows; r += 1) for (let c = 0; c < f.cols - 1; c++) {      // from the back to the front, the light from the north-west
      const z = f.z[r * f.cols + c]; if (!z) continue;
      const s = Math.max(0.25, Math.min(1, 0.68 + ((z - f.z[(r - 1) * f.cols + c]) - (f.z[r * f.cols + c + 1] - z) * -1) * 0.35 / f.cell));
      g.fillStyle = `rgb(${232 * s | 0},${222 * s | 0},${204 * s | 0})`;
      const y = Y(r, z);
      g.fillRect(X(c), y, f.cell * k + 0.7, Math.max(1.5, Y(r, 0) - y));
      if (r === f.rows - 1 || z - f.z[(r + 1) * f.cols + c] > f.cell * 4) { g.fillStyle = "#8f8878"; g.fillRect(X(c), y + 1.5, f.cell * k + 0.7, Y(r, 0) - y); }      // the wall in front, above the lip too
    }
    show3(f);
    const all = cut(whole), bytes = 84 + 50 * (whole.mask ? 4 * whole.mask.reduce((a, b) => a + b, 0) : triangles(whole.cols, whole.rows)), n = made.houses, warn = (k, v) => note(T(k, v), "bad");
    clear(info).append(note(T("size_of", { w: mm(width()), d: mm(whole.depth), h: mm(whole.top), s: num(scale(), scale() < 10 ? 1 : 0) })),
      note(`${ground ? T("ground", { m: ground }) : ""} ${T("point", { m: num(sq.st.grid.step, sq.st.grid.step < 10 ? 2 : 0) })} ${T("file", { mb: num(bytes / 1e6, bytes < 1e7 ? 1 : 0) })}`.trim()));
    if (ground && sq.st.grid.step < ground * 0.9) info.append(note(T("finer", { m: ground })));
    if (bytes > BIG) info.append(warn("big", { mb: num(bytes / 1e6) }));
    if (real()) info.append(warn("real"));
    else if (all.length > PARTS) info.append(warn("too_many", { n: all.length, most: PARTS }));
    else if (all.length > 1) info.append(note(T("in_pieces", { n: all.length, w: num(st.plate) })));
    if (large()) info.append(note(T(all.length > 1 ? "houses_pieces" : "houses_later", { m: num(NOZZLE * sq.st.size / width(), 1), mm: num(NOZZLE, 1) })));
    else if (st.houses && sq.st.size > HOUSES) info.append(note(T("houses_far", { m: num(HOUSES / 1000) })));
    else if (st.houses && n.shown) info.append(note(T("houses_in", { n: n.shown })), ...(n.thin && !real() ? [warn("thin", { n: n.thin, mm: num(NOZZLE, 1) })] : []));
    saveParts.hidden = real() || all.length < 2 || all.length > PARTS;
    outline.hidden = !st.ring;
  }
  const cut = (f) => filled(f, { w: st.plate, d: st.plate });
  // the houses are here (also of a square that was changed meanwhile), and there is something to save
  async function settled() {
    M.say(T("making"));
    for (let c; c !== coming;) await (c = coming);
    await new Promise((r) => setTimeout(r, 30));
    if (!sq.st.grid) return false;
    if (build().mask?.some(Boolean) === false) { M.say(T("empty"), true); return false; }
    return true;
  }
  async function saveAll() {
    if (!(await settled())) return;
    const f = build(), rich = large(), some = { shown: 0, left: 0 }, all = cut(f), j = frozen(), base = j.file, box = zipper((data) => new Blob([data]));
    for (const p of all) {
      if (rich) M.say(T("piece", { i: box.count + 1, n: all.length }));
      let x;
      try { x = rich ? await richer(f, p, some, j) : part(f, p); } catch (err) { console.error("hrib-na-polici", err); M.say(T("no_houses_piece"), true); return; }
      if (moved(j)) return;
      box.add(`${base}-${p.name}.stl`, stl(solid(x, { under: number(x, p.name) }), `FAP MAP ${p.name} ${j.name} 1:${j.scale} teren GURS`));
      await new Promise((r) => setTimeout(r));
    }
    saveFile(`${base}-kosi.zip`, new Blob(box.end()), "application/zip");
    M.say(T("done_parts", { f: `${base}-kosi.zip`, n: box.count }) + (rich ? ` ${T("houses_done", { n: some.shown, out: some.left })}` : ""));
  }
  async function save() {
    if (!(await settled())) return;
    const f = build(), all = cut(f), rich = large() && all.length === 1, some = { shown: 0, left: 0 }, j = frozen();
    let x = f;
    if (rich) try { x = await richer(f, all[0], some, j); } catch (err) { console.error("hrib-na-polici", err); M.say(T("no_houses_piece"), true); return; }
    if (moved(j)) return;
    const tri = solid(x), file = `${j.file}.stl`;
    saveFile(file, stl(tri, `FAP MAP ${j.name} 1:${j.scale} teren GURS`), "model/stl");
    M.say(T("done", { f: file, v: num(volume(tri)) }) + (rich ? ` ${T("houses_done", { n: some.shown, out: some.left })}` : ""));
  }
  // the size of the print: how wide it is, or 1 : how much
  const wide = set("mm", { label: T("mm"), min: 60, max: 1000, step: 10, show: mm }), scales = choice([1, 10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000, 50000, 100000].map((v) => [v, `1 : ${num(v)}`]), st.scale, (v) => { st.scale = +v; paint(); }, T("scale")), scaled = field(T("scale"), scales);
  const by = choice([["mm", T("by_mm")], ["scale", T("by_scale")]], st.by, (v) => { st.by = v; wide.hidden = v !== "mm"; scaled.hidden = v === "mm"; if (sq.st.grid) paint(); }, T("by"));
  scaled.hidden = true;
  const fine = choice([["quick", T("fine_quick")], ["fine", T("fine_fine")], ["most", T("fine_most")]], st.fine, (v) => { st.fine = v; sq.reread(); }, T("fine")), even = choice([["no", T("even_no")], ["some", T("even_some")], ["much", T("even_much")]], st.even, (v) => { st.even = v; paint(); }, T("even"));
  const saveParts = btn(T("save_parts"), saveAll), outline = row(note(T("outline")), btn(T("outline_off"), () => { st.ring = null; paint(); }));
  // a drawn area or a parcel from Risanje: the square around it, cut along the line
  async function area(coords) {
    const ring = (coords || []).map((p) => { const d = wgs84ToD96(p[0], p[1]); return [d.e, d.n]; }), xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), size = Math.ceil(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.04);
    if (ring.length < 3 || !(size >= 10 && size <= 30000)) { M.say(T("area_bad"), true); return; }
    st.ring = ring;
    const c = d96ToWgs84((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    sq.st.at = null; sq.setSize(size);                           // (the list of sizes shows none of its own then)
    st.ringAt = [c.lat, c.lon];
    await sq.place(st.ringAt);
  }
  // the square of another mod (Razglednica), with the name of the place; done(): it is here
  async function square({ e, n, size, title, done }) {
    if (![e, n, size].every(Number.isFinite) || !(size >= 10 && size <= 30000)) { M.say(T("area_bad"), true); return; }
    done?.();
    const had = !!st.ring;
    st.ring = null; if (title) st.name = name.value = String(title).slice(0, 24);
    sq.st.at = null; sq.setSize(size);
    const c = d96ToWgs84(e, n);
    await sq.place([c.lat, c.lon]);
    if (had) M.say(T("outline_gone"));
  }
  why.hidden = true;
  if (!document.getElementById("hp-css")) document.head.append(Object.assign(document.createElement("link"), { id: "hp-css", rel: "stylesheet", href: "/ext/hrib-na-polici/map/hrib.css" }));
  M.gone?.(() => flat(""));
  out.append(stage, pic, why, hint, info, outline, field(T("by"), by), wide, scaled, field(T("even"), even), note(T("even_note")), check(T("houses"), st.houses, (v) => { st.houses = v; paint(); }), set("times", { label: T("times"), min: 1, max: 4, step: 0.5, show: (v) => `${num(v, 1)} ×` }),
    set("base", { label: T("base"), min: 2, max: 15, show: mm }), set("plate", { label: T("plate"), min: 100, max: 500, step: 10, show: mm }), row(name), field(T("way_from"), from), row(wayBtn, btn(T("save"), save, { primary: true }), saveParts));
  M.body.append(...sq.els, field(T("fine"), fine), out, note(T("note")), note(T("sources")));
  return { close: () => { clearTimeout(later3); flat(""); }, open: () => { off3 = false; if (sq.st.grid) paint(); return M.ready(tracks()); }, area, cmd: { square, place: ({ at }) => { st.ring = null; return sq.place(at); }, size: ({ value }) => sq.setSize(+value) }, state: () => ({ ready: !!sq.st.grid, ...st }) };
}
