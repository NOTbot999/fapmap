// A small 3D world of its own in a canvas of a mod's window: the camera (turn around it, or walk on it), the light, names, clicks. It has nothing to
// do with the state of Slovenija 3D. Used by the collection »Kaj če …?« (Obrnjena Slovenija, Planet Slovenija).
//
// Contract:
//   landColors(C, i, out, at)            the colour of a cell of country.js (0 … 1 rgb) by its land cover and height
//   createWorld(canvas, {ground(p: Vector3) -> {point, up} (where one stands, for walking), size (m or any unit: how far away the camera may go)}) -> W
//   W.scene, W.camera, W.draw(), W.add(mesh), W.dispose()
//   W.orbit({yaw, pitch, dist, target})  look from outside; any part may be left out; in a narrow window the camera steps back by itself;   W.mode "orbit" | "walk"
//   W.walk({at: Vector3, face: Vector3, eye, speed}) -> on the ground: arrows or W A S D go and turn, a drag looks around;   W.at, W.face
//   W.names([{text, at: Vector3, up: Vector3}], height)   labels that always face the camera (their size is in units of the world)
//   W.photo(wide = 1000) -> canvas | null      the picture as it is now, at least so many pixels wide (drawn at once: a canvas of WebGL is empty after its frame); null = the window has no size
//   W.pick(event) -> {point, object} | null
//   W.onMove = fn()   the user walked or turned
import { WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Vector3, Vector2, Raycaster, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace, Color, Quaternion } from "/terrain3d/three.js";
import { NONE } from "/shared/country.js";

const D = Math.PI / 180;
const COVER = [[0.55, 0.69, 0.38], [0.78, 0.74, 0.46], [0.22, 0.43, 0.25], [0.24, 0.5, 0.72], [0.62, 0.58, 0.56]], ROCK = [0.74, 0.73, 0.71];
export function landColors(C, i, out, at) {
  const z = C.z[i];
  let r = 0, g = 0, b = 0, sum = 0;
  if (z !== NONE) for (let k = 0; k < 5; k++) { const v = C.cover[k][i]; if (v) { r += COVER[k][0] * v; g += COVER[k][1] * v; b += COVER[k][2] * v; sum += v; } }
  if (!sum) { r = COVER[0][0]; g = COVER[0][1]; b = COVER[0][2]; sum = 1; }
  const high = z === NONE ? 0 : Math.max(0, Math.min(1, (z - 1500) / 600));
  out[at] = (r / sum) * (1 - high) + ROCK[0] * high; out[at + 1] = (g / sum) * (1 - high) + ROCK[1] * high; out[at + 2] = (b / sum) * (1 - high) + ROCK[2] * high;
}

function label(text) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), font = "600 44px system-ui";
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 36; c.height = 66;
  g.font = font; g.fillStyle = "rgba(15,23,32,0.82)"; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 16); g.fill();
  g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(text, 18, 35);
  const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace;
  const s = new Sprite(new SpriteMaterial({ map, depthTest: true, transparent: true, fog: false }));
  s.userData.ratio = c.width / c.height; s.center.set(0.5, 0);
  return s;
}

