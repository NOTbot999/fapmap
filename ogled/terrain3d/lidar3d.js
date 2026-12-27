// Lidar search results in 3D (phase 9): the sinkholes / pit candidates and the possible man-made structures (violet)
// chosen in the map's lidar panel (🕳, key V) shown as labels on the terrain. Which results are shown is kept in /api/store/lidar/shown {shown: ["u:<id>",
// "o:<id>"]}; the map sends bus "lidar:changed" {shown} when it changes.
//
// Contract:
//   const X = new Lidar3D({labels, api, t})
//   await X.load()          reads the shown list from the store
//   await X.setShown([keys])   shows exactly these results (fetches the new ones)
//   X.onMap() -> [{key, name}] what is shown;  X.show(key, on)   one of them, kept and told to the map (📋 Vklopljeno)
//   both -> null when the server did not answer for the list or a result (ask again)

const URL_OF = (key) => (key.startsWith("o:") ? `/api/lidar/old/${key.slice(2)}` : `/api/lidar/results/${key.slice(2)}`);
const KINDS = [                                   // label group per kind: pits first, they matter most
  { test: (c, doc) => doc.kind !== "strukture" && c.kind === "jama", sfx: "j", icon: "🕳", cls: "lidar pit", rank: 1, dist: 2500 },
  { test: (c, doc) => doc.kind !== "strukture" && c.kind !== "jama", sfx: "v", icon: "◌", cls: "lidar sink", rank: 3, dist: 1500 },
  { test: (c, doc) => doc.kind === "strukture", sfx: "s", icon: "▦", cls: "lidar old", rank: 3, dist: 1500 },
];

const noAnswer = (err) => !(err?.status < 500);

export class Lidar3D {
  constructor({ labels, api, t, bus = null, onChange = () => {} }) {
    Object.assign(this, { labels, api, t, bus, onChange });
    this.names = new Map();
    this.shown = new Map();                          // key -> group ids
  }

  async load() {
    let keys = [];
    try { keys = (await this.api.get("/api/store/lidar/shown"))?.shown || []; } catch (err) { if (noAnswer(err)) return null; /* else nothing shown yet */ }
    return this.setShown(keys);
  }

  onMap() { return [...this.shown.keys()].map((key) => ({ key, name: this.names.get(key) || key })); }

  async show(key, on) {
    const shown = [...new Set([...this.shown.keys()].filter((k) => k !== key).concat(on ? [key] : []))];
    await this.setShown(shown);
    this.bus?.emit("lidar:changed", { shown });
    await this.api.put("/api/store/lidar/shown", { shown });
  }

  async setShown(keys) {
    const next = new Set(keys);
    for (const [key, groups] of this.shown) {
      if (!next.has(key)) { for (const g of groups) this.labels.removeGroup(g); this.shown.delete(key); }
    }
    const got = await Promise.all([...next].filter((k) => !this.shown.has(k)).map((k) => this._add(k)));
    return got.includes(null) ? null : true;
  }

  async _add(key) {
    const mark = [];                                 // this load's entry: switched off (and on again) meanwhile = stale
    this.shown.set(key, mark);
    let doc;
    try { doc = await this.api.get(URL_OF(key)); } catch (err) {
      if (this.shown.get(key) !== mark) return;
      this.shown.delete(key);
      return noAnswer(err) ? null : undefined;
    }
    if (this.shown.get(key) !== mark) return;        // switched off (or asked again) while loading
    this.names.set(key, doc.name);
    const T = (k, v) => this.t(`terrain3d.lidar.${k}`, v);
    const fmt = (v, d) => Number(v).toLocaleString("sl-SI", { maximumFractionDigits: d });
    const groups = [];
    for (const k of KINDS) {
      const items = (doc.candidates || []).filter((c) => k.test(c, doc) && Number.isFinite(+c.e)).map((c) => ({
        E: +c.e, N: +c.n, z: c.zmin ?? c.zmid, name: String(c.id),
        sub: c.depth !== undefined ? `${fmt(c.depth, 1)} m` : String(c.kind || ""),
        info: c.depth !== undefined ? T("info", { kind: T(`kind_${k.sfx}`), depth: fmt(c.depth, 2), area: fmt(c.area, 1), name: doc.name })
          : T("info_s", { kind: String(c.kind || T("kind_s")), size: c.L !== undefined && c.L !== "" ? `${fmt(c.L, 1)} × ${fmt(c.W, 1)} m` : "–",
            height: c.height !== undefined && c.height !== "" ? fmt(c.height, 2) : "–", name: doc.name }),
      }));
      if (!items.length) continue;
      const id = `lidar:${key}:${k.sfx}`;
      this.labels.setGroup(id, items, { rank: k.rank, dist: k.dist, cls: k.cls, icon: k.icon });
      groups.push(id);
    }
    this.shown.set(key, groups);
    this.onChange();
  }
}
