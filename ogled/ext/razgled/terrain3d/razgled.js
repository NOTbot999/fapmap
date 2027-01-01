// The tool »Razgled« in Slovenija 3D (mod razgled, docs/PLAN_MODI.md 2): what can be seen from one place. The 🔭 rail
// button opens the panel: pick the place (a click on the terrain, or the middle of the view), the eye's height
// (a person 1,7 m, a lookout tower, a drone), the radius (2–20 km), then the ground that can be seen is painted green
// (hidden ground faint red when asked). The panel says how much of the circle is seen and the farthest view and its
// direction. It is counted in slices, so the view keeps moving; a new count or "Počisti" removes the old one.
//
// Contract: const R = createRazgled(host); R.open(); R.close(); R.toggle()
//   test mode (host.test): globalThis.__razgled = R with R.run({E, N, eye, radius}) -> Promise<summary>,
//   R.ready: the kept choices are read (/api/store/razgled/prefs);  R.state() -> {eye, radius, hidden, picking, busy, summary}

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { createViewshed } from "./viewshed.js";
import { createShade } from "./shade.js";
import { createKeep } from "/shared/keep.js";

const PREF = "fapmap.razgled.prefs";                     // where the choices were before 24. 12. 2026 (taken over once)
const EYES = [1.7, 10, 30, 100];
const RADII = [2000, 5000, 10000, 20000];
const fmt = (v, d = 0) => v.toFixed(d).replace(".", ",");
const km = (m) => (m < 1000 ? `${Math.round(m)} m` : `${fmt(m / 1000, m < 10000 ? 1 : 0)} km`);
const COMPASS = ["S", "SSV", "SV", "VSV", "V", "VJV", "JV", "JJV", "J", "JJZ", "JZ", "ZJZ", "Z", "ZSZ", "SZ", "SSZ"];
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

