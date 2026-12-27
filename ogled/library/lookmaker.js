// 🧩 Modi → "Nov videz 3D" (2026-12-13): an editor for a 3D look (mod type look3d, like the official "Maketa
// železnice") that needs no files written by hand. Start from an installed look (its pictures and numbers) or from
// nothing, then change:
//   barve tal (the double layer's slider), drevesa and hiše (style and colours), učinek miniature,
//   slike: terrain (trava, gozd, skala, gramoz, zemlja, njiva, voda), tracks (styles with width / repeat) and roads
//          (glavna, manjša, dovozna, kolovoz) – any picture the user picks is redrawn here to the size the pack needs
//          (256 × 256, or 256 × 512 across × along), so the library's rules (PNG, powers of two) always hold
//   slike za knjižnico: at least 3 screenshots (PNG / JPEG, made smaller here when over 1 MB)
// The page writes the package itself (object.json + LICENCE.txt + PNG pictures + preview.png, a zip with no
// compression): "Namesti zase" installs it in this app only (POST /api/workshop/install/look: try it in Slovenija 3D →
// 3D teren → Prikaz), "Prenesi .fapobj" saves it, "Oddaj v knjižnico" sends it like a ready package (login needed). The
// app and the library check it again (library/modtypes.py check_look3d); there is no code in it, only pictures and
// numbers.
//
// Contract: lookMaker({api, bus, say, field, loggedIn, canPublish, licences, onSent(record, say)}) -> element (a .b-card section)
//   zipStore([{name, data: Uint8Array}]) -> Uint8Array   (exported for tests: a plain zip, method 0, CRC-32)

import { h, clear } from "../shell/dom.js";
import { download } from "../map/panel.js";

const W = "/api/workshop";
const TER = [["grass", "Trava"], ["forest", "Gozd"], ["rock", "Skala"], ["gravel", "Gramoz (poti)"], ["earth", "Zemlja"],
  ["field", "Njiva"], ["water", "Voda"]];
const ROADS = [["main", "Glavna cesta", 9, 9], ["minor", "Manjša cesta", 6.5, 6], ["service", "Dovozna cesta", 4, 4],
  ["track", "Kolovoz", 3.6, 4]];
const LAND = [["meadow", "Travniki", "#8cc45a"], ["field", "Njive", "#8b5a32"], ["forest", "Gozd", "#2e5a28"],
  ["water", "Voda", "#3a7cc8"], ["rock", "Skale", "#a6a49e"], ["asphalt", "Asfalt", "#5b5e63"]];
const WALLS = ["#fff6e3", "#ffeab8", "#fcdccb", "#e2eff6"], ROOFS = ["#b8432c", "#c9683a", "#8e3b2b", "#5d6772"];
const TREES = ["#3f8a34", "#4f9a3a", "#2f6e2c", "#6aa63f"];
const MB = 1024 * 1024;

// ------------------------------------------------------------------ a plain zip (stored, no compression)
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(d) { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), d = f.data, crc = crc32(d);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, d);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + d.length;
  }
  const size = central.reduce((a, x) => a + x.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
  let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

// ------------------------------------------------------------------ pictures
async function redraw(src, w, hgt, type = "image/png", quality) {
  const bmp = await createImageBitmap(src);
  const c = document.createElement("canvas");
  c.width = w; c.height = hgt;
  c.getContext("2d").drawImage(bmp, 0, 0, w, hgt);
  bmp.close?.();
  return new Promise((ok) => c.toBlob(ok, type, quality));
}

async function shot(file) {                          // a screenshot: at most 1600 px wide and under 1 MB
  if (file.size < MB * 0.95 && /png|jpe?g/i.test(file.type)) return file;
  const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / bmp.width);
  const w = Math.round(bmp.width * k), hgt = Math.round(bmp.height * k);
  bmp.close?.();
  for (const q of [0.85, 0.7, 0.55]) {
    const b = await redraw(file, w, hgt, "image/jpeg", q);
    if (b.size < MB * 0.95) return b;
  }
  return redraw(file, Math.round(w / 2), Math.round(hgt / 2), "image/jpeg", 0.7);
}

