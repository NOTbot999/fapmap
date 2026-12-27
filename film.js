// The film in the outline of Slovenia: plays by itself with sound, over and over. A browser that refuses sound before the first action of the visitor gets it
// silent, and that action (a click, a tap, a key) turns the sound on. A click on the film stops it and the next one goes on from there; the button does the
// same for the keyboard. Who turned the sound off keeps it off. The picture under the film stays while it loads and if it fails. For people who asked their
// system for less motion nothing starts by itself. In a page that is not seen the film waits.
const okvir = document.getElementById("film"), film = okvir.querySelector("video"), krogci = document.getElementById("krogci");
const zvok = document.getElementById("zvok"), premor = document.getElementById("premor"), KEY = "fapmap.zvok";
const keep = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window */ } };
const kept = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let stoji = calm.matches, caka = false, tiho = false;             // stopped by the person; waits for the page to be seen; silent only because the browser wanted it

function label() {
  zvok.toggleAttribute("data-da", !film.muted);
  zvok.lastElementChild.textContent = film.muted ? "Vklopi glasbo" : "Izklopi glasbo";
  premor.toggleAttribute("data-da", !film.paused);
  premor.lastElementChild.textContent = film.paused ? "Predvajaj" : "Ustavi";
  okvir.classList.toggle("stoji", film.paused && !caka && !krogci.hidden);
}
const controls = (on) => { krogci.hidden = !on; label(); };
async function play() {
  if (document.hidden) { caka = true; return; }
  if (!film.src) film.src = film.dataset.src;
  try { await film.play(); } catch (e) {
    if (e.name !== "NotAllowedError") return;
    if (!film.muted) { film.muted = tiho = true; return play(); }
    controls(true);                                               // not even silent (a phone that saves power): the picture with ▶
  }
}
function toggle() {
  stoji = !film.paused;
  if (stoji) film.pause(); else play();
}
// the first action the browser takes for one (an iPhone gives no click for a tap on plain text); the speaker itself does it with its own click
function first(e) {
  if (!tiho || zvok.contains(e.target) || navigator.userActivation?.isActive === false) return;
  const tece = !film.paused;
  tiho = film.muted = false;
  if (tece) play();                                              // Safari may stop a film that gets its sound
}
for (const e of ["click", "touchend", "keydown"]) document.addEventListener(e, first, true);
film.addEventListener("playing", () => { film.classList.add("tece"); controls(true); });      // not "hidden" before: Safari does not start a silent film that is not displayed
film.addEventListener("error", () => { film.classList.remove("tece"); stoji = true; controls(false); });
for (const e of ["volumechange", "play", "pause"]) film.addEventListener(e, label);
okvir.querySelector(".izrez").onclick = () => { if (!krogci.hidden) toggle(); };
premor.onclick = toggle;
zvok.onclick = () => { tiho = false; film.muted = !film.muted; keep(film.muted ? "ne" : "da"); };
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (!film.paused) { caka = true; film.pause(); } } else if (caka) { caka = false; if (stoji) label(); else play(); }
});
calm.addEventListener("change", () => { if (calm.matches) { stoji = true; film.pause(); } });
film.muted = kept() === "ne";
if (stoji) controls(true); else { label(); play(); }
