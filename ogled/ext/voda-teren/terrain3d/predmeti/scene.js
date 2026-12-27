// The scene of »Urejevalnik 3D« without three.js (so node can test it): the placed objects, the rows (power lines)
// with their wires, undo, saving, and the geometry of a row and a sagging wire.
//
// An object: {uid, cat, item, name, E, N, dh, heading, scale, tex: {slot: texture id | null}, tint: {slot: "#rrggbb"},
//             line: row id | null, rx, ry, sx, sy, sz, lock, paint}
//   E, N  D96/TM metres; dh  metres above the ground (the lowest ground under its footprint); heading  degrees
//   clockwise from grid north; scale  1 = real size (1:1). A slot missing in tex takes the catalogue's texture.
//   A building of the map (OSM, moved with »Uredi tudi ostale objekte«): cat "osm", item = its id from the core
//   (buildings.js pick: "<tile>/<E>/<N>"), E, N where its footprint centre stands now, heading the turn from where it
//   was; gone: true = removed (not drawn). Taking the object out of the scene puts the building back as it was.
//   rx, ry, sx, sy, sz, lock are there only when they are not the usual (user 26. 12. 2026, the handles and the menu), so
//   a scene without them is saved as before: rx, ry  degrees about the object's own X (east) and Y (north) axis, before
//   heading (the turn about Z, up); sx, sy, sz  a size of its own along X, Y, Z times scale, negative = mirrored along
//   it; lock true = not moved, turned, sized or removed. The tilt and the mirror go about the middle of the model.
//   paint  the id of a texture of the mod »Risalnik« that is laid over the object (only when it has one)
// A row:  {id, item, uids: [uid …], wires: bool}   the objects in their order along the line; wires hang between
//         neighbours' wire points (the catalogue's "wires", local metres).
//
// Contract:
//   const sc = createScene()
//   sc.objects (array), sc.lines (array);  sc.get(uid);  sc.add(obj) -> obj (a new uid);  sc.update(uid, patch) -> obj
//   sc.remove(uid);  sc.addLine(item, uids, wires) -> line;  sc.tidyRows() (rows of less than two objects go);  sc.clear()
//   sc.snapshot() before a change (one undo step), sc.undo() / sc.redo() -> true when it went back / forward;  sc.canUndo, sc.canRedo
//   sc.toJSON() -> {version: 1, objects, lines};  sc.load(doc) -> number of objects (a bad doc: 0, the scene empty)
//   mergeDocs(a, b) -> doc   two saved scenes in one (the same uid or row id: b's wins); sc.load() cleans it
//   joinScenes(was, mine, stored) -> doc   what a window changed since `was` put into the scene stored now (store.js kept);  tidy(doc) -> a doc as
//          sc.load() reads it
//   joinRows(a, b) -> [uid …]   two rows that share objects in one: every object of both, in their order along the line;
//          null when they go through the shared ones in a different order
//   rowPositions(points [{E, N}], span, {axis}) -> [{E, N, heading}]   along the polyline from its first point to its
//          last, in equal steps as near span as can be (both ends get one); heading so the model's x axis is across
//          the line (axis "x": along it, a fence)
//   wireCurve(a [x, y, z], b, sag, n = 12) -> [[x, y, z] …]   a parabola sagging sag metres in the middle
//   footprint(E, N, heading, scale, box {x0, x1, z0, z1}) -> [{E, N}] the centre and the 4 corners (model x east,
//          −z north at heading 0)
//   localToWorld(o, [x, y, z], H, mid = [0, 0, 0]) -> {E, N, z}   a point of the model (metres) where it stands (H: its base
//          height; mid: the middle of the model's box (midOf), needed for a tilted or mirrored one)
//   isPlain(o) -> no tilt, no mirror;  corners(o, box, H) -> [{E, N, z}] the 8 corners of the model's box {min, max}
//   restDh(o, box) -> dh at which the lowest corner is where the model's own base is (a tilted one put down)
//   copyOf(o) -> what a copy of the object takes along (not its uid, place, row or lock)
// A field another mod puts on an object (a text up to 200 characters, a number, true / false) is kept: saved, loaded,
// copied, undone. Its mod checks the value itself.

