// The page of the game on the site; the game itself is the mod's (mods/narisi-slovenijo/web/igra), copied beside this file by tools/make_igra.py.
// igra/?namigi shows in every round a choice of where the help stands (A on the sheet, B on a second map), to compare the two.
import { mount } from "./igra/igra.js?v=27f792428e";
import { d96ToWgs84 } from "./shared/coords.js?v=27f792428e";
mount(document.getElementById("igra"), { data: new URL("./igra/podatki.json?v=27f792428e", import.meta.url), both: new URLSearchParams(location.search).has("namigi"), wgs: d96ToWgs84 }).then((g) => { window.igra = g.state; });
// the counter of visits on the site (tools/make_igra.py visits; without it there is no window.umami) takes for present who was heard of in the last 5 minutes; a game is one page for longer
setInterval(() => { if (!document.hidden) window.umami?.track("stran igre"); }, 240000);
