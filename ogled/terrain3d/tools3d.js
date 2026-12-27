// Slovenija 3D tools of phase 11 piece 4 (old Cave Mapper: "Pick on terrain (P)" and "Measure (M)"):
//   📏 Merjenje (key M, rail button): measure.js; clicks on the terrain or on a cave shell
//   📍 Izberi na terenu: one click on the terrain gives {e, n, h, lat, lon}
//      - asked by another part through the bus: "pick:request" {id, title, at?, time} -> "pick:result"
//        {id, e, n, h, lat, lon} or {id, cancelled: true} (Graditelj jam → Umestitev sets the cave entrance there);
//        a request sent before the 3D view was first opened is taken when it mounts (if under 2 minutes old)
//      - key P / the button in "Uredi lego 3D jam" (caveedit.js): moves the cave being edited there
// Texts: tools3d.sl.json (part "tools3d"); styles: tools3d.css.
//
// Contract: const T = await attachTools(view, t)   view = the View3D of view.js
//   T.startPick({title, hint?, at?, done(result|null)})   hint: the bar's own text (else the cave entrance text)   T.endPick(null) cancels; T.pickActive()
//   T.measure (measure.js)                          T.toggleMeasure()
//   A click a tool used is marked e.fapHandled = true (view.js does not pin it then).

import { h } from "../shell/dom.js";
import { loadPartTexts } from "../shared/texts.js";
import { d96ToWgs84, wgs84ToD96 } from "../shared/coords.js";
import { Raycaster, Vector2 } from "./three.js";
import { pickGround } from "./pick.js";
import { Measure } from "./measure.js";

const FRESH_MS = 120000;             // a pick request older than this is not taken when the view mounts
const FAR = 3000;                    // the camera flies to the request's place when it is farther than this

const typing = () => {
  const a = document.activeElement;
  return a && (a.tagName === "TEXTAREA" || a.tagName === "SELECT" || (a.tagName === "INPUT" && !["range", "checkbox", "radio", "button"].includes(a.type)));
};

