// »Opravila in meritve« for the whole page (docs/EXTENSIONS.md, host "shell"): a few seconds after the start, and when a new day begins while the app is open, it tells
// about the tasks whose day has come (/shared/tell.js).
//
// Contract: attach({api, bus, signal}); "fapmap:mod-command" {id: "opravila-meritve", cmd, args} before the map was opened waits in globalThis.__opravilaCmd for map/hook.js
import { t } from "/shared/texts.js";
import { tell } from "/shared/tell.js";
import { dayOf, waiting } from "../model.js";

let stopAll = null;
export function attach({ api, bus, signal }) {
  const T = (k, v) => t(`opravila.${k}`, v);
  let said = null, over = false, told = "";
  async function look() {
    const today = dayOf(new Date());
    if (told === today) return;
    let doc;
    try { doc = await api.get("/api/store/opravila-meritve/tasks?missing=null"); } catch { return; }           // asked again with the next look
    if (over) return;
    told = today;
    const due = waiting(Array.isArray(doc?.tasks) ? doc.tasks.filter((x) => x && typeof x.text === "string") : [], today);
    if (!due.length) return;
    said?.close();
    said = tell({ from: "opravila-meritve", text: `☑️ ${T("due", { n: due.length })} ${due.slice(0, 3).map((x) => x.text.slice(0, 80)).join(", ")}${due.length > 3 ? " …" : ""}`,
      buttons: [{ label: T("look"), run: () => window.dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id: "opravila-meritve", cmd: "open", args: { tab: "tasks" } } })) }, { label: T("later"), run: () => {} }] });
  }
  const first = setTimeout(look, globalThis.__opravilaFirst ?? 6000), again = setInterval(look, 600000);
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== "opravila-meritve") return;
    if (d.cmd !== "close") bus.emit("view:open", { view: "map" });
    if (!globalThis.__opravilaMap) globalThis.__opravilaCmd = d.cmd === "close" ? null : d;
  }, { signal });
  stopAll = () => { over = true; clearTimeout(first); clearInterval(again); said?.close(); };
}
export function detach() { stopAll?.(); stopAll = null; delete globalThis.__opravilaCmd; }
