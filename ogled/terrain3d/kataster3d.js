// Building heights from the GURS real estate cadastre in Slovenija 3D (STATUS Q16, app/terrain/kataster.py): the
// switch "🏢 Višine stavb iz katastra (GURS)" of the 🧊 3D menu. The server fetches the cadastre per 2 km building tile
// on demand (and keeps it in user/cache/kataster); buildings.js asks for the ridge heights of a tile here and
// buildroof.js puts the roof so its ridge reaches them (the CLSS lidar still wins where it is downloaded).
// No three.js here, so node can test it.
//   GET /api/terrain/kataster                       {tiles, bytes, max_bytes, fetching, failed, offline, last_error,
//                                                    attribution, licence, licence_url, source}
//   GET /api/terrain/buildings/kataster/{x}_{y}.bin float32 per building of the tile (NaN = none); 503 = offline /
//                                                    no answer from GURS and nothing cached
// Contract:
//   new Kataster3D({fetchJson, fetchBuf, onChange})   .on (the 3D switch)   .stats {asked, got, failed}
//       .heights(tileKey) -> Promise of Float32Array or null (switched off, offline, no answer)
//       .status() -> Promise of the server's state or null
//   statusText(st, t) -> the switch's note: what is downloaded (tiles, MB) and what is being fetched; t = texts

import { bgFetch } from "../shared/net.js";

// both through the shared background queue (web/shared/net.js); a 202 (GURS still being asked) is asked again there
const getJson = async (url) => { const r = await bgFetch(url, { priority: 4, group: "3d" }); if (!r.ok || r.status === 202) throw new Error(String(r.status)); return r.json(); };
const getBuf = async (url) => { const r = await bgFetch(url, { priority: 3, group: "3d" }); if (!r.ok || r.status === 202) return null; return r.arrayBuffer(); };

export class Kataster3D {
  constructor({ fetchJson = getJson, fetchBuf = getBuf, onChange = null } = {}) {
    Object.assign(this, { fetchJson, fetchBuf, onChange });
    this.on = true;
    this.stats = { asked: 0, got: 0, failed: 0 };
  }

  async heights(tileKey) {
    if (!this.on) return null;
    this.stats.asked++;
    let out = null;
    try {
      const buf = await this.fetchBuf(`/api/terrain/buildings/kataster/${tileKey}.bin`);
      out = buf ? new Float32Array(buf) : null;
    } catch {
      out = null;
    }
    if (out) this.stats.got++; else this.stats.failed++;
    this.onChange?.();
    return out;
  }

  async status() {
    try { return await this.fetchJson("/api/terrain/kataster"); } catch { return null; }
  }
}

export function statusText(st, t) {
  if (!st) return t("terrain3d.menu3d.kataster_unknown");
  const mb = (st.bytes / 1024 / 1024).toFixed(st.bytes < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",");
  const parts = [st.tiles ? t("terrain3d.menu3d.kataster_have", { n: st.tiles, mb }) : t("terrain3d.menu3d.kataster_none")];
  if (st.fetching) parts.push(t("terrain3d.menu3d.kataster_fetching", { n: st.fetching }));
  if (st.offline) parts.push(t("terrain3d.menu3d.kataster_offline"));
  else if (st.failed && st.last_error) parts.push(t("terrain3d.menu3d.kataster_failed"));
  return parts.join(" ");
}
