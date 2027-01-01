// The sea of fog in Slovenija 3D: a stack of see-through sheets over the whole country inside the world group (true
// heights, so the height exaggeration keeps it in place). Every corner of a sheet has the height of the fog there and how
// much of it there is (fog.js fieldAt), so the sea may stand higher in one basin than in another and ends towards
// the coast and at the border (country.js). The sheets lie THICK m deep: a slope goes into the fog little by little instead of at a sharp waterline.
// The clumps are one drawn, seamless picture read at three sizes; they drift when asked to. Lit by the view's own sun and
// sky, and faded into its haze like the terrain.
//
// Contract: const S = createSea(eng)   S.setField((E, N) -> {level, cover})   S.visible(on)   S.move(on)   S.light(on: 5 sheets
//   instead of 12)   S.density(0 … 1: how much of the ground the sea hides seen from above)
//   sheetAlpha(full, d) -> the strength of one sheet at density d (pure)   S.tick(dt) -> bool (draw again)   S.dispose()   S.mesh

import { BufferAttribute, CanvasTexture, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, RepeatWrapping,
  ShaderMaterial, Vector2, Vector3 } from "/terrain3d/three.js";
import { GRID, share } from "./country.js";

const THICK = 90, SHEETS = 12, FEW = 5, FULL = 0.97;        // FULL: what the sheets together hide at density 1

// the strength of one sheet at full density -> at density d, so that all of them together hide d as much
export const sheetAlpha = (full, d) => 1 - (1 - full) ** (Math.log(1 - FULL * d) / Math.log(1 - FULL));

