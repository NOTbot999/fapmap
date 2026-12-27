// The handles of the selected object in »Teren in voda« › Predmeti (user 26. 12. 2026: "tool for XYZ, rotation and scale
// change of 3D objects", with a picture: a grey ball with a red X, a green Y and a blue Z ring, and a small cross of axes
// in the corner). Everything stands at the middle of the object, has the same size on the screen and is drawn over the
// scene:
//   arrows   move along X (east), Y (north), Z (up)
//   rings    turn about the object's own X, Y, Z axis (only the half that looks at the viewer is drawn and taken)
//   cubes    size along the object's own X, Y, Z; the cube in the middle: all three together
// Shift while dragging: steps (0.5 m, 15°, 0.1×).
// It changes nothing itself: a drag gives the new numbers of the object (scene.js) to `change`.
//
// Contract: const G = createRocice({ eng })
//   G.show(target | null)   target = {o: the object, mid: {E, N, z} its middle, r: its radius (m)}; null hides them
//   G.parts("pvm")          which are there: p arrows, v rings, m cubes
//   G.pick(ray) -> {kind: "move" | "turn" | "size", axis: 0 | 1 | 2 | null} | null
//   G.hover(handle | null)  that handle is lit
//   G.begin(handle, ray, x, y);  G.drag(ray, x, y, steps) -> {patch, text: {axis, kind, value}, keepMid} | null
//          patch: numbers for sc.update; keepMid: the middle has to stay where it was (a turn)
//   G.end()   the drag is over
//   G.point(handle) -> {x, y}   where on the screen (client pixels) a handle can be taken (tests)
//   G.dispose()
//   eulerOf(q) / quatOf(o)  three.js quaternion <-> {heading, rx, ry} (node tests)

import { h } from "/shell/dom.js";
import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry,
  TorusGeometry, Vector3 } from "/terrain3d/three.js";

const RAD = Math.PI / 180;
export const AXIS_COLOURS = ["#ff4530", "#46c83c", "#3f6dff"];        // X, Y, Z as on the user's picture
const NAMES = ["X", "Y", "Z"];
// the object's axes in the scene (three.js: x east, y up, −z north)
const AXES = [new Vector3(1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, 1, 0)];
const ALONG = [1.18, 1.72], BALL = 1, CUBE = 0.62;                    // in ring radii

export const quatOf = (o) => new Quaternion().setFromEuler(new Euler((o.rx || 0) * RAD, -(o.heading || 0) * RAD, -(o.ry || 0) * RAD, "YXZ"));
export function eulerOf(q) {
  const e = new Euler().setFromQuaternion(q, "YXZ"), deg = (v) => Math.round((v / RAD) * 1000) / 1000 || 0;
  return { heading: deg(-e.y), rx: deg(e.x), ry: deg(-e.z) };
}

