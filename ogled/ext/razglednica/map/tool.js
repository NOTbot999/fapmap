// »Razglednica«, the poster (plakat.js): a place and a square chosen on the map, a style, the words, and the picture as a PNG for a print or a post.
import { mapTool, btn, row, note, choice, check, slider, field, num, saveFile, keeper, clear, h } from "/shared/modkit.js";
import { squareTool } from "/shared/gridtool.js";
import { wgs84ToD96 } from "/shared/coords.js";
import { draw, coords, withDpi, cleanLook, coloursOf, randomLook, swatches, SHAPES, DROP, LOOK, OWN, FAMILIES, FACES, MARKS, CONTOURS } from "./plakat.js";
import { load } from "./podatki.js";
import { ask, MOST } from "./osm.js";
import { readGrid } from "/shared/grid.js";
import { poi, named as withName } from "/shared/poi.js";

const WIDE = 720, BIG = 1280, MINE = 30, TOWNS = 3;                                  // px, how wide the look is drawn; how many own styles are kept; kinds of kraji.json up to a hamlet
let places = null;
// the name of the place that was chosen: the largest settlement near the point, a small one only when it is really there
async function nameAt(e, n) {
  places ||= fetch("/shared/data/kraji.json").then((r) => r.json()).then((d) => d.rows).catch(() => { places = null; return []; });
  let best = null;
  for (const [name, pe, pn, kind] of await places) {
    const d = kind <= TOWNS ? Math.hypot(pe - e, pn - n) / [4, 3, 1.5, 1][kind] : Infinity;
    if (d < 1500 && (!best || d < best.d)) best = { name, d };
  }
  return best?.name || "";
}

