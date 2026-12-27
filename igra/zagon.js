// The page of the game on the site; the game itself is the mod's (mods/narisi-slovenijo/web/igra), copied beside this file by tools/make_igra.py.
// igra/?namigi shows in every round a choice of where the help stands (A on the sheet, B on a second map), to compare the two.
// The address of the server that takes the drawings (»Oddaj risbo«) is in data-drawings of the page (tools/make_igra.py, from site/site.json); without it there is no such button.
// igra/#r=… holds a drawing that a player sent (igra/povezava.js). What stands after # is not sent to the server of the page, and the counter of visits leaves it out (data-exclude-hash).
import { mount } from "./igra/igra.js?v=dbe1a6c3de";
import { d96ToWgs84 } from "./shared/coords.js?v=dbe1a6c3de";
const link = { address: location.origin + location.pathname.replace(/index\.html$/, ""), sent: () => /^#r=([\w-]*)/.exec(location.hash)?.[1] ?? null, done: () => history.replaceState(null, "", location.pathname + location.search) };
const place = document.getElementById("igra");
mount(place, { data: new URL("./igra/podatki.json?v=dbe1a6c3de", import.meta.url), both: new URLSearchParams(location.search).has("namigi"), wgs: d96ToWgs84, link, drawings: place.dataset.drawings || "" }).then((g) => { window.igra = g.state; addEventListener("hashchange", g.look); });
// the counter of visits on the site (tools/make_igra.py visits; without it there is no window.umami) takes for present who was heard of in the last 5 minutes; a game is one page for longer
setInterval(() => { if (!document.hidden) window.umami?.track("stran igre"); }, 240000);
