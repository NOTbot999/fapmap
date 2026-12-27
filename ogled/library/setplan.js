// ✎ Uredi zbirke: what the page knows about the collections, without a page (sets.js draws it; tests/test_sets.py runs it in node).
// base = the collections as their authors made them {id: {name, icon, members}}, sets = what the person changed or made {id: {members?, name?, icon?, hidden?, own?}}
// (GET /api/workshop/sets).
//
// Contract:
//   listOf(base, sets) -> [{id, name, icon, members, own, hidden, changed}]   the app's first (in their order), then the person's own by name
//   trimmed(base, id, {name, icon, members, hidden, own}) -> the change to save, or null: the same as its author made it
//   put(all, picks, to, out) -> {set id: members}   picks = ["<from>|<mod>"], from = a set's id or "" (the whole list); to = a set's id or null; out: also taken out of
//       where it was picked. Only the sets whose mods changed.
//   changesOf(base, sets, nameOf) -> [{kind: "new" | "name" | "icon" | "hidden" | "in" | "out", id, set, was?, mod?}]
//   runsOf(all, rows) -> Set   the mods that run: ticked, opened (guest), or in a ticked collection
//   packOf(set, nameOf) / readPack(text) -> {name, icon, members: [{id, name}]} or null: a collection as a file

export const PACK = "fapmap-zbirka", MAX = 50;
const ID = /^[a-z][a-z0-9-]{1,63}$/;
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function listOf(base, sets) {
  const app = Object.entries(base).map(([id, b]) => {
    const c = sets[id] || {};
    return { id, name: c.name || b.name, icon: c.icon || b.icon || "📚", members: c.members || b.members, own: false, hidden: !!c.hidden, changed: !!sets[id] };
  });
  const own = Object.entries(sets).filter(([, c]) => c.own).map(([id, c]) => ({ id, name: c.name, icon: c.icon || "📦", members: c.members || [], own: true, hidden: false, changed: false }));
  const byName = (a, b) => a.name.localeCompare(b.name, "sl", { sensitivity: "base" });
  return [...app.sort(byName), ...own.sort(byName)];
}

export function trimmed(base, id, x) {
  if (x.own) return { own: true, name: x.name, icon: x.icon, members: x.members };
  const b = base[id], c = {};
  if (x.name !== b.name) c.name = x.name;
  if (x.icon !== (b.icon || "📚")) c.icon = x.icon;
  if (!same(x.members, b.members)) c.members = x.members;
  if (x.hidden) c.hidden = true;
  return Object.keys(c).length ? c : null;
}

export function put(all, picks, to, out) {
  const now = new Map(all.map((s) => [s.id, [...s.members]]));
  for (const p of picks) {
    const i = p.indexOf("|"), from = p.slice(0, i), mod = p.slice(i + 1);
    if (out && from && from !== to && now.has(from)) now.set(from, now.get(from).filter((x) => x !== mod));
    if (to && now.has(to) && mod !== to && !now.get(to).includes(mod)) now.get(to).push(mod);
  }
  return Object.fromEntries(all.filter((s) => !same(s.members, now.get(s.id))).map((s) => [s.id, now.get(s.id)]));
}

export function changesOf(base, sets) {
  const o = [];
  for (const s of listOf(base, sets)) {
    if (s.own) { o.push({ kind: "new", id: s.id, set: s.name }); continue; }
    if (!s.changed) continue;
    const b = base[s.id];
    if (s.name !== b.name) o.push({ kind: "name", id: s.id, set: s.name, was: b.name });
    if (s.icon !== (b.icon || "📚")) o.push({ kind: "icon", id: s.id, set: s.name });
    if (s.hidden) o.push({ kind: "hidden", id: s.id, set: s.name });
    for (const m of s.members) if (!b.members.includes(m)) o.push({ kind: "in", id: s.id, set: s.name, mod: m });
    for (const m of b.members) if (!s.members.includes(m)) o.push({ kind: "out", id: s.id, set: s.name, mod: m });
  }
  return o;
}

export function runsOf(all, rows) {
  const on = new Set(rows.filter((r) => r.enabled !== false || r.guest).map((r) => r.id));
  for (const s of all) if (!s.hidden && on.has(s.id)) for (const m of s.members) on.add(m);
  return on;
}

export const packOf = (s, nameOf) => JSON.stringify({ format: PACK, version: 1, name: s.name, icon: s.icon, members: s.members.map((id) => ({ id, name: nameOf(id) })) }, null, 1);

export function readPack(text) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (d?.format !== PACK || typeof d.name !== "string" || !d.name.trim() || !Array.isArray(d.members)) return null;
  const members = [];
  for (const m of d.members) {
    const id = m?.id ?? m;
    if (typeof id === "string" && ID.test(id) && !members.some((x) => x.id === id)) members.push({ id, name: typeof m?.name === "string" ? m.name.slice(0, 80) : id });
  }
  const icon = typeof d.icon === "string" && d.icon.trim() && d.icon.trim().length <= 8 ? d.icon.trim() : "📦";
  return { name: d.name.trim().replace(/\s+/g, " ").slice(0, 40), icon, members: members.slice(0, MAX) };
}