// a seamless picture of clumps: r = height, g, b = its slope
function clumps(n = 256) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d"), img = ctx.createImageData(n, n), hgt = new Float32Array(n * n);
  let seed = 61;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let size = 4, amp = 1; size <= 64; size *= 2, amp *= 0.55) {
    const g = Float32Array.from({ length: size * size }, rnd), at = (x, y) => g[(y % size) * size + (x % size)];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * size, v = (y / n) * size, i = Math.floor(u), j = Math.floor(v);
      const f = (t) => t * t * (3 - 2 * t), a = f(u - i), b = f(v - j);
      hgt[y * n + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of hgt) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const h = (x, y) => (hgt[((y + n) % n) * n + ((x + n) % n)] - lo) / (hi - lo), byte = (v) => Math.max(0, Math.min(255, 128 + v * 900));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    img.data[i] = h(x, y) * 255;
    img.data[i + 1] = byte(h(x - 1, y) - h(x + 1, y));
    img.data[i + 2] = byte(h(x, y - 1) - h(x, y + 1));
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

const VERT = `
attribute float aLevel; attribute float aCover; attribute float aSheet;
uniform float uThick; uniform float uCount;
varying vec2 vEN; varying float vCover; varying float vSheet; varying float vDist;
void main() {
  vEN = position.xz; vCover = aCover; vSheet = aSheet / (uCount - 1.0);
  vec4 mv = modelViewMatrix * vec4(position.x, aLevel - uThick * (1.0 - vSheet), position.z, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D uMap; uniform vec2 uDrift; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform float uAlpha;
uniform vec3 uHaze; uniform float uNear; uniform float uFar;
varying vec2 vEN; varying float vCover; varying float vSheet; varying float vDist;
void main() {
  float cover = smoothstep(0.35, 0.65, vCover);
  if (cover < 0.01) discard;
  vec3 a = texture2D(uMap, vEN / 9000.0 + uDrift).rgb, b = texture2D(uMap, vEN.yx / 2300.0 - uDrift * 2.0).rbg;
  vec3 c = texture2D(uMap, vEN / 610.0 + uDrift * 5.0).rgb;
  float near = 1.0 - smoothstep(3000.0, 14000.0, vDist);
  // from far away the small picture would be seen to repeat: a bigger one takes over
  float mid = 1.0 - smoothstep(15000.0, 60000.0, vDist);
  vec3 d = texture2D(uMap, vEN.yx / 71000.0 + uDrift * 0.15).rbg;
  float h = mix(d.r, a.r, mid) * 0.5 + mix(0.5, b.r, mid) * 0.35 + mix(0.5, c.r, near) * 0.15;
  // the upper sheets are only there where a clump stands high, the lower ones close the sea
  float body = 1.0 - smoothstep(h - 0.12, h + 0.12, vSheet * 0.85);
  float alpha = cover * body * uAlpha;
  if (alpha < 0.001) discard;
  vec2 s = mix((d.gb - 0.5) * 0.7, (a.gb - 0.5) * 1.1 + (b.gb - 0.5) * 0.9, mid) + (c.gb - 0.5) * 0.5 * near;
  vec3 n = normalize(vec3(s.x, 1.0, s.y));
  float day = max(0.0, dot(n, uSun)) * 0.75 + max(0.0, uSun.y) * 0.25;
  vec3 col = (uSky + uSunCol * day) * (0.80 + 0.20 * vSheet);
  col = mix(col, uHaze, smoothstep(uNear, uFar, vDist) * 0.75);
  gl_FragColor = vec4(min(col, vec3(1.0)), alpha);
  #include <colorspace_fragment>
}`;

export function createSea(eng) {
  const { nx, ny } = GRID;
  const pos = new Float32Array(nx * ny * 3), level = new Float32Array(nx * ny), cover = new Float32Array(nx * ny), idx = [];
  const place = (i, j) => [GRID.e0 + i * GRID.cell, GRID.n0 + j * GRID.cell];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = eng.frame.toLocal(...place(i, j), 0), k = j * nx + i;
    pos[k * 3] = p.x; pos[k * 3 + 2] = p.z;
    if (i < nx - 1 && j < ny - 1) idx.push(k, k + 1, k + nx, k + 1, k + nx + 1, k + nx);
  }
  const geo = new InstancedBufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("aLevel", new BufferAttribute(level, 1));
  geo.setAttribute("aCover", new BufferAttribute(cover, 1));
  // all the sheets, also when fewer are drawn: three.js keeps the size of the first drawing as the most there can be
  geo.setAttribute("aSheet", new InstancedBufferAttribute(Float32Array.from({ length: SHEETS }, (_, i) => i), 1));
  geo.setIndex(idx);
  const map = clumps();
  map.anisotropy = Math.min(4, eng.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  const u = { uMap: { value: map }, uDrift: { value: new Vector2() }, uThick: { value: THICK }, uCount: { value: SHEETS }, uAlpha: { value: 0.4 }, uSun: { value: new Vector3(0, 1, 0) },
    uSunCol: { value: new Color() }, uSky: { value: new Color() }, uHaze: { value: new Color() }, uNear: { value: 8000 }, uFar: { value: 30000 } };
  const mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, transparent: true, depthWrite: false, side: DoubleSide });
  const mesh = new Mesh(geo, mat);
  mesh.name = "Morje megle";
  mesh.renderOrder = 6;                  // after the terrain, the buildings and the water of other mods
  mesh.frustumCulled = false;
  mesh.visible = false;
  eng.world.add(mesh);
  let moving = true, dense = 1;

  function sheets(n) {                   // the lowest first: seen from above they are drawn from far to near
    geo.instanceCount = u.uCount.value = n;
    u.uAlpha.value = sheetAlpha(n === SHEETS ? 0.4 : 0.68, dense);
    eng.markDirty();
  }
  sheets(SHEETS);

  function follow() {
    const sun = eng.sun, f = eng.scene.fog;
    u.uSun.value.copy(sun.position).normalize();
    u.uSunCol.value.copy(sun.color).multiplyScalar(Math.min(0.6, sun.intensity * 0.24));
    u.uSky.value.copy(eng.hemi.color).multiplyScalar(Math.min(0.55, eng.hemi.intensity * 0.36));
    if (f) { u.uHaze.value.copy(f.color); u.uNear.value = f.near; u.uFar.value = f.far; }
  }

  return {
    setField(field) {
      let last = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const f = field(...place(i, j)), k = j * nx + i;
        level[k] = f.level ?? last; cover[k] = f.level === null ? 0 : f.cover * share(i, j);
        last = level[k];
      }
      geo.attributes.aLevel.needsUpdate = geo.attributes.aCover.needsUpdate = true;
      eng.markDirty();
    },
    visible(on) { mesh.visible = !!on; eng.markDirty(); },
    move(on) { moving = !!on; eng.markDirty(); },
    light(on) { sheets(on ? FEW : SHEETS); },
    density(d) { dense = d; sheets(geo.instanceCount); },
    tick(dt) {
      if (!mesh.visible) return false;
      follow();
      if (!moving) return false;
      u.uDrift.value.x = (u.uDrift.value.x + dt * 0.0005) % 20;            // 20: a whole number of pictures at every size
      u.uDrift.value.y = (u.uDrift.value.y + dt * 0.0002) % 20;
      return true;
    },
    dispose() { eng.world.remove(mesh); geo.dispose(); mat.dispose(); map.dispose(); },
    get mesh() { return mesh; },
  };
}
