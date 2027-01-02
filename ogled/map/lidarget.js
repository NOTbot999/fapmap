// »📥 Prenesi lidar za ta del« inside another panel: which 1 km sheets are missing, how big they are, the download with its progress and stop.
// The download is the one of the section »📥 Lidar 0,5 m (CLSS)« (clss.js) when its mod is on; without that mod (»Lidar: svoj in podrobni«:
// off or removed) it is asked for and followed here. Used by the mod Drevesa.
//
// Contract: createLidarGet(ctx, {id, name, isOpen(), onLidar()}) -> {el, absent, offer(want | null), resume(), stop()}
//   el: put it in the panel (buttons #<id>-plan, -start, -no, -stop); name: how the downloaded area is called in the lidar panel
//   offer({missing: ["x_y"…], side, e, n}): shows the button; at most side × side km at once, nearest to (e, n) first; null = nothing is missing
//   absent: Set of the sheets GURS has no lidar for (abroad, at sea), found out when they are asked for: leave them out of missing
//   onLidar(): the downloaded sheets have changed (also by another panel): read them again; also when only absent has grown
//   resume(): when the panel opens (a download may be running from before)   stop(): when it closes

import { h, clear } from "/shell/dom.js";
import { failed } from "./panel.js";
import { pickSheets, sizeText } from "./clssarea.js";

export function createLidarGet(ctx, { id, name, isOpen, onLidar }) {
  const { t, api, bus, view } = ctx, T = (k, v) => t(`map.lidar.get_${k}`, v);
  const el = h("div", { id: `${id}-get` }), absent = new Set();
  let asked = 0, running = null, poll = null, own = false, open = "";          // open: what the plan on the screen is for
  const btn = (k, label, fn, tip, more = "") => h("button", { type: "button", class: `m-btn ${more}`, id: `${id}-${k}`, title: tip, onclick: fn }, label);
  const warn = (text) => h("div", { class: "m-clss-warn" }, text), note = (text) => h("div", { class: "muted" }, text);

  const of = (want) => `${want.side} ${want.missing.join()}`;
  function offer(want) {
    if (running || (want && open === of(want))) return;     // the user is reading the plan for just this
    asked++; open = "";
    clear(el);
    if (want) el.append(h("div", { class: "m-row" }, btn("plan", T("button"), () => ask(want), T("tip"))));
  }
  async function ask(want) {
    const mine = ++asked, { keys, area } = pickSheets(want.missing, want.side, want.e, want.n);
    let plan;
    open = of(want);
    clear(el).append(note(T("asking")));
    try { plan = (await api.post("/api/lidar/clss/plan", { area, ndmp: true })).plan; } catch (e) {
      if (e.status !== 400) { if (mine === asked) open = "", clear(el).append(warn(T("failed", { error: e.message }))); return; }
      plan = { missing: 0 };                               // 400: abroad or at sea
    }
    if (mine !== asked) return;                            // the map was moved meanwhile
    if (!plan.missing) {                                   // there is no lidar for these sheets: on to the next ones
      for (const k of keys) absent.add(k);
      const missing = want.missing.filter((k) => !absent.has(k));
      if (missing.length) await ask({ ...want, missing }); else { open = ""; clear(el); onLidar(); }
      return;
    }
    clear(el).append(h("div", { class: "m-clss-box" }, h("div", {}, T("plan", { n: plan.missing, down: sizeText(plan.download_mb), disk: sizeText(plan.disk_mb) })),
      plan.survey?.length ? note(T("survey", { d: plan.survey.join(", ") })) : "", plan.fits ? "" : warn(T("full")),
      h("div", { class: "m-row" }, plan.fits ? btn("start", T("start"), () => download(area), T("start"), "primary") : "", btn("no", T("cancel"), () => { open = ""; offer(want); }, T("cancel")))));
  }
  async function download(area) {
    open = "";
    const core = view.panels.get("lidar");
    if (core?.clss) { if (await core.clss.download(area, { name, ndmp: true })) watch(); else onLidar(); return; }          // it says itself why not
    try { running = (await api.post("/api/lidar/clss/download", { area, ndmp: true, name })).job; } catch (e) {
      await onLidar();
      if (isOpen()) el.prepend(warn(T("failed", { error: e.message })));
      return;
    }
    own = true;
    watch();
  }
  async function watch() {
    clearTimeout(poll);
    const j = (await api.get("/api/lidar/clss/download").catch(() => ({ job: running }))).job;
    running = j?.running ? j : null;
    if (running) {
      if (!isOpen() && !own) return;                       // nobody else would say that the terrain has changed
      clear(el).append(h("progress", { max: 1, style: "width:100%", value: j.bytes_total ? Math.min(1, j.bytes / j.bytes_total) : 0 }), note(T("loading", { mb: sizeText(j.bytes / 1048576), of: sizeText(j.bytes_total / 1048576) })),
        btn("stop", T("stop"), () => api.post("/api/lidar/clss/download/cancel", {}).catch(failed(ctx)), T("stop")));
      poll = setTimeout(watch, 1000);
      return;
    }
    clear(el);
    if (own) { own = false; bus?.emit("lidar:uploads", { version: Date.now() }); }          // Slovenija 3D reads the new sheets
    await onLidar();
    if (j?.error && isOpen()) el.prepend(warn(T("failed", { error: j.error })));
  }
  bus?.on("lidar:uploads", () => { if (isOpen() && !running) onLidar(); });
  return {
    el, absent, offer,
    async resume() { const j = (await api.get("/api/lidar/clss/download").catch(() => null))?.job; if (j?.running || running) watch(); },
    stop() { asked++; open = ""; clearTimeout(poll); },
  };
}
