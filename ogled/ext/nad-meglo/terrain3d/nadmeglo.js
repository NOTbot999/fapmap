// The tool »Nad meglo« (docs/NACRT_22_MODOV.md 61): »how high must I go to be out of the fog?« Two ways: the estimate
// now (fog.js, from the stations of ARSO and the model of Open-Meteo through the app's cache) and a height set by hand. Either
// fills the basins with a sea of fog (sea.js) and lists the nearest peaks and viewpoints at least MARGIN m above it.
// The weather is asked for only when the panel is opened or refreshed. Closing the panel leaves the fog; »Pokaži meglo«
// removes it. Nothing is written into the terrain.
//
// Contract: const N = createNadMeglo(host, W)   W = /shared/weather.js   N.open({ask}), N.close(), N.toggle()
//   N.now() -> Promise   the estimate, asked again and shown;  N.setHand(m)   N.show(on)   N.setDensity(%)
//   N.state() -> {mode, hand, show, density, busy, tops, est, goals, inside, message}

import { h, clear } from "/shell/dom.js";
import { d96ToWgs84, wgs84ToD96 } from "/shared/coords.js";
import { pickGround } from "/terrain3d/pick.js";
import { Vector3 } from "/terrain3d/three.js";
import * as F from "./fog.js";
import { createSea } from "./sea.js";
import { createKeep } from "./keep.js";

const MIN = 100, MAX = 2500, RADII = [20, 40, 80], KINDS = ["peak", "viewpoint"], THIN = 5;       // THIN %: the thinnest fog; none at all is »Pokaži meglo«
const NAMELESS = new Set(["Vrhovi", "Razglediš.", "Razgledišča"]);           // the app's own word for a point without a name (Razglediš.: markers saved before 24. 12. 2026)
const SHOWN = 10, ASK = 80;                                               // heights asked of the lidar at once (about 20 ms each)
const height = (tags) => { const m = /\bele: ?(\d+(?:[.,]\d+)?)/.exec(String(tags || "")); return m ? parseFloat(m[1].replace(",", ".")) : undefined; };
const clamp = (v) => Math.max(MIN, Math.min(MAX, Math.round(v)));
const percent = (v) => Math.max(THIN, Math.min(100, Math.round(v)));
const dec = (v, d = 1) => v.toFixed(d).replace(".", ",");

