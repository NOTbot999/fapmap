// The form sends nothing by itself: it opens a filled-in report on GitHub (the person sends it there), or copies the text while there is no public repository.
const $ = (id) => document.getElementById(id), repo = document.documentElement.dataset.repo || "";
const must = { naslov: "Napiši kratek naslov.", opis: "Opiši, kaj se je zgodilo." };
for (const id in must) $(id).addEventListener("input", () => { if ($(id).value.trim()) bad(id, false); });
function bad(id, is) { $(id).setAttribute("aria-invalid", String(is)); $(`${id}-napaka`).hidden = !is; $(`${id}-napaka`).textContent = is ? must[id] : ""; }
$("obrazec").addEventListener("submit", async (e) => {
  e.preventDefault();
  const missing = Object.keys(must).filter((id) => { const no = !$(id).value.trim(); bad(id, no); return no; });
  if (missing.length) { $("izid").textContent = ""; $(missing[0]).focus(); return; }
  const kind = new FormData(e.target).get("vrsta"), title = `[${kind}] ${$("naslov").value.trim()}`, body = `${$("opis").value.trim()}\n\nRazličica: ${$("razlicica").value.trim() || "ni navedena"}`;
  if (repo) {
    window.open(`https://github.com/${repo}/issues/new?${new URLSearchParams({ title, body })}`, "_blank", "noopener");
    $("izid").textContent = "Odprl se je GitHub z izpolnjeno prijavo. Tam jo še pošlji; potrebuješ brezplačen račun.";
    return;
  }
  try { await navigator.clipboard.writeText(`${title}\n\n${body}`); $("izid").textContent = "Besedilo je kopirano. Oddaja prijav bo na voljo ob prvi objavi."; }
  catch { $("izid").textContent = "Besedila ni bilo mogoče kopirati. Oddaja prijav bo na voljo ob prvi objavi."; }
});
