// The panel of »Časovni stroj«, the same in Slovenija 3D and on the map (mod casovni-stroj): the year slider, the way of
// comparing (whole view, curtain, blend, magnifier), »Gozd in pozidava« for one square and »Zgodbe kraja«.
// The view that shows it gives what only it can do (where = "3d" | "map"):
//   pick(onPoint({E, N}))   wait for one click on the ground / map (Esc cancels; returns cancel())
//   middle() -> {E, N} | null       the middle of the view
//   goTo(story)                     fly / pan there
//   apply(prefs, year)              show the picked year ({id, label}) and way (called after every change)
//   showChange(analysis | null)     draw the counted change (or take it away)
//   canHide                         the view can hide the buildings that were not there yet (the checkbox is shown)
//   steps(tool)                     the app's row ↶ ↷ 🗑 ↺ (web/shared/steps.js); an older app has none
//   modes: ["cel", "zavesa", "preliv", "lupa"] the ways this view can show
//
// Contract: const P = createPanel({where, t, keep, years, modes, pick, middle, goTo, apply, showChange, steps, toast})
//   P.el (the panel), P.paint(), P.set(patch) (e.g. the 3D split line), P.prefs(),
//   P.analyse({E, N}) -> Promise<analysis | null>, P.state() (test pages),
//   P.setYears(years), P.dispose()

import { h, clear } from "/shell/dom.js";
import { packHint } from "/shared/packs.js";
import { analyse, SIZES } from "./analysis.js";
import { FRANC, SOURCES, nearestYear } from "./years.js";

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace(".", ",") : "–");
const km = (m) => (m < 1000 ? `${m} m` : `${m / 1000} km`);
export const MODES = ["cel", "zavesa", "preliv", "lupa"];
export const DEFAULT_PREFS = { year: null, mode: "zavesa", mix: 0.5, split: 0.5, size: 1000, quality: "lahko", by: "posnetek", showStories: true, hideNew: true };

export function prefsOf(p) {
  const d = { ...DEFAULT_PREFS, ...(p && typeof p === "object" ? p : {}) };
  if (!MODES.includes(d.mode)) d.mode = DEFAULT_PREFS.mode;
  d.mix = Number.isFinite(+d.mix) ? Math.max(0, Math.min(1, +d.mix)) : 0.5;
  d.split = Number.isFinite(+d.split) ? Math.max(0.02, Math.min(0.98, +d.split)) : 0.5;
  if (!SIZES.includes(+d.size)) d.size = 1000; else d.size = +d.size;
  if (!["lahko", "zahtevno"].includes(d.quality)) d.quality = "lahko";
  if (!["pokrovnost", "posnetek"].includes(d.by)) d.by = DEFAULT_PREFS.by;
  d.showStories = d.showStories !== false;
  d.hideNew = d.hideNew !== false;
  return d;
}

