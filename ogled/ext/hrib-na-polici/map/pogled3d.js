// The look at the print in 3D: the model itself (the triangles of model.js solid), turned by the mouse, a finger or the keys. The picture that was here before stays for a computer without WebGL (tool.js).
//
// Contract:
//   turned({yaw, pitch, near}, {dx, dy, zoom}) -> the new look (pure): yaw round and round, pitch 5° … 89°, near 0.4 … 4
//   await createView(canvas, {lost(), say}) -> V, throws when there is no WebGL
//   V.show(triangles: Float32Array of 9 numbers each, {w, d, h})     mm;  V.home() the first look;  V.fit() after the size of the canvas changed;  V.dispose()
//   drag = turn (on a phone in the window only sideways, up and down scrolls the window; on the whole screen every way), two fingers or the wheel = nearer, arrows and + − the same
const FIRST = { yaw: -25, pitch: 38, near: 1 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const turned = ({ yaw, pitch, near }, { dx = 0, dy = 0, zoom = 1 }) => ({ yaw: ((yaw + dx * 0.45 + 180) % 360 + 360) % 360 - 180, pitch: clamp(pitch + dy * 0.35, 5, 89), near: clamp(near * zoom, 0.4, 4) });

export async function createView(canvas, { lost }) {
  const T = await import("/terrain3d/three.js"), renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32, 1.5, 1, 20000), sun = new T.DirectionalLight("#fff1da", 2.4), stuff = new T.MeshLambertMaterial({ color: "#d9d0bd" });
  scene.background = new T.Color("#0f1822"); scene.add(new T.HemisphereLight("#ffffff", "#6d6a62", 1.1), sun, sun.target);
  let mesh = null, size = null, look = { ...FIRST }, tick = 0, gone = false;
  const draw = () => { cancelAnimationFrame(tick); tick = requestAnimationFrame(() => {
    if (gone || !size || !canvas.clientWidth) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, far = Math.hypot(size.w, size.d, size.h) * 1.75 * Math.max(1, 1.35 * h / w) / look.near, a = look.yaw * Math.PI / 180, p = look.pitch * Math.PI / 180;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.near = far / 100; camera.far = far * 4; camera.up.set(0, 0, 1);
    camera.position.set(Math.sin(a) * Math.cos(p) * far, -Math.cos(a) * Math.cos(p) * far, Math.sin(p) * far + size.h * 0.3); camera.lookAt(0, 0, size.h * 0.3); camera.updateProjectionMatrix();
    sun.position.set(-size.w, size.d, Math.max(size.w, size.d) * 0.9);
    renderer.render(scene, camera);
  }); };
  const move = (by) => { look = turned(look, by); draw(); };
  const at = new Map(), stop = new AbortController(), on = (k, f, o = {}) => canvas.addEventListener(k, f, { signal: stop.signal, ...o }), apart = () => { const [a, b] = [...at.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  on("pointerdown", (e) => { at.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture?.(e.pointerId); });
  on("pointermove", (e) => {
    const was = at.get(e.pointerId); if (!was) return;
    const before = at.size === 2 ? apart() : 0; at.set(e.pointerId, [e.clientX, e.clientY]);
    if (at.size === 2) move({ zoom: apart() / Math.max(1, before) }); else if (at.size === 1) move({ dx: was[0] - e.clientX, dy: e.clientY - was[1] });
  });
  for (const k of ["pointerup", "pointercancel", "lostpointercapture"]) on(k, (e) => at.delete(e.pointerId));
  on("wheel", (e) => { e.preventDefault(); move({ zoom: Math.exp(-e.deltaY * 0.0012) }); }, { passive: false });
  on("dblclick", () => V.home());
  on("keydown", (e) => { const by = { ArrowLeft: { dx: -20 }, ArrowRight: { dx: 20 }, ArrowUp: { dy: 20 }, ArrowDown: { dy: -20 }, "+": { zoom: 1.2 }, "=": { zoom: 1.2 }, "-": { zoom: 1 / 1.2 } }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); move(by); } });
  on("webglcontextlost", (e) => { e.preventDefault(); if (!gone) { V.dispose(); lost(); } });
  const sized = new ResizeObserver(draw); sized.observe(canvas);
  const V = {
    show(tri, s) {
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(tri instanceof Float32Array ? tri : Float32Array.from(tri), 3)); g.computeVertexNormals(); g.translate(-s.w / 2, -s.d / 2, 0);
      if (mesh) { mesh.geometry.dispose(); mesh.geometry = g; } else scene.add(mesh = new T.Mesh(g, stuff));
      size = s; draw();
    },
    home() { look = { ...FIRST }; draw(); }, fit: draw,
    dispose() { if (gone) return; gone = true; cancelAnimationFrame(tick); stop.abort(); sized.disconnect(); mesh?.geometry.dispose(); stuff.dispose(); renderer.dispose(); },
  };
  return V;
}
