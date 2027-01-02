// The guide to the mods, from the same list as the library (modi.json, "guide" by tools/mod_guide.py). ?mod= opens a mod, ?vrsta= and ?isci= as in the library.
import { IME } from "./vrste.js?v=7d19e31641";
import { $, make, picture, things, load, browse, fresh } from "./seznam.js?v=7d19e31641";
const wanted = new URLSearchParams(location.search).get("mod"), open = new Set();
let by = new Map(), sets = new Map(), list = null;

const link = (m) => { const a = make("a", { href: `?mod=${m.id}`, textContent: m.name }); a.onclick = (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(m); }; return a; };
const links = (mods) => mods.flatMap((m, i) => (i ? [", ", link(m)] : [link(m)]));
function lesson(m) {
  const g = m.guide, held = sets.get(m.id) || [], inside = m.members.map((i) => by.get(i)).filter(Boolean);
  const row = (name, ...what) => [make("dt", { textContent: name }), make("dd", {}, ...what)];
  // the picture whole, so that the window of the mod can be seen; the frame of its kind only where there is none
  const image = m.picture ? make("img", { loading: "lazy", width: 640, height: 400, alt: "", src: m.picture }) : picture(m, true);
  const lekcija = make("div", { className: "lekcija" }, image, make("div", {},
    make("p", { textContent: g.what }),
    make("dl", {}, ...row("Kje je", g.where), ...row("Kako ga uporabiš", make("ol", {}, ...g.how.map((s) => make("li", { textContent: s })))), ...row("Kaj potrebuje", g.needs.join(" ")),
      ...(inside.length ? row("Modi v zbirki", ...links(inside)) : []), ...(held.length ? row("Zbirka", ...links(held)) : [])),
    make("p", { className: "drobno" }, m.in_app ? "Mod je že v aplikaciji. Če ga ne vidiš, ga vklopi v 🧩 Modi. " : "", make("a", { href: `modi.html?mod=${m.id}`, textContent: m.file ? "Ves opis in prenos" : "Ves opis" }))));
  return m.things ? make("div", {}, lekcija, ...things(m, link)) : lekcija;
}
function item(m) {
  const box = make("details", { id: `mod-${m.id}`, open: open.has(m.id) }, make("summary", {}, make("b", {}, fresh(m), m.name), make("small", { textContent: IME[m.kind] }), make("span", { textContent: m.guide.what })));
  const fill = () => { if (box.open && box.children.length === 1) box.append(lesson(m)); };
  fill();
  box.addEventListener("toggle", () => {
    if (!box.isConnected || box.open === open.has(m.id)) return;           // drawn open, not opened by a person
    fill();
    if (box.open) open.add(m.id); else open.delete(m.id);
    list.remember([...open].at(-1));                                     // the one opened last of those that are open
  });
  return make("li", {}, box);
}
function go(m) {
  open.add(m.id);
  list.show(m);
  const old = $(`mod-${m.id}`), row = old.open ? old.parentElement : item(m);
  if (!old.open) old.parentElement.replaceWith(row);
  row.scrollIntoView({ block: "start", behavior: "instant" });              // far down the page: no ride through hundreds of rows
  row.querySelector("summary").focus({ preventScroll: true });
  open.delete(m.id); open.add(m.id);
  list.remember(m.id);
}
try {
  const mods = (await load()).mods.filter((m) => m.guide), packs = mods.filter((m) => m.kind === "pack");      // a list older than this page has none
  if (!mods.length) throw new Error("modi.json has no guide");
  by = new Map(mods.map((m) => [m.id, m]));
  for (const p of packs) for (const i of p.members) sets.set(i, [...(sets.get(i) || []), p]);
  $("glavni").replaceChildren(...mods.filter((m) => m.guide.main).map((m) => make("article", {}, make("h3", { textContent: m.name }), lesson(m))));
  $("paketi").replaceChildren(...packs.map((p) => make("li", {}, link(p), make("span", { textContent: p.guide.what }), make("small", { textContent: `Modov: ${p.members.length}` }))));
  list = browse({ mods, item, page: 40 });
  list.draw();
  if (by.has(wanted)) go(by.get(wanted));
} catch (e) { console.error(e); $("koliko").textContent = "Vodiča ni bilo mogoče naložiti. Osveži stran."; }
