// The catalogue of »Predmeti 3D« in the shared list, whole or in parts (user 26. 12. 2026: objects as mods of their own, in modpacks). A mod of one
// object holds no files: mod.json "files": "predmeti-3d" lends it these ones, also while the whole catalogue is off.
//
// The shared list (the editors read it, whichever is attached first):
//   globalThis.fapmap3dCatalogs = {list: [{id, name, base, url, only?(item) -> bool}], on: Set of fn(entry), off: Set of fn(id), parts: Map(mod -> what)}
//
// Contract: part(mod, null | {items: [ids]} | {category: id}) -> {attach() -> {catalog}, detach()}      null: the whole catalogue
const ID = "predmeti-3d", WAIT = 60;
const registry = () => { const r = (globalThis.fapmap3dCatalogs ||= { list: [], on: new Set() }); r.off ||= new Set(); r.parts ||= new Map(); return r; };
const call = (fns, x) => { for (const fn of fns) { try { fn(x); } catch (err) { console.error(ID, err); } } };
export const wanted = (parts, it) => [...parts].some((p) => !p || p.items?.includes(it.id) || (p.category && p.category === it.category));

function offer(reg) {
  const i = reg.list.findIndex((c) => c.id === ID);
  if (i >= 0) { reg.list.splice(i, 1); call(reg.off, ID); }
  if (!reg.parts.size) return;
  const now = [...reg.parts.values()], entry = { id: ID, name: "Predmeti 3D", base: `/ext/${ID}/`, url: `/ext/${ID}/catalog.json` };
  if (now.every(Boolean)) entry.only = (it) => wanted(now, it);
  reg.list.push(entry);
  call(reg.on, entry);
}

export function part(mod, what) {
  const change = (fn) => { const reg = registry(); fn(reg.parts); clearTimeout(reg.soon); reg.soon = setTimeout(() => offer(reg), WAIT); };       // a modpack brings many at once
  return { attach() { change((p) => p.set(mod, what)); return { catalog: { id: ID } }; }, detach() { change((p) => p.delete(mod)); } };
}
