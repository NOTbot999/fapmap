// The line of a mod with terrain in 🧩 Modi: how much of its big files is here, and the buttons Prenesi, Ustavi, Nadaljuj, Izbriši.
//
// Contract:
//   terrainRow(id, {t, say, fail}) -> element (it follows the download by itself while it is on the page)
//   terrainSum(ids, {t}) -> element    the line of their modpack: how many of the parts are here
//   dataHere(id) -> bytes of its files on the disk that would go with the mod (0: none, or its terrain is in the app)

import { h, clear } from "../shell/dom.js";
import { eta, gb, hiddenNote, onPacks, packDo, packsNow, readPacks, sumOf } from "../shared/terrainpacks.js";
import { t as text } from "../shared/texts.js";

export function dataHere(id) {
  const r = packsNow()?.items?.[id];
  return r && !["app", "own"].includes(r.state) ? r.done : 0;
}

function left(t, s) {
  if (s === null) return "";
  return ` · ${s < 90 ? t("terrain.left_s", { n: Math.max(1, s) }) : s < 5400 ? t("terrain.left_min", { n: Math.round(s / 60) }) : t("terrain.left_h", { n: (s / 3600).toFixed(1).replace(".", ",") })}`;
}

// it goes with its row: the row was on the page and is not any more
function following(box, paint) {
  let seen = false;
  const off = onPacks((s) => { if (box.isConnected) seen = true; else if (seen) { off(); return; } paint(s); });
  paint(packsNow());
}

export function terrainSum(ids, { t }) {
  const box = h("div", { class: "l-ter small", dataset: { terrainSum: "" }, role: "status" });
  following(box, (all) => {
    const s = sumOf(all?.items, ids);
    box.hidden = !s.all;
    box.textContent = t(s.n === s.all ? "terrain.sum_all" : "terrain.sum", { n: s.n, all: s.all, size: gb(s.bytes) });
  });
  if (!packsNow()) readPacks();
  return box;
}

export function terrainRow(id, { t, say, fail }) {
  const box = h("div", { class: "l-ter small", dataset: { terrain: id }, onclick: (e) => e.stopPropagation() });
  let key = "", bar = null, line = null;
  const act = (what, label, cls = "") => h("button", { type: "button", class: `b-btn small ${cls}`, dataset: { ter: what }, onclick: async (e) => {
    if (what === "drop" && !window.confirm(t("terrain.drop_sure", { size: gb(packsNow()?.items?.[id]?.done || 0) }))) return;
    e.target.disabled = true;
    try {
      const r = await packDo(id, what);
      if (what === "drop") say(t(r.freed ? "terrain.dropped" : "terrain.kept", { size: gb(r.freed || 0) }), "ok");
    } catch (err) { fail(err); e.target.disabled = false; }
  } }, label);

  function paint(all) {
    const r = all?.items?.[id];
    box.hidden = !r;
    if (!r) return;
    const runs = ["wait", "get", "check"].includes(r.state), now = `${r.state}/${r.error}/${r.lying}/${all.online}`;
    const hidden = hiddenNote(all, id, text);                       // a finer terrain is drawn, or the person's own that does not follow the switches
    const words = r.state === "own" ? ["✔", hidden, t("terrain.own")].filter(Boolean).join(" ") : [r.state === "app" ? t("terrain.app") : r.state === "have" ? t("terrain.have", { size: gb(r.total) })
      : r.state === "wait" ? t("terrain.wait") : r.state === "check" ? t("terrain.check", { done: gb(r.done), total: gb(r.total) })
        : r.state === "get" ? t("terrain.get", { done: gb(r.done), total: gb(r.total) }) + (r.speed ? ` · ${gb(r.speed)}/s${left(t, eta(r))}` : "")
          : r.state === "part" ? t("terrain.part", { done: gb(r.done), total: gb(r.total) }) : t("terrain.none", { size: gb(r.total) }), hidden].filter(Boolean).join(" ");
    if (now !== key) {                                     // else only the numbers move: the buttons stay under the mouse
      key = now;
      line = h("span", { class: "l-ter-text", role: runs ? null : "status" });
      bar = runs || r.state === "part" ? h("progress", { class: "l-progress", max: "1000" }) : null;
      const can = all.online || r.lying;
      const buttons = runs ? [act("stop", t("terrain.stop"))]
        : r.state === "have" ? [act("drop", t("terrain.drop"))]
          : r.state === "none" || r.state === "part" ? [act("get", can ? t(r.state === "part" && all.online ? "terrain.go_on" : all.online ? "terrain.fetch" : "terrain.take") : t("terrain.look"), can ? "primary" : ""),
            r.done ? act("drop", t("terrain.drop")) : null] : [];
      clear(box).append(h("div", { class: "l-ter-line" }, ...[bar, line, ...buttons].filter(Boolean)));
      if (r.error) box.append(h("div", { class: "l-offline small" }, r.error));
      else if (!can && (r.state === "none" || r.state === "part")) box.append(h("div", { class: "muted" }, t("terrain.by_hand", { folder: all.folder })));
    }
    line.textContent = words;
    if (bar) bar.value = String(Math.round((r.done / Math.max(1, r.total)) * 1000));
  }
  following(box, paint);
  if (!packsNow()?.items?.[id]) readPacks();
  return box;
}