import { joinLists } from "../store.js";

const UNDO_MAX = 40;
const SAG = 0.03;                 // the wire's sag as a share of the span
export const EXTRA = ["rx", "ry", "sx", "sy", "sz", "lock"];
const KNOWN = new Set([...EXTRA, "uid", "cat", "item", "name", "E", "N", "dh", "heading", "scale", "tex", "tint", "line", "gone"]);
const others = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !KNOWN.has(k) && /^[a-z][A-Za-z0-9_]{0,39}$/.test(k)
  && (typeof v === "boolean" || Number.isFinite(v) || (typeof v === "string" && v.length <= 200))).slice(0, 20));

// the optional fields as they are kept: in their range, away when they say nothing
function neat(o) {
  for (const k of ["rx", "ry"]) {
    if (!(k in o)) continue;
    const v = Math.round((180 - ((((180 - +o[k]) % 360) + 360) % 360)) * 1e4) / 1e4;       // (-180, 180]
    if (v) o[k] = v; else delete o[k];
  }
  for (const k of ["sx", "sy", "sz"]) {
    if (!(k in o)) continue;
    const v = +o[k], a = Math.min(20, Math.max(0.05, Math.round(Math.abs(v) * 1e4) / 1e4));
    if (v && Number.isFinite(v) && (v < 0 || a !== 1)) o[k] = v < 0 ? -a : a; else delete o[k];
  }
  if (o.lock !== true) delete o.lock;
  for (const k of Object.keys(o)) if (o[k] === null && !KNOWN.has(k)) delete o[k];       // a mod takes its field away with null
  return o;
}
export const copyOf = (o) => ({ heading: o.heading, scale: o.scale, dh: o.dh, tex: { ...o.tex }, tint: { ...o.tint }, name: o.name,
  ...Object.fromEntries(EXTRA.filter((k) => k !== "lock" && k in o).map((k) => [k, o[k]])), ...others(o) });

