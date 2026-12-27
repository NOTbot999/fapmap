// "📦 Izvozi prizor (GLB)" in the 🧊 3D menu (phase 11 piece 8; the old Cave Mapper's whole-scene export).
// A square box around the view centre (or a point picked on the terrain) of 250 m … 2 km, a grid of 1 or 2 m and four
// switches (ortho photo, buildings, caves, workshop objects); the box is drawn on the terrain while the panel is open.
// The server builds the GLB in the background (app/terrain/export.py); the panel shows the progress and then a
// download link (<a download>, like the builder's GLB export).
//   GET  /api/terrain/export/estimate?e=&n=&w=&grid=&ortho=   size estimate (or the refusal text)
//   POST /api/terrain/export/scene {e, n, w, grid, ortho, buildings, caves, workshop, lidar}   GET … (progress), POST …/cancel
// lidar = the 3D menu's "Lidar 0,5 m (CLSS)" switch: building heights from the downloaded CLSS lidar, as in the view;
// kataster = its "Višine stavb iz katastra (GURS)" switch: ridge heights from the GURS cadastre where there is no lidar.
// Texts: export3d.sl.json (part "export3d"); styles: export3d.css.
//
// Contract: const X = await attachExport(view, t)   view = the View3D of view.js; X.open(), X.close()

import { h } from "../shell/dom.js";
import { loadPartTexts } from "../shared/texts.js";
import { api } from "../shared/api.js";
import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineLoop } from "./three.js";
import { pickGround } from "./pick.js";
import { check, select } from "./ui.js";

const SIZES = [250, 500, 1000, 1500, 2000];
const POLL_MS = 600;
const EDGE_STEP = 10;                 // m between the outline points that follow the terrain

const fmtInt = (v) => Math.round(v).toLocaleString("sl-SI");
const fmtMb = (v) => (v >= 10 ? Math.round(v) : v.toFixed(1)).toLocaleString("sl-SI");

