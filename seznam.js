// The list of the mods (modi.json) for the library and the guide: loading, search with one kind at a time, the framed picture. One place, so both pages find the same.
//
// Contract:
//   load() -> Promise<{mods, by: Map(id -> mod), groups: [{id, icon, name}] what a mod is for, as in the app (make_site.py groups)}>
//   things(mod, link(mod) -> <a>) -> [elements]: the objects in the mod with their pictures (»Predmeti 3D«), [] for every other mod
//   picture(mod, tight, list) -> the framed picture;  small(mod): the address of the little one, for lists (make_site.py pictures)
//   places(mod) -> element: »V brskalniku«, »V aplikaciji«;  null when the list does not know it (a site without the Online map)
//   browse({mods, groups?, item(mod) -> <li>, page?}) -> {draw(), show(mod): the mod is in the list drawn now, remember(id?): the address of the page says the search and the open mod}
//        #kje (optional): where a mod runs, »V brskalniku« (online, make_viewer.py mark_online) or only in the app;  ?kje=splet|app
//        needs #isci, #filtri, #koliko, #modi, #vec on the page, and #skupine for the groups;  ?skupina=, ?del= (a part of the group, #deli), ?vrsta= and ?isci= are read
import { framed } from "./modframe.js?v=7d19e31641";
import { VRSTE, IME } from "./vrste.js?v=7d19e31641";
import { isNew, news } from "./novo.js?v=7d19e31641";
export const $ = (id) => document.getElementById(id);
export const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ");
// a word counts from its beginning and without its ending: "voda" finds vode, vodi … but not navodila
const stem = (w) => (w.length > 3 ? w.replace(/[aeiou]$/, "") : w);
let by = new Map();

