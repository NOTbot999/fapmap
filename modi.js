// The library of mods: a click shows the whole mod. ?skupina=, ?del=, ?vrsta=, ?mod= and ?isci= can be linked to.
import { IME } from "./vrste.js?v=7d19e31641";
import { $, make, picture, places, things, load, browse, fresh } from "./seznam.js?v=7d19e31641";
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`), wanted = new URLSearchParams(location.search).get("mod");
let by = new Map(), list = null, all = { groups: [] };

function card(m) {
  const b = make("button", { type: "button" }, picture(m, true, true), make("b", {}, fresh(m), m.name), make("small", { textContent: IME[m.kind] }), places(m));
  b.onclick = () => open(m);
  return make("li", {}, b);
}
function open(m) {
  if (!/cave/.test(m.id)) window.fapmapStej?.(`Modi: ${m.name}`);          // what is opened most: the name only (make_site.py)
  const rows = [IME[m.kind], all.groups.find((g) => g.id === m.group)?.name, `različica ${m.version}`, m.data ? `prenos ${size(m.data)}` : null, m.in_app ? "že v aplikaciji" : null].filter(Boolean).join(" · ");
  const inside = m.members.map((i) => by.get(i)).filter(Boolean);
  const link = (x) => { const a = make("a", { href: `?mod=${x.id}`, textContent: x.name }); a.onclick = (e) => { e.preventDefault(); open(x); }; return a; };
  const parts = inside.length ? inside.map((x) => make("li", {}, link(x))) : m.includes.map((t) => make("li", { textContent: t }));
  const close = make("button", { type: "button", className: "gumb tih", textContent: "Zapri" });
  close.onclick = () => $("okno").close();
  $("okno").replaceChildren(...[picture(m, true), make("h2", { id: "okno-ime", textContent: m.name }), make("p", { className: "drobno", textContent: rows }), places(m), make("p", { textContent: m.description }),
    ...(parts.length ? [make("h3", { textContent: inside.length ? "Modi v zbirki" : "Kaj je v njem" }), make("ul", {}, ...parts)] : []), ...things(m, link),
    m.online ? make("p", { textContent: "V brskalniku: odpri Online map in ga vklopi v oknu 🧩 Modi. Ni ti treba nič namestiti." }) : null,
    make("p", { textContent: m.in_app ? "V aplikaciji ga vklopiš ali dodaš v oknu 🧩 Modi." : m.file ? "V aplikaciji ga najdeš v oknu 🧩 Modi → Repozitorij. Lahko ga preneseš tudi tukaj in ga dodaš iz datoteke." : m.online ? "V aplikacijo pride z naslednjo različico." : "Za prenos bo na voljo ob prvi objavi." }),
    make("p", { className: "gumbi" }, m.file ? make("a", { className: "gumb", href: m.file, textContent: "Prenesi mod" }) : null, m.online ? make("a", { className: "gumb tih", href: "ogled/", textContent: "Odpri Online map" }) : null, make("a", { className: "gumb tih", href: `vodic-modov.html?mod=${m.id}`, textContent: "Kako ga uporabiš" }), close)].filter(Boolean));
  if (!$("okno").open) $("okno").showModal();
  $("okno").scrollTop = 0;
  list.remember(m.id);
}
$("okno").addEventListener("close", () => list.remember());
$("okno").addEventListener("click", (e) => { if (e.target === $("okno")) $("okno").close(); });
try {
  all = await load();
  by = all.by;
  list = browse({ mods: all.mods, groups: all.groups, item: card });
  list.draw();
  if (by.has(wanted)) open(by.get(wanted));
} catch { $("koliko").textContent = "Seznama modov ni bilo mogoče naložiti. Osveži stran."; }
