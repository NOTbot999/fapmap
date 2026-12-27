// Subscribed mods update themselves (🧩 Modi works like BeamNG.drive's mod manager, 2026-12-13): a mod installed with
// "Naroči" from the repository is updated when the mod server has a newer approved version. The shell calls start()
// once; it asks the app server (POST /api/workshop/autoupdate) 20 s after the start and then every 30 minutes. Each
// updated mod is announced (extensions.js modsChanged: a code mod is swapped live, then bus "workshop:installed"), so the map, Slovenija 3D and the theme reload, and a
// short line at the bottom of the window says what was updated (shared/sl.json update.mods_updated; bus
// "workshop:autoupdated": 📦 Moji modi refreshes). Offline: nothing happens (installed mods keep working).
// A mod whose update failed (the server's `failed`: its folder is held by another program, a broken package …) is
// named in the same kind of line (update.mods_update_failed), once: the same failures are not said again every 30
// minutes, only when the list changes (2026-12-25: until then the failure was tried again and again without a word).
//
// Contract:
//   start({bus, api, t, changed = modsChanged}, {firstMs = 20000, everyMs = 1800000} = {}) -> stop()   t: the shell's texts (optional)
//   updatedLine(updated) -> "Maketa železnice 1.2.0 → 1.3.0, …"   (pure, tested in node)
//   failedLine(failed, more) -> "maketa (Mapa moda je zasedena.), … in še 2"   at most three, more(n) -> "in še n" (pure)
//   showLine(text, ms = 8000)  a short line at the bottom of the window, in every view
//   failedKey(failed) -> string   the same for the same failures, whatever their order (pure)

import { modsChanged } from "../shared/extensions.js";

export function updatedLine(updated) {
  return (updated || []).map((u) => `${u.name || u.id} ${u.from} → ${u.to}`).join(", ");
}

export function failedLine(failed, more = (n) => `+${n}`) {
  const list = (failed || []).filter((f) => f && f.id);
  const said = list.slice(0, 3).map((f) => (f.error ? `${f.id} (${String(f.error).replace(/[.\s]+$/, "")})` : f.id)).join(", ");
  return list.length > 3 ? `${said}, ${more(list.length - 3)}` : said;
}

export function failedKey(failed) {
  return (failed || []).filter((f) => f && f.id).map((f) => `${f.id}\n${f.error || ""}`).sort().join("\n\n");
}

// a short line at the bottom of the window for a few seconds (every view)
export function showLine(text, ms = 8000) {
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.className = "mod-toast";
  el.setAttribute("role", "status");
  el.textContent = `🧩 ${text}`;
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}

export function start({ bus, api, t = null, changed = modsChanged }, { firstMs = 20000, everyMs = 1800000 } = {}) {
  let busy = false, saidFailed = "";
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await api.post("/api/workshop/autoupdate", {});
      // nobody was asked: a mod with unsaved work goes on as it is (its new version comes with the next load of the page)
      if ((r.updated || []).length) await changed(r.updated.map((u) => ({ id: u.id, version: u.to, enabled: u.enabled, type: u.type })));
      if ((r.updated || []).length) {
        // the user sees it (2026-12-14 test: only the console said so, and 📦 Moji modi still offered the update)
        const list = updatedLine(r.updated);
        const line = t ? t("update.mods_updated", { list }) : list;
        bus.emit("workshop:autoupdated", { updated: r.updated, line });
        showLine(line);
      }
      const key = failedKey(r.failed);
      if (key && key !== saidFailed) {
        const list = failedLine(r.failed, (n) => (t ? t("update.and_more", { n }) : `+${n}`));
        showLine(t ? t("update.mods_update_failed", { list }) : list, 14000);
      }
      saidFailed = key;
    } catch { /* offline or no mod server: try again later */ }
    busy = false;
  };
  const first = setTimeout(run, firstMs);
  const every = setInterval(run, everyMs);
  return () => { clearTimeout(first); clearInterval(every); };
}