export const small = (m) => m.picture?.replace("slike/", "slike/male/");
export function picture(m, tight, list) {
  const box = make("span", { className: "slika" });
  box.append(framed(m, { src: list ? small(m) : m.picture, icon: m.icon, tight, kinds: m.members.map((i) => by.get(i)?.kind) }));
  return box;
}
const inApp = (m) => m.in_app || !!m.file;                    // a new one can be in the Online map before the app has it
let known = false;
export const places = (m) => (known ? make("span", { className: "kje" }, m.online ? make("span", { className: "splet", textContent: "🌐 V brskalniku" }) : null, inApp(m) ? make("span", { textContent: "💻 V aplikaciji" }) : null) : null);
const named = (m) => (m.things ? m.things.groups.flatMap((g) => g.items.map((x) => x.name)) : []);
export function things(m, link) {
  if (!m.things) return [];
  const { count, groups, signs } = m.things, tool = by.get("voda-teren");
  return [make("h3", { textContent: `V modu: ${count} predmetov` }),
    make("p", {}, "Vsi pridejo skupaj, z enim modom; nekateri so tudi svoj mod. Za postavljanje na teren rabiš še mod ", tool ? link(tool) : "Teren in voda", "."),
    ...groups.flatMap((g) => [make("h4", { textContent: `${g.name} · ${g.items.length}` }), make("ul", { className: "predmeti" },
      ...g.items.map((x) => make("li", {}, make("img", { src: `predmeti/${x.id}.webp`, width: 320, height: 200, alt: "", loading: "lazy" }), x.name)))]),
    make("h4", { textContent: "Posebej: črke, številke in simboli" }), ...signs.map((s) => make("p", { className: "znaki" }, make("b", { textContent: `${s.name} · ${s.count}` }), ` ${s.marks}`))];
}
export async function load() {
  const r = await fetch("modi.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(r.status);
  const { mods, groups = [] } = await r.json();
  for (const m of mods) m.text = plain(` ${m.name} ${m.description} ${m.includes.join(" ")} ${m.kind === "tool" ? "orodja" : IME[m.kind]} ${named(m).join(" ")} ${m.group === "igre" ? "igre" : ""}`);
  by = new Map(mods.map((m) => [m.id, m])); known = mods.some((m) => m.online);
  return { mods, by, groups };
}
export const fresh = (m) => (isNew(m) ? make("span", { className: "novo", title: "Prvič objavljen v zadnjih 7 dneh", textContent: "NOVO" }) : null);
export function browse({ mods, groups = [], item, page = 60 }) {
  const q = new URLSearchParams(location.search);
  let kind = q.get("vrsta") in IME || q.get("vrsta") === "novo" ? q.get("vrsta") : "", group = $("skupine") && groups.some((g) => g.id === q.get("skupina")) ? q.get("skupina") : "", part = "", shown = page, list = [], where = $("kje") && known && ["splet", "app"].includes(q.get("kje")) ? q.get("kje") : "";
  const parts = () => groups.find((g) => g.id === group)?.parts || [];
  if ($("deli") && parts().some((x) => x.id === q.get("del"))) part = q.get("del");
  $("isci").value = q.get("isci") || "";
  function remember(mod) {
    const p = new URLSearchParams();
    if (group) p.set("skupina", group);
    if (part) p.set("del", part);
    if (kind) p.set("vrsta", kind);
    if (where) p.set("kje", where);
    if ($("isci").value.trim()) p.set("isci", $("isci").value.trim());
    if (mod) p.set("mod", mod);
    history.replaceState(null, "", String(p) ? `?${p}` : location.pathname);
  }
  const at = (m) => (m.online ? "splet" : "app");
  function draw() {
    const words = plain($("isci").value).split(" ").filter(Boolean).map(stem);
    const has = (text) => words.every((w) => text.includes(` ${w}`)), found = mods.filter((m) => has(m.text)), hit = found.filter((m) => !where || where === at(m));
    // (the three rows work together: each number is what the button would show)
    if (words.length) hit.sort((a, b) => has(plain(` ${b.name}`)) - has(plain(` ${a.name}`)));      // the name first
    // two rows that work together: the number on a button is what it would show
    const whole = hit.filter((m) => !group || m.group === group), inGroup = whole.filter((m) => !part || m.part === part), of7 = news(inGroup, (m) => m.members, undefined, (m) => words.length > 0 && has(plain(` ${m.name}`)));      // »Novo«: a new pack tells of its parts, each thing once
    if (kind === "novo" && !mods.some((m) => isNew(m))) kind = "";
    const ofType = (m) => !kind || (kind === "novo" ? of7.includes(m) || isNew(m) : m.kind === kind), ofKind = hit.filter(ofType);
    const buttons = (box, all, of, now, name, set) => box.replaceChildren(...all.map(([k, text]) => {
      const b = make("button", { type: "button", textContent: k === "novo" ? `${text} (${of7.length})` : `${text} ${k ? of.filter((m) => m[name] === k).length : of.length}` });
      b.setAttribute("aria-pressed", String(k === now));
      b.dataset.k = k;
      b.onclick = () => { set(k); shown = page; draw(); remember(); [...box.children].find((x) => x.getAttribute("aria-pressed") === "true")?.focus(); };
      return b;
    }));
    if ($("skupine")) buttons($("skupine"), [["", "Vse"], ...groups.map((g) => [g.id, `${g.icon} ${g.name}`])], ofKind, group, "group", (k) => { group = k; part = ""; });
    if ($("deli")) { $("deli").hidden = !parts().length; buttons($("deli"), parts().length ? [["", "Vse"], ...parts().map((x) => [x.id, `${x.icon} ${x.name}`])] : [], whole.filter(ofType), part, "part", (k) => { part = k; }); }
    buttons($("filtri"), [["", "Vse"], ...(of7.length || kind === "novo" ? [["novo", "Novo"]] : []), ...VRSTE.filter(([k]) => mods.some((m) => m.kind === k))], inGroup, kind, "kind", (k) => { kind = k; });
    if ($("kje") && known) {
      $("kje").hidden = $("kje-ime").hidden = false;
      const rest = found.filter((m) => (!group || m.group === group) && (!part || m.part === part) && ofType(m)).map((m) => ({ at: at(m) }));
      buttons($("kje"), [["", "Vse"], ["splet", "🌐 V brskalniku"], ["app", "💻 Samo v aplikaciji"]], rest, where, "at", (k) => { where = k; });
    }
    list = kind === "novo" ? of7 : inGroup.filter(ofType);
    // the objects inside a mod are not mods of their own: said where the number of the mods could be taken for theirs
    const notes = list.filter((m) => m.things).map((m) => {
      const found = words.length ? named(m).filter((n) => has(plain(` ${n}`))) : [];
      if (found.length) return `V modu ${m.name}: ${found.join(", ")}.`;
      return kind === "object" ? `V modu ${m.name} je ${m.things.count} predmetov.` : "";
    }).filter(Boolean);
    $("koliko").textContent = list.length ? [`Najdenih${kind === "object" ? " modov" : ""}: ${list.length}${notes.length ? "." : ""}`, ...notes].join(" ") : "Nič ne ustreza. Poskusi s krajšo besedo ali izberi »Vse«.";
    $("modi").replaceChildren(...list.slice(0, shown).map(item));
    $("vec").hidden = list.length <= shown;
  }
  $("isci").addEventListener("input", () => { shown = page; draw(); remember(); });
  $("vec").onclick = () => { const at = shown; shown += page; draw(); $("modi").children[at]?.querySelector("button, summary")?.focus(); };
  return {
    draw, remember,
    show(m) {
      if (!list.includes(m)) { kind = group = part = where = ""; $("isci").value = ""; draw(); }
      if (list.indexOf(m) >= shown) { shown = list.indexOf(m) + 1; draw(); }
    },
  };
}
