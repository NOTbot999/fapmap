// "Javne parcele" (layer javne_parcele, live_kind parcels): parcels of public-law owners in their own colours.
// The server (app/map/parcels.py) reads GURS and filters the owners; this layer only asks for the cadastral
// municipalities (KO) near the view from zoom 15 (/api/map/parcels/kos, /api/map/parcels/ko/{id}) and draws them;
// only KOs near the view stay drawn (below zoom 14 they are hidden), at most MEM_KOS stay in memory.
//
// Contract: createParcelsLayer(ctx, cfg, opacity) -> L.FeatureGroup with .setOpacity(v); JP_TYPES (owner types)

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const JP_TYPES = {
  RS: { label: "Republika Slovenija", color: "#dc2626" },
  OBCINA: { label: "občina", color: "#2563eb" },
  SKLAD: { label: "sklad (SKZG, stanovanjski, eko …)", color: "#0d9488" },
  DRZAVNA_DRUZBA: { label: "državna družba (SiDG, DARS, SŽ, ELES …)", color: "#9333ea" },
  DRZAVNI_ORGAN: { label: "državni organ (DRSI, ministrstvo, vlada)", color: "#ea580c" },
};
const LOAD_ZOOM = 15, SHOW_ZOOM = 14, MEM_KOS = 16, CELL = 0.05;
const ATTR = "Lastništvo: Geodetska uprava RS, kataster nepremičnin (CC BY 4.0)";
const fmtA = (a) => (a < 10000 ? `${Math.round(a).toLocaleString("sl-SI")} m²` : `${(a / 10000).toLocaleString("sl-SI", { maximumFractionDigits: 2 })} ha`);

export function createParcelsLayer(ctx, cfg, opacity) {
  const { L, map, t } = ctx, g = L.featureGroup(), loaded = new Map(), drawn = new Map(), cells = new Map();
  let op = opacity ?? 0.85, queue = Promise.resolve(), pending = false, told = false;
  g.getAttribution = () => ATTR;
  const style = (f) => ({ color: JP_TYPES[f.properties.o[0]?.[1]]?.color || "#334155", weight: 1.5, opacity: op, fillOpacity: 0.28 * op });

  const popup = (p, d) => `<div class="m-pop"><b>Parcela ${esc(p.st || "")}</b><div class="muted">KO ${esc(d.naziv || d.ko)}${p.a ? ` · ${fmtA(p.a)}` : ""}</div>
    ${p.r?.length ? `<div>Raba: ${esc(p.r.length === 1 ? p.r[0][0] : p.r.map(([l, s]) => `${l} ${Math.round(s)} %`).join(" · "))}</div>` : ""}
    <div class="muted">Javnopravni lastniki</div>
    ${p.o.map(([n, tp]) => `<div><span class="m-swatch" style="display:inline-block;background:${JP_TYPES[tp]?.color}"></span> <b>${esc(n)}</b> <span class="muted">(${esc(JP_TYPES[tp]?.label || tp)})</span></div>`).join("")}
    <div class="muted">Možni so še drugi (zasebni) solastniki, deleži niso prikazani. Za pravne posle preveri izpisek iz zemljiške knjige.</div>
    <div class="muted">${ATTR}, stanje ${esc(new Date((d.ts > 1e11 ? d.ts : d.ts * 1000)).toLocaleDateString("sl-SI"))}</div></div>`;

  const draw = (d) => {
    if (drawn.has(d.ko)) return;
    const layer = L.geoJSON({ type: "FeatureCollection", features: d.parcels.map((p) => ({ type: "Feature", geometry: p.g, properties: p })) },
      { pane: "vectors", style, onEachFeature: (f, l) => l.bindPopup(() => popup(f.properties, d), { maxWidth: 340 }) });
    drawn.set(d.ko, layer);
    g.addLayer(layer);
  };
  const undraw = (id) => { const l = drawn.get(id); if (l) { g.removeLayer(l); drawn.delete(id); } };
  const remember = (id, d) => {
    loaded.delete(id); loaded.set(id, d);
    for (const old of [...loaded.keys()]) { if (loaded.size <= MEM_KOS) break; if (!drawn.has(old) && old !== id) loaded.delete(old); }
  };

  async function kosIn(i, j) {
    const k = `${i},${j}`;
    if (!cells.has(k)) {
      const w = i * CELL, s = j * CELL;
      cells.set(k, ctx.bg(`/api/map/parcels/kos?bbox=${w.toFixed(2)},${s.toFixed(2)},${(w + CELL).toFixed(2)},${(s + CELL).toFixed(2)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((d) => d.kos)
        .catch((e) => { cells.delete(k); throw e; }));
    }
    return cells.get(k);
  }

  function refresh() {
    if (pending) return queue;
    pending = true;
    queue = queue.then(async () => {
      pending = false;
      if (!g._map) return;
      const z = map.getZoom(), near = map.getBounds().pad(0.25);
      for (const [id, l] of [...drawn]) if (z < SHOW_ZOOM || !l.getBounds().intersects(near)) undraw(id);
      if (z < LOAD_ZOOM) {
        if (!told) { told = true; ctx.toast(t("map.parcels.zoom", { z: LOAD_ZOOM })); }
        return;
      }
      const b = map.getBounds(), list = new Map();
      try {
        for (let i = Math.floor(b.getWest() / CELL); i <= Math.floor(b.getEast() / CELL); i++)
          for (let j = Math.floor(b.getSouth() / CELL); j <= Math.floor(b.getNorth() / CELL); j++)
            for (const k of await kosIn(i, j)) if (k.bbox && L.latLngBounds([[k.bbox[1], k.bbox[0]], [k.bbox[3], k.bbox[2]]]).intersects(b)) list.set(k.id, k);
        const c = map.getCenter(), mid = (k) => L.latLng((k.bbox[1] + k.bbox[3]) / 2, (k.bbox[0] + k.bbox[2]) / 2);
        for (const k of [...list.values()].sort((x, y) => mid(x).distanceTo(c) - mid(y).distanceTo(c))) {
          if (!g._map) break;
          if (loaded.has(k.id)) { remember(k.id, loaded.get(k.id)); draw(loaded.get(k.id)); continue; }
          ctx.toast(t("map.parcels.loading", { name: k.naziv }), 2500);
          const r = await fetch(`/api/map/parcels/ko/${k.id}?naziv=${encodeURIComponent(k.naziv)}`);
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
          const d = await r.json();
          remember(k.id, d);
          draw(d);
        }
      } catch (e) { ctx.toast(t("map.parcels.failed", { error: e.message })); }
    });
    return queue;
  }

  const onMove = () => refresh();
  g.on("add", () => { map.on("moveend", onMove); refresh(); });
  g.on("remove", () => { map.off("moveend", onMove); for (const id of [...drawn.keys()]) undraw(id); loaded.clear(); });
  g.setOpacity = (v) => { op = v; for (const l of drawn.values()) l.setStyle(style); };
  return g;
}