export async function attachExport(v, t) {
  try { await loadPartTexts("export3d", "/terrain3d/export3d.sl.json"); } catch (err) { console.warn(err); }
  if (!document.querySelector("link[data-export3d]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/terrain3d/export3d.css", dataset: { export3d: "1" } }));
  }
  const T = (k, x) => t(`export3d.${k}`, x);
  const eng = v.eng;
  const S = { e: null, n: null, w: 1000, grid: 2, ortho: true, buildings: true, caves: true, workshop: true };

  // ---- the panel
  const where = h("span", {});
  const est = h("p", { class: "est" });
  const bar = h("div", { class: "bar" }, h("i", {}));
  const phase = h("span", {});
  const prog = h("div", { class: "prog", hidden: true }, bar, phase);
  const result = h("div", { class: "result", hidden: true });
  const go = h("button", { type: "button", class: "primary", id: "t3x-go", onclick: () => start() }, T("go"));
  const stop = h("button", { type: "button", id: "t3x-cancel", hidden: true, onclick: () => api.post("/api/terrain/export/scene/cancel", {}).catch(() => {}) }, T("cancel"));
  const opt = (key, label, sub) => check({ label: [label, " ", h("small", {}, sub)], value: S[key], onChange: (val) => { S[key] = val; update(); } });
  const panel = h("div", { class: "t3-export", id: "t3-export", hidden: true },
    h("div", { class: "head" }, h("b", {}, T("title")),
      h("button", { type: "button", title: T("close"), "aria-label": T("close"), onclick: () => close() }, "×")),
    h("p", { class: "where" }, T("centre"), " ", where),
    h("div", { class: "btns" },
      h("button", { type: "button", onclick: () => { centreOfView(); update(); } }, T("from_view")),
      h("button", { type: "button", onclick: () => pickCentre() }, T("pick"))),
    select({ label: T("size"), value: S.w, options: SIZES.map((s) => [s, T(`sizes.${s}`)]), onChange: (val) => { S.w = +val; update(); } }),
    select({ label: T("grid"), value: S.grid, options: [[1, T("grid_1")], [2, T("grid_2")]], onChange: (val) => { S.grid = +val; update(); } }),
    opt("ortho", T("ortho"), T("ortho_sub")),
    opt("buildings", T("buildings"), T("buildings_sub")),
    v.caves ? opt("caves", T("caves"), T("caves_sub")) : null,          // only with the mod Jame (docs/EXTENSIONS.md)
    opt("workshop", T("workshop"), T("workshop_sub")),
    est, h("div", { class: "btns" }, go, stop), prog, result,
    h("small", { class: "note" }, T("note")));
  v.el.append(panel);

  // ---- the button in the 🧊 menu
  const menu = v.el.querySelector(".t3-menu3d");
  menu?.append(h("button", { type: "button", class: "t3-export-btn", id: "t3x-open", onclick: () => open() }, T("button")));

  // ---- the box on the terrain
  let outline = null;
  function drawBox() {
    if (outline) { eng.world.remove(outline); outline.geometry.dispose(); outline.material.dispose(); outline = null; }
    if (panel.hidden || !Number.isFinite(S.e)) { eng.markDirty(); return; }
    const half = S.w / 2, f = eng.frame, pos = [];
    const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
    for (let k = 0; k < 4; k++) {
      const [a, b] = [corners[k], corners[(k + 1) % 4]], steps = Math.max(1, Math.round(S.w / EDGE_STEP));
      for (let i = 0; i < steps; i++) {
        const E = S.e + a[0] + (b[0] - a[0]) * (i / steps), N = S.n + a[1] + (b[1] - a[1]) * (i / steps);
        const p = f.toLocal(E, N, (v.heightAt(E, N) ?? 0) + 3);
        pos.push(p.x, p.y, p.z);
      }
    }
    const geo = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3));
    outline = new LineLoop(geo, new LineBasicMaterial({ color: 0xffb02e, depthTest: false, transparent: true, fog: false }));
    outline.renderOrder = 998;
    outline.frustumCulled = false;
    eng.world.add(outline);
    eng.markDirty();
  }

  function centreOfView() {
    const r = v.canvas.getBoundingClientRect();
    const g = pickGround(eng, v.heightAt, r.left + r.width / 2, r.top + r.height / 2);
    const c = g || v.overLand();
    S.e = Math.round(c.E);
    S.n = Math.round(c.N);
  }

  function pickCentre() {
    if (!v.tools) return;
    v.tools.startPick({ title: T("pick_title"), done: (res) => { if (res) { S.e = Math.round(res.e); S.n = Math.round(res.n); update(); } } });
  }

  // ---- size estimate (the server's own rule, also the refusal text)
  let estT = null;
  function update() {
    where.textContent = Number.isFinite(S.e) ? `E ${fmtInt(S.e)} · N ${fmtInt(S.n)}` : "–";
    drawBox();
    clearTimeout(estT);
    estT = setTimeout(async () => {
      const q = new URLSearchParams({ e: S.e, n: S.n, w: S.w, grid: S.grid, ortho: S.ortho ? 1 : 0 });
      try {
        const r = await api.get(`/api/terrain/export/estimate?${q}`);
        const x = r.estimate;
        est.className = x.ok ? "est" : "est bad";
        est.textContent = x.ok
          ? T("estimate", { mb: fmtMb(x.mb), verts: fmtInt(x.vertices), tex: S.ortho ? T("estimate_tex", { px: x.texture_px[0] }) : "" })
          : T("too_big", { mb: fmtMb(x.mb), max: x.max_mb });
        go.disabled = running || !x.ok;
      } catch (err) {
        est.className = "est bad";
        est.textContent = err.message;
        go.disabled = true;
      }
    }, 200);
  }

  // ---- the job
  let running = false, pollT = null;
  async function start() {
    result.hidden = true;
    try {
      const r = await api.post("/api/terrain/export/scene", { e: S.e, n: S.n, w: S.w, grid: S.grid, ortho: S.ortho,
        buildings: S.buildings, caves: !!v.caves && S.caves, workshop: S.workshop, lidar: v.S.clss !== false,
        kataster: v.S.kataster !== false });
      show(r.job);
    } catch (err) {
      showResult(null, err.message);
    }
  }

  async function poll() {
    clearTimeout(pollT);
    try {
      const r = await api.get("/api/terrain/export/scene");
      show(r.job);
    } catch { pollT = setTimeout(poll, POLL_MS * 3); }
  }

  function show(job) {
    running = !!job?.running;
    go.disabled = running;
    stop.hidden = !running;
    prog.hidden = !running;
    if (running) {
      bar.firstChild.style.width = `${Math.round(job.progress * 100)}%`;
      phase.textContent = T("phase", { what: T(`phases.${job.phase}`), pct: Math.round(job.progress * 100), s: Math.round(job.seconds || 0) });
      pollT = setTimeout(poll, POLL_MS);
      return;
    }
    if (job && (job.result || job.error)) showResult(job.result, job.error);
    update();
  }

  function showResult(res, error) {
    result.hidden = false;
    result.replaceChildren();
    if (error) { result.append(h("p", { class: "bad" }, error)); return; }
    const c = res.counts || {};
    result.append(
      h("a", { href: res.url, download: res.file, class: "dl", id: "t3x-download" }, T("download", { mb: fmtMb(res.mb) })),
      h("p", {}, T("done", { verts: fmtInt(c.terrain_vertices || 0), tris: fmtInt(c.terrain_triangles || 0),
        b: c.buildings ?? "–", c: c.caves ?? "–", o: c.objects ?? "–", s: res.seconds })),
      h("p", { class: "note" }, T("origin", { e: fmtInt(res.origin.e), n: fmtInt(res.origin.n), h: res.origin.h })),
      ...(res.notes || []).map((n) => h("p", { class: "note" }, "• ", n)));
  }

  function open() {
    panel.hidden = false;
    if (!Number.isFinite(S.e)) centreOfView();
    update();
    poll();                                              // an export that still runs (or its result)
  }

  function close() {
    panel.hidden = true;
    clearTimeout(pollT);
    drawBox();
  }

  if (v.test) globalThis.__fapExport3d = { S, open, close, update };
  return { open, close };
}