async function preview(slots) {                      // 512 × 512: six terrain swatches, a track and a road across
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#6a8a4a";
  g.fillRect(0, 0, 512, 512);
  const pic = async (blob) => (blob ? createImageBitmap(blob) : null);
  const ter = ["grass", "rock", "forest", "field", "water", "gravel"];
  for (let i = 0; i < 6; i++) {
    const b = await pic(slots[`t_${ter[i]}`]?.blob);
    if (b) g.drawImage(b, (i % 3) * 171, Math.floor(i / 3) * 256, 171, 256);
  }
  const band = async (blob, y) => {
    const b = await pic(blob);
    if (!b) return;
    g.save(); g.translate(0, y + 90); g.rotate(-Math.PI / 2);      // along the band = across the picture
    for (let x = 0; x < 512; x += 64) g.drawImage(b, 0, x, 90, 64);
    g.restore();
  };
  await band(Object.entries(slots).find(([k]) => k.startsWith("k_"))?.[1]?.blob, 120);
  await band(slots.r_main?.blob, 300);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}

// a ground picture of one colour with light grain; made of single pixels, so its edges always join
const FROM_LAND = { grass: "meadow", field: "field", forest: "forest", water: "water", rock: "rock" };
async function plain(colour) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = c.height = 256;
  g.fillStyle = colour;
  g.fillRect(0, 0, 256, 256);
  const d = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 14;
    for (let k = 0; k < 3; k++) d.data[i + k] += v;
  }
  g.putImageData(d, 0, 0);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}

