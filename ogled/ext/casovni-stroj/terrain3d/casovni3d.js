// »Časovni stroj« in Slovenija 3D (mod casovni-stroj): the same terrain with an old GURS orthophoto on it.
// The 🕰 rail button opens the panel (shared/panel.js) at the place of the mods' tool panels (fapmap:tool-panel).
//   ▣ Cel pogled – the old photo on the whole terrain (where a year has no photo, today's shows through)
//   ◧ Zavesa     – today left, the old year right of a line you drag (the terrain shader's split, uSplit)
//   ◐ Prelivanje – the old photo over today's, see-through by the slider
//   🔍 Lupa      – only on the map (the terrain shader has no circle); the button says so
// The pictures are the view's own: the view decides what "today" is (base, overlays, kept versions, …) and this mod
// only adds the old year to it. To do that the view's _imagerySource is wrapped while the panel is open: the view
// computes its source as always, then the old year is put on top or beside it. Closing the panel gives the view
// its own source back at once.
// Today's 3D buildings that were not there yet in the picked year are hidden where the old photo shows (absent.js, by the
// year of construction): everywhere, right of the curtain's line, or while the slider shows more old than new.
// »Gozd in pozidava« draws its change on the terrain (overlay3d.js); »Zgodbe kraja« are 📖 labels on the terrain,
// also while the panel is closed (Prikaži zgodbe).
//
// Contract: const C = createCasovni3d(host); C.open(); C.close(); C.toggle()
//   test mode (host.test): globalThis.__casovniStroj = C with C.state(), C.panel() (the shared panel's API)

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { sharedKeep } from "../shared/keep.js";
import { stopAnalysis } from "../shared/analysis.js";
import { yearsFrom, FALLBACK } from "../shared/years.js";
import { createPanel, prefsOf } from "../shared/panel.js";
import { createOverlay3d } from "./overlay3d.js";
import { sourcesFor } from "./sources.js";
import { createAbsent, hideAfter } from "./absent.js";
import { bgFetch } from "/shared/net.js";

const MODES_3D = ["cel", "zavesa", "preliv"];
const LABELS = "casovni-zgodbe";