export function createScene() {
  let objects = [], lines = [], seq = 1, undo = [], redo = [];
  const nextUid = () => `o${Date.now().toString(36)}${(seq++).toString(36)}`;
  function step(from, to) {
    const s = from.pop();
    if (!s) return false;
    to.push(JSON.stringify(sc.toJSON()));
    ({ objects, lines } = JSON.parse(s));
    return true;
  }
  const sc = {
    get objects() { return objects; },
    get lines() { return lines; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    get(uid) { return objects.find((o) => o.uid === uid) || null; },
    add(o) {
      const obj = { ...others(o), uid: nextUid(), cat: o.cat, item: o.item, name: o.name || "", E: +o.E, N: +o.N, dh: +o.dh || 0,
        heading: (((+o.heading || 0) % 360) + 360) % 360, scale: +o.scale > 0 ? +o.scale : 1,
        tex: { ...(o.tex || {}) }, tint: { ...(o.tint || {}) }, line: o.line || null };
      if (o.gone === true) obj.gone = true;
      for (const k of EXTRA) if (o[k] !== undefined) obj[k] = o[k];
      neat(obj);
      objects.push(obj);
      return obj;
    },
    update(uid, patch) {
      const o = sc.get(uid);
      if (!o) return null;
      Object.assign(o, patch);
      if ("heading" in patch) o.heading = (((+o.heading || 0) % 360) + 360) % 360;
      if ("scale" in patch) o.scale = Math.min(20, Math.max(0.05, +o.scale || 1));
      neat(o);
      return o;
    },
    remove(uid) {
      objects = objects.filter((o) => o.uid !== uid);
      for (const l of lines) l.uids = l.uids.filter((u) => u !== uid);
      sc.tidyRows();
    },
    tidyRows() {
      lines = lines.filter((l) => l.uids.length > 1);
      for (const o of objects) if (o.line && !lines.some((l) => l.id === o.line)) o.line = null;
    },
    addLine(item, uids, wires = true) {
      const line = { id: `l${Date.now().toString(36)}${(seq++).toString(36)}`, item, uids: [...uids], wires: !!wires };
      lines.push(line);
      for (const u of uids) { const o = sc.get(u); if (o) o.line = line.id; }
      return line;
    },
    clear() { objects = []; lines = []; },
    snapshot() {
      undo.push(JSON.stringify(sc.toJSON()));
      redo = [];
      if (undo.length > UNDO_MAX) undo.shift();
    },
    undo: () => step(undo, redo),
    redo: () => step(redo, undo),
    toJSON() { return { version: 1, objects: objects.map((o) => ({ ...o, tex: { ...o.tex }, tint: { ...o.tint } })), lines: lines.map((l) => ({ ...l, uids: [...l.uids] })) }; },
    load(doc) {
      objects = []; lines = [];
      if (!doc || doc.version !== 1 || !Array.isArray(doc.objects)) return 0;
      for (const o of doc.objects) {
        if (!o || typeof o.item !== "string" || !Number.isFinite(+o.E) || !Number.isFinite(+o.N)) continue;
        const k = sc.add(o);
        if (typeof o.uid === "string" && /^[a-z0-9]{1,40}$/.test(o.uid) && !sc.get(o.uid)) k.uid = o.uid;
        k.tex = clean(o.tex, (v) => v === null || (typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v)));
        k.tint = clean(o.tint, (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v));
        k.name = typeof o.name === "string" ? o.name.slice(0, 80) : "";
      }
      for (const l of Array.isArray(doc.lines) ? doc.lines : []) {
        const uids = (l?.uids || []).filter((u) => sc.get(u));
        if (uids.length > 1 && typeof l.item === "string") {
          const line = sc.addLine(l.item, uids, l.wires !== false);
          if (typeof l.id === "string" && /^[a-z0-9]{1,40}$/.test(l.id)) {
            for (const u of uids) sc.get(u).line = l.id;
            line.id = l.id;
          }
        }
      }
      for (const o of objects) if (o.line && !lines.some((l) => l.id === o.line)) o.line = null;
      undo = []; redo = [];
      return objects.length;
    },
  };
  return sc;
}

const list = (d, k) => (d && Array.isArray(d[k]) ? d[k].filter((x) => x && typeof x === "object") : []);

export function tidy(doc) { const sc = createScene(); sc.load(doc); return sc.toJSON(); }

export function joinScenes(was, mine, stored) {
  const one = (k, id) => joinLists(list(was, k), list(mine, k), list(stored, k).filter((x) => typeof x[id] === "string"), (x) => x[id]);
  return { version: 1, objects: one("objects", "uid"), lines: one("lines", "id") };
}

// two saved scenes in one: every object and row of both; where both have the same uid (or row id), b's wins
export function mergeDocs(a, b) {
  const taken = (xs, k) => new Set(xs.map((x) => x[k]).filter((v) => typeof v === "string"));
  const uids = taken(list(b, "objects"), "uid"), rows = taken(list(b, "lines"), "id");
  return { version: 1, objects: [...list(a, "objects").filter((o) => !uids.has(o.uid)), ...list(b, "objects")],
    lines: [...list(a, "lines").filter((l) => !rows.has(l.id)), ...list(b, "lines")] };
}

export function joinRows(a, b) {
  const shared = b.filter((u) => a.includes(u)), order = a.filter((u) => b.includes(u));
  if (shared.length > 1 && shared[0] === order[order.length - 1]) { a = [...a].reverse(); order.reverse(); }     // drawn from the other end
  if (order.some((u, i) => u !== shared[i])) return null;
  const out = [];
  let i = 0, j = 0;
  for (const u of shared) {
    while (a[i] !== u) out.push(a[i++]);
    while (b[j] !== u) out.push(b[j++]);
    out.push(u); i++; j++;
  }
  return [...out, ...a.slice(i), ...b.slice(j)];
}