const slug = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const num = (el, lo, hi, d) => { const v = Number(String(el.value).replace(",", ".")); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

// ------------------------------------------------------------------ the editor
export function lookMaker({ api, bus, say: sayTop, field, loggedIn = false, canPublish = false, licences = ["CC0-1.0"], onSent = null }) {
  // a message is shown on the page's own line and next to the three buttons (the form is longer than the screen)
  const msg = h("p", { class: "b-status lm-msg", id: "lm-msg" });
  const say = (m, kind = "") => { msg.textContent = m || ""; msg.className = `b-status lm-msg ${kind}`; sayTop(m, kind); };
  const slots = {};                                   // key -> {blob, url, name?, width?, repeat?}
  let models = {};                                    // the 3D models (.glb) of the pack started from
  let base = null;                                    // the look3d section of the pack started from
  const name = h("input", { type: "text", id: "lm-name", placeholder: "npr. Zimska maketa" });
  const id = h("input", { type: "text", id: "lm-id", placeholder: "zimska-maketa" });
  const ver = h("input", { type: "text", value: "1.0.0", class: "b-mid", id: "lm-ver" });
  const lic = h("select", { id: "lm-lic" }, licences.map((l) => h("option", { value: l, selected: l === "CC0-1.0" || null }, l)));
  const desc = h("textarea", { rows: 2, id: "lm-desc", placeholder: "Kratek opis videza" });
  const from = h("select", { id: "lm-from" }, h("option", { value: "" }, "prazen (samo barve)"));
  name.addEventListener("input", () => { if (!id.dataset.touched) id.value = slug(name.value); });
  id.addEventListener("input", () => { id.dataset.touched = "1"; });

  const colour = (value, idv) => h("input", { type: "color", value, id: idv });
  const land = Object.fromEntries(LAND.map(([k, , c]) => [k, colour(c, `lm-land-${k}`)]));
  const walls = WALLS.map((c, i) => colour(c, `lm-wall-${i}`)), roofs = ROOFS.map((c, i) => colour(c, `lm-roof-${i}`));
  const trees = TREES.map((c, i) => colour(c, `lm-tree-${i}`));
  const toyB = h("input", { type: "checkbox", checked: true, id: "lm-toy-b" }), toyT = h("input", { type: "checkbox", checked: true, id: "lm-toy-t" });
  const tilt = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: 0.6, id: "lm-tilt" });
  const tileM = h("input", { type: "number", value: 7, min: 0.5, max: 100, step: 0.5, class: "b-mid", id: "lm-tile" });
  const shotsIn = h("input", { type: "file", accept: ".png,.jpg,.jpeg,image/png,image/jpeg", multiple: true, id: "lm-shots" });
  const shotsNote = h("small", { class: "muted" }, "Izberi vsaj 3 slike videza v Slovenija 3D (za knjižnico; za Namesti zase niso potrebne).");
  shotsIn.addEventListener("change", () => { shotsNote.textContent = `Izbranih slik: ${shotsIn.files.length} (potrebne vsaj 3).`; });

  const forget = (s) => { if (s?.url) URL.revokeObjectURL(s.url); };      // a picture that is no longer shown gives its memory back

  // one picture slot: a thumbnail, "Zamenjaj" (any picture, redrawn to the pack's size) and "Odstrani"
  const slotEl = (key, label, along, extra = null) => {
    const thumb = h("img", { class: "lm-thumb", alt: "" });
    const paint = () => { const s = slots[key]; thumb.src = s?.url || ""; thumb.style.visibility = s ? "visible" : "hidden"; };
    const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const blob = await redraw(f, 256, along ? 512 : 256);
        forget(slots[key]);
        slots[key] = { ...(slots[key] || {}), blob, url: URL.createObjectURL(blob) };
        paint();
      } catch { say("Te slike ni bilo mogoče prebrati.", "err"); }
    } });
    const row = h("div", { class: "lm-slot", dataset: { slot: key } }, thumb, h("span", {}, label),
      h("button", { type: "button", class: "b-btn", onclick: () => file.click() }, "Zamenjaj"),
      h("button", { type: "button", class: "b-btn", onclick: () => { forget(slots[key]); delete slots[key]; paint(); } }, "Odstrani"), file, extra);
    row.paint = paint;
    paint();
    return row;
  };
  const metres = (v, idv) => h("input", { type: "number", value: v, min: 0.3, max: 40, step: 0.1, class: "b-small", id: idv });
  const terRows = TER.map(([k, label]) => slotEl(`t_${k}`, label, false));
  const roadIn = {};
  const roadRows = ROADS.map(([k, label, w, r]) => {
    roadIn[k] = { w: metres(w, `lm-road-w-${k}`), r: metres(r, `lm-road-r-${k}`) };
    return slotEl(`r_${k}`, label, true, h("span", { class: "lm-m" }, "širina ", roadIn[k].w, " m, ponovi ", roadIn[k].r, " m"));
  });
  const trackBox = h("div", {});
  const trackIn = [];
  const addTrack = (tid, label, w = 6.4, r = 2.4) => {
    const nameIn = h("input", { type: "text", value: label, class: "b-mid" });
    const t = { id: tid, nameIn, w: metres(w, `lm-track-w-${tid}`), r: metres(r, `lm-track-r-${tid}`) };
    trackIn.push(t);
    trackBox.append(slotEl(`k_${tid}`, "", true, h("span", { class: "lm-m" }, nameIn, " širina ", t.w, " m, ponovi ", t.r, " m")));
  };
  const resetTracks = (list) => { clear(trackBox); trackIn.length = 0; for (const s of list) addTrack(s.id, s.name, s.width_m, s.repeat_m); };
  resetTracks([{ id: "igraca", name: "Igrača", width_m: 6.4, repeat_m: 2.4 }]);

  // start from an installed look: its numbers, colours and pictures
  api.get("/api/terrain/looks").then((d) => {
    for (const l of d.looks || []) from.append(h("option", { value: l.id }, l.name));
  }).catch(() => {});
  let loading = Promise.resolve(), turn = 0;          // the three buttons wait for it: never half a look
  async function start() {
    const mine = ++turn, want = from.value, got = {}, files = {};
    const looks = want ? (await api.get("/api/terrain/looks")).looks || [] : [];
    const l = looks.find((x) => x.id === want), lk = l?.look3d || {};
    if (want && !l) throw new Error("ta videz zdaj miruje, ker je vklopljen drug (naenkrat je lahko samo eden); izberi ga v 📦 Mojih modih");
    const file = async (name2) => {
      const r = await fetch(l.base + name2);
      if (!r.ok) throw new Error(name2);
      return r.blob();
    };
    const get = async (key, name2) => { if (name2) { const blob = await file(name2); got[key] = { blob, url: URL.createObjectURL(blob) }; } };
    const props = [...(lk.props || []), ...(lk.extra?.props || [])].map((x) => x.model);
    const reads = [
      ...TER.map(([k]) => get(`t_${k}`, lk.terrain?.textures?.[k])),
      ...ROADS.map(([k]) => get(`r_${k}`, lk.roads?.[k]?.texture)),
      ...(lk.tracks || []).map((s) => get(`k_${s.id}`, s.texture)),
      ...[...new Set(props)].map(async (m) => { files[m] = await file(m); })];
    try { await Promise.all(reads); } catch (e) { Promise.allSettled(reads).then(() => Object.values(got).forEach(forget)); throw e; }
    if (mine !== turn) { Object.values(got).forEach(forget); return; }          // another start was chosen meanwhile
    for (const k of Object.keys(slots)) { forget(slots[k]); delete slots[k]; }
    Object.assign(slots, got);
    base = l ? lk : null;
    models = files;
    resetTracks(lk.tracks?.length ? lk.tracks : [{ id: "igraca", name: "Igrača", width_m: 6.4, repeat_m: 2.4 }]);
    for (const [k, , c] of LAND) land[k].value = lk.land?.colours?.[k] || c;
    WALLS.forEach((c, i) => { walls[i].value = lk.buildings?.walls?.[i] || c; });
    ROOFS.forEach((c, i) => { roofs[i].value = lk.buildings?.roofs?.[i] || c; });
    TREES.forEach((c, i) => { trees[i].value = lk.trees?.colours?.[i] || c; });
    toyB.checked = l ? lk.buildings?.style === "toy" : true;
    toyT.checked = l ? lk.trees?.style === "toy" : true;
    tilt.value = lk.miniature?.tilt_shift ?? (l ? 0 : 0.6);
    tileM.value = lk.terrain?.tile_m ?? 7;
    for (const r of [...terRows, ...roadRows]) r.paint();
    for (const [k, , w, rr] of ROADS) { roadIn[k].w.value = lk.roads?.[k]?.width_m ?? w; roadIn[k].r.value = lk.roads?.[k]?.repeat_m ?? rr; }
    say(l ? `Začetek: ${l.name}. Spremeni, kar želiš.` : "Začetek: prazen videz.", "ok");
  }
  let good = "";                                      // the start the form shows now
  from.addEventListener("change", () => {
    say("Nalagam začetni videz …");
    const want = from.value, now = start().then(() => { if (loading === now) good = want; }, (e) => {
      if (loading !== now) return;                    // another start was chosen meanwhile: that one speaks
      from.value = good; loading = Promise.resolve();                              // the form still shows the earlier start
      throw new Error(`Začetnega videza ni bilo mogoče naložiti: ${e.message}.`);
    });
    loading = now;
    now.catch((e) => say(e.message, "err"));
  });

  // ------------------------------------------------------------------ the package
  async function build(needShots) {
    const pid = slug(id.value), nm = name.value.trim();
    if (!nm || !pid) { (nm ? id : name).focus(); throw new Error(nm ? "Vpiši id videza (male črke, številke in -)." : "Vpiši ime videza."); }
    const v = ver.value.trim();
    if (!/^\d+\.\d+\.\d+$/.test(v)) { ver.focus(); throw new Error("Različica mora biti oblike 1.0.0."); }
    const files = [], enc = new TextEncoder(), add = async (name2, blob) => files.push({ name: name2, data: new Uint8Array(await blob.arrayBuffer()) });
    if (needShots && shotsIn.files.length < 3) throw new Error("Za knjižnico izberi vsaj 3 slike videza.");
    const look = {};
    const tx = {}, pics = { ...slots };
    // "prazen (samo barve)": a pack needs a picture, so the ground is drawn from the chosen colours
    if (![...TER.map(([k]) => `t_${k}`), ...trackIn.map((x) => `k_${x.id}`)].some((k) => pics[k])) {
      await Promise.all(Object.entries(FROM_LAND).map(async ([k, c]) => { pics[`t_${k}`] = { blob: await plain(land[c].value) }; }));
    }
    for (const [k] of TER) if (pics[`t_${k}`]) { tx[k] = `t_${k}.png`; await add(tx[k], pics[`t_${k}`].blob); }
    if (Object.keys(tx).length) {
      look.terrain = { textures: tx, tile_m: num(tileM, 0.5, 100, 7), rock_slope_deg: base?.terrain?.rock_slope_deg ?? 34,
        saturation: base?.terrain?.saturation ?? 1.25, strength: base?.terrain?.strength ?? 1 };
    }
    const tracks = [];
    for (const t of trackIn) {
      if (!slots[`k_${t.id}`]) continue;
      await add(`k_${t.id}.png`, slots[`k_${t.id}`].blob);
      tracks.push({ id: t.id, name: t.nameIn.value.trim().slice(0, 40) || t.id, texture: `k_${t.id}.png`,
        width_m: num(t.w, 1, 12, 6), repeat_m: num(t.r, 0.3, 20, 2.4) });
    }
    if (tracks.length) look.tracks = tracks;
    const roads = {};
    for (const [k] of ROADS) {
      if (!slots[`r_${k}`]) continue;
      await add(`r_${k}.png`, slots[`r_${k}`].blob);
      roads[k] = { texture: `r_${k}.png`, width_m: num(roadIn[k].w, 1, 30, 6), repeat_m: num(roadIn[k].r, 0.3, 40, 6) };
    }
    if (Object.keys(roads).length) look.roads = roads;
    look.land = { colours: Object.fromEntries(LAND.map(([k]) => [k, land[k].value])) };
    // what the form has no field for stays as in the look it started from (sky, glow, snow, the second button and its names …)
    for (const k of ["atmosphere", "glow", "snow", "trains", "needs", "props", "extra", "ui"]) if (base?.[k]) look[k] = base[k];
    for (const [k, blob] of Object.entries(models)) await add(k, blob);
    const was = base?.buildings?.style, other = !was || was === "toy" ? "normal" : was;
    look.trees = { ...(base?.trees || {}), style: toyT.checked ? "toy" : "normal", colours: trees.map((x) => x.value) };
    look.buildings = { ...(base?.buildings || {}), style: toyB.checked ? "toy" : other, walls: walls.map((x) => x.value), roofs: roofs.map((x) => x.value) };
    look.miniature = { tilt_shift: num(tilt, 0, 1, 0.6) };
    const shots = [];
    let i = 0;
    for (const f of shotsIn.files) {
      const b = await shot(f), ext = b.type === "image/png" ? "png" : "jpg";
      await add(`slika_${++i}.${ext}`, b);
      shots.push(`slika_${i}.${ext}`);
    }
    await add("preview.png", await preview(pics));
    const meta = { format: "fapmap-object", version: 1, id: pid, type: "look3d", name: nm.slice(0, 80), item_version: v,
      licence: lic.value, tags: ["3d", "videz"], description: desc.value.trim().slice(0, 500) || nm, preview: "preview.png",
      ...(shots.length ? { screenshots: shots } : {}), look3d: look };
    files.unshift({ name: "object.json", data: enc.encode(JSON.stringify(meta, null, 1)) },
      { name: "LICENCE.txt", data: enc.encode(`${nm} (videz 3D za FAP MAP 3.0)\n\n${lic.value}\n`) });
    return { meta, zip: zipStore(files) };
  }

  const post = async (path, zip) => {
    const r = await fetch(path, { method: "POST", headers: { "X-FAP": "1", "Content-Type": "application/zip" }, body: zip });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
  };
  const act = (fn) => async (e) => {
    e.target.disabled = true;
    say("Pripravljam …");
    try {
      for (let l; l !== loading;) { l = loading; await l; }      // a start chosen while waiting is waited for too
      from.disabled = true;                           // no other start while the package is written: never half of two looks
      await fn();
    } catch (err) { say(err.message || String(err), "err"); }
    from.disabled = false;
    e.target.disabled = false;
  };
  const pub = canPublish ? h("label", { class: "b-field l-check" }, h("input", { type: "checkbox", checked: true }), "Objavi takoj") : null;
  const btnInstall = h("button", { type: "button", class: "b-btn", id: "lm-install", onclick: act(async () => {
    const { meta, zip } = await build(false);
    say("Nameščam …");
    const rec = await post(`${W}/install/look`, zip);
    bus.emit("workshop:installed", { id: rec.id, version: rec.version, enabled: rec.enabled, type: rec.type });
    say(`Nameščeno zase: ${meta.name} ${meta.item_version}. Odpri Slovenija 3D → ⛰ 3D teren → 🏗 Prikaz.`, "ok");
  }) }, "Namesti zase (preizkus)");
  const btnSave = h("button", { type: "button", class: "b-btn", id: "lm-save", onclick: act(async () => {
    const { meta, zip } = await build(false);
    download(`${meta.id}-${meta.item_version}.fapobj`, zip, "application/zip");
    say(`Shranjeno: ${meta.id}-${meta.item_version}.fapobj`, "ok");
  }) }, "Prenesi .fapobj");
  const btnSend = h("button", { type: "button", class: "b-btn primary", id: "lm-send", onclick: act(async () => {
      if (!loggedIn) throw new Error("Za oddajo se prijavi (👤 zgoraj desno).");
      const { zip } = await build(true);
      say("Pošiljam …");
      const q = pub && !pub.querySelector("input").checked ? "?publish=0" : "";
      onSent?.(await post(`${W}/upload/package${q}`, zip), say);
    }) }, "Oddaj v knjižnico");

  const group = (title, ...kids) => h("details", { class: "lm-group" }, h("summary", {}, title), ...kids);
  const swatches = (list) => h("span", { class: "lm-swatches" }, list);
  return h("section", { class: "b-card", id: "l-look-maker" }, h("h2", {}, "🏞 Nov videz 3D"),
    h("p", { class: "muted small" }, "Svoj videz za Slovenija 3D (kot Maketa železnice) brez pisanja datotek: izberi " +
      "začetek, spremeni barve in slike, preizkusi z »Namesti zase«, nato ga oddaj. Paket ima samo slike in številke."),
    h("div", { class: "l-row" }, field("Ime", name), field("Id", id), field("Različica", ver), field("Licenca", lic)),
    field("Začni iz", from), field("Opis", desc),
    group("Barve tal (drsnik Barve tal)", h("div", { class: "lm-colours" },
      LAND.map(([k, label]) => h("label", { class: "lm-colour" }, land[k], label)))),
    group("Hiše in drevesa",
      h("label", { class: "b-field l-check" }, toyB, "Hiše kot iz kompleta"), h("div", {}, "Stene ", swatches(walls), " strehe ", swatches(roofs)),
      h("label", { class: "b-field l-check" }, toyT, "Igračna drevesa"), h("div", {}, "Krošnje ", swatches(trees)),
      field("Učinek miniature", tilt)),
    group("Slike terena", h("small", { class: "muted" }, "Vsaka slika se ponavlja; najlepša je taka, ki se lepo stika. Velikost uredi aplikacija."),
      field("Velikost vzorca (m)", tileM), ...terRows),
    group("Tiri", h("small", { class: "muted" }, "Slika gre počez čez tir (levo–desno = čez vso širino), navzgor vzdolž proge."),
      trackBox, h("button", { type: "button", class: "b-btn", onclick: () => {
        if (trackIn.length >= 4) { say("Videz ima lahko največ 4 sloge tirov.", "err"); return; }
        let n = trackIn.length + 1;
        while (trackIn.some((x) => x.id === `slog${n}`)) n++;
        addTrack(`slog${n}`, `Slog ${n}`);
      } }, "+ slog tirov")),
    group("Ceste", h("small", { class: "muted" }, "Kot tiri: počez čez cesto, navzgor vzdolž."), ...roadRows),
    field("Slike za knjižnico", shotsIn), shotsNote,
    pub, h("div", { class: "b-toolbar" }, btnInstall, btnSave, btnSend), msg);
}