export function createCasovni3d(host) {
  const { view } = host;
  const T = (k, v) => host.t(`casovni.${k}`, v);
  const keep = sharedKeep(host.api);
  const overlay = createOverlay3d({ engine: host.engine, heightAt: view.heightAt });
  let years = FALLBACK.slice(), year = years[0], panel = null, root = null, active = false, prefs = prefsOf({}), splitEl = null;

  if (!document.querySelector("link[data-casovni-stroj]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/casovni-stroj/shared/casovni.css", dataset: { casovniStroj: "1" } }));
  }
  const yearsReady = host.api.get("/api/layers").then((doc) => { years = yearsFrom(doc); panel?.setYears(years); }).catch(() => {});

  // ------------------------------------------------------------------ the view's pictures
  const img = () => view.imagery;
  const orig = view._imagerySource;
  view._imagerySource = function (...args) {
    try { pictures.apply(this, args); } finally { hideBuildings(); }       // another picture: other buildings are missing
  };
  function pictures(...args) {
    // a year the app does not have (its pack is off, the panel says so): the server would refuse the whole picture
    if (!active || !(this.drapable instanceof Set) || !this.drapable.has(year.id)) return orig.apply(this, args);
    const im = this.imagery, real = im.setSource;
    let asked = null;
    im.setSource = (s, c) => { asked = [s, c]; return false; };
    try { orig.apply(this, args); } finally { im.setSource = real; }
    // the view shows a kept version beside today (◐ of »Različica«): that compare is the user's own choice, it stays
    if (asked?.[1]) { if (real.call(im, asked[0], asked[1])) this.eng.markDirty(); return; }
    const now = asked ? asked[0] : im.source;
    const want = sourcesFor(now, year, prefs);
    if (real.call(im, want.source, want.compare)) this.eng.markDirty();
    splitApply();
  }
  // ------------------------------------------------------------------ the buildings that were not there yet
  const NOWHERE = 1e9;                                           // the line is right of the window: nothing is hidden
  const absent = createAbsent({ fetchBin: async (url) => {
    const r = await bgFetch(url, { priority: 3, group: "3d", signal: host.signal });
    return { status: r.status, buf: r.status === 200 ? await r.arrayBuffer() : null };
  }, onFail: () => { if (active && prefs.hideNew && !told) { told = true; host.toast(T("hide_new_failed")); } } });
  let told = false;                                              // once per opening
  const canHide = () => typeof view.buildings?.setAbsent === "function";      // an older app cannot
  let hiding = null;                                             // the year the buildings are asked for
  function hideBuildings() {
    const B = view.buildings;
    if (!canHide()) return;
    const want = active && prefs.hideNew ? hideAfter(year) : null;
    if (want !== hiding) { hiding = want; B.setAbsent(want === null ? null : absent.ask(want), lineOf()); } else if (want !== null) B.absentFrom(lineOf());
  }
  function lineOf() {
    if (!(view.drapable instanceof Set) || !view.drapable.has(year.id) || view.verMode === "split") return NOWHERE;   // no old photo is shown
    if (prefs.mode === "zavesa") return Math.round(prefs.split * view.canvas.width);
    return prefs.mode === "preliv" && prefs.mix >= 0.5 ? NOWHERE : -1;
  }

  // the split of the terrain shader: while the curtain is shown its line is ours; the view asks for it again when the
  // window changes size (every 500 ms while a compare source is set), so its _splitApply is wrapped as well
  const origSplit = view._splitApply;
  view._splitApply = function (...args) {
    if (!(active && prefs.mode === "zavesa" && this.imagery?.compare && this.verMode !== "split")) return origSplit.apply(this, args);
    const u = this.uniforms.uSplit, px = Math.round(prefs.split * this.canvas.width);
    if (u.value !== px) { u.value = px; this.eng.markDirty(); }
    hideBuildings();
  };
  function splitApply() {
    view._splitApply();
    if (!splitEl) return;
    splitEl.hidden = !(active && prefs.mode === "zavesa" && !!img()?.compare && view.verMode !== "split");
    splitEl.style.left = `${prefs.split * 100}%`;
    splitEl.querySelector(".cts-split-r").textContent = year.label;
  }

  function apply(p, y) {
    const stories = prefs.showStories !== p.showStories;
    prefs = p;
    if (y) year = y;
    if (active) view._imagerySource();
    hideBuildings();
    if (stories) paintStories();
  }

  // ------------------------------------------------------------------ the split line
  function makeSplit() {
    const el = h("div", { class: "cts-split", id: "cts-split", hidden: true },
      h("span", { class: "cts-split-l" }, T("now")), h("span", { class: "cts-split-r" }, ""), h("i", { class: "cts-split-grip" }, "⇔"));
    let drag = false;
    el.addEventListener("pointerdown", (e) => { drag = true; el.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); });
    el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const r = view.canvas.getBoundingClientRect();
      const x = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width));
      panel?.set({ split: x });
    });
    el.addEventListener("pointerup", (e) => { drag = false; el.releasePointerCapture?.(e.pointerId); });
    return el;
  }

  // ------------------------------------------------------------------ clicks on the terrain
  function pick(done) {
    const c = view.eng.canvas;
    let downAt = null, over = false;
    const onDown = (e) => { if (e.button === 0) downAt = { x: e.clientX, y: e.clientY }; };
    const onUp = (e) => {
      if (!downAt || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
      downAt = null;
      if (moved > 5) return;                                   // a drag turns the view, it is not a pick
      const p = pickGround(view.eng, view.heightAt, e.clientX, e.clientY);
      if (!p) { host.toast(T("no_ground")); return; }
      e.stopPropagation();
      finish({ E: p.E, N: p.N });
    };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(null); } };
    function finish(p) {
      if (over) return;
      over = true;
      c.removeEventListener("pointerdown", onDown, true);
      c.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("keydown", onKey, true);
      c.classList.remove("cts-picking");
      done(p);
    }
    c.addEventListener("pointerdown", onDown, true);
    c.addEventListener("pointerup", onUp, true);
    window.addEventListener("keydown", onKey, true);
    c.classList.add("cts-picking");
    return () => { if (!over) { over = true; c.removeEventListener("pointerdown", onDown, true); c.removeEventListener("pointerup", onUp, true); window.removeEventListener("keydown", onKey, true); c.classList.remove("cts-picking"); } };
  }
  function middle() {
    const r = view.eng.canvas.getBoundingClientRect();
    const p = pickGround(view.eng, view.heightAt, r.left + r.width / 2, r.top + r.height / 2);
    return p ? { E: p.E, N: p.N } : null;
  }

  // ------------------------------------------------------------------ stories as labels
  function paintStories() {
    const show = (panel ? panel.prefs() : prefsOf(keep.prefs())).showStories;
    const items = show ? keep.stories().map((s) => ({
      E: s.E, N: s.N, name: s.title, sub: s.year ? String(s.year) : "", title: `📖 ${s.year ? `${s.year} · ` : ""}${s.title}`,
      info: [s.text || T("story_no_text"), T("story_mine")],
    })) : [];
    if (items.length) view.labels.setGroup(LABELS, items, { rank: 2, dist: 25000, cls: "cts-lbl", icon: "📖" });
    else view.labels.removeGroup(LABELS);
    host.engine.markDirty();
  }
  const offKeep = keep.onChange(paintStories);
  keep.load().then(paintStories);

  // ------------------------------------------------------------------ the panel
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "casovni-stroj") close(); }, { signal: host.signal });
  let opening = 0;                                               // a close (or a newer open) while loading cancels it
  async function open() {
    if (root) return;
    const my = ++opening;
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "casovni-stroj" }));
    await Promise.all([keep.load(), yearsReady]);
    if (root || my !== opening) return;
    if (!splitEl) { splitEl = makeSplit(); view.el.append(splitEl); }
    active = true;
    told = false;
    panel = createPanel({
      where: "3d", canHide: canHide(), t: host.t, api: host.api, keep, years, modes: MODES_3D, pick, middle,
      goTo: (s) => host.iface.flyTo({ e: s.E, n: s.N, title: `📖 ${s.title}` }),
      apply, showChange: (a) => overlay.draw(a), steps: host.steps, toast: (m) => host.toast(m), close: () => close(),
    });
    root = panel.el;
    view.el.append(root);
    paintStories();
  }
  function close() {
    opening++;
    if (!root) return;
    panel.dispose();
    root.remove();
    root = null; panel = null;
    active = false;
    if (splitEl) splitEl.hidden = true;
    view._imagerySource();                                       // the view's own pictures again
    hideBuildings();
    paintStories();
  }
  host.own?.(() => { close(); offKeep(); overlay.clear(); splitEl?.remove(); stopAnalysis(); });      // the mod is switched off

  return {
    open, close, toggle: () => (root ? close() : open()),
    panel: () => panel, years: () => years.map((y) => ({ ...y })), middle,
    state: () => ({ open: !!root, active, prefs: { ...prefs }, years: years.map((y) => y.id), source: img()?.source,
      compare: img()?.compare, split: view.uniforms?.uSplit?.value, overlay: overlay.shown(), hiding, panel: panel?.state() }),
  };
}