export function createNadMeglo(host, W) {
  const { view } = host, T = (k, v) => host.t(`nadmeglo.${k}`, v);
  const FIRST = { mode: "auto", hand: 700, move: true, light: false, density: 80, radius: 40 };
  const st = { ...FIRST, show: false, busy: false, est: null, tops: {}, safe: {}, at: 0,
    goals: [], goalText: "", message: "", bad: false, inside: false };
  const keep = createKeep({ api: host.api, sandbox: !!host.test });
  let sea = null, root = null, els = {}, job = 0, goalJob = 0, points = null, tick = 0;
  const touched = new Set();
  const veil = h("div", { class: "ng-in", hidden: true });
  view.el.append(veil);
  document.head.append(h("link", { rel: "stylesheet", href: "/ext/nad-meglo/terrain3d/nadmeglo.css" }));
  // what the user chose before the disk answered stays, the rest comes from the disk
  const save = async (key) => { touched.add(key); await loaded; keep.save({ hand: st.hand, move: st.move, light: st.light, density: st.density, radius: st.radius }); };
  const loaded = keep.load().then((p) => {
    if (Number.isFinite(p.hand) && !touched.has("hand")) st.hand = clamp(p.hand);
    if (!touched.has("move")) st.move = p.move !== false;
    if (!touched.has("light")) st.light = p.light === true;
    if (Number.isFinite(p.density) && !touched.has("density")) st.density = percent(p.density);
    if (RADII.includes(p.radius) && !touched.has("radius")) st.radius = p.radius;
    if (sea) { sea.move(st.move); sea.light(st.light); }
    thicken();
    paint();
  });

  // ------------------------------------------------------------------ the sea
  function thicken() {                                       // the sea and, inside it, the veil over the picture
    sea?.density(st.density / 100);
    veil.style.opacity = String(st.density / 100);
  }
  thicken();
  function setDensity(v) {
    if (!Number.isFinite(v)) return;
    st.density = percent(v);
    thicken();
    save("density");
    paint();
  }
  function ensureSea() {
    if (sea) return sea;
    sea = createSea(view.eng);
    sea.move(st.move);
    if (st.light) sea.light(true);
    thicken();
    view.eng.onTick((dt) => {
      if (!sea) return false;
      const again = sea.tick(dt);
      if ((tick += dt) > 0.2) { tick = 0; look(); }
      return again;
    });
    return sea;
  }
  const camera = () => { const c = view.eng.frame.toEN(view.eng.camera.position); return { ...c, ...d96ToWgs84(c.E, c.N) }; };
  // the ground in the middle of the picture; from very high up where the view crosses 500 m; looking at the sky: here
  function middle() {
    const eng = view.eng, r = eng.canvas.getBoundingClientRect(), g = pickGround(eng, view.heightAt, r.left + r.width / 2, r.top + r.height / 2);
    if (g) return { ...g, ...d96ToWgs84(g.E, g.N) };
    const c = camera(), d = eng.camera.getWorldDirection(new Vector3()), k = d.y < -0.05 ? (500 * eng.frame.exag - eng.camera.position.y) / d.y : 0;
    if (!(k > 0 && k < 200000)) return c;
    const p = eng.frame.toEN(eng.camera.position.clone().addScaledVector(d, k));
    return { ...p, ...d96ToWgs84(p.E, p.N) };
  }
  function look() {                                          // is the camera in the fog? (the sheets have no inside)
    let inside = false;
    if (st.show && hasFog()) {
      const c = camera(), f = F.fieldAt(c.lat, c.lon, st.tops);
      inside = f.cover > 0.5 && c.z < f.level - 30;
    }
    if (inside === st.inside) return;
    st.inside = inside;
    veil.hidden = !inside;
    if (els.inside) els.inside.hidden = !inside;
  }
  const hasFog = () => Object.values(st.tops).some(Number.isFinite);

  const handTops = () => Object.fromEntries(F.seaRegions().map((r) => [r.id, st.hand]));
  const estTops = (k) => Object.fromEntries(Object.entries(st.est || {}).map(([id, e]) => [id, e.state === "sea" ? e[k] : null]));
  function setTops() {                                       // drawn at the middle of the range; a goal must be above all of it
    st.tops = st.mode === "hand" ? handTops() : estTops("top");
    st.safe = st.mode === "hand" ? st.tops : estTops("hi");
    draw();
    findGoals();
  }
  function draw() {
    const on = st.show && hasFog();
    if (on) ensureSea().setField((E, N) => { const g = d96ToWgs84(E, N); return F.fieldAt(g.lat, g.lon, st.tops); });
    sea?.visible(on);
    look();
  }
  function show(on) { st.show = !!on; draw(); paint(); }

  // ------------------------------------------------------------------ the estimate
  const outside = async (url, ttl) => {
    const r = await fetch(`/api/map/fetch?ttl=${ttl}&url=${encodeURIComponent(url)}`);
    if (!r.ok) throw new Error(`${r.status}`);
    return r;
  };
  async function now() {
    const my = ++job;
    st.asked = Date.now();
    st.mode = "auto"; st.show = true; st.busy = true; st.message = T("loading"); st.bad = false;
    paint();
    const [a, b, m] = await Promise.allSettled([...W.ARSO_URLS.map(async (u) => W.parseArso(await (await outside(u, 600)).text())),
      outside(W.profileUrl(F.seaRegions()), 1800).then((r) => r.json())]);
    if (my !== job) return;                                  // a newer question or a height by hand came meanwhile
    const time = Date.now(), val = (x) => (x.status === "fulfilled" ? x.value : null);
    const stations = W.mergeStations(val(a) || [], val(b) || []).filter((s) => s.at != null && time - s.at <= F.MAX_AGE);
    const profiles = val(m) ? W.parseProfiles(val(m), time) : null, model = !!profiles?.some(Boolean);
    st.busy = false;
    if (!stations.length && !model) {
      st.est = null; st.message = T("failed"); st.bad = true;
    } else {
      st.est = F.estimateAll(stations, profiles, time);
      st.at = Math.max(...stations.map((s) => s.at), ...(profiles || []).filter(Boolean).map((p) => Math.min(p.at, time)));
      const all = F.overall(st.est);
      const lost = [stations.some((s) => s.cloud) ? "" : T("part_arso"), model ? "" : T("part_model")].filter(Boolean);
      const hour = new Date(st.at).toLocaleTimeString("sl-SI", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Ljubljana" });
      st.message = [T("at", { time: `${hour}.` }), all === "none" ? T("none_all") : all === "closed" ? T("closed_all") : "", lost.length ? T("part", { what: lost.join(", ") }) : ""].filter(Boolean).join(" ");
    }
    setTops();
    paint();
  }
  function setHand(m) {
    job++;                                                   // an estimate still on its way does not take over
    st.mode = "hand"; st.show = true; st.busy = false; st.message = ""; st.bad = false;
    if (Number.isFinite(m)) { st.hand = clamp(m); save("hand"); }
    setTops();
    paint();
  }

  // ------------------------------------------------------------------ the nearest places above it
  // the first question about a kind may take OpenStreetMap a minute: 202 until then, asked again (at most 2 minutes)
  async function kind(k, stale) {
    for (const end = Date.now() + 120000; ;) {
      try { return await host.api.get(`/api/map/poi/${k}`); } catch (err) {
        if (err?.status !== 202 || stale() || Date.now() > end) throw err;
      }
      await new Promise((ok) => setTimeout(ok, 3000));
    }
  }
  async function allPoints(stale) {
    if (points) return points;
    const got = await Promise.allSettled(KINDS.map((k) => kind(k, stale)));
    if (got.every((g) => g.status === "rejected")) throw got[0].reason;
    const list = got.flatMap((g, i) => (g.status === "fulfilled" ? g.value?.points || [] : [])
      .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && String(p[2] || "").trim() && !NAMELESS.has(String(p[2]).trim()))
      .map((p) => ({ e: p[0], n: p[1], name: String(p[2]).trim(), icon: i ? "🔭" : "⛰", h: height(p[4]), ...d96ToWgs84(p[0], p[1]) })));
    if (got.every((g) => g.status === "fulfilled")) points = list;      // half a list is asked again next time
    return list;
  }
  async function findGoals(at = null) {
    const my = ++goalJob, stale = () => my !== goalJob;
    st.goals = [];
    if (!hasFog()) { st.goalText = ""; paintGoals(); return; }
    st.goalText = T("goals_wait"); st.goalBad = false;
    paintGoals();
    const tops = st.safe, radius = st.radius;
    try {
      const all = await allPoints(stale);
      if (stale()) return;
      const c = at || middle();
      const far = (p) => F.km(c.lat, c.lon, p.lat, p.lon), near = all.filter((p) => far(p) <= radius);
      const unknown = near.filter((p) => p.h === undefined).sort((a, b) => far(a) - far(b)), seen = new Set();
      const goals = () => { seen.clear(); return F.targets(near, tops, { ...c, radius, max: 60 }).filter((p) => {    // a peak that is also a viewpoint: once
        const key = `${p.name}_${Math.round(p.e / 400)}_${Math.round(p.n / 400)}`;
        return !seen.has(key) && seen.add(key);
      }).slice(0, SHOWN); };
      // heights are asked for only as long as a place without one could still be nearer than the last one shown
      for (;;) {
        st.goals = goals();
        const last = st.goals.length < SHOWN ? Infinity : st.goals[SHOWN - 1].km;
        if (!unknown.length || far(unknown[0]) > last) break;
        const ask = unknown.splice(0, ASK);
        const { h: hs } = await host.api.post("/api/terrain/heights", { points: ask.map((p) => [Math.round(p.e), Math.round(p.n)]) });
        ask.forEach((p, k) => { p.h = hs[k] ?? null; });
        if (stale()) return;
      }
      st.goalText = !points ? T("goals_half") : st.goals.length ? "" : T("goals_none", { m: F.MARGIN });
    } catch (err) {
      if (stale()) return;
      console.error("nad-meglo: peaks", err);
      st.goalText = T("goals_failed"); st.goalBad = true;
    }
    paintGoals();
  }

  // ------------------------------------------------------------------ the panel
  const btn = (text, onclick, cls = "ng-btn", title = null) => h("button", { class: cls, type: "button", onclick, title }, text);
  const flyRegion = (r) => {
    const p = wgs84ToD96(r.lat, r.lon), f = view.eng.frame, top = st.tops[r.id] ?? 500;
    view.controls.setMode("free");
    view.controls.look(f.toWorld(p.e - 2000, p.n - 11000, top + 1900), f.toWorld(p.e, p.n + 2000, top), 400);
    findGoals({ lat: r.lat, lon: r.lon });
  };
  const flyGoal = (p) => host.iface.flyTo({ e: p.e, n: p.n, h: p.h, title: `${p.icon} ${p.name}` });

  function paintGoals() {
    if (!root) return;
    els.goals.hidden = !hasFog();
    clear(els.list);
    for (const p of st.goals) {
      els.list.append(h("button", { class: "ng-item", type: "button", onclick: () => flyGoal(p) }, h("b", {}, `${p.icon} ${p.name}`),
        h("span", { class: "ng-small" }, T("goal", { h: Math.round(p.h), over: Math.round(p.over), km: dec(p.km) }))));
    }
    if (st.goalText) els.list.append(h("div", { class: `ng-msg${st.goalBad ? " bad" : ""}` }, st.goalText));
    els.again.textContent = st.goalBad ? T("goals_retry") : T("goals_here");
  }

  function why(e) {
    if (e.state === "closed") return T("closed");
    if (!e.wet) return T("from_model");
    const s = (x) => `${x.name} (${Math.round(x.alt)} m)`;
    return e.by !== "model" ? T("from", { wet: s(e.wet), dry: s(e.dry) }) : T("from_wet", { wet: s(e.wet) });
  }

  function paint() {
    if (!root) return;
    const auto = st.mode === "auto";
    els.auto.classList.toggle("on", auto);
    els.hand.classList.toggle("on", !auto);
    els.refresh.disabled = st.busy;
    els.refresh.hidden = !auto;
    els.handBox.hidden = auto;
    els.regions.hidden = !auto;
    els.msg.textContent = st.message;
    els.msg.classList.toggle("bad", st.bad);
    els.inside.hidden = !st.inside;
    if (document.activeElement !== els.num) els.num.value = String(st.hand);
    els.slider.value = String(st.hand);
    els.density.value = String(st.density); els.percent.textContent = `${st.density} %`;
    els.show.checked = st.show; els.move.checked = st.move; els.light.checked = st.light;
    for (const [r, b] of els.radii) b.classList.toggle("on", r === st.radius);
    clear(els.regions);
    if (auto && st.est && !st.busy) {
      const rows = F.seaRegions().map((r) => ({ r, e: st.est[r.id] }));
      for (const { r, e } of rows.filter((x) => x.e.state === "sea").sort((x, y) => y.e.sure - x.e.sure)) {
        els.regions.append(h("button", { class: `ng-item s${e.sure}`, type: "button", onclick: () => flyRegion(r) },
          h("b", {}, h("span", {}, r.name), h("span", {}, T("range", { lo: e.lo, hi: e.hi }))),
          h("span", { class: "ng-small" }, `${T(`sure${e.sure}`)} · ${why(e)}`)));
      }
      for (const { r, e } of rows.filter((x) => x.e.state === "closed")) {
        els.regions.append(h("button", { class: "ng-item", type: "button", onclick: () => flyRegion(r) }, h("b", {}, r.name), h("span", { class: "ng-small" }, why(e))));
      }
      const names = (s) => rows.filter((x) => x.e.state === s).map((x) => x.r.name).join(", ");
      const line = ["none", "unknown"].filter((s) => names(s)).map((s) => T(s, { names: names(s) }));
      els.regions.append(h("div", { class: "ng-small" }, [...line, T("coast")].join(" ")));
    }
    paintGoals();
  }

  // ↶ ↷ 🗑 ↺ (the app's row for every mod, web/shared/steps.js; an older app has none)
  const steps = host.steps?.({ get: () => Object.fromEntries(Object.keys(FIRST).map((k) => [k, st[k]])), first: FIRST,
    clear: () => { goalJob++; st.goals = []; st.goalText = ""; show(false); }, isClear: () => !st.show, set: (x) => {
      const level = x.mode !== st.mode || (x.mode === "hand" && x.hand !== st.hand), far = x.radius !== st.radius;
      if (x.mode === "hand") { job++; st.busy = false; st.message = ""; st.bad = false; }           // an estimate still on its way does not take over
      Object.assign(st, x);
      for (const k of ["hand", "move", "light", "density", "radius"]) touched.add(k);
      save("density");
      sea?.move(st.move); sea?.light(st.light);
      thicken();
      if (level) setTops(); else if (far) findGoals();
      paint();
    } });

  function build() {
    const check = (k, fn) => { els[k] = h("input", { type: "checkbox", onchange: () => fn(els[k].checked) }); return h("label", { class: "ng-check" }, els[k], T(k)); };
    els.auto = btn(T("auto"), () => now());
    els.hand = btn(T("hand"), () => setHand());
    els.refresh = btn(T("refresh"), () => now());
    els.msg = h("div", { class: "ng-msg", role: "status" });
    els.inside = h("div", { class: "ng-msg", hidden: true }, T("inside"));
    els.num = h("input", { class: "ng-num", type: "text", inputmode: "numeric", "aria-label": T("level"),
      onchange: () => { const v = F.metres(els.num.value); if (v !== null) setHand(v); els.num.value = String(st.hand); },
      onkeydown: (e) => { if (e.key === "Enter") els.num.blur(); e.stopPropagation(); }, onkeyup: (e) => e.stopPropagation() });
    els.slider = h("input", { class: "ng-slider", type: "range", min: String(MIN), max: String(MAX), step: "10", "aria-label": T("level"),
      oninput: () => { st.hand = clamp(+els.slider.value); els.num.value = String(st.hand); st.show = true; st.tops = handTops(); els.show.checked = true; draw(); },
      onchange: () => setHand(+els.slider.value) });
    els.handBox = h("div", { class: "ng-box" }, h("div", { class: "ng-small" }, T("level")), h("div", { class: "ng-row" }, els.num, els.slider));
    els.regions = h("div", { class: "ng-box" });
    els.percent = h("span", { class: "ng-percent" });
    els.density = h("input", { class: "ng-slider", type: "range", min: String(THIN), max: "100", step: "5", "aria-label": T("density"),
      oninput: () => { st.density = percent(+els.density.value); els.percent.textContent = `${st.density} %`; thicken(); },
      onchange: () => setDensity(+els.density.value) });
    els.radii = RADII.map((r) => [r, btn(T("radius", { km: r }), () => { st.radius = r; save("radius"); paint(); findGoals(); })]);
    els.again = btn(T("goals_here"), () => findGoals());
    els.list = h("div", {});
    els.goals = h("div", { class: "ng-box" }, h("div", { class: "ng-sub" }, T("goals")), h("div", { class: "ng-small" }, T("goals_from")),
      h("div", { class: "ng-row" }, ...els.radii.map(([, b]) => b), els.again), els.list);
    root = h("div", { class: "ng-panel" },
      h("div", { class: "ng-head" }, h("b", {}, T("title")), btn("✕", () => close(), "ng-btn ng-x", T("close"))),
      h("div", { class: "ng-row" }, els.auto, els.hand, els.refresh),
      els.msg, els.handBox, els.regions,
      h("div", { class: "ng-row" }, check("show", show), check("move", (v) => { st.move = v; sea?.move(v); save("move"); }), check("light", (v) => { st.light = v; sea?.light(v); save("light"); })),
      h("div", { class: "ng-row" }, h("span", { class: "ng-small" }, T("density")), els.density, els.percent),
      els.inside, els.goals, h("p", { class: "ng-help" }, T("help")));
    steps?.into(root);
    return root;
  }

  function open({ ask = true } = {}) {                       // ask false: a command that sets the fog itself follows
    if (root) return;
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "nad-meglo" }));
    (host.panelPlace?.("nad-meglo") || view.el).append(build());
    paint();
    // the first look, and one older than half an hour, asks for the weather; a height set by hand stays
    if (ask && st.mode === "auto" && !st.busy && (st.bad || Date.now() - (st.asked || 0) > 1800000)) now();
  }
  function close() { root?.remove(); root = null; els = {}; }
  host.own?.(() => { job++; goalJob++; close(); veil.remove(); sea?.dispose(); sea = null; });      // the mod is switched off

  return { open, close, toggle: () => (root ? close() : open()), now, setHand, show, setDensity, loaded,
    state: () => ({ mode: st.mode, hand: st.hand, show: st.show, density: st.density, busy: st.busy, tops: { ...st.tops }, est: st.est, goals: st.goals.map((g) => ({ ...g })),
      goalText: st.goalText, inside: st.inside, message: st.message, sea: !!sea?.mesh.visible }) };
}