export function createRocice({ eng }) {
  const root = new Group(), own = new Group();       // own: turned with the object
  root.name = "Ročice";
  root.visible = false;
  root.add(own);
  eng.scene.add(root);
  const handles = [];                                // {kind, axis, seen: [Mesh], grab: Mesh, mat}
  let target = null, parts = "pvm", lit = null, drag = null;
  const trash = [];
  const keepG = (g) => { trash.push(g); return g; };
  const paint = (colour, opacity = 1) => {
    const m = new MeshBasicMaterial({ color: new Color(colour), depthTest: false, depthWrite: false, transparent: true, opacity, fog: false, toneMapped: false });
    trash.push(m);
    return m;
  };
  const unseen = new MeshBasicMaterial();
  trash.push(unseen);
  const mesh = (geo, mat, order = 21) => { const m = new Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; return m; };
  const toAxis = (i) => new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), AXES[i]);

  const ball = mesh(keepG(new SphereGeometry(BALL, 32, 20)), paint("#c9ced4", 0.1), 20);
  root.add(ball);
  // the ring's far half is left out in the shader and in pick()
  function ringMat(colour) {
    const m = paint(colour);
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vNear;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvec3 rcMid = modelMatrix[3].xyz;\nvNear = dot((modelMatrix * vec4(position, 1.0)).xyz - rcMid, normalize(cameraPosition - rcMid)) / length(modelMatrix[0].xyz);");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vNear;")
        .replace("void main() {", "void main() {\nif (vNear < -0.06) discard;");
    };
    return m;
  }
  for (let i = 0; i < 3; i++) {
    const q = toAxis(i), len = ALONG[1] - ALONG[0], at = (d) => AXES[i].clone().multiplyScalar(d);
    const put = (g, geo, mat, d) => { const m = mesh(geo, mat); m.quaternion.copy(q); m.position.copy(at(d)); g.add(m); return m; };
    const grab = (g, geo, d) => { const m = put(g, geo, unseen, d); m.visible = false; return m; };
    const mA = paint(AXIS_COLOURS[i]);
    handles.push({ kind: "move", axis: i, mat: mA, seen: [put(root, keepG(new CylinderGeometry(0.022, 0.022, len, 8)), mA, ALONG[0] + len / 2),
      put(root, keepG(new ConeGeometry(0.085, 0.26, 16)), mA, ALONG[1] + 0.1)], grab: grab(root, keepG(new CylinderGeometry(0.12, 0.12, len + 0.34, 8)), ALONG[0] + len / 2 + 0.12) });
    const ring = (tube) => { const g = keepG(new TorusGeometry(BALL, tube, 8, 96)); g.rotateX(Math.PI / 2); return g; };   // the ring's axis = y
    const mR = ringMat(AXIS_COLOURS[i]);
    handles.push({ kind: "turn", axis: i, mat: mR, seen: [put(own, ring(0.022), mR, 0)], grab: grab(own, ring(0.08), 0) });
    const mS = paint(AXIS_COLOURS[i]);
    handles.push({ kind: "size", axis: i, mat: mS, seen: [put(own, keepG(new CylinderGeometry(0.014, 0.014, CUBE, 6)), mS, CUBE / 2),
      put(own, keepG(new BoxGeometry(0.13, 0.13, 0.13)), mS, CUBE)], grab: grab(own, keepG(new BoxGeometry(0.22, 0.22, 0.22)), CUBE) });
  }
  const mAll = paint("#f4f6f8"), all = mesh(keepG(new BoxGeometry(0.16, 0.16, 0.16)), mAll, 22);
  const allGrab = mesh(keepG(new BoxGeometry(0.24, 0.24, 0.24)), unseen);
  allGrab.visible = false;
  own.add(all, allGrab);
  handles.push({ kind: "size", axis: null, mat: mAll, seen: [all], grab: allGrab });
  const LETTER = { move: "p", turn: "v", size: "m" };
  const usable = (x) => parts.includes(LETTER[x.kind]);

  // the small cross of the axes in the corner of the picture, and the letters at the arrows
  const cross = h("canvas", { class: "ur-axes", width: "176", height: "176" });
  cross.hidden = true;
  const names = NAMES.map((n, i) => { const e = h("span", { class: "ur-axis" }, n); e.style.color = AXIS_COLOURS[i]; e.hidden = true; return e; });
  (eng.canvas.parentElement || document.body).append(cross, ...names);
  let drawnFor = "";
  function drawCross() {
    const c = cross.getContext?.("2d");
    if (!c) return;
    const inv = eng.camera.quaternion.clone().invert(), key = [inv.x, inv.y, inv.z, inv.w].map((v) => v.toFixed(3)).join();
    if (key === drawnFor) return;
    drawnFor = key;
    c.clearRect(0, 0, 176, 176);
    c.lineWidth = 6; c.lineCap = "round"; c.font = "bold 30px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    AXES.map((a, i) => [a.clone().applyQuaternion(inv), i]).sort((a, b) => a[0].z - b[0].z).forEach(([v, i]) => {
      c.strokeStyle = c.fillStyle = AXIS_COLOURS[i];
      c.beginPath(); c.moveTo(88, 88); c.lineTo(88 + v.x * 52, 88 - v.y * 52); c.stroke();
      c.fillText(NAMES[i], 88 + v.x * 70, 88 - v.y * 70);
    });
  }

  const camDir = () => eng.camera.position.clone().sub(root.position).normalize();
  function toScreen(v) {
    const r = eng.canvas.getBoundingClientRect(), p = v.clone().project(eng.camera);
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, behind: p.z > 1 };
  }
  function place() {
    if (!target) return;
    root.position.copy(eng.frame.toLocal(target.mid.E, target.mid.N, target.mid.z));
    root.position.y *= eng.frame.exag || 1;                                      // the scene, not the stretched world group
    own.quaternion.copy(quatOf(target.o));
    const H = eng.canvas.clientHeight || 1, dist = Math.max(0.01, eng.camera.position.distanceTo(root.position));
    const pxM = H / (2 * Math.tan((eng.camera.fov * RAD) / 2) * dist);           // screen pixels of a metre there
    root.scale.setScalar(Math.min(150, Math.max(82, target.r * pxM * 1.1)) / pxM);
    root.updateMatrixWorld(true);
    names.forEach((e, i) => {
      const s = toScreen(root.position.clone().addScaledVector(AXES[i], (ALONG[1] + 0.42) * root.scale.x)), box = eng.canvas.getBoundingClientRect();
      e.hidden = s.behind || !parts.includes("p");
      e.style.left = `${s.x - box.left}px`; e.style.top = `${s.y - box.top}px`;
    });
    drawCross();
  }
  const off = eng.onTick(() => { place(); return false; });

  function show(t) {
    target = t;
    root.visible = !!t;
    cross.hidden = !t;
    if (!t) { for (const e of names) e.hidden = true; drag = null; }
    for (const x of handles) for (const m of x.seen) m.visible = usable(x);
    ball.visible = parts.includes("v");
    place();
    eng.markDirty();
  }
  function hover(x) {
    if (x === lit) return;
    lit = x;
    for (const k of handles) k.mat.color.set(k === x ? "#ffe04a" : k.axis === null ? "#f4f6f8" : AXIS_COLOURS[k.axis]);
    eng.markDirty();
  }
  function hitsOf(rc, x) {
    const dir = camDir();
    return rc.intersectObject(x.grab, false).filter((p) => x.kind !== "turn" || p.point.clone().sub(root.position).dot(dir) > -0.06 * root.scale.x);
  }
  function pick(rc) {
    if (!target) return null;
    let best = null;
    for (const x of handles) {
      if (!usable(x)) continue;
      const p = hitsOf(rc, x)[0];
      // a ring crosses in front of the cubes and arrows, and can be taken anywhere else along it: the small ones first
      const d = p && p.distance + (x.kind === "turn" ? 1e6 : 0);
      if (p && (!best || d < best.d)) best = { x, d, point: p.point };
    }
    return best ? Object.assign(best.x, { at: best.point }) : null;
  }

  // where on the line (from the middle along `dir`) the ray passes nearest, in metres of the scene
  function along(ray, mid, dir) {
    const w = mid.clone().sub(ray.origin), b = dir.dot(ray.direction), d = dir.dot(w), e = ray.direction.dot(w), den = 1 - b * b;
    return den < 1e-4 ? null : (b * e - d) / den;
  }
  function onPlane(ray, mid, n) {
    const k = n.dot(ray.direction);
    if (Math.abs(k) < 1e-6) return null;
    const t = n.dot(mid.clone().sub(ray.origin)) / k;
    return t > 0 ? ray.origin.clone().addScaledVector(ray.direction, t).sub(mid) : null;
  }
  function begin(x, ray, px, py) {
    const o = target.o, mid = root.position.clone(), q = quatOf(o), dir = x.axis === null ? null : AXES[x.axis].clone();
    if (dir && x.kind !== "move") dir.applyQuaternion(q);
    drag = { x, mid, q, dir, px, py, o: { ...o }, scale: root.scale.x, last: 0, turned: 0 };
    if (x.kind === "turn") {
      drag.flat = Math.abs(dir.dot(camDir())) < 0.2;                  // the ring is seen from its edge: along the screen
      const from = drag.flat ? null : onPlane(ray, mid, dir);
      if (from) drag.from = from.normalize();
      else {
        const r = (x.at ? x.at.clone().sub(mid) : new Vector3()).projectOnPlane(dir).normalize(), tan = dir.clone().cross(r);
        const a = toScreen(mid.clone().addScaledVector(r, drag.scale)), b = toScreen(mid.clone().addScaledVector(r, drag.scale).addScaledVector(tan, drag.scale * 0.2));
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        drag.flat = { x: (b.x - a.x) / len, y: (b.y - a.y) / len, rad: 0.2 / len };
      }
    } else if (dir) drag.t0 = along(ray, mid, dir) ?? 0;
  }
  const snap = (v, step, on) => (on ? Math.round(v / step) * step : v);
  const cm = (v) => Math.round(v * 1000) / 1000;
  function dragTo(ray, px, py, steps = false) {
    if (!drag) return null;
    const { x, mid, dir, o } = drag, exag = eng.frame.exag || 1;
    if (x.kind === "move") {
      const t = along(ray, mid, dir);
      if (t === null) return null;
      const d = snap((t - drag.t0) / (x.axis === 2 ? exag : 1), 0.5, steps), f = ["E", "N", "dh"][x.axis];
      return { patch: { [f]: cm(o[f] + d) }, text: { kind: "move", axis: x.axis, value: d } };
    }
    if (x.kind === "turn") {
      let a;
      if (drag.from) {
        const v = onPlane(ray, mid, dir);
        if (!v || v.lengthSq() < 1e-12) return null;
        v.normalize();
        a = Math.atan2(drag.from.clone().cross(v).dot(dir), drag.from.dot(v));
        a += Math.round((drag.last - a) / (2 * Math.PI)) * 2 * Math.PI;           // on past half a turn
        drag.last = a;
      } else a = ((px - drag.px) * drag.flat.x + (py - drag.py) * drag.flat.y) * drag.flat.rad;
      a = snap(a / RAD, 15, steps);
      const q = new Quaternion().setFromAxisAngle(dir, a * RAD).multiply(drag.q);
      return { patch: eulerOf(q), text: { kind: "turn", axis: x.axis, value: x.axis === 2 ? -a || 0 : a }, keepMid: true };
    }
    if (x.axis === null) {
      const v = Math.max(0.05, snap(o.scale * 2 ** ((px - drag.px - (py - drag.py)) / 120), 0.1, steps));
      return { patch: { scale: cm(v) }, text: { kind: "size", axis: null, value: v } };
    }
    const t = along(ray, mid, dir), f = ["sx", "sy", "sz"][x.axis], was = o[f] || 1, t0 = Math.max(drag.t0, 0.2 * drag.scale);
    if (t === null) return null;
    const v = Math.min(20, Math.max(0.05, snap(Math.abs(was) * (1 + (t - drag.t0) / t0), 0.1, steps)));
    return { patch: { [f]: cm(Math.sign(was) * v) }, text: { kind: "size", axis: x.axis, value: v } };
  }
  function point({ kind, axis }) {
    const x = handles.find((k) => k.kind === kind && k.axis === axis);
    if (!x || !target) return null;
    place();
    if (kind !== "turn") {
      const d = kind === "move" ? ALONG[1] : axis === null ? 0 : CUBE, g = kind === "move" ? root : own;
      return toScreen(g.localToWorld((axis === null ? new Vector3() : AXES[axis].clone()).multiplyScalar(d)));
    }
    // the ring's point nearest to the viewer, a little aside so that the other rings do not cross there
    const dir = AXES[axis].clone().applyQuaternion(own.quaternion), near = camDir().projectOnPlane(dir).normalize().applyAxisAngle(dir, 0.35);
    return toScreen(root.position.clone().addScaledVector(near, root.scale.x));
  }
  return {
    show, hover, pick, begin, drag: dragTo, end: () => { drag = null; }, point,
    parts(p) { parts = p; show(target); },
    dispose() { off?.(); eng.scene.remove(root); cross.remove(); for (const e of names) e.remove(); for (const t of trash) t.dispose(); },
  };
}
