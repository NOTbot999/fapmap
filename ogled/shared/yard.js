// A real place in a small 3D window, on which one puts things in real size (plot.js, things.js; the place: standing.js). For the mods Prazen prostor, Moj predlog and Veselica.
//
// Contract:
//   yardOf(M, {kinds: [id …], half = 90, count = 91, changed()}) -> Y      M of modkit.js; keeps the place, the things and the hidden houses in M.keep
//   Y.el (for M.body);  Y.start() (at open: the kept place), Y.stop() (at close), Y.go(lat, lon, kept = null: {things, houses} to put there)
//   Y.things, Y.set(list) (all at once), Y.add(kind, x, z, turn), Y.P (standing.js) | null, Y.at {lat, lon, e, n} | null, Y.busy
//   Y.hidden -> [house of standing.js …] taken away;  Y.steep(thing) -> m between its lowest and highest corner
//   Y.swapBtn(text, list, then?) -> a button that puts the whole list there; it asks once more when things stand there already
//   Y.walls(thing) -> bool: it stands in a building;
//   Y.before(on): the place as it is today, without the things;  Y.shot(before) -> canvas | null;  Y.ring(r | null): a circle of r metres on the ground
//   Texts: mesto.y_* of web/shared/sl.json
import { btn, row, note, num, h, clear } from "/shared/modkit.js";
import { wgs84ToD96 } from "/shared/coords.js";
import { KINDS, corners, clash, holds } from "/shared/plot.js";

