// The library of mods: search and one kind at a time; a click shows the whole mod. ?vrsta=, ?mod= and ?isci= can be linked to.
import { framed } from "./modframe.js";
import { VRSTE, IME } from "./vrste.js";
const $ = (id) => document.getElementById(id), PAGE = 60, q = new URLSearchParams(location.search);
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ");
// a word counts from its beginning and without its ending: "voda" finds vode, vodi … but not navodila
const stem = (w) => (w.length > 3 ? w.replace(/[aeiou]$/, "") : w);
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
let mods = [], by = new Map(), kind = q.get("vrsta") in IME ? q.get("vrsta") : "", shown = PAGE;

function picture(m, tight) {
  const box = make("span", { className: "slika" });
  box.append(framed(m, { src: m.picture, icon: m.icon, tight, kinds: m.members.map((i) => by.get(i)?.kind) }));
  return box;
}
function remember(mod) {
  const p = new URLSearchParams();
  if (kind) p.set("vrsta", kind);
  if ($("isci").value.trim()) p.set("isci", $("isci").value.trim());
  if (mod) p.set("mod", mod);
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}
function draw() {
  const words = plain($("isci").value).split(" ").filter(Boolean).map(stem);
  const has = (text) => words.every((w) => text.includes(` ${w}`)), hit = mods.filter((m) => has(m.text));
  if (words.length) hit.sort((a, b) => has(plain(` ${b.name}`)) - has(plain(` ${a.name}`)));      // the name first
  $("filtri").replaceChildren(...[["", "Vse"], ...VRSTE.filter(([k]) => mods.some((m) => m.kind === k))].map(([k, name]) => {
    const n = k ? hit.filter((m) => m.kind === k).length : hit.length, b = make("button", { type: "button", textContent: `${name} ${n}` });
    b.setAttribute("aria-pressed", String(k === kind));
    b.onclick = () => { kind = k; shown = PAGE; draw(); remember(); [...$("filtri").children].find((x) => x.getAttribute("aria-pressed") === "true")?.focus(); };
    return b;
  }));
  const list = kind ? hit.filter((m) => m.kind === kind) : hit;
  $("koliko").textContent = list.length ? `Najdenih: ${list.length}` : "Nič ne ustreza. Poskusi s krajšo besedo ali izberi »Vse«.";
  $("modi").replaceChildren(...list.slice(0, shown).map((m) => {
    const b = make("button", { type: "button" }, picture(m, true), make("b", { textContent: m.name }), make("small", { textContent: IME[m.kind] }));
    b.onclick = () => open(m);
    return make("li", {}, b);
  }));
  $("vec").hidden = list.length <= shown;
}
function open(m) {
  const rows = [IME[m.kind], `različica ${m.version}`, m.data ? `prenos ${size(m.data)}` : null, m.in_app ? "že v aplikaciji" : null].filter(Boolean).join(" · ");
  const inside = m.members.map((i) => by.get(i)).filter(Boolean);
  const list = inside.length ? inside.map((x) => { const b = make("a", { href: `?mod=${x.id}`, textContent: x.name }); b.onclick = (e) => { e.preventDefault(); open(x); }; return make("li", {}, b); }) : m.includes.map((t) => make("li", { textContent: t }));
  const close = make("button", { type: "button", className: "gumb tih", textContent: "Zapri" });
  close.onclick = () => $("okno").close();
  $("okno").replaceChildren(picture(m, true), make("h2", { id: "okno-ime", textContent: m.name }), make("p", { className: "drobno", textContent: rows }), make("p", { textContent: m.description }),
    ...(list.length ? [make("h3", { textContent: inside.length ? "Modi v zbirki" : "Kaj je v njem" }), make("ul", {}, ...list)] : []),
    make("p", { textContent: m.in_app ? "V aplikaciji ga vklopiš ali dodaš v oknu 🧩 Modi." : m.file ? "V aplikaciji ga najdeš v oknu 🧩 Modi → Repozitorij. Lahko ga preneseš tudi tukaj in ga dodaš iz datoteke." : "Za prenos bo na voljo ob prvi objavi." }),
    make("p", { className: "gumbi" }, m.file ? make("a", { className: "gumb", href: m.file, textContent: "Prenesi mod" }) : null, close));
  if (!$("okno").open) $("okno").showModal();
  $("okno").scrollTop = 0;
  remember(m.id);
}
$("okno").addEventListener("close", () => remember());
$("okno").addEventListener("click", (e) => { if (e.target === $("okno")) $("okno").close(); });
$("isci").value = q.get("isci") || "";
$("isci").addEventListener("input", () => { shown = PAGE; draw(); remember(); });
$("vec").onclick = () => { const at = shown; shown += PAGE; draw(); $("modi").children[at]?.firstChild.focus(); };
try {
  const r = await fetch("modi.json");
  if (!r.ok) throw new Error(r.status);
  mods = (await r.json()).mods;
  for (const m of mods) m.text = plain(` ${m.name} ${m.description} ${m.includes.join(" ")} ${IME[m.kind]}`);
  by = new Map(mods.map((m) => [m.id, m]));
  draw();
  if (by.has(q.get("mod"))) open(by.get(q.get("mod")));
} catch { $("koliko").textContent = "Seznama modov ni bilo mogoče naložiti. Osveži stran."; }