export function createWorld(canvas, { ground, size, sky = "#bcd3e6" }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true }), scene = new Scene(), camera = new PerspectiveCamera(50, 1, size / 1e5, size * 20);
  const sun = new DirectionalLight("#fff6e6", 2.6), sky_ = new HemisphereLight("#dcebff", "#6b7050", 1.1);
  scene.background = new Color(sky); sun.position.set(-0.6, 0.75, -0.5); scene.add(sun, sky_);
  const cam = { yaw: 0, pitch: 45, dist: size, target: new Vector3() }, me = { at: new Vector3(), face: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0), look: 0, eye: 1, speed: 1 }, keys = new Set();
  let asked = 0, sharp = 0, dead = false, drag = null, last = 0, tags = [], tagH = 1;
  const W = { scene, camera, draw, dispose, mode: "orbit", onMove: null, at: me.at, face: me.face,
    add(m) { scene.add(m); draw(); return m; },
    orbit(v = {}) {
      W.mode = "orbit"; keys.clear();
      if (v.yaw !== undefined) cam.yaw = ((v.yaw % 360) + 360) % 360;
      if (v.pitch !== undefined) cam.pitch = Math.max(-89, Math.min(89, v.pitch));
      if (v.dist !== undefined) cam.dist = Math.max(size / 200, Math.min(size * 4, v.dist));
      if (v.target) cam.target.copy(v.target);
      draw();
    },
    get yaw() { return cam.yaw; }, get dist() { return cam.dist; },
    walk({ at, face, eye, speed }) { W.mode = "walk"; me.eye = eye ?? me.eye; me.speed = speed ?? me.speed; if (at || face) me.look = 0; if (face) me.face.copy(face); if (at) me.at.copy(at); settle(); draw(); },
    names(list, height) {
      for (const s of tags) { scene.remove(s); s.material.map.dispose(); s.material.dispose(); }
      tagH = height;
      tags = list.map(({ text, at }) => { const s = label(text); s.position.copy(at); scene.add(s); return s; });
      draw();
    },
    photo(wide = 1000) { const w = canvas.clientWidth; if (!w) return null; cancelAnimationFrame(asked); sharp = Math.max(1, Math.min(6, wide / w)); paint(performance.now()); sharp = 0; if (!canvas.width) return null; const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height; c.getContext("2d").drawImage(canvas, 0, 0); draw(); return c; },
    pick(ev) {
      const c = canvas.getBoundingClientRect(), r = new Raycaster();
      r.setFromCamera(new Vector2((ev.clientX - c.left) / c.width * 2 - 1, 1 - (ev.clientY - c.top) / c.height * 2), camera);
      return r.intersectObjects(scene.children.filter((o) => o.isMesh && o.visible), false)[0] || null;
    },
  };
  // on the ground, and the direction flat on it
  function settle() {
    const g = ground(me.at);
    me.at.copy(g.point); me.up.copy(g.up);
    me.face.addScaledVector(me.up, -me.face.dot(me.up));
    if (me.face.lengthSq() < 1e-9) me.face.set(1, 0, 0).addScaledVector(me.up, -me.up.x);
    me.face.normalize();
  }
  const turn = (deg) => { me.face.applyQuaternion(new Quaternion().setFromAxisAngle(me.up, deg * D)); };
  const GO = { ArrowUp: 1, KeyW: 1, ArrowDown: -1, KeyS: -1 }, TURN = { ArrowLeft: 1, KeyA: 1, ArrowRight: -1, KeyD: -1 };
  function step(dt) {
    let go = 0, side = 0;
    for (const k of keys) { go += GO[k] || 0; side += TURN[k] || 0; }
    if (side) turn(Math.sign(side) * 80 * dt);
    if (go) me.at.addScaledVector(me.face, Math.sign(go) * me.speed * dt * (keys.has("Shift") ? 3 : 1));
    settle(); W.onMove?.();
  }
  function draw() { if (!asked && !dead) asked = requestAnimationFrame(paint); }
  function paint(now) {
    asked = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (dead || !w || !h) return;
    if (W.mode === "walk" && [...keys].some((k) => k in GO || k in TURN)) { step(Math.min(0.1, last ? (now - last) / 1000 : 0.016)); last = now; draw(); } else last = 0;
    const px = sharp || Math.min(2, (devicePixelRatio || 1) * Math.max(1, canvas.currentCSSZoom || 1));
    if (canvas.width !== Math.floor(w * px) || canvas.height !== Math.floor(h * px)) { renderer.setPixelRatio(px); renderer.setSize(w, h, false); }
    camera.aspect = w / h; camera.fov = W.mode === "walk" ? 65 : 45; camera.updateProjectionMatrix();
    if (W.mode === "walk") {
      const eye = me.at.clone().addScaledVector(me.up, me.eye), to = me.face.clone().multiplyScalar(Math.cos(me.look * D)).addScaledVector(me.up, Math.sin(me.look * D));
      camera.position.copy(eye); camera.up.copy(me.up); camera.lookAt(eye.add(to));
    } else {
      const y = cam.yaw * D, p = cam.pitch * D;
      camera.position.set(-Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(cam.dist * Math.max(1, h / w)).add(cam.target);
      camera.up.set(0, 1, 0); camera.lookAt(cam.target);
    }
    // names keep a readable size on the picture
    for (const s of tags) { const k = Math.min(tagH, camera.position.distanceTo(s.position) * 0.035); s.scale.set(k * s.userData.ratio, k, 1); }
    if (!renderer.getContext().isContextLost()) renderer.render(scene, camera);      // (lost: the window was made anew)
  }
  const events = {
    pointerdown(ev) { drag = [ev.clientX, ev.clientY]; canvas.focus({ preventScroll: true }); try { canvas.setPointerCapture(ev.pointerId); } catch { /* a made-up pointer in a test */ } },
    pointermove(ev) {
      if (!drag) return;
      const dx = ev.clientX - drag[0], dy = ev.clientY - drag[1];
      drag = [ev.clientX, ev.clientY];
      if (W.mode === "walk") { turn(dx * 0.25); me.look = Math.max(-80, Math.min(80, me.look + dy * 0.25)); draw(); } else W.orbit({ yaw: cam.yaw - dx * 0.4, pitch: cam.pitch + dy * 0.3 });
      W.onMove?.();
    },
    pointerup() { drag = null; }, pointercancel() { drag = null; },
    keydown(ev) {
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
      if (ev.key === "Shift") { keys.add("Shift"); return; }
      if (W.mode === "walk" && (ev.code in GO || ev.code in TURN)) keys.add(ev.code);
      else if (W.mode === "orbit" && ev.key.startsWith("Arrow")) W.orbit({ yaw: cam.yaw + ({ ArrowLeft: 5, ArrowRight: -5 }[ev.key] || 0), pitch: cam.pitch + ({ ArrowUp: 4, ArrowDown: -4 }[ev.key] || 0) });
      else if (W.mode === "orbit" && (ev.key === "+" || ev.key === "-")) W.orbit({ dist: cam.dist * (ev.key === "-" ? 1.12 : 0.89) });
      else return;
      ev.preventDefault(); ev.stopPropagation(); draw();
    },
    keyup(ev) { if (ev.key === "Shift") keys.delete("Shift"); keys.delete(ev.code); },
    blur() { keys.clear(); },
  };
  const wheel = (ev) => { ev.preventDefault(); if (W.mode === "orbit") W.orbit({ dist: cam.dist * (ev.deltaY > 0 ? 1.12 : 0.89) }); };
  canvas.style.touchAction = "none"; canvas.tabIndex = 0;
  for (const [k, f] of Object.entries(events)) canvas.addEventListener(k, f);
  canvas.addEventListener("wheel", wheel, { passive: false });
  const watch = new ResizeObserver(draw); watch.observe(canvas);
  function dispose() {
    dead = true; cancelAnimationFrame(asked); watch.disconnect(); keys.clear();
    for (const [k, f] of Object.entries(events)) canvas.removeEventListener(k, f);
    canvas.removeEventListener("wheel", wheel);
    scene.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    renderer.dispose(); renderer.forceContextLoss();                  // a browser allows few pictures of this kind at once
  }
  return W;
}
