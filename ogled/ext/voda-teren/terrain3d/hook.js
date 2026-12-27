// The mod »Teren in voda« in Slovenija 3D (docs/EXTENSIONS.md, host "terrain3d"; user 21. 12. 2026: "urejevalnik 3D,
// sandbox, gladina, kaplje naj bodo kot eden mod … eden izmed osnovnejših"). One rail button opens one panel with the
// tabs ➕ Predmeti (the editor of placed 3D objects), 🏖 Teren (the sandbox: brushes, wall, trench, pad), 🌊 Gladina
// (a flat water surface), 💧 Kaplja (the way of a drop, rain) and 🏞 Reka (rivers with their flow, water that rises
// behind a barrier and spills on). The tools stay the code of the mods they were (Urejevalnik 3D 1.2.2, Peskovnik
// 1.2.0, Gladina 1.1.0, Kaplja 1.1.1, Reka 1.0.0) in the folders predmeti/, teren/, gladina/, kaplja/, reka/; the old
// mods are replaced (mod.json "replaces": while this one is on, /api/core/extensions gives them no hooks or texts,
// app/core/extensions.py Extensions.describe).
// Other mods (💥 Udar, 🚆 Vlaki) are not tabs of this panel: they keep their own windows (user 21. 12.).
//
// Contract: attach(host) -> {urejevalnik, peskovnik, gladina, kaplja, reka}

import { createUrejevalnik } from "./predmeti/urejevalnik.js";
import { createPeskovnik } from "./teren/peskovnik.js";
import { createGladina } from "./gladina/gladina.js";
import { createKaplja } from "./kaplja/kaplja.js";
import { createReka } from "./reka/reka.js";

export function attach(host) {
  const out = {};
  const make = (name, fn) => { try { out[name] = fn(host); } catch (err) { console.error(`voda-teren: ${name}`, err); } };
  // the order is the order of the tabs after the editor's own (➕ Dodaj, ✏ Uredi, 📋 Seznam)
  make("urejevalnik", createUrejevalnik);
  make("peskovnik", createPeskovnik);
  make("gladina", createGladina);
  make("kaplja", createKaplja);
  make("reka", createReka);
  const U = out.urejevalnik;
  const button = { id: "voda-teren", text: "🏞", label: host.t("vodateren.rail") }, tool = U || out.reka;
  host.addPanelTool?.({ ...button, tab: "terrain", open: () => tool?.toggle(), close: () => tool?.close() });       // a row in ⛰ 3D teren that opens its own window
  host.addRailButton({ ...button, onClick: () => tool?.toggle() });
  if (host.test) {
    Object.assign(globalThis, { __urejevalnik: U, __peskovnik: out.peskovnik, __gladina: out.gladina, __kaplja: out.kaplja,
      __reka: out.reka, __vodaTeren: out, __vodaTerenView: host.view });
  }
  return out;
}

// off: the tools undo themselves (host.own in each), the host the rest
export function detach() {
  for (const k of ["__urejevalnik", "__peskovnik", "__gladina", "__kaplja", "__reka", "__vodaTeren", "__vodaTerenView"]) delete globalThis[k];
}
