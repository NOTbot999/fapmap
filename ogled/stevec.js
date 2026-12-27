// The counter of visits (site.json "counter"): the small number at the top of the front page and the button at the foot of every page.
// "umami.disabled" is Umami's own key: nothing is sent from this browser, here and in the viewer (the same address). "fapmap.jaz": a browser of the owner (make_site.py MINE).
const OFF = "umami.disabled", MINE = "fapmap.jaz", has = (k) => !!localStorage.getItem(k);
const line = document.getElementById("obiski"), b = document.getElementById("stetje");
const WORD = { one: "obisk", two: "obiska", few: "obiski", other: "obiskov" };
async function visits() {
  const [at, slug] = line.dataset.share.split("/share/");
  const ask = async (path, headers) => { const r = await fetch(`${at}/api/${path}`, { headers }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); };
  const { websiteId, token } = await ask(`share/${slug}`);
  const { visits: n } = await ask(`websites/${websiteId}/stats?startAt=0&endAt=${Date.now()}`, { "x-umami-share-token": token, "x-umami-share-context": "1" });
  if (!(n > 0)) return;
  line.textContent = `${n.toLocaleString("sl-SI")} ${WORD[new Intl.PluralRules("sl").select(n)]}`;
  line.hidden = false;
}
if (line) visits().catch((e) => console.info("obiski:", e.message));       // no number is no harm: the place stays empty
const never = [navigator.doNotTrack, window.doNotTrack].some((v) => v === "1" || v === "yes");       // as Umami's script reads it
const say = () => { b.textContent = never ? "Tvojih obiskov ne štejemo, ker tvoj brskalnik tako želi." : has(OFF) ? "Tvoji obiski se ne štejejo. Spet jih štej."
  : has(MINE) ? "Tvoji obiski se štejejo posebej, kot lastnikovi. Nehaj." : "Ne štej mojih obiskov."; };
b.addEventListener("click", () => { if (has(OFF)) localStorage.removeItem(OFF); else if (has(MINE)) localStorage.removeItem(MINE); else localStorage.setItem(OFF, "1"); say(); });
b.disabled = never;
say();                                                                 // a browser that lets nothing be kept ends here: the button stays hidden
b.hidden = false;
