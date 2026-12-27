// The water surface of the mod »Gladina« in Slovenija 3D: one big flat sheet at the level, inside the world group (true
// heights; the group's y scale is the height exaggeration, so the water stays at the right place with any of it).
// The sheet follows the camera in 1 km steps, so it always covers the view up to the fog; the ripples are a drawn
// normal map that slides slowly in two directions (lit by the view's own sun and sky, fogged like the terrain).
//
// Contract: const W = createWater(eng)   W.setLevel(m)  W.visible(on)  W.waves(on)  W.tick(dt) -> bool (redraw)
//   W.dispose()

import { CanvasTexture, Color, DoubleSide, Mesh, MeshPhongMaterial, PlaneGeometry, RepeatWrapping } from "/terrain3d/three.js";

const SIZE = 120000;            // m: wider than the view distance (60 km)
const STEP = 1000;              // m: the sheet moves with the camera in these steps (no swimming of the ripples)
const RIPPLE_M = 600;           // m: one tile of the ripple picture on the ground (smaller showed a grid from afar)

// a seamless ripple normal map: a tileable height field from random waves (many directions and lengths, so no
// grid shows), turned into normals (r, g = slope, b = up)
function rippleTexture(n = 512) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d"), img = ctx.createImageData(n, n), d = img.data;
  let seed = 20261217;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const waves = [];
  for (let i = 0; i < 28; i++) {                       // integer wave numbers keep the picture seamless
    const k = 2 + Math.floor(rnd() * 14), a = rnd() * 2 * Math.PI;
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k);
    if (!kx && !ky) continue;
    waves.push([kx, ky, 1 / Math.hypot(kx, ky), rnd() * 2 * Math.PI]);
  }
  const hgt = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 0;
      for (const [kx, ky, amp, ph] of waves) v += amp * Math.sin(2 * Math.PI * (kx * x + ky * y) / n + ph);
      hgt[y * n + x] = v;
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const at = (xx, yy) => hgt[((yy + n) % n) * n + ((xx + n) % n)];
      const sx = at(x + 1, y) - at(x - 1, y), sy = at(x, y + 1) - at(x, y - 1);
      const i = (y * n + x) * 4;
      d[i] = 128 + Math.max(-127, Math.min(127, -sx * 160));
      d[i + 1] = 128 + Math.max(-127, Math.min(127, -sy * 160));
      d[i + 2] = 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(SIZE / RIPPLE_M, SIZE / RIPPLE_M);
  return t;
}

export function createWater(eng) {
  const normal = rippleTexture();
  const mat = new MeshPhongMaterial({
    color: new Color(0x1d6a86), specular: new Color(0x6fa9c8), shininess: 60, transparent: true, opacity: 0.66,
    depthWrite: false, normalMap: normal, side: DoubleSide,     // seen from under the water too
  });
  mat.normalScale.set(0.1, 0.1);
  // on flat ground the water and the terrain lie almost at the same depth: from afar the depth buffer could not tell
  // which is in front and the shore flickered from frame to frame (user 2026-12-19: "voda je twichy"); the water is
  // pulled a little towards the camera in depth only, so at the shore it always wins (no change of its place)
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -4;
  normal.anisotropy = eng.renderer?.capabilities?.getMaxAnisotropy?.() || 1;   // no shimmer at a low angle
  const geo = new PlaneGeometry(SIZE, SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new Mesh(geo, mat);
  mesh.name = "Gladina";
  mesh.renderOrder = 5;                 // after the terrain and the buildings (it is see-through)
  mesh.frustumCulled = false;
  mesh.visible = false;
  eng.world.add(mesh);
  let level = 0, waves = true, lastX = NaN, lastZ = NaN;
  const base = { x: 0, y: 0 }, drift = { x: 0, y: 0 };
  const place = () => { normal.offset.set(base.x + drift.x, base.y + drift.y); };

  function follow() {
    const cam = eng.camera.position;
    const x = Math.round(cam.x / STEP) * STEP, z = Math.round(cam.z / STEP) * STEP;
    if (x === lastX && z === lastZ) return false;
    lastX = x; lastZ = z;
    mesh.position.x = x; mesh.position.z = z;
    // keep the ripples fixed on the ground while the sheet moves
    base.x = ((x / RIPPLE_M) % 1 + 1) % 1;
    base.y = ((-z / RIPPLE_M) % 1 + 1) % 1;
    place();
    return true;
  }

  return {
    setLevel(m) { level = m; mesh.position.y = level; eng.markDirty(); },
    visible(on) { mesh.visible = !!on; if (on) { lastX = NaN; follow(); } eng.markDirty(); },
    waves(on) { waves = !!on; eng.markDirty(); },
    tick(dt) {
      if (!mesh.visible) return false;
      const moved = follow();
      if (!waves) return moved;
      drift.x = (drift.x + dt * 0.004) % 1;          // the water flows slowly, a little to the north-east
      drift.y = (drift.y + dt * 0.003) % 1;
      place();
      return true;
    },
    dispose() {
      eng.world.remove(mesh);
      geo.dispose(); mat.dispose(); normal.dispose();
    },
    get mesh() { return mesh; },
  };
}