export function make(M) {
  const { T, host: { t } } = M, st = { look: cleanLook(LOOK), title: "", line: "SLOVENIJA", shape: "objava" }, out = h("div", { hidden: true });
  const pic = h("canvas", { class: "mk-pic", id: "rz-look", role: "img", "aria-label": T("look") }), late = note(""), fixed = note(T("fixed"));
  const said = h("div", { class: "rz-said", role: "status" }), tell = (text, bad = false) => { M.say(text, bad); said.textContent = text; said.classList.toggle("bad", !!bad); };
  const viewer = M.host.api.get("/api/workshop/mods?local=1").then((d) => !!d?.viewer, () => false), finger = matchMedia("(pointer: coarse)").matches;
  let turns = 0, big = false;
  let called = null, data = null, job = 0, named = true;                       // named: the words of the title are ours, not the person's
  const sq = squareTool(M, { sizes: [100, 500, 1000, 2000, 3000, 5000, 7500, 10000, 15000], size: 5000, count: () => 2, move: T("move"), free: { min: 10, max: MOST, label: T("size_m") }, drop: DROP, onGrid: (g) => { job++; data = null; if (big) size(false); out.hidden = finished.hidden = true; if (g) read(); } });
  const words = (id, k, most) => h("input", { type: "text", id, maxlength: most, value: st[k], dataset: { choice: "" }, "aria-label": T(k === "title" ? "title_is" : "line_is"), oninput: (ev) => { st[k] = ev.target.value; if (k === "title") named = !ev.target.value; paint(); } });
  const title = words("rz-title", "title", 40), line = words("rz-line", "line", 60);
  async function read() {
    const my = ++job, { e, n, size, at } = sq.st, go = () => my === job && M.isOpen();
    tell(T("reading"));
    const web = await viewer;
    if (web && size > MOST) { sq.setSize(MOST); return; }
    const where = wgs84ToD96(...at), [got, name] = await Promise.all([load({ e, n, size }, go, web ? ask({ e, n, size }, turns).then((d) => { turns = 0; return d; }, (err) => { if (!err.old) turns++; throw err; }) : null), nameAt(where.e, where.n)]);
    if (!got || !go()) return;
    data = got;
    // moved a little: it is still the poster of the same place
    if (named && !(st.title && called && Math.hypot(called.e - where.e, called.n - where.n) < size / 2)) { title.value = st.title = name; called = where; }
    late.textContent = [got.late || got.lost.includes("roads") ? T(web ? "web_busy" : "roads_late") : "", got.lost.some((x) => x !== "roads") ? T("part_lost") : ""].filter(Boolean).join(" ");
    again.hidden = !late.textContent;
    out.hidden = false;
    tell(got.roads.length ? "" : T("no_roads"), !got.roads.length);
    paint(); later();
  }
  // the letters and the sign are files of the mod: read when they are needed, then the picture is painted again
  const got = new Map(), bring = (key, how) => { if (!got.has(key)) got.set(key, how().catch((err) => { console.warn("razglednica", key, err); got.delete(key); return null; })); return got.get(key); };
  let mark = null;
  const ready4 = (look) => Promise.all([
    look.face && bring(look.face, async () => { const f = new FontFace(`rz-${look.face}`, await (await fetch(new URL(`../pisave/${FACES[look.face].file}`, import.meta.url))).arrayBuffer(), { weight: String(FACES[look.face].weight) }); document.fonts.add(await f.load()); return true; }),
    look.logo && bring("logo", async () => { const i = new Image(); i.src = new URL("../logotip.webp", import.meta.url).href; await i.decode(); mark = i; return true; }),
  ]);
  const say = () => ({ mark, ...st.look, title: st.title.trim(), line: st.line.trim(), place: coords(...sq.st.at), foot: st.look.contours || st.look.hills ? "© OpenStreetMap, višine © GURS" : "© OpenStreetMap" });
  function paint() {
    finished.hidden = true;                                    // the finished picture below is of an older look
    if (!data) return;
    const { w, h: hh } = SHAPES[st.shape];
    const wide = big ? BIG : WIDE;
    pic.width = wide; pic.height = Math.round(wide * hh / w);
    fixed.hidden = !coloursOf(st.look).fixed;
    draw(pic.getContext("2d"), { w: pic.width, h: pic.height }, sq.st, data, say());
  }
  async function save() {
    if (!data) return;
    const shape = st.shape, sort = st.look.style, { w, h: hh } = SHAPES[shape], c = Object.assign(document.createElement("canvas"), { width: w, height: hh }), what = say(), of = data, at = { ...sq.st };
    tell(T("making")); const came = await ready4(what), lack = await more1(of, at, what); what.mark = mark; await new Promise((r) => setTimeout(r, 30));
    draw(c.getContext("2d"), { w, h: hh }, at, of, what);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
    if (!blob) { tell(t("atelje.failed"), true); return; }
    const raw = new Uint8Array(await blob.arrayBuffer()), name = `razglednica-${(what.title || "kraj").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kraj"}-${sort === "own" ? "po-meri" : sort}-${shape}.png`;
    const bytes = shape === "a4" ? withDpi(raw, 300) : raw;
    // a phone keeps a picture by a long press or through »Deli«; a download is easily lost there
    const part = (what.face && !came[0]) || (what.logo && !came[1]);        // the file of the letters or of the sign did not come
    if (finger) {
      const file = new File([bytes], name, { type: "image/png" });
      if (ready.src) URL.revokeObjectURL(ready.src);
      ready.src = URL.createObjectURL(file); ready.alt = name; share.hidden = !navigator.canShare?.({ files: [file] }); share.onclick = () => navigator.share({ files: [file] }).catch(() => {}); get.onclick = () => saveFile(name, bytes, "image/png");
      finished.hidden = false; finished.scrollIntoView({ block: "nearest" }); tell(T(lack ? "no_heights" : part ? "no_letters" : "done_phone"), !!(part || lack));
      return;
    }
    saveFile(name, bytes, "image/png");
    tell(lack ? T("no_heights") : part ? T("no_letters") : T("done", { f: name, w: num(w), h: num(hh) }), !!(part || lack));
  }
  const ready = h("img", { class: "mk-pic", id: "rz-ready" }), share = btn(T("share"), () => {}, { primary: true, id: "rz-share" }), get = btn(T("download"), () => {}, { id: "rz-get" });
  const finished = h("div", { id: "rz-finished", hidden: true }, note(T("press")), ready, row(share, get));
  // on paper: always the shape of A4, upright, on one page, whatever the printer was set to before
  const paper = async () => {
    if (!data) return;
    const { w, h: hh } = SHAPES.a4, c = Object.assign(document.createElement("canvas"), { width: w, height: hh }), what = say(), of = data, at = { ...sq.st };
    tell(T("making")); await ready4(what); const lack = await more1(of, at, what); what.mark = mark;
    draw(c.getContext("2d"), { w, h: hh }, at, of, what);
    const url = URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, "image/png"))), f = h("iframe", { style: "position:fixed;right:0;bottom:0;width:0;height:0;border:0", id: "rz-paper-page", title: T("paper") });
    document.getElementById("rz-paper-page")?.remove(); document.body.append(f);
    const d = f.contentDocument, css = d.createElement("style"), i = d.createElement("img");
    css.textContent = "@page{size:A4 portrait;margin:8mm}html,body{margin:0;padding:0}img{display:block;margin:0 auto;height:270mm;width:auto;max-width:100%;break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}";
    d.head.append(css); d.title = what.title || "FAP MAP"; i.src = url; d.body.append(i); await i.decode();
    f.contentWindow.onafterprint = () => { URL.revokeObjectURL(url); };
    tell(T(lack ? "no_heights" : "paper_tip"), lack); f.contentWindow.focus(); f.contentWindow.print();
  };
  // the same square for a 3D printer. The part that makes it is the mod »Hrib na polici«; the person does not have to find it (the user 29. 12.: »to naj bo vse avtomatsko v razglednici«):
  // when it is not there yet, its window is opened from here, and in the app, which gives no files of a mod that is off, the press switches it on
  let bringing = null;
  const maker = async () => {
    const at = "/ext/hrib-na-polici/", get = async () => { const [m, r] = await Promise.all([import(`${at}map/tool.js`), fetch(`${at}sl.json`)]); if (!r.ok) throw new Error(`sl.json ${r.status}`); return [m.make, (await r.json()).hribnapolici]; };
    const [make, words] = await get().catch(async () => { await M.host.api.put("/api/workshop/installed/hrib-na-polici", { enabled: true }); const r = await fetch(`${at}map/tool.js`); if (!r.ok) throw new Error(`hrib-na-polici ${r.status}`); return [(await import(`${at}map/tool.js?on`)).make, (await (await fetch(`${at}sl.json`)).json()).hribnapolici]; });
    const say = (k, v = {}) => (k.startsWith("hribnapolici.") && words[k.slice(13)] !== undefined ? words[k.slice(13)].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "") : t(k, v));
    mapTool(Object.create(M.host, { t: { value: say } }), { id: "hrib-na-polici", icon: "🖨️", key: "hribnapolici", make });
  };
  const print = async () => {
    let there = false;
    const { e, n, size: side } = sq.st, title3d = st.title.trim(), tell3d = (cmd, args) => dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id: "hrib-na-polici", cmd, args } }));
    const go = () => { tell3d("open"); tell3d("square", { e, n, size: side, title: title3d, done: () => { there = true; } }); };
    size(false); go();
    if (there) return;
    tell(T("print_wait"));
    try { await (bringing ||= maker()); go(); } catch (err) { console.error("razglednica 3d", err); bringing = null; }
    tell(there ? "" : T("print_off"), !there);
  };
  const again = btn(T("again"), read);
  // ---- what the person sets: only the picture is painted again, nothing is read
  // the whole look as one hidden choice of the window: ↶, 🗑 and ↺ of the frame (modkit.js) bring back the colours and 🎲 too, which are no choices of their own
  const whole = h("input", { type: "text", id: "rz-whole", hidden: true, tabindex: -1, "aria-hidden": "true", value: JSON.stringify(st.look), dataset: { choice: "" }, oninput: () => {
    if (whole.value === JSON.stringify(st.look)) return;
    try { put(JSON.parse(whole.value), style.value.startsWith("moj:") ? style.value : null, false); } catch { /* it stays as it is */ }
  } });
  // heights and points are read only when the look asks for them; one reading for a square, a kind of points once
  const more1 = async (of = data, { e, n, size } = sq.st, L = st.look) => {          // -> true: something did not come
    const jobs = [];
    if (!of) return false;
    if ((L.contours || L.hills) && !of.heights) jobs.push((of.asked ||= readGrid(M.host.api, { e, n, size, count: 180 })).then((g) => { of.heights = g; }));
    for (const k of L.marks) if (!of.marks?.[k]) jobs.push(poi(k).then((all) => { const own = new Set(withName(all)); (of.marks ||= {})[k] = all.filter((p) => Math.abs(p[0] - e) < size / 2 && Math.abs(p[1] - n) < size / 2).map((p) => ({ e: p[0], n: p[1], name: own.has(p) ? p[2] : "" })); }));
    if (!jobs.length) return false;
    tell(T("reading_more"));
    const got = await Promise.allSettled(jobs), bad = got.some((x) => x.status === "rejected");
    if (bad) { of.asked = null; console.warn("razglednica", got.find((x) => x.reason)?.reason); }
    if (of === data) { tell(bad ? T("part_lost") : "", bad); cancelAnimationFrame(tick); tick = requestAnimationFrame(paint); }
    return bad;
  };
  const later = () => { more1(); whole.value = JSON.stringify(st.look); cancelAnimationFrame(tick); tick = requestAnimationFrame(paint); const look = st.look; ready4(look).then(() => { if (look !== st.look) return; cancelAnimationFrame(tick); tick = requestAnimationFrame(paint); }); };
  const kept = keeper(M.host.api, "razglednica", "slogi");
  let tick = 0, mine = [];
  const style = choice([], "", (v) => { const own = mine.find((x) => `moj:${x.name}` === v); if (own) put(own.look, v); else { st.look = cleanLook({ ...st.look, style: v, family: "", paint: {} }); show(); later(); } }, T("style"));
  function fill(now = style.value || st.look.style) {
    const opt = ([v, x]) => h("option", { value: v }, x);
    clear(style).append(...[["neon", T("neon")], ["sepija", T("sepija")], ["crnobelo", T("crnobelo")], ["nocno", T("nocno")], ["modrotisk", T("modrotisk")], ["zlato", T("zlato")], ["own", T("own")]].map(opt),
      ...(mine.length ? [h("optgroup", { label: T("mine") }, mine.map((x) => opt([`moj:${x.name}`, `★ ${x.name}`])))] : []));
    style.value = now; if (style.selectedIndex < 0) style.value = st.look.style;
  }
  const pc = (v) => `${num(v * 100)} %`, bar = (k, min, max) => slider({ label: T(k), min, max, step: 0.1, value: st.look[k], show: pc, oninput: (v) => { st.look = { ...st.look, [k]: v }; later(); } });
  const bars = { hills: bar("hills", 0, 2), shade: slider({ label: T("shade"), min: -1, max: 1, step: 0.1, value: 0, show: (v) => (v ? T(v < 0 ? "darker" : "lighter", { p: num(Math.abs(v) * 100) }) : T("as_is")), oninput: (v) => { st.look = { ...st.look, shade: v }; if (!pots.hidden) paintPots(); later(); } }), roads: bar("roads", 0.5, 3), houses: bar("houses", 0, 2), forest: bar("forest", 0, 2), glow: bar("glow", 0, 2), letters: bar("letters", 0.5, 1.6), gap: bar("gap", 0, 2) };
  const tickOf = (k) => check(T(`with_${k}`), st.look[k], (v) => { st.look = { ...st.look, [k]: v }; later(); }), ticks = { water: tickOf("water"), rails: tickOf("rails"), paths: tickOf("paths"), where: tickOf("where"), second: tickOf("second") }, signs = { made: tickOf("made"), logo: tickOf("logo"), brand: tickOf("brand"), link: tickOf("link") };
  const face = choice([["", T("face_own")], ...Object.entries(FACES).map(([k, f]) => [k, f.name])], "", (v) => { st.look = { ...st.look, face: v }; later(); }, T("face"));
  const lines = choice(CONTOURS.map((v) => [v, v > 0 ? `${v} m` : T(v ? "contours_auto" : "contours_no")]), 0, (v) => { st.look = { ...st.look, contours: Number(v) }; later(); }, T("contours"));
  const marks = Object.fromEntries(MARKS.map((k) => [k, check(T(`m_${k}`), false, (v) => { st.look = { ...st.look, marks: MARKS.filter((x) => (x === k ? v : st.look.marks.includes(x))) }; later(); })]));
  const sizes = h("div", { class: "rz-sizes", role: "group", "aria-label": T("letters") }, [["S", 0.7], ["M", 1], ["L", 1.3], ["XL", 1.6]].map(([s, v]) => h("button", { type: "button", class: "rz-size", dataset: { v }, onclick: () => { st.look = { ...st.look, letters: v }; show(); later(); told(); } }, s)));
  const colours = Object.fromEntries(OWN.map((k) => [k, h("input", { type: "color", id: `rz-${k}`, "aria-label": T(`c_${k}`), oninput: (ev) => { st.look = { ...st.look, style: "own", colours: { ...st.look.colours, [k]: ev.target.value } }; if (style.value !== "own" && !style.value.startsWith("moj:")) style.value = "own"; later(); }, onchange: () => told() })]));
  const family = choice([], "", (v) => { st.look = { ...st.look, family: v, paint: {} }; show(); later(); }, T("family")), famRow = field(T("family"), family);
  const NAMES = { roza: T("f_roza"), zelena: T("f_zelena"), oranzna: T("f_oranzna"), vijolicna: T("f_vijolicna"), rdeca: T("f_rdeca"), modra: T("f_modra"), crna: T("f_crna"), negativ: T("f_negativ"), srebrna: T("f_srebrna"), jantarna: T("f_jantarna"), vinska: T("f_vinska"), siva: T("f_siva"), srebro: T("f_srebro"), baker: T("f_baker"), rozato: T("f_rozato"), smaragd: T("f_smaragd") };
  const pots = h("div", { class: "rz-pots", id: "rz-pots" });
  function paintPots() {
    pots.replaceChildren(...OWN.map((k) => h("div", { class: "rz-pot", role: "group", "aria-label": T(`c_${k}`) }, h("span", {}, T(`c_${k}`)), swatches(st.look, k).map((c, i) => h("button", { type: "button", class: `rz-dot${(st.look.paint[k] || "") === (i ? c : "") ? " on" : ""}`, style: `background:${c}`, dataset: { kind: k, i }, title: `${T(`c_${k}`)} ${c}`, "aria-label": `${T(`c_${k}`)} ${i + 1}`,
      onclick: () => { const paint = { ...st.look.paint }; if (i) paint[k] = c; else delete paint[k]; st.look = { ...st.look, paint }; show(); later(); told(); } })))));
  }
  const own = h("div", { class: "rz-colours", id: "rz-own" }, OWN.map((k) => h("label", {}, colours[k], T(`c_${k}`))));
  function show() {
    for (const [k, b] of Object.entries(bars)) b.set(st.look[k]);
    for (const [k, c] of Object.entries({ ...ticks, ...signs })) c.input.checked = st.look[k];
    for (const k of OWN) colours[k].value = st.look.colours[k];
    const list = Object.keys(FAMILIES[st.look.style] || {});
    clear(family).append(h("option", { value: "" }, T("f_first")), ...list.map((x) => h("option", { value: x }, NAMES[x]))); family.value = st.look.family; famRow.hidden = !list.length;
    own.hidden = st.look.style !== "own"; pots.hidden = !own.hidden; if (!pots.hidden) paintPots();
    lines.value = String(st.look.contours); for (const k of MARKS) marks[k].input.checked = st.look.marks.includes(k);
    face.value = st.look.face; for (const b of sizes.children) b.setAttribute("aria-pressed", String(Number(b.dataset.v) === st.look.letters));
    drop.hidden = !style.value.startsWith("moj:");
  }
  // a step of its own for ↶, as for the other choices
  const told = () => { for (const type of ["focus", "input", "change"]) whole.dispatchEvent(new Event(type, { bubbles: true })); };
  function put(look, as = null, step = true) { st.look = cleanLook(look); style.value = as || st.look.style; show(); later(); if (step) told(); }
  // own styles: a list in the user folder; another window may have added one meanwhile
  const read1 = (d) => (Array.isArray(d?.list) ? d.list : []).filter((x) => typeof x?.name === "string" && x.name.trim()).slice(0, MINE).map((x) => ({ name: x.name.slice(0, 30), look: cleanLook(x.look) }));
  async function change(fn, said, now) {
    let all = mine;
    const ok = await kept.update((d) => { all = fn(read1(d)); return { ...d, list: all }; });
    if (!ok) { tell(T("not_kept"), true); return; }
    mine = all; fill(now); show(); tell(said);
  }
  const name = h("input", { type: "text", id: "rz-name", maxlength: 30, placeholder: T("name"), "aria-label": T("name"), onkeydown: (ev) => { if (ev.key === "Enter") keepIt(); } });
  async function keepIt() {
    const n = name.value.trim().replace(/\s+/g, " ");
    if (!n) { tell(T("need_name"), true); name.focus(); return; }
    if (mine.length >= MINE && !mine.some((x) => x.name === n)) { tell(T("too_many", { n: MINE }), true); return; }
    const look = cleanLook(st.look);
    await change((l) => [...l.filter((x) => x.name !== n), { name: n, look }], T("kept", { n }), `moj:${n}`);
    name.value = "";
  }
  const drop = btn(T("drop"), () => { const n = style.value.slice(4); if (style.value.startsWith("moj:")) change((l) => l.filter((x) => x.name !== n), T("dropped", { n }), st.look.style); }, { id: "rz-drop" });
  const more = h("details", { class: "rz-more", id: "rz-more" }, h("summary", {}, T("adjust")), famRow, pots, own, fixed, field(T("face"), face), sizes, field(T("contours"), lines), Object.values(bars).map((b) => b.el), h("div", { class: "rz-ticks" }, Object.values(ticks)), h("div", { class: "rz-sub" }, T("marks")), h("div", { class: "rz-ticks", id: "rz-marks" }, Object.values(marks)), h("div", { class: "rz-sub" }, T("signature")), h("div", { class: "rz-ticks", id: "rz-signs" }, Object.values(signs)),
    row(btn(T("random"), () => put({ ...randomLook(), ...Object.fromEntries(["face", "contours", "hills", "marks", ...Object.keys(signs)].map((k) => [k, st.look[k]])) }), { id: "rz-random" }), btn(T("reset"), () => put(LOOK), { id: "rz-reset" })), row(name, btn(T("keep"), keepIt, { id: "rz-keep" }), drop), whole);
  fill(); show();
  M.ready(kept.load().then((d) => { mine = read1(d); fill(); show(); }));
  const shape = choice([["objava", T("objava")], ["a4", T("a4")]], st.shape, (v) => { st.shape = v; paint(); }, T("shape"));
  // the large editor: the same part of the window over the whole screen (a popover: it stays where it is in the page, so nothing of the frame changes), the poster beside its settings
  const grow = btn(T("big"), () => size(!big), { id: "rz-big" });
  function size(on) {
    if (on === big || (on && !data)) return;
    big = on; grow.textContent = T(on ? "small" : "big"); out.classList.toggle("rz-full", on);
    if (on) { out.popover = "manual"; out.showPopover(); more.open = true; } else { out.hidePopover(); out.removeAttribute("popover"); }
    paint(); grow.focus();
  }
  pic.addEventListener("click", () => size(!big));
  addEventListener("keydown", (e) => { if (big && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); size(false); } }, { capture: true, signal: M.host.signal });
  out.append(h("div", { class: "rz-top" }, pic), h("div", { class: "rz-side" }, row(grow), said, late, row(again), field(T("style"), style), field(T("title_is"), title), field(T("line_is"), line), field(T("shape"), shape), more, row(btn(T("save"), save, { primary: true, id: "rz-save" }), ...(finger ? [] : [btn(T("paper"), paper, { id: "rz-paper-print" })]), btn(T("print"), print, { id: "rz-print" })), finished));
  M.body.append(...sq.els, note(T("frame")), out, note(T("sources")));
  viewer.then((web) => { if (web) for (const o of M.body.querySelectorAll("option")) if (Number(o.value) > MOST) o.remove(); if (web) M.body.append(note(T("asked"))); });      // asked of a public server: not more than that
  return { close: () => { job++; size(false); }, open: () => { if (sq.st.grid && !data) read(); }, cmd: { place: ({ at }) => sq.place(at), size: ({ value }) => sq.setSize(+value), style: ({ value }) => put({ ...st.look, style: value }) }, state: () => ({ ready: !!data, ...st }) };
}
