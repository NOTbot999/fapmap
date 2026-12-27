// The switch of a mod or a collection, the same in 🧩 Modi (web/library/view.js) and in the window Modi of the map and
// Slovenija 3D (collections.js).
//
// Contract:
//   await switchMod(api, {id, type, members?}, on, {rows, saved?}) -> {rec, switched: [the members of a library's collection that were switched with it], done}
//        or null: the person kept the work that would be lost; throws when the server refuses.
//        rows: all rows of 🧩 Modi (which mods stop with it: modsets.js stopsWith); saved(rec): called as soon as it is stored
//   await loseWork([{id, enabled}]) -> [ids agreed to] or null    work that is saved nowhere would go with the mod (its own unsaved(), extensions.js): asked before
//   await follow(changes, sure?) -> {on, off, kept}    after any change the page follows (modsChanged). A mod with unsaved work that nobody was asked about
//        (another name of a file, one that is replaced, a member of a collection) goes on and is asked about now, once; sure: the ids loseWork gave back
//   await allModsOff(api) -> how many, or null (the person kept unsaved work)    »Izklopi vse mode« of 📋 Vklopljeno (shell/legend.js); they stay installed

import { loadExtensions, modsChanged, syncMods, unsavedBy } from "./extensions.js";
import { membersOf, stopsWith } from "./modsets.js";
import { t } from "./texts.js";

export async function loseWork(changes) {
  const list = await unsavedBy(changes);
  const go = !list.length || window.confirm(`${t("modi.unsaved_confirm")}\n\n${list.map((x) => `${x.name || x.id}: ${x.text}`).join("\n")}`);
  return go ? list.map((x) => x.id) : null;
}

const refused = new Set();
export async function follow(changes, sure = []) {
  const done = await modsChanged(changes, { asked: sure });
  const open = done.kept.filter((id) => !refused.has(id));
  if (!open.length) return done;
  const yes = await loseWork(open.map((id) => ({ id, enabled: false })));
  if (!yes) { for (const id of open) refused.add(id); return done; }
  const more = await syncMods({ asked: yes });
  return { on: [...done.on, ...more.on], off: [...done.off, ...more.off], kept: more.kept };
}

export async function switchMod(api, it, on, { rows, saved = () => {} }) {
  const all = (on ? [it.id, ...membersOf(it)] : stopsWith(rows, it)).map((id) => ({ id, enabled: on }));
  const sure = await loseWork(all);
  if (!sure) return null;
  const rec = await api.put(`/api/workshop/installed/${encodeURIComponent(it.id)}`, { enabled: on });
  saved(rec);
  const switched = rec.members_switched || [];
  const done = await follow([{ id: it.id, version: rec.version, enabled: on, type: rec.type },
    ...switched.map((m) => ({ id: m.id, version: m.version, enabled: m.enabled, type: m.type }))], sure);
  return { rec, switched, done };
}

export async function allModsOff(api) {
  const sure = await loseWork((await loadExtensions()).map((e) => ({ id: e.id, enabled: false })));
  if (!sure) return null;
  const r = await api.post("/api/workshop/all", { enabled: false });
  await follow(r.switched.map((m) => ({ id: m.id, version: m.version, enabled: m.enabled, type: m.type })), sure);
  return r.switched.length;
}