export async function attachTools(v, t) {
  try { await loadPartTexts("tools3d", "/terrain3d/tools3d.sl.json"); } catch (err) { console.warn(err); }
  if (!document.querySelector("link[data-tools3d]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/terrain3d/tools3d.css", dataset: { tools3d: "1" } }));
  }
  const T = (k, x) => t(`tools3d.${k}`, x);
  const eng = v.eng, canvas = v.canvas;
  const shown = () => v.state.get("view") === "3d";

  // ---- 📏 measure
  const railBtn = v.fab.add({ id: "measure", icon: "ruler", label: T("rail_measure"), onClick: () => toggleMeasure() });
  const measure = new Measure({ engine: eng, layer: v.layer, anchor: v.el, t, heightAt: v.heightAt,
    onChange: (m) => { railBtn.classList.toggle("on", m.active); canvas.classList.toggle("t3-measuring", m.active); } });
  eng.onDraw(() => measure.draw());

  function toggleMeasure() {
    if (measure.active) measure.end();
    else { endPick(null); measure.start(); }
  }

  // the clicked point: the cave shell when it is in front of the terrain (or the terrain is see-through / X-ray),
  // else the terrain; only a cave is marked as one, not a workshop object ("ws:…", workshop3d.js)
  function pickAny(x, y) {
    const g = pickGround(eng, v.heightAt, x, y);
    const rect = canvas.getBoundingClientRect(), rc = new Raycaster();
    rc.setFromCamera(new Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), eng.camera);
    const seen = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    const objs = [...v.objects.values()].filter(seen);
    const hit = objs.length ? rc.intersectObjects(objs, true).find((i) => seen(i.object) && !i.object.isPoints && !i.object.isLine) : null;
    if (hit) {
      const dG = g ? eng.camera.position.distanceTo(eng.frame.toWorld(g.E, g.N, g.z)) : Infinity;
      const through = v.S.terrainOpacity < 0.95 || v.S.xray || v.controls.noclip;
      if (hit.distance < dG || through) {
        const own = (top) => { for (let p = hit.object; p; p = p.parent) if (p === top) return true; return false; };
        const id = [...v.objects].find(([, top]) => own(top))?.[0];
        return { ...eng.frame.toEN(hit.point), on: String(id).startsWith("ws:") ? "object" : "cave" };
      }
    }
    return g ? { E: g.E, N: g.N, z: g.z, on: "terrain" } : null;
  }

  // ---- 📍 pick on the terrain
  let pick = null;
  const barText = h("span", {});
  const bar = h("div", { class: "t3-pickbar", id: "t3-pickbar", hidden: true }, "📍 ", barText, " ",
    h("button", { type: "button", id: "t3-pick-cancel", onclick: () => endPick(null) }, T("pick.cancel")));
  v.el.append(bar);

  function startPick({ title = "", hint = "", at = null, done = () => {} }) {
    if (pick) endPick(null);
    measure.end();
    pick = { done };
    barText.textContent = hint || (title ? T("pick.hint_for", { title }) : T("pick.hint"));
    bar.hidden = false;
    canvas.classList.add("t3-picking");
    if (at) {
      let E = at.e, N = at.n;
      if (!Number.isFinite(E) && Number.isFinite(at.lat)) ({ e: E, n: N } = wgs84ToD96(at.lat, at.lon));
      const cam = eng.frame.toEN(eng.camera.position);
      if (Number.isFinite(E) && Math.hypot(cam.E - E, cam.N - N) > FAR) v._flyTo({ e: E, n: N, title });
    }
  }

  function endPick(res) {
    const p = pick;
    if (!p) return;
    pick = null;
    bar.hidden = true;
    canvas.classList.remove("t3-picking");
    p.done(res);
  }

  const taken = new Set();
  function request(req) {
    if (!req || !req.id || taken.has(req.time)) return;
    taken.add(req.time);
    startPick({ title: req.title, at: req.at, done: (r) => v.bus.emit("pick:result", r ? { id: req.id, ...r } : { id: req.id, cancelled: true }) });
  }
  v.bus.on("pick:request", request);
  const last = v.bus.last("pick:request");
  if (last && Date.now() - (last.time || 0) < FRESH_MS) request(last);

  // ---- clicks: a short click (not a drag) is a point; a short right click ends the measuring
  let down = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.isPrimary === false) down = null;                   // two fingers move the picture
    else if (e.button === 0 || e.button === 2) down = [e.button, e.clientX, e.clientY, performance.now()];
  }, true);
  canvas.addEventListener("pointerup", (e) => {
    if (!down || down[0] !== e.button) return;
    const [, x, y, t0] = down;
    down = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > (e.pointerType === "touch" ? 12 : 5) || performance.now() - t0 > 600) return;
    if (e.button === 2) {
      if (measure.active) { e.fapHandled = true; measure.end(); }
      return;
    }
    if (pick) {
      e.fapHandled = true;
      const g = pickGround(eng, v.heightAt, e.clientX, e.clientY);
      if (!g) { v.toast(T("pick.no_ground")); return; }
      const { lat, lon } = d96ToWgs84(g.E, g.N);
      const res = { e: +g.E.toFixed(2), n: +g.N.toFixed(2), h: +g.z.toFixed(2), lat: +lat.toFixed(7), lon: +lon.toFixed(7) };
      v.pin.show(g.E, g.N, T("pick.picked"));
      endPick(res);
    } else if (measure.active) {
      e.fapHandled = true;
      const p = pickAny(e.clientX, e.clientY);
      if (p) measure.add(p); else v.toast(T("pick.no_ground"));
    }
  }, true);

  // ---- keys (only while Slovenija 3D is shown and no text field has the focus)
  window.addEventListener("keydown", (e) => {
    if (!shown() || typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    let used = true;
    if (e.code === "KeyM" && !e.repeat) toggleMeasure();
    else if (e.code === "KeyP" && !e.repeat) {
      // an extension may use P (the mod Jame: move the cave); without one the key does nothing and names no cave tool
      const pickKey = v.ext?.pickKey;
      if (pickKey && !pickKey()) v.toast(T("pick.p_hint"));
    } else if (e.key === "Escape" && pick) endPick(null);
    else if (e.key === "Escape" && measure.active) measure.end();
    else if (e.key === "Escape" && measure.points.length) measure.clear();
    else if (e.key === "Backspace" && measure.active) measure.undo();
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  });

  return { startPick, endPick, pickActive: () => !!pick, measure, toggleMeasure };
}