function clean(obj, ok) {
  const out = {};
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) if (/^[a-z0-9_]{1,30}$/.test(k) && ok(v)) out[k] = v;
  }
  return out;
}

const RAD = Math.PI / 180;

export function rowPositions(points, span, { axis = "z" } = {}) {
  const out = [];
  if (!points || points.length < 2 || !(span > 0)) return out;
  const segs = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], len = Math.hypot(b.E - a.E, b.N - a.N);
    if (len < 1e-6) continue;
    segs.push({ a, b, len, from: total, bearing: ((Math.atan2(b.E - a.E, b.N - a.N) / RAD) + 360) % 360 });
    total += len;
  }
  if (!segs.length) return out;
  const at = (d) => {
    const s = segs.find((x) => d <= x.from + x.len + 1e-9) || segs[segs.length - 1];
    const t = Math.min(1, Math.max(0, (d - s.from) / s.len));
    return { E: s.a.E + (s.b.E - s.a.E) * t, N: s.a.N + (s.b.N - s.a.N) * t,
      heading: axis === "x" ? (s.bearing + 270) % 360 : s.bearing };
  };
  const n = Math.max(1, Math.round(total / span));           // equal spans, as near the wanted one as can be
  for (let k = 0; k <= n; k++) out.push(at((total * k) / n));
  return out;
}

export function wireCurve(a, b, sag = null, n = 12) {
  const span = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const s = sag ?? span * SAG;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * s * t * (1 - t), a[2] + (b[2] - a[2]) * t]);
  }
  return pts;
}

export const isPlain = (o) => !o.rx && !o.ry && !(o.sx < 0) && !(o.sy < 0) && !(o.sz < 0);

export function localToWorld(o, [x, y, z], H, mid = [0, 0, 0]) {
  const r = (o.heading || 0) * RAD, s = o.scale || 1;
  const kx = s * Math.abs(o.sx || 1), ky = s * Math.abs(o.sy || 1), kz = s * Math.abs(o.sz || 1);
  let px = x * kx, py = -z * ky, pz = y * kz;         // the object's own X, Y, Z: model x, −z, y
  if (!isPlain(o)) {
    const cx = mid[0] * kx, cy = -mid[2] * ky, cz = mid[1] * kz, a = (o.rx || 0) * RAD, b = (o.ry || 0) * RAD;
    let qx = px - cx, qy = py - cy, qz = pz - cz;
    if (o.sx < 0) qx = -qx;
    if (o.sy < 0) qy = -qy;
    if (o.sz < 0) qz = -qz;
    [qx, qz] = [qx * Math.cos(b) + qz * Math.sin(b), qz * Math.cos(b) - qx * Math.sin(b)];     // about Y
    [qy, qz] = [qy * Math.cos(a) - qz * Math.sin(a), qy * Math.sin(a) + qz * Math.cos(a)];     // about X
    px = cx + qx; py = cy + qy; pz = cz + qz;
  }
  return { E: o.E + px * Math.cos(r) + py * Math.sin(r), N: o.N - px * Math.sin(r) + py * Math.cos(r), z: H + pz };
}

export const midOf = (box) => (box ? [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2] : [0, 0, 0]);
export function corners(o, box, H = 0) {
  const { min: a, max: b } = box, mid = midOf(box), out = [];
  for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) for (const z of [a.z, b.z]) out.push(localToWorld(o, [x, y, z], H, mid));
  return out;
}
export function restDh(o, box) {
  const dh = box.min.y * (o.scale || 1) * Math.abs(o.sz || 1) - Math.min(...corners(o, box).map((p) => p.z));
  return Math.round(dh * 1000) / 1000 || 0;
}

export function footprint(E, N, heading, scale, box) {
  const o = { E, N, heading, scale };
  const pts = [{ E, N }];
  for (const [x, z] of [[box.x0, box.z0], [box.x1, box.z0], [box.x1, box.z1], [box.x0, box.z1]]) {
    const p = localToWorld(o, [x, 0, z], 0);
    pts.push({ E: p.E, N: p.N });
  }
  return pts;
}
