import { framed } from "./modframe.js?v=4858609fdd";
import { VRSTE } from "./vrste.js?v=4858609fdd";
const doc = await (await fetch("modi.json", { cache: "no-cache" })).json(), mods = doc.mods, by = new Map(mods.map((m) => [m.id, m]));
const best = { layer: "sloj-gurs-orthophoto", point: "tocke-castle", tool: "casovni-stroj", object: "predmet-kozolec", terrain: "teren-4m", pack: "paket-narava" };
for (const [k, name, what] of VRSTE) {
  const all = mods.filter((m) => m.kind === k), m = by.get(best[k]) || all.find((x) => x.picture) || all[0];
  if (!m) continue;
  const a = document.createElement("a"), s = document.createElement("small");
  a.href = `modi.html?vrsta=${k}`; s.textContent = `${all.length} · ${what}`;
  a.append(framed(m, { src: m.picture?.replace("slike/", "slike/male/"), icon: m.icon, size: 92, kinds: m.members.map((i) => by.get(i)?.kind) }), name, s);
  document.getElementById("vrste").append(a);
}
