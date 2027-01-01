// »Opravila in meritve«: the window on the map with two sides. Opravila: tasks on a place or on a drawn item, kept in /api/store/opravila-meritve/tasks.
// Meritve: the table of the lines and areas of ✏ Risanje; it follows the drawing.
//
// Contract: make(M) -> {open({tab}), close(), cmd: {open({tab}), add({coords})}, state()}      state() for the tests: {tab, tasks, open, rows, sums}
import { fmtArea, fmtLen, pathLength, polygonArea } from "/map/panel.js";
import { createKeep } from "/shared/keep.js";
import { btn, row, note, choice, gently, saveFile, h, clear } from "/shared/modkit.js";
import { GROUPS, byLayer, csv, dayOf, dayText, daysTo, groupOf, nearestItem, placeOf, rowsOf, sorted, sums } from "../model.js";

const COLOUR = { over: "#dc2626", today: "#f59e0b", week: "#2563eb", later: "#0891b2", free: "#6b7280", done: "#16a34a" }, MAX = 1000, STEP = 200;
const ICON = { line: "〰️", area: "⬠", circle: "⭕" };

export function make(M) {
  const { T, layer, host } = M, { L, map, api, view } = host, keep = createKeep({ api, id: "opravila-meritve", key: "tasks" });
  let live = true, tab = "tasks", tasks = [], sel = null, old = false, draw = null, off = null, only = "", many = STEP;
  M.gone(() => { live = false; off?.(); later.off(); });
  const pins = L.layerGroup().addTo(layer), tabs = h("div", {}), tasksEl = h("div", {}), rowsEl = h("div", {}), later = gently(tasksEl, () => paint());
  M.body.append(tabs, tasksEl, rowsEl);
  const today = () => dayOf(new Date());
  const listOf = (d) => (Array.isArray(d?.tasks) ? d.tasks.filter((x) => x && typeof x.id === "string" && typeof x.text === "string") : []);
  const doc = () => draw?.doc || { layers: [], features: [] };

  async function change(fn) {
    const ok = await keep.update((d) => { const l = fn(listOf(d)); tasks = l; return { ...d, tasks: l }; });
    if (!live) return ok;
    if (!ok) M.say(T("not_saved"), true);
    later();
    return ok;
  }
  const edit = (id, part) => change((l) => l.map((x) => (x.id === id ? { ...x, ...part } : x)));

  // ------------------------------------------------------------------ a new task
  async function put([lat, lon], f) {
    if (tasks.length >= MAX) { M.say(T("too_many", { n: MAX }), true); return; }
    const x = { id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: f?.name ? T("task_on", { name: f.name }) : T("task_new"), due: "", done: 0, lat: +lat.toFixed(6), lon: +lon.toFixed(6), on: f ? { id: f.id, name: f.name || "" } : null, note: "" };
    sel = x.id; tab = "tasks";
    if (await change((l) => [...l, x]) && live) { later.now(); M.say(T("write")); const t = tasksEl.querySelector("[data-text]"); t?.focus(); t?.select(); }
  }
  async function pick() {
    const at = await M.pick(T("click"));
    if (!at || !live) return;
    const px = (p) => { const q = map.latLngToContainerPoint(p); return [q.x, q.y]; }, f = nearestItem(doc(), px(at), px);
    put(f ? placeOf(f) : at, f);
  }
  async function add({ coords } = {}) {
    await open({ tab: "tasks" });
    if (!live || !coords?.length) return;
    const same = JSON.stringify(coords), f = doc().features.find((x) => ["line", "area"].includes(x.type) && JSON.stringify(x.coords) === same);
    put(placeOf(f || { type: "line", coords }), f);
  }

  // ------------------------------------------------------------------ the two sides
  function whenText(x) {
    if (x.done) return T("done_on", { day: dayText(dayOf(new Date(x.done))) });
    if (!dayText(x.due)) return T("no_day");
    const n = daysTo(x.due, today());
    return `${dayText(x.due)} · ${n < 0 ? T("days_over", { n: -n }) : n === 0 ? T("is_today") : T("days_to", { n })}`;
  }
  function paintTasks() {
    const now = today(), all = sorted(tasks, now), open = all.filter((x) => !x.done), done = all.filter((x) => x.done);
    const line = (x) => {
      const on = x.id === sel, g = groupOf(x, now), box = h("input", { type: "checkbox", "aria-label": T("is_done"), onchange: () => edit(x.id, { done: box.checked ? Date.now() : 0 }) });
      box.checked = !!x.done;
      const head = h("div", { class: `mk-item${on ? " on" : ""}`, dataset: { task: x.id }, style: `border-left:4px solid ${COLOUR[g]}` }, box,
        h("button", { type: "button", "aria-expanded": String(on), style: "all:unset;cursor:pointer;flex:1;min-width:0", onclick: () => { sel = on ? null : x.id; paint(); if (sel) map.setView([x.lat, x.lon], Math.max(map.getZoom(), 15)); } }, h("b", { style: x.done ? "text-decoration:line-through" : "" }, x.text), h("small", {}, [whenText(x), x.on?.name].filter(Boolean).join(" · "))));
      if (!on) return head;
      const text = h("input", { type: "text", value: x.text, maxlength: 200, dataset: { text: "1" }, "aria-label": T("what_to_do"), style: "width:100%;box-sizing:border-box", onchange: () => { if (text.value.trim()) edit(x.id, { text: text.value.trim() }); } });
      const due = h("input", { type: "date", value: x.due, "aria-label": T("day"), id: "op-due", min: "1900-01-01", max: "2999-12-31", onblur: () => keepDue(), onkeydown: (e) => { if (e.key === "Enter") due.blur(); } });
      const keepDue = () => { if (due.value !== x.due && due.validity.valid) edit(x.id, { due: due.value }); };      // when it is left: while it is typed the year is 2, 20, 202
      const more = h("textarea", { rows: 2, maxlength: 2000, placeholder: T("note"), "aria-label": T("note"), style: "width:100%;box-sizing:border-box", onchange: () => edit(x.id, { note: more.value }) });
      more.value = x.note || "";
      return h("div", { style: "margin-bottom:10px" }, head, text, row(h("span", {}, T("day")), due, x.due ? btn(T("no_day_set"), () => edit(x.id, { due: "" })) : null), more, row(btn(T("remove"), () => { if (confirm(T("remove_ask", { text: x.text }))) change((l) => l.filter((q) => q.id !== x.id)); }, { id: "op-remove" })));
    };
    clear(tasksEl).append(row(btn(T("add"), pick, { primary: true, id: "op-add" }), btn(T("excel"), tasksFile, { id: "op-tasks-file", disabled: !tasks.length })), ...(tasks.length ? [] : [note(T(keep.ok() ? "empty" : "not_read"))]),
      ...GROUPS.slice(0, -1).flatMap((g) => { const l = open.filter((x) => groupOf(x, now) === g); return l.length ? [h("div", { style: `margin-top:8px;font-weight:650;color:${g === "over" ? "#fca5a5" : "inherit"}` }, T(`g_${g}`)), ...l.map(line)] : []; }),
      ...(done.length ? [h("details", { open: old || done.some((x) => x.id === sel) ? true : null, ontoggle: (e) => { old = e.target.open; } }, h("summary", {}, T("g_done", { n: done.length })), ...done.slice(0, 100).map(line))] : []));
  }
  const shownRows = () => { const l = rowsOf(doc(), { length: pathLength, area: polygonArea }); return only ? l.filter((r) => r.layer === only) : l; };
  function paintRows() {
    const all = rowsOf(doc(), { length: pathLength, area: polygonArea }), layers = [...new Set(all.map((r) => r.layer))];
    if (only && !layers.includes(only)) only = "";
    const l = shownRows(), s = sums(l), go = (r) => { const f = doc().features.find((x) => x.id === r.id); if (f && f.type !== "circle") map.fitBounds(L.latLngBounds(f.coords), { maxZoom: 17, paddingTopLeft: [400, 40], paddingBottomRight: [40, 40] }); else map.setView(r.at, Math.max(map.getZoom(), 15)); };
    clear(rowsEl).append(...(layers.length > 1 ? [choice([["", T("all_layers")], ...layers.map((x) => [x, x])], only, (v) => { only = v; many = STEP; paint(); }, T("layer"))] : []),
      ...(l.length ? [h("table", { class: "mk-table", id: "op-rows" }, h("tr", {}, [T("name"), T("length"), T("area")].map((c) => h("th", {}, c))),
        ...l.slice(0, many).map((r) => h("tr", { tabindex: 0, role: "button", onclick: () => go(r), onkeydown: (e) => { if (e.key === "Enter") go(r); } }, h("td", {}, `${ICON[r.kind]} ${r.name || T(`k_${r.kind}`)}`), h("td", {}, fmtLen(r.len)), h("td", {}, r.area == null ? "" : fmtArea(r.area)))),
        h("tr", { id: "op-sum", style: "font-weight:700;border-top:2px solid currentColor" }, h("td", {}, T("sum", { n: s.n })), h("td", {}, s.len ? fmtLen(s.len) : ""), h("td", {}, s.area ? fmtArea(s.area) : ""))),
      ...(l.length > many ? [row(btn(T("more", { n: l.length - many }), () => { many += STEP; paint(); }))] : []),
      ...(!only && layers.length > 1 ? [h("details", {}, h("summary", {}, T("by_layer")), h("table", { class: "mk-table" }, ...byLayer(l).map((x) => h("tr", {}, h("td", {}, `${x.layer} (${x.n})`), h("td", {}, x.len ? fmtLen(x.len) : ""), h("td", {}, x.area ? fmtArea(x.area) : "")))))] : []),
      note(T("sum_note")), row(btn(T("excel"), rowsFile, { id: "op-rows-file", primary: true }))] : [note(T("no_rows"))]));
  }
  function paint() {
    clear(tabs).append(row(...["tasks", "rows"].map((k) => btn(T(`tab_${k}`), () => { tab = k; paint(); }, { primary: tab === k, id: `op-tab-${k}` }))));
    tasksEl.hidden = tab !== "tasks"; rowsEl.hidden = tab !== "rows";
    if (tab === "tasks") paintTasks(); else paintRows();
    pins.clearLayers();
    for (const x of tasks) if (!x.done || x.id === sel) L.circleMarker([x.lat, x.lon], { radius: x.id === sel ? 11 : 8, color: "#fff", weight: 2, fillColor: COLOUR[groupOf(x, today())], fillOpacity: 0.95 }).bindTooltip(`☑ ${x.text}`).on("click", (e) => { if (M.isPicking() || view.toolActive()) return; L.DomEvent.stop(e); sel = x.id; tab = "tasks"; paint(); }).addTo(pins);
  }

  const r2 = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d, name = (what) => `${what} ${today()}.csv`;
  function rowsFile() {
    const l = shownRows(), s = sums(l);
    saveFile(name(T("file_rows")), csv([T("name"), T("layer"), T("kind"), T("c_len"), T("c_area"), T("c_ha"), T("c_lat"), T("c_lon")],
      [...l.map((r) => [r.name, r.layer, T(`k_${r.kind}`), r2(r.len), r.area == null ? "" : r2(r.area), r.area == null ? "" : r2(r.area / 10000, 4), r2(r.at[0], 6), r2(r.at[1], 6)]), [T("sum", { n: s.n }), "", "", r2(s.len), r2(s.area), r2(s.area / 10000, 4)]]), "text/csv;charset=utf-8");
    M.say(T("saved_file"));
  }
  function tasksFile() {
    saveFile(name(T("file_tasks")), csv([T("task"), T("day"), T("state"), T("on"), T("note"), T("c_lat"), T("c_lon")],
      sorted(tasks, today()).map((x) => [x.text, dayText(x.due), T(x.done ? "is_done" : "is_open"), x.on?.name || "", x.note || "", x.lat, x.lon])), "text/csv;charset=utf-8");
    M.say(T("saved_file"));
  }

  let soon = 0;
  async function open({ tab: want } = {}) {
    if (want) tab = want;
    await M.ready(Promise.all([keep.load().then((d) => { tasks = listOf(d); }), view.ensurePanel("draw").then(async (p) => { if (!live) return; draw = p; await p.ready; if (live) off ||= p.onChange(() => { clearTimeout(soon); soon = setTimeout(() => { if (live && tab === "rows") paint(); }, 200); }); })]));
    if (live) paint();
  }
  return {
    open: (o) => open(o), close: () => { clearTimeout(soon); },
    clear: () => { sel = null; only = ""; many = STEP; old = false; M.say(); paint(); }, isClear: () => !sel && !only,
    cmd: { open: (a) => { open(a); }, add: (a) => { add(a); } },
    state: () => ({ tab, tasks: tasks.length, open: tasks.filter((x) => !x.done).length, rows: shownRows().length, sums: sums(shownRows()) }),
  };
}