export function createRazgled(host) {
  const { view } = host;
  const T = (k, v) => host.t(`razgled.${k}`, v);
  const keep = createKeep({ api: host.api, id: "razgled", old: PREF, sandbox: !!host.test });
  const FIRST = { eye: 1.7, radius: 5000, hidden: false };
  const st = { ...FIRST, picking: false, busy: false, summary: null };
  // here: the place of the count that runs or is shown ({E, N}); last: its finished result
  let root = null, els = {}, shade = null, last = null, here = null, job = 0;

  if (!document.querySelector("link[data-razgled]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/razgled/terrain3d/razgled.css", dataset: { razgled: "1" } }));
  }
  const ready = keep.load().then((p) => {
    if (Number.isFinite(p.eye) && p.eye >= 0 && p.eye <= 2000) st.eye = p.eye;
    if (RADII.includes(p.radius)) st.radius = p.radius;
    if (typeof p.hidden === "boolean") st.hidden = p.hidden;
    paint();
  });
  const getShade = () => (shade ||= createShade(view.eng));

  // ------------------------------------------------------------------ picking a place on the terrain
  let downAt = null;
  const onDown = (e) => { if (st.picking && e.button === 0) downAt = { x: e.clientX, y: e.clientY }; };
  const onUp = (e) => {
    if (!st.picking || !downAt || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 5) return;                                   // a drag turns the view, it is not a pick
    const p = pickGround(view.eng, view.heightAt, e.clientX, e.clientY);
    if (!p) { host.toast(T("no_ground")); return; }
    e.stopPropagation();
    setPicking(false);
    run({ E: p.E, N: p.N });
  };
  const onKey = (e) => { if (st.picking && e.key === "Escape") { e.stopPropagation(); setPicking(false); } };
  function setPicking(on) {
    st.picking = !!on;
    const c = view.eng.canvas;
    c.removeEventListener("pointerdown", onDown, true);
    c.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("keydown", onKey, true);
    if (st.picking) {
      c.addEventListener("pointerdown", onDown, true);
      c.addEventListener("pointerup", onUp, true);
      window.addEventListener("keydown", onKey, true);
    }
    c.classList.toggle("rz-picking", st.picking);
    if (els.pick) els.pick.classList.toggle("on", st.picking);
    if (els.msg) els.msg.textContent = st.picking ? T("pick_hint") : "";
  }
  function fromMiddle() {
    const r = view.eng.canvas.getBoundingClientRect();
    const p = pickGround(view.eng, view.heightAt, r.left + r.width / 2, r.top + r.height / 2);
    if (!p) { host.toast(T("no_ground")); return; }
    run({ E: p.E, N: p.N });
  }

  // ------------------------------------------------------------------ counting
  function run({ E, N, eye = st.eye, radius = st.radius }) {
    const my = ++job;
    let V;
    try {
      V = createViewshed({ heightAt: view.heightAt, E, N, eye, radius, rays: 720, samples: Math.round(radius / 20 > 300 ? 300 : Math.max(100, radius / 20)) });
    } catch {
      host.toast(T("no_ground"));
      return Promise.resolve(null);
    }
    here = { E, N };
    st.busy = true;
    paint();
    return new Promise((done) => {
      const slice = () => {
        if (my !== job) { done(null); return; }              // a newer count took over
        const t0 = performance.now();
        while (!V.step(4000)) {
          if (performance.now() - t0 > 12) {                   // keep the view drawing: at most ~12 ms a slice
            if (els.bar) els.bar.style.width = `${Math.round(V.progress * 100)}%`;
            setTimeout(slice, 0);
            return;
          }
        }
        last = V.result();
        getShade().draw(last, { hidden: st.hidden });
        st.busy = false;
        st.summary = summarise(last);
        paint();
        done(st.summary);
      };
      slice();
    });
  }

  function summarise(res) {
    return {
      E: Math.round(res.E), N: Math.round(res.N), ground: Math.round(res.z0 - res.eye), eye: res.eye, radius: res.radius,
      share: Math.round(res.share * 1000) / 10, known: Math.floor(res.known * 100),
      farthest: res.farthest && { d: Math.round(res.farthest.d), bearing: res.farthest.bearing, dir: compass(res.farthest.bearing) },
    };
  }

  function clearAll() {
    job++;
    st.busy = false; st.summary = null; last = null; here = null;
    shade?.clear();
    paint();
  }

  // ------------------------------------------------------------------ the panel
  function paint() {
    if (!root) return;
    els.eyes.forEach(([v, b]) => b.classList.toggle("on", Math.abs(v - st.eye) < 1e-6));
    els.radii.forEach(([v, b]) => b.classList.toggle("on", v === st.radius));
    els.hid.checked = st.hidden;
    els.progress.style.display = st.busy ? "" : "none";
    const s = st.summary;
    els.out.textContent = "";
    if (s) {
      els.out.append(
        h("div", { class: "rz-big" }, T("share", { p: fmt(s.share, 1), r: km(s.radius) })),
        s.known < 99 ? h("div", { class: "rz-muted" }, T("known", { p: s.known })) : "",
        h("div", {}, s.farthest ? T("farthest", { d: km(s.farthest.d), dir: s.farthest.dir, deg: Math.round(s.farthest.bearing) })
          : T("nothing")),
        h("div", { class: "rz-muted" }, T("where", { E: s.E, N: s.N, z: s.ground, eye: fmt(s.eye, s.eye % 1 ? 1 : 0) })));
    }
    els.out.style.display = s ? "" : "none";
  }

  // other choices: the same place again, also while its count still runs (then the new choices are the ones shown)
  function rerun() { if (here) run(here); }

  // ↶ ↷ 🗑 ↺ (the app's row for every mod, web/shared/steps.js; an older app has none)
  const steps = host.steps?.({ get: () => ({ eye: st.eye, radius: st.radius, hidden: st.hidden }), first: FIRST, clear: () => { setPicking(false); clearAll(); },
    isClear: () => !here && !st.busy, set: (x) => {
      const counted = x.eye !== st.eye || x.radius !== st.radius;
      Object.assign(st, x);
      keep.save(x);
      paint();
      if (counted) rerun(); else if (last) getShade().draw(last, { hidden: st.hidden });
    } });

  function build() {
    const btn = (text, onclick, title = null, cls = "rz-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
    els.pick = btn(T("pick"), () => setPicking(!st.picking), T("pick_title"), "rz-btn rz-main");
    els.mid = btn(T("middle"), () => { setPicking(false); fromMiddle(); }, T("middle_title"));
    els.eyes = EYES.map((v) => [v, btn(T(`eye_${String(v).replace(".", "_")}`), () => { st.eye = v; keep.save({ eye: v }); paint(); rerun(); })]);
    const eyeIn = h("input", {
      class: "rz-num", type: "text", inputmode: "decimal", title: T("eye_own"), placeholder: "m",
      onchange: () => {
        const v = parseFloat(String(eyeIn.value).replace(",", "."));
        if (Number.isFinite(v) && v >= 0 && v <= 2000) { st.eye = v; keep.save({ eye: v }); paint(); rerun(); }
      },
      onkeydown: (e) => { if (e.key === "Enter") eyeIn.blur(); e.stopPropagation(); }, onkeyup: (e) => e.stopPropagation(),
    });
    els.radii = RADII.map((v) => [v, btn(km(v), () => { st.radius = v; keep.save({ radius: v }); paint(); rerun(); })]);
    const hid = els.hid = h("input", { type: "checkbox", onchange: () => { st.hidden = hid.checked; keep.save({ hidden: st.hidden }); if (last) getShade().draw(last, { hidden: st.hidden }); } });
    els.bar = h("div", { class: "rz-bar-in" });
    els.progress = h("div", { class: "rz-bar" }, els.bar);
    els.out = h("div", { class: "rz-out" });
    els.msg = h("div", { class: "rz-msg" });
    root = h("div", { class: "rz-panel" },
      h("div", { class: "rz-head" }, h("b", {}, T("title")), btn("✕", () => close(), T("close"), "rz-btn rz-x")),
      h("div", { class: "rz-row" }, els.pick, els.mid),
      els.msg,
      h("label", { class: "rz-lab" }, T("eye")),
      h("div", { class: "rz-row" }, ...els.eyes.map(([, b]) => b), eyeIn),
      h("label", { class: "rz-lab" }, T("radius")),
      h("div", { class: "rz-row" }, ...els.radii.map(([, b]) => b)),
      h("div", { class: "rz-row" }, h("label", { class: "rz-check" }, hid, T("hidden")),
        steps ? null : btn(T("clear"), () => clearAll())),
      els.progress, els.out,
      h("p", { class: "rz-help" }, T("help")));
    paint();
    steps?.into(root);
    return root;
  }

  // only one tool panel of the mods at a time (they sit at the same place): another one opened -> this one closes
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "razgled") close(); }, { signal: host.signal });
  function open() {
    if (root) return;
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "razgled" }));
    (host.panelPlace?.("razgled") || view.el).append(build());
  }
  function close() {
    if (!root) return;
    setPicking(false);
    root.remove(); root = null; els = {};
  }
  host.own?.(() => { job++; close(); shade?.dispose(); shade = null; });      // the mod is switched off

  return {
    open, close, toggle: () => (root ? close() : open()), run, ready,
    state: () => ({ eye: st.eye, radius: st.radius, hidden: st.hidden, picking: st.picking, busy: st.busy, summary: st.summary }),
  };
}