export function createPanel(o) {
  const { where, t, keep } = o;
  const T = (k, v) => t(`casovni.${k}`, v);
  let years = o.years, P = prefsOf(keep.prefs()), busy = false, pending = null, last = null, cancelPick = null, form = null, err = "";
  const els = {};
  const btn = (text, onclick, { title = null, cls = "cts-btn", id = null } = {}) => h("button", { type: "button", class: cls, onclick, title, id }, text);
  // a slider sends many changes: the save and a new count of the square wait until it rests
  // only what this panel changed is saved (the map and 3D panels can both be open and share one keep: closing one must
  // not write its older copy of the other's choices)
  let saveT = 0, recountT = 0, dirty = {}, disposed = false;
  const flush = () => { clearTimeout(saveT); saveT = 0; if (Object.keys(dirty).length) { keep.setPrefs(dirty); dirty = {}; } steps?.note(); };
  const RECOUNT = ["year", "size", "quality", "by"];
  const set = (patch) => {
    P = prefsOf({ ...P, ...patch });
    Object.assign(dirty, patch);
    clearTimeout(saveT);
    saveT = setTimeout(flush, 400);
    o.apply(shown(P), year());
    paint();
    if (P.area && last && RECOUNT.some((k) => k in patch)) {
      clearTimeout(recountT);
      recountT = setTimeout(() => run(P.area), 600);
    }
  };
  // the counted square goes, and a count still on its way shows nothing any more
  let counts = 0;
  const clearChange = () => { counts++; pending = null; clearTimeout(recountT); last = null; err = ""; els.msg.textContent = ""; o.showChange(null); set({ area: null }); };
  // the square is what was found, not a choice; only what differs is set (and saved: two panels share one keep)
  const steps = o.steps?.({ get: () => Object.fromEntries(Object.keys(DEFAULT_PREFS).map((k) => [k, P[k]])), first: DEFAULT_PREFS,
    set: (x) => set(Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== P[k]))),
    clear: () => { stopPick(); clearChange(); }, isClear: () => !last && !err && !cancelPick && !P.area });
  const year = () => years[nearestYear(years, P.year)];
  // a way this view cannot show (🔍 Lupa saved on the map, then 3D opened) is shown as the curtain here, and kept
  const shown = (p) => (o.modes.includes(p.mode) ? p : { ...p, mode: o.modes.includes("zavesa") ? "zavesa" : o.modes[0] });

  // ------------------------------------------------------------------ the year and the way
  els.yearLabel = h("b", { class: "cts-year", id: "cts-year" });
  els.yearWarn = h("div", { class: "cts-warn", id: "cts-year-warn", hidden: true });
  els.slider = h("input", { type: "range", min: 0, max: years.length - 1, step: 1, id: "cts-slider", class: "cts-slider",
    oninput: () => set({ year: years[+els.slider.value].id }), onkeydown: (e) => e.stopPropagation() });
  els.ticks = h("div", { class: "cts-ticks" });
  els.modes = MODES.map((m) => [m, btn(T(`mode_${m}`), () => set({ mode: m }), { title: T(`mode_${m}_title`), id: `cts-mode-${m}` })]);
  els.mix = h("input", { type: "range", min: 0, max: 100, step: 1, class: "cts-slider", id: "cts-mix",
    oninput: () => set({ mix: +els.mix.value / 100 }), onkeydown: (e) => e.stopPropagation() });
  els.mixRow = h("div", { class: "cts-mixrow" }, h("span", {}, T("mix_old")), els.mix, h("span", {}, T("mix_now")));

  els.hideNew = h("input", { type: "checkbox", id: "cts-hide-new", onchange: () => set({ hideNew: els.hideNew.checked }) });

  // ------------------------------------------------------------------ Gozd in pozidava
  els.sizes = SIZES.map((s) => [s, btn(km(s), () => set({ size: s }), { id: `cts-size-${s}` })]);
  els.quality = ["lahko", "zahtevno"].map((q) => [q, btn(T(`q_${q}`), () => set({ quality: q }), { title: T(`q_${q}_title`) })]);
  els.by = h("select", { class: "cts-select", id: "cts-by", onchange: () => set({ by: els.by.value }) },
    h("option", { value: "posnetek" }, T("by_posnetek")), h("option", { value: "pokrovnost" }, T("by_pokrovnost")));
  els.byHint = h("div", {}, packHint(o.api, ["gurs_buildings"], () => { if (P.area && last) run(P.area); }));      // without its pack only the buildings of OSM count
  els.pickBtn = btn(T("pick"), () => startPick(), { cls: "cts-btn cts-main", id: "cts-pick", title: T("pick_title") });
  els.midBtn = btn(T("middle"), () => { stopPick(); const p = o.middle(); if (p) run(p); else o.toast(T("no_ground")); }, { id: "cts-middle" });
  els.clearBtn = btn(T("clear"), () => clearChange(), { id: "cts-clear" });
  els.msg = h("div", { class: "cts-msg", id: "cts-msg" });
  els.out = h("div", { class: "cts-out", id: "cts-out" });

  // ------------------------------------------------------------------ Zgodbe kraja
  els.storyCount = h("span", {});
  els.addStory = btn(T("story_add"), () => startStory(), { cls: "cts-btn cts-main", id: "cts-story-add", title: T("story_add_title") });
  els.showStories = h("input", { type: "checkbox", id: "cts-stories-show", onchange: () => set({ showStories: els.showStories.checked }) });
  els.form = h("div", { class: "cts-form", hidden: true });
  els.list = h("div", { class: "cts-list", id: "cts-list" });

  const section = (title, ...kids) => h("details", { class: "cts-sec", open: true }, h("summary", {}, title), ...kids);
  els.root = h("div", { class: `cts-panel cts-${where}`, id: "cts-panel" },
    h("div", { class: "cts-head" }, h("b", {}, T("title")), btn("✕", () => o.close?.(), { cls: "cts-btn cts-x", title: T("close"), id: "cts-close" })),
    h("div", { class: "m-panel-body" }, h("div", { class: "cts-row cts-yearrow" }, h("span", { class: "cts-lab" }, T("year")), els.yearLabel),
    els.slider, els.ticks, els.yearWarn,
    h("div", { class: "cts-franc", title: T("franc_title") }, T("franc_kataster", { years: FRANC.label })),
    h("div", { class: "cts-row" }, ...els.modes.map(([, b]) => b)),
    els.mixRow,
    h("div", { class: "cts-hint", id: "cts-hint" }),
    o.canHide ? h("label", { class: "cts-check", title: T("hide_new_title") }, els.hideNew, T("hide_new")) : null,
    section(T("change_title"),
      h("div", { class: "cts-row" }, h("span", { class: "cts-lab" }, T("size")), ...els.sizes.map(([, b]) => b)),
      h("div", { class: "cts-row" }, h("span", { class: "cts-lab" }, T("quality")), ...els.quality.map(([, b]) => b)),
      h("div", { class: "cts-row" }, h("span", { class: "cts-lab" }, T("by")), els.by),
      els.byHint,
      h("div", { class: "cts-row" }, els.pickBtn, els.midBtn, steps ? null : els.clearBtn),
      els.msg, els.out,
      h("div", { class: "cts-legend" },
        h("span", { class: "cts-sw loss" }), T("legend_loss"), h("span", { class: "cts-sw growth" }), T("legend_growth"),
        h("span", { class: "cts-sw built" }), T("legend_built")),
      h("p", { class: "cts-help" }, T("change_help"))),
    section([T("stories_title"), " ", els.storyCount],
      h("div", { class: "cts-row" }, els.addStory, h("label", { class: "cts-check" }, els.showStories, T("stories_show"))),
      els.form, els.list),
    h("details", { class: "cts-sec cts-sources" }, h("summary", {}, T("sources")),
      h("ul", {}, SOURCES.map((s) => h("li", {}, `${s.name} – ${s.licence}${s.by ? `, ${s.by}` : ""}`))),
      h("p", { class: "cts-help" }, T("sources_note")))),
  );

  // ------------------------------------------------------------------ picking a square
  function stopPick() {
    if (form?.picking) { form = null; els.addStory.classList.remove("on"); renderForm(); }      // a story that waited for its place
    if (cancelPick) { const c = cancelPick; cancelPick = null; c(); }
    els.pickBtn.classList.remove("on");
    if (!form) els.msg.textContent = err;
  }
  function startPick() {
    const story = form?.picking;
    if (cancelPick) { stopPick(); if (!story) return; }          // pressed again: no square after all; a waiting story only makes room
    els.pickBtn.classList.add("on");
    els.msg.textContent = T("pick_hint");
    cancelPick = o.pick((p) => { cancelPick = null; els.pickBtn.classList.remove("on"); if (p) run(p); else els.msg.textContent = ""; });
  }

  async function run({ E, N }) {
    if (busy) { pending = { E, N }; return null; }       // asked again while counting: once more when this one is done
    busy = true; err = "";
    const mine = counts;
    els.msg.textContent = T("counting");
    paint();
    try {
      const a = await analyse({ E, N, size: P.size, quality: P.quality, year: year(), by: P.by });
      if (disposed || mine !== counts) return null;              // the panel was closed or cleared meanwhile: nothing to show
      last = a;
      o.showChange(last);
      P = prefsOf({ ...P, area: { E: Math.round(E), N: Math.round(N) } });
      keep.setPrefs({ area: P.area });
      els.msg.textContent = "";
      return last;
    } catch (e) {
      if (disposed || mine !== counts) return null;
      err = e?.code === "offline" ? T("offline") : e?.code === "outside" ? T("outside") : /no photo here/.test(e?.message) ? T("no_photo", { year: year().label }) : T("count_failed", { msg: e?.message || e });
      els.msg.textContent = err;
      return null;
    } finally {
      busy = false;
      paint();
      steps?.note();
      if (pending && !disposed) { const p = pending; pending = null; setTimeout(() => run(p), 0); }
    }
  }

  function outTable(a) {
    const r = a.result, row = (k, b, n) => h("tr", {}, h("td", {}, T(`cls_${k}`)), h("td", {}, `${fmt(b)} ha`), h("td", {}, `${fmt(n)} ha`));
    const pct = (b, n) => (b > 0 ? Math.round(((n - b) / b) * 100) : null);
    const forest = pct(r.before.gozd, r.after.gozd);
    return [
      h("div", { class: "cts-big" }, T("square", { s: km(a.box.s), E: a.box.e0, N: a.box.n0 })),
      h("table", { class: "cts-table" },
        h("tr", {}, h("th", {}), h("th", {}, a.year.label), h("th", {}, T(a.by === "posnetek" ? "now_photo" : "now_map"))),
        row("gozd", r.before.gozd, r.after.gozd), row("pozidano", r.before.pozidano, r.after.pozidano),
        row("odprto", r.before.odprto, r.after.odprto), row("voda", r.before.voda, r.after.voda)),
      r.covered < 0.99 ? h("div", { class: "cts-warn", id: "cts-covered" }, T("covered", { p: Math.max(1, Math.round(r.covered * 100)) })) : null,
      a.noBuildings ? h("div", { class: "cts-warn", id: "cts-nobuildings" }, T("no_buildings")) : null,
      forest === null ? null : h("div", {}, T(forest === 0 ? "forest_same" : forest > 0 ? "forest_more" : "forest_less", { p: Math.abs(forest) })),
      h("div", { class: "cts-chg" },
        h("span", { class: "cts-sw loss" }), T("chg_loss", { ha: fmt(r.change.loss) }), " ",
        h("span", { class: "cts-sw growth" }), T("chg_growth", { ha: fmt(r.change.growth) }), " ",
        h("span", { class: "cts-sw built" }), T("chg_built", { ha: fmt(r.change.built) })),
      r.afterPhoto && a.by !== "posnetek" ? h("div", { class: "cts-muted" }, T("photo_too", { ha: fmt(r.afterPhoto.gozd) })) : null,
      r.gray ? h("div", { class: "cts-muted" }, T("gray")) : null,
      h("div", { class: "cts-warn" }, T("estimate")),
    ];
  }

  // ------------------------------------------------------------------ stories
  function startStory(edit = null) {
    stopPick();
    const go = (p) => openForm(p, edit);
    if (edit) { go({ E: edit.E, N: edit.N }); return; }
    els.msg.textContent = "";
    els.addStory.classList.add("on");
    form = { picking: true };
    renderForm();
    cancelPick = o.pick((p) => { cancelPick = null; els.addStory.classList.remove("on"); if (p) go(p); else { form = null; renderForm(); } });
  }
  function openForm(p, edit) {
    form = { E: p.E, N: p.N, edit };
    renderForm();
    els.formTitle?.focus();
  }
  function renderForm() {
    clear(els.form);
    els.form.hidden = !form;
    if (!form) return;
    if (form.picking) { els.form.append(h("div", { class: "cts-msg" }, T("story_pick"))); return; }
    const stop = (e) => e.stopPropagation();
    els.formTitle = h("input", { type: "text", maxlength: 80, class: "cts-in", id: "cts-story-title", placeholder: T("story_title_ph"), onkeydown: stop, onkeyup: stop, value: form.edit?.title || "" });
    els.formYear = h("input", { type: "text", inputmode: "numeric", maxlength: 4, class: "cts-in cts-in-year", id: "cts-story-year", placeholder: T("story_year_ph"), onkeydown: stop, onkeyup: stop, value: form.edit?.year ?? "" });
    els.formText = h("textarea", { maxlength: 2000, rows: 4, class: "cts-in", id: "cts-story-text", placeholder: T("story_text_ph"), onkeydown: stop, onkeyup: stop });
    els.formText.value = form.edit?.text || "";
    const save = async () => {
      const x = { E: form.E, N: form.N, title: els.formTitle.value, year: els.formYear.value.trim(), text: els.formText.value };
      if (!x.title.trim()) { els.formTitle.focus(); o.toast(T("story_need_title")); return; }
      const ok = form.edit ? await keep.updateStory(form.edit.id, x) : await keep.addStory(x);
      if (!ok) { o.toast(T("story_not_saved")); return; }
      form = null;
      renderForm();
      paint();
    };
    els.form.append(
      h("div", { class: "cts-muted" }, T("story_where", { E: Math.round(form.E), N: Math.round(form.N) })),
      els.formTitle, els.formYear, els.formText,
      h("div", { class: "cts-row" }, btn(T("save"), save, { cls: "cts-btn cts-main", id: "cts-story-save" }),
        btn(T("cancel"), () => { form = null; renderForm(); }, { id: "cts-story-cancel" })));
  }
  function renderStories() {
    const list = keep.stories().sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.made - b.made);
    els.storyCount.textContent = `(${list.length})`;
    clear(els.list);
    if (!list.length) { els.list.append(h("div", { class: "cts-muted" }, T("stories_none"))); return; }
    for (const s of list) {
      els.list.append(h("div", { class: "cts-story" },
        h("div", { class: "cts-story-t", title: s.text || "" }, s.year ? `${s.year} · ${s.title}` : s.title),
        btn("➜", () => o.goTo(s), { title: T("story_go") }),
        btn("✏", () => startStory(s), { title: T("story_edit") }),
        btn("🗑", async () => { if (globalThis.confirm?.(T("story_remove_q", { title: s.title })) === false) return; if (!(await keep.removeStory(s.id))) o.toast(T("story_not_removed")); }, { title: T("story_remove") })));
    }
  }

  // ------------------------------------------------------------------ can the year's photo be had now?
  // One small map tile of the year over Ljubljana (z 12) through the app's proxy (cached there): when GURS does not answer
  // (no internet, or its server refuses) the panel says so, instead of a curtain that shows today on both sides.
  // a failed answer is asked again after a minute (at the next paint), never in a loop
  const probed = new Map();                                     // id -> "asking" | true | false
  const again = new Set();                                      // the waiting minutes, ended with the panel
  function yearWarn(y) {
    if (!probed.has(y.id)) {
      probed.set(y.id, "asking");
      fetch(`/api/layers/tile/${encodeURIComponent(y.id)}/12/2213/1456`).then((r) => r.status < 500, () => false).then((ok) => {
        if (disposed) return;
        probed.set(y.id, ok);
        if (!ok) { const t = setTimeout(() => { again.delete(t); if (probed.get(y.id) === false) probed.delete(y.id); }, 60000); again.add(t); }
        paint();
      });
    }
    const ok = probed.get(y.id);
    els.yearWarn.hidden = ok !== false;
    els.yearWarn.textContent = ok === false ? T("year_missing", { year: y.label }) : "";
  }

  // ------------------------------------------------------------------ painting
  function paint() {
    const i = nearestYear(years, P.year), y = years[i];
    els.slider.max = String(years.length - 1);
    els.slider.value = String(i);
    els.yearLabel.textContent = y.label;
    yearWarn(y);
    clear(els.ticks);
    els.ticks.append(h("span", { class: "cts-tick off", title: T("franc_title") }, "1818"),
      ...years.map((x, k) => h("span", { class: k === i ? "cts-tick on" : "cts-tick", onclick: () => set({ year: x.id }) }, String(x.from))));
    const mode = shown(P).mode;
    for (const [m, b] of els.modes) {
      b.classList.toggle("on", mode === m);
      b.disabled = !o.modes.includes(m);
      if (b.disabled) b.title = T(`mode_${m}_no_${where}`);
    }
    els.mix.value = String(Math.round(P.mix * 100));
    els.mixRow.hidden = mode !== "preliv";
    const hint = { zavesa: "hint_zavesa", preliv: "hint_preliv", lupa: "hint_lupa", cel: "hint_cel" }[mode];
    els.root.querySelector("#cts-hint").textContent = T(hint, { year: y.label });
    for (const [s, b] of els.sizes) b.classList.toggle("on", P.size === s);
    for (const [q, b] of els.quality) b.classList.toggle("on", P.quality === q);
    els.by.value = P.by;
    els.byHint.hidden = P.by !== "pokrovnost";
    els.pickBtn.disabled = els.midBtn.disabled = busy;
    clear(els.out);
    els.out.hidden = !last;
    if (last) els.out.append(...outTable(last).filter(Boolean));
    els.showStories.checked = P.showStories;
    els.hideNew.checked = P.hideNew;
    renderStories();
  }

  const off = keep.onChange((what) => { if (what === "stories") renderStories(); });
  paint();
  o.apply(shown(P), year());
  steps?.into(els.root);
  if (P.area && Number.isFinite(P.area.E)) run(P.area);          // the last square comes back

  return {
    el: els.root, paint, analyse: run, set,
    prefs: () => ({ ...P }),
    setYears(list) { if (list?.length) { years = list; paint(); o.apply(shown(P), year()); } },
    state: () => ({ prefs: { ...P }, busy, last: last && { box: last.box, by: last.by, year: last.year, result: last.result }, err, stories: keep.stories().length, form: !!form }),
    dispose() {
      disposed = true; pending = null;
      stopPick(); off(); clearTimeout(recountT);
      for (const t of again) clearTimeout(t);
      again.clear();
      flush();                                                    // a change still waiting is saved now
    },
  };
}
