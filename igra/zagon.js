// The page of the game on the site; the game itself is the mod's (mods/narisi-slovenijo/web/igra), copied beside this file by tools/make_igra.py.
// igra/?namigi shows in every round a choice of where the help stands (A on the sheet, B on a second map), to compare the two.
import { mount } from "./igra/igra.js?v=6bba9041bf";
mount(document.getElementById("igra"), { data: new URL("./igra/podatki.json?v=6bba9041bf", import.meta.url), both: new URLSearchParams(location.search).has("namigi") }).then((g) => { window.igra = g.state; });