const MOST = 60;
export function yardOf(M, { kinds, half = 90, count = 91, changed = () => {} }) {
  const { layer, host: { L, map, api, t } } = M, W = (k, v) => t(`mesto.${k}`, v); let P = null, X = null, B = null, job = 0, arm = null, sel = -1, meshes = [], mark = null, circle = null, down = null, was = false, later = 0;
  const frame = h("div", {}), tell = h("div", { class: "mk-note" }), pal = h("div", { class: "mk-row", role: "group", "aria-label": W("y_things") }), bar = h("div", { class: "mk-row" }), box = h("div", { hidden: true }, frame, pal, tell, bar);
  // a button that asks once more when something would be lost
  function sureBtn(text, fn, need, opts = {}, ask = W("y_sure")) { let on = 0; const back = () => { clearTimeout(on); on = 0; b.textContent = text; }, b = btn(text, () => { if (on || !need()) { back(); fn(); } else { b.textContent = ask; on = setTimeout(back, 4000); } }, opts); return b; }
  const tools = kinds.map((k) => btn(KINDS[k].icon, () => { arm = arm === k ? null : k; sel = -1; paint(); }, { title: `${W(`y_${k}`)} (${size(k)})` })), house = btn(W("y_house"), () => { arm = arm === "house" ? null : "house"; sel = -1; paint(); }, { title: W("y_house_tip") }); function size(k) { const { w, d } = KINDS[k]; return `${num(w, w % 1 ? 1 : 0)} × ${num(d, d % 1 ? 1 : 0)} m`; }
  const left = btn("⟲", () => turn(-15), { title: W("y_left") }), right = btn("⟳", () => turn(15), { title: W("y_right") }), gone = btn("🗑", () => { if (sel >= 0) { Y.things.splice(sel, 1); sel = -1; built(); } }, { title: W("y_del") }), old = btn(W("y_before"), () => { Y.before(!was); }), walk = btn(W("y_walk"), () => { walking(P.W.mode !== "walk"); }), wipe = sureBtn(W("y_clear"), () => { for (const o of P.houses) o.gone = false; Y.set([]); }, () => Y.things.length || Y.hidden.length);
  pal.append(...tools, house); bar.append(left, right, gone, old, walk, wipe);
  const pick = row(sureBtn(W("y_pick"), async () => { const p = await M.pick(W("y_picking")); if (p) Y.go(p[0], p[1]); }, () => Y.things.length || Y.hidden.length, { primary: true }, W("y_new")));
  const Y = { el: h("div", {}, pick, box), box, things: [], P: null, at: null, busy: false, go, add(kind, x, z, turn_ = 0) { if (!KINDS[kind] || Y.things.length >= MOST) return false; Y.things.push({ kind, x, z, turn: turn_ }); sel = Y.things.length - 1; built(); return true; }, set(list) { Y.things = list.filter((o) => KINDS[o?.kind] && [o.x, o.z].every(Number.isFinite)).slice(0, MOST).map((o) => ({ kind: o.kind, x: o.x, z: o.z, turn: Number.isFinite(o.turn) ? o.turn : 0 })); sel = -1; built(); },
    get hidden() { return P ? P.houses.filter((o) => o.gone) : []; }, steep(o) { const y = corners(o).map(([x, z]) => P.at(x, z)); return Math.max(...y) - Math.min(...y); },
    swapBtn: (text, list, then = () => {}) => sureBtn(text, () => { then(); Y.set(list); }, () => Y.things.length > 0),
    walls(o) { const c = corners(o), pts = [[o.x, o.z], ...c, ...c.map((p, i) => [(p[0] + c[(i + 1) % 4][0]) / 2, (p[1] + c[(i + 1) % 4][1]) / 2])]; return o.kind !== "lawn" && P.houses.some((q) => !q.gone && (pts.some(([x, z]) => holds(q.ring, x, z)) || q.ring.some(([x, z]) => holds(c, x, z)))); },
    before(on) { was = on; show(); paint(); }, ring(r) { circle = r; hoop(); },
    async start() { if (Y.at || Y.busy) return; const k = await M.keep.load(); if (Y.at || Y.busy) return; if (Number.isFinite(k?.lat) && Number.isFinite(k?.lon)) go(k.lat, k.lon, k); else M.say(W("y_first")); }, stop() { if (later) { clearTimeout(later); later = 0; if (Y.at) saving(); } if (Y.busy) { job++; P?.stop(); Y.busy = false; box.hidden = !Y.at; M.say(); } },
    shot(before) { if (!P) return null; const now = was, kept = sel; was = before; sel = -1; show(); const c = P.W.photo(); was = now; sel = kept; show(); return c; } };
  async function go(lat, lon, kept = null) {
    const my = ++job, c = wgs84ToD96(lat, lon); Y.busy = true; box.hidden = true; M.say(W("y_reading")); arm = null; sel = -1;
    try {
      const S = await import("/shared/standing.js"); X ||= await import("/terrain3d/three.js"); B ||= await import("/shared/things.js"); if (my !== job) return; if (!P) { const cv = h("canvas", { class: "mk-pic", style: "height:min(44vh,330px);touch-action:none", role: "img", "aria-label": W("y_look") }); clear(frame).append(cv); P = Y.P = S.createPlace(cv); P.W.canvas = cv; hands(cv); }
      if (!(await P.load({ api, e: c.e, n: c.n, half, count, trees: 700 })) || my !== job) return; Y.busy = false; clearTimeout(later); Y.at = { lat, lon, e: c.e, n: c.n }; was = false; layer.clearLayers();
      const cut = Array.isArray(kept?.houses) ? kept.houses : []; for (const o of P.houses) o.gone = cut.some((q) => Math.hypot(q[0] - o.e, q[1] - o.n) < 1.5);
      Y.things = []; box.hidden = false; M.say(P.lost.forest || P.lost.holes ? t("drugeoci.lost") : P.late ? W("y_late") : ""); L.circleMarker([lat, lon], { radius: 9, color: "#f97316", weight: 3, fillOpacity: 0.25, interactive: false }).addTo(layer); map.setView([lat, lon], Math.max(17, map.getZoom()), { animate: false }); walking(false); Y.set(Array.isArray(kept?.things) ? kept.things : []);
    } catch (e) { if (my !== job) return; Y.busy = false; box.hidden = !Y.at; console.error("yard", e); M.say(W(e.empty ? "y_empty" : "y_failed"), true); }
  }
  const saving = () => M.keep.update((k) => ({ ...k, lat: Y.at.lat, lon: Y.at.lon, things: Y.things.map((o) => ({ ...o, x: +o.x.toFixed(2), z: +o.z.toFixed(2) })), houses: Y.hidden.map((o) => [+o.e.toFixed(1), +o.n.toFixed(1)]) }));
  function built() {
    for (const g of meshes) { P.W.scene.remove(g); B.freeThing(g); } meshes = Y.things.map((o, i) => { const g = B.makeThing(o.kind); g.traverse((q) => { q.userData.i = i; }); place(g, o); P.W.scene.add(g); return g; }); show(); paint(); hoop(); changed(); clearTimeout(later); later = setTimeout(() => { later = 0; if (Y.at) saving().then((ok) => { if (!ok) M.say(W("y_unsaved"), true); }); }, 700);
  }
  // it stands on the highest corner, so that nothing sinks into a slope; the gap below is real: there would have to be a wall
  const place = (g, o) => { const y = corners(o).map(([x, z]) => P.at(x, z)); g.position.set(o.x, o.kind === "tree" || o.kind === "lamp" ? P.at(o.x, o.z) : Math.max(P.at(o.x, o.z), ...y), o.z); g.rotation.y = -o.turn * Math.PI / 180; };
  function show() { if (!P) return; for (const g of meshes) g.visible = !was; for (const o of P.houses) o.mesh.visible = was || !o.gone; frameSel(); P.W.draw(); }
  function frameSel() { if (mark) { P.W.scene.remove(mark); mark.geometry.dispose(); mark.material.dispose(); mark = null; } const o = Y.things[sel]; if (!o || was) return; const c = corners(o).map(([x, z]) => new X.Vector3(x, P.at(x, z) + 0.25, z)); mark = new X.LineLoop(new X.BufferGeometry().setFromPoints(c), new X.LineBasicMaterial({ color: "#f97316", depthTest: false })); P.W.scene.add(mark); }
  let loop = null; function hoop() { if (!P) return; if (loop) { P.W.scene.remove(loop); loop.geometry.dispose(); loop.material.dispose(); loop = null; } if (circle) { const p = Array.from({ length: 96 }, (_, i) => { const a = i * Math.PI / 48, x = circle * Math.cos(a), z = circle * Math.sin(a); return new X.Vector3(x, P.at(x, z) + 0.4, z); }); loop = new X.LineLoop(new X.BufferGeometry().setFromPoints(p), new X.LineBasicMaterial({ color: "#2563eb" })); P.W.scene.add(loop); } P.W.draw(); }
  function walking(on) { if (on) { const [x, z] = P.free(0, 22); P.W.walk({ at: new X.Vector3(x, 0, z), face: new X.Vector3(-x, 0, -z), eye: 1.65, speed: 3 }); P.W.canvas.focus({ preventScroll: true }); } else P.W.orbit({ yaw: 0, pitch: 38, dist: 75, target: new X.Vector3(0, 0, 0) }); paint(); }
  function paint() {
    tools.forEach((b, i) => b.classList.toggle("on", arm === kinds[i])); house.classList.toggle("on", arm === "house"); old.classList.toggle("on", was); if (P) walk.classList.toggle("on", P.W.mode === "walk"); const o = Y.things[sel]; for (const b of [left, right, gone]) b.disabled = !o || was; for (const b of [...tools, house]) b.disabled = was;
    let s = was ? W("y_today") : arm === "house" ? W("y_house_tip") : arm ? W("y_put", { what: W(`y_${arm}`), size: size(arm) }) : W("y_tip"); if (o && !was) { const up = Y.steep(o); s = [W("y_sel", { what: W(`y_${o.kind}`), size: size(o.kind) }), up > 0.4 && o.kind !== "tree" && o.kind !== "lamp" ? W("y_steep", { m: num(up, 1) }) : "", Y.things.some((q, i) => i !== sel && q.kind !== "lawn" && o.kind !== "lawn" && clash(q, o)) ? W("y_clash") : "", Y.walls(o) ? W("y_wall") : ""].filter(Boolean).join(" "); } if (!was && !arm && !o && Y.at) { const n = Y.things.filter((q) => Y.walls(q)).length; if (n) s = `${W("y_walls", { n })} ${s}`; } tell.textContent = s;
  }
  function turn(a) { const o = Y.things[sel]; if (!o) return; o.turn = (o.turn + a + 360) % 360; built(); }
  function hands(cv) {
    cv.addEventListener("pointerdown", (ev) => { down = [ev.clientX, ev.clientY]; }); cv.addEventListener("pointerup", (ev) => { const d = down; down = null; if (d && Math.hypot(ev.clientX - d[0], ev.clientY - d[1]) < 5 && ev.button === 0) hit(ev); });
    cv.addEventListener("keydown", (ev) => { if (ev.key === "Delete" && sel >= 0) { gone.click(); ev.preventDefault(); ev.stopPropagation(); } else if (ev.key === "Escape" && (arm || sel >= 0)) { arm = null; sel = -1; show(); paint(); ev.stopPropagation(); } });
  }
  function hit(ev) {
    if (was || !Y.at) return; const r = P.W.canvas.getBoundingClientRect(), ray = new X.Raycaster(); ray.setFromCamera(new X.Vector2((ev.clientX - r.left) / r.width * 2 - 1, 1 - (ev.clientY - r.top) / r.height * 2), P.W.camera); const g = P.W.pick(ev);
    if (arm === "house") { const o = P.houses.find((q) => q.mesh === g?.object); if (o) { o.gone = true; arm = null; built(); } else { M.say(W("y_no_house"), true); setTimeout(() => M.say(), 2500); } return; }
    const thing = ray.intersectObjects(meshes, true)[0]; if (!arm && thing && (!g || thing.distance <= g.distance + 0.3)) { sel = thing.object.userData.i; show(); paint(); return; }
    if (!g || g.object !== P.land) return; const { x, z } = g.point; if (Math.max(Math.abs(x), Math.abs(z)) > half - 3) return; if (arm) { if (!Y.add(arm, x, z, 0)) M.say(W("y_full", { n: MOST }), true); return; } const o = Y.things[sel]; if (o) { o.x = x; o.z = z; built(); }
  }
  return Y;
}
