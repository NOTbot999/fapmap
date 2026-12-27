// The list of the mods (modi.json) for the library and the guide: loading, search with one kind at a time, the framed picture. One place, so both pages find the same.
//
// Contract:
//   load() -> Promise<{mods, by: Map(id -> mod)}>
//   things(mod, link(mod) -> <a>) -> [elements]: the objects in the mod with their pictures (»Predmeti 3D«), [] for every other mod
//   browse({mods, item(mod) -> <li>, page?}) -> {draw(), show(mod): the mod is in the list drawn now, remember(id?): the address of the page says the search and the open mod}
//        needs #isci, #filtri, #koliko, #modi, #vec on the page;  ?vrsta= and ?isci= are read
import { framed } from "./modframe.js?v=1b7c4ef505";
import { VRSTE, IME } from "./vrste.js?v=1b7c4ef505";
export const $ = (id) => document.getElementById(id);
export const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ");
// a word counts from its beginning and without its ending: "voda" finds vode, vodi … but not navodila
const stem = (w) => (w.length > 3 ? w.replace(/[aeiou]$/, "") : w);
let by = new Map();

export function picture(m, tight) {
  const box = make("span", { className: "slika" });
  box.append(framed(m, { src: m.picture, icon: m.icon, tight, kinds: m.members.map((i) => by.get(i)?.kind) }));
  return box;
}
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
  const { mods } = await r.json();
  for (const m of mods) m.text = plain(` ${m.name} ${m.description} ${m.includes.join(" ")} ${IME[m.kind]} ${named(m).join(" ")}`);
  by = new Map(mods.map((m) => [m.id, m]));
  return { mods, by };
}
export function browse({ mods, item, page = 60 }) {
  const q = new URLSearchParams(location.search);
  let kind = q.get("vrsta") in IME ? q.get("vrsta") : "", shown = page, list = [];
  $("isci").value = q.get("isci") || "";
  function remember(mod) {
    const p = new URLSearchParams();
    if (kind) p.set("vrsta", kind);
    if ($("isci").value.trim()) p.set("isci", $("isci").value.trim());
    if (mod) p.set("mod", mod);
    history.replaceState(null, "", String(p) ? `?${p}` : location.pathname);
  }
  function draw() {
    const words = plain($("isci").value).split(" ").filter(Boolean).map(stem);
    const has = (text) => words.every((w) => text.includes(` ${w}`)), hit = mods.filter((m) => has(m.text));
    if (words.length) hit.sort((a, b) => has(plain(` ${b.name}`)) - has(plain(` ${a.name}`)));      // the name first
    $("filtri").replaceChildren(...[["", "Vse"], ...VRSTE.filter(([k]) => mods.some((m) => m.kind === k))].map(([k, name]) => {
      const n = k ? hit.filter((m) => m.kind === k).length : hit.length, b = make("button", { type: "button", textContent: `${name} ${n}` });
      b.setAttribute("aria-pressed", String(k === kind));
      b.onclick = () => { kind = k; shown = page; draw(); remember(); [...$("filtri").children].find((x) => x.getAttribute("aria-pressed") === "true")?.focus(); };
      return b;
    }));
    list = kind ? hit.filter((m) => m.kind === kind) : hit;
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
      if (!list.includes(m)) { kind = ""; $("isci").value = ""; draw(); }
      if (list.indexOf(m) >= shown) { shown = list.indexOf(m) + 1; draw(); }
    },
  };
}
