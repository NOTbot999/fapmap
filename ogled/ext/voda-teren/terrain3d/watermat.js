// The look of water in »Teren in voda« (user 21. 12. 2026: "voda želim da zgleda bolj realistična; prav tako ko je
// poplavljen del območja in gledaš od visoko"). One material for the river water (Reka), the filled dips (Teren,
// Kaplja) and any other sheet of water a tool draws:
//   - colour by depth: light green-blue at the shore, dark blue-green where deep; see-through where shallow
//   - the sky in it (Fresnel: at a low angle the water mirrors the sky colour of the view, from above you see into it)
//   - small waves: a drawn normal map that slides with the water (two phases, so it never stretches); still water
//     only drifts slowly
//   - foam where the water is very shallow (the shore) and where it runs fast
//   - smooth shores: a tool draws the surface one cell past the wet cells at the water's level with depth 0 (see
//     shoreLevel); the terrain hides what lies under the ground, so the edge follows the land, not the grid squares
// Lit by the view's sun and fogged like the terrain (a MeshPhongMaterial with its shader extended).
//
// Contract:
//   const W = createWaterMaterial(eng, { opacity = 0.94 })   W.material (for a Mesh whose geometry has the vertex
//      attribute "aWater" (itemSize 3: depth m, flow east m/s, flow north m/s) – addWaterAttr(geometry, n) makes it)
//   W.tick(dt) -> true while it moves (call it each frame and return it from eng.onTick only while the water should
//      move, e.g. while its tool's panel is open: the view draws again only when something changes)   W.dispose()
//   addWaterAttr(geometry, vertexCount) -> the BufferAttribute (Float32, 3 per vertex)
//   shoreLevel(z, d, nx, ny, k, wet = 0.02) -> the water level a dry node next to wet ones takes (their mean), or null
//   lakeGeometry(cells [{E, N, level}], size, toLocal(E, N, z) -> {x, y, z}, { ground(E, N) -> m | null, lift = 0.05 })
//      -> a BufferGeometry for still water (filled dips): a node at every cell centre and one ring of nodes around at
//      the lake's level with depth 0, so the shore is cut by the terrain, not drawn in squares; null when no cells

//   sheetGeometry(g {E0, N0, cell, nx, ny, z, tops}, lvl, mask, toLocal, {lift = 0.05}) -> {geometry, node}
//      -> the same from a grid with typed arrays (a lake of a million cells): lvl = the water level of each cell, mask =
//      1 under water, z = the ground; g.tops (teren/fill.js raiseCells): the edge at a wall lies on the wall's top, so
//      no water shows behind a wall. node[v] = the cell of vertex v

import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshPhongMaterial, RepeatWrapping } from "/terrain3d/three.js";

const RIPPLE_M = 24;          // m: one tile of the ripple picture (river scale)

let shared = null;            // one ripple picture for all water of the page
function rippleTexture(n = 256) {
  if (shared) return shared;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d"), img = ctx.createImageData(n, n), d = img.data;
  let seed = 20261221;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const waves = [];
  for (let i = 0; i < 36; i++) {
    const k = 2 + Math.floor(rnd() * 18), a = rnd() * 2 * Math.PI;
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k);
    if (kx || ky) waves.push([kx, ky, 1 / Math.hypot(kx, ky) ** 1.2, rnd() * 2 * Math.PI]);
  }
  const hgt = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0;
    for (const [kx, ky, amp, ph] of waves) v += amp * Math.sin(2 * Math.PI * (kx * x + ky * y) / n + ph);
    hgt[y * n + x] = v;
  }
  const at = (xx, yy) => hgt[((yy + n) % n) * n + ((xx + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sx = at(x + 1, y) - at(x - 1, y), sy = at(x, y + 1) - at(x, y - 1), i = (y * n + x) * 4;
    d[i] = 128 + Math.max(-127, Math.min(127, -sx * 90));
    d[i + 1] = 128 + Math.max(-127, Math.min(127, -sy * 90));
    d[i + 2] = 255;
    d[i + 3] = Math.max(0, Math.min(255, 128 + at(x, y) * 60));     // the height: the foam's pattern
  }
  ctx.putImageData(img, 0, 0);
  shared = new CanvasTexture(c);
  shared.wrapS = shared.wrapT = RepeatWrapping;
  return shared;
}

export function addWaterAttr(geometry, n) {
  const a = new BufferAttribute(new Float32Array(n * 3), 3);
  geometry.setAttribute("aWater", a);
  if (!geometry.getAttribute("normal")) {            // the water lies flat: up everywhere (the waves are in the shader)
    const up = new Float32Array(n * 3);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    geometry.setAttribute("normal", new BufferAttribute(up, 3));
  }
  return a;
}

export function shoreLevel(z, d, nx, ny, k, wet = 0.02) {
  const i = k % nx, j = (k / nx) | 0;
  let s = 0, c = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!di && !dj) continue;
    const ii = i + di, jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
    const q = jj * nx + ii;
    if (d[q] > wet) { s += z[q] + d[q]; c++; }
  }
  return c ? s / c : null;
}

export function createWaterMaterial(eng, { opacity = 0.94 } = {}) {
  const tex = rippleTexture();
  tex.anisotropy = eng.renderer?.capabilities?.getMaxAnisotropy?.() || 1;
  const uni = {
    uTime: { value: 0 }, uRipple: { value: tex }, uSky: { value: new Color(0xa9c8e0) }, uScale: { value: 1 / RIPPLE_M },
    uOpacity: { value: opacity },
  };
  const material = new MeshPhongMaterial({ color: new Color(0x1f6f86), specular: new Color(0x2c3c46), shininess: 220,
    transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aWater;\nvarying vec3 vWater;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWater = aWater;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uTime; uniform sampler2D uRipple; uniform vec3 uSky; uniform float uScale; uniform float uOpacity;
varying vec3 vWater; varying vec3 vWPos;
vec4 ripple(vec2 p) { return texture2D(uRipple, p); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
  // vWater.x is signed: a shore node lies below 0 by how much the ground there is over the water, so the edge is
  // where the depth crosses 0 between two nodes (a smooth line, not the cells' steps)
  if (vWater.x < -0.004) discard;
  float wd = max(vWater.x, 0.0);
  vec2 flow = vec2(vWater.y, -vWater.z);            // east, north -> the scene's x, z (north is -z)
  float speed = length(flow);
  vec3 shallowC = vec3(0.22, 0.52, 0.50), deepC = vec3(0.03, 0.17, 0.27);
  diffuseColor.rgb = mix(shallowC, deepC, smoothstep(0.0, 4.0, wd));
  diffuseColor.a = uOpacity * (0.45 + 0.55 * smoothstep(0.0, 1.5, wd)) * smoothstep(-0.004, 0.03, vWater.x);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  vec2 uv = vWPos.xz * uScale;
  float ph0 = fract(uTime * 0.18), ph1 = fract(uTime * 0.18 + 0.5);
  vec2 drift = vec2(uTime * 0.011, uTime * 0.007);
  vec2 fl = flow * uScale * 2.2;
  vec4 r0 = ripple(uv - fl * ph0 + drift), r1 = ripple(uv - fl * ph1 + drift + 0.37);
  vec4 rb = mix(r0, r1, abs(1.0 - 2.0 * ph0));
  // three sizes at odd ratios and turned against each other: no tile of the picture repeats in sight
  vec4 r2 = ripple(mat2(0.80, -0.60, 0.60, 0.80) * uv * 0.37 - drift * 0.6 + 0.11);
  vec4 r3 = ripple(mat2(0.28, 0.96, -0.96, 0.28) * uv * 0.093 + drift * 0.3 + 0.53);
  vec2 slope = (rb.xy - 0.5) * (0.28 + min(speed, 3.0) * 0.08) + (r2.xy - 0.5) * 0.22 + (r3.xy - 0.5) * 0.18;
  normal = normalize(normal + (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz);
  float foamPat = rb.a;`)
      .replace("#include <opaque_fragment>", `
  vec3 vdir = normalize(vViewPosition);
  float fres = 0.03 + 0.97 * pow(1.0 - clamp(abs(dot(normal, vdir)), 0.0, 1.0), 5.0);
  outgoingLight = mix(outgoingLight, uSky * 0.9, fres * 0.55);
  float shore = 1.0 - smoothstep(0.004, 0.03, wd);
  float rush = smoothstep(4.0, 6.0, speed);
  float foamPatch = smoothstep(0.45, 0.75, r3.a) * smoothstep(0.4, 0.7, r2.a);   // foam in patches, not on every tile
  float foam = clamp((shore * 0.6 + rush * 0.3 * foamPatch) * smoothstep(0.62, 0.8, foamPat), 0.0, 1.0) * step(0.002, wd);
  outgoingLight = mix(outgoingLight, vec3(0.90, 0.94, 0.95), foam * 0.5);
  diffuseColor.a = max(diffuseColor.a, foam * 0.5 * uOpacity);
  diffuseColor.a = mix(diffuseColor.a, min(1.0, diffuseColor.a + 0.25), fres);
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "fapmap-voda-teren-water-1";
  const WHITE = new Color(0xffffff);
  return {
    material,
    tick(dt) {
      uni.uTime.value = (uni.uTime.value + dt) % 3600;
      const bg = eng.scene?.background;
      if (bg && bg.isColor) uni.uSky.value.copy(bg).lerp(WHITE, 0.12);
      return true;
    },
    dispose() { material.dispose(); },
  };
}

export function sheetGeometry(g, lvl, mask, toLocal, { lift = 0.05 } = {}) {
  const { E0, N0, cell, nx, ny, z, tops } = g, n = nx * ny, vert = new Int32Array(n).fill(-1);
  const ringL = new Map();                                  // a dry cell next to the lake -> the lake's level there
  let count = 0;
  for (let k = 0; k < n; k++) if (mask[k]) vert[k] = count++;
  const cells = [];
  for (let k = 0; k < n; k++) {
    if (!mask[k]) continue;
    const i = k % nx;
    cells.push(k);
    for (let dj = -nx; dj <= nx; dj += nx) for (let di = -1; di <= 1; di++) {
      const q = k + dj + di;
      if (i + di < 0 || i + di >= nx || q < 0 || q >= n || mask[q]) continue;
      if (vert[q] < 0) { vert[q] = count++; ringL.set(q, lvl[k]); } else ringL.set(q, Math.max(ringL.get(q), lvl[k]));
    }
  }
  const pos = new Float32Array(count * 3), aw = new Float32Array(count * 3), node = new Int32Array(count);
  const put = (k, L, depth) => {
    const v = vert[k], top = tops?.get(k), p = toLocal(top ? top[0] : E0 + (k % nx) * cell, top ? top[1] : N0 + ((k / nx) | 0) * cell, L + lift);
    pos[v * 3] = p.x; pos[v * 3 + 1] = p.y; pos[v * 3 + 2] = p.z; aw[v * 3] = depth; node[v] = k;
  };
  for (const k of cells) put(k, lvl[k], lvl[k] - z[k]);
  for (const [k, L] of ringL) put(k, L, z[k] === z[k] ? Math.min(-0.02, L - z[k]) : -0.05);
  const idx = new Uint32Array(count * 6);                   // a square belongs to the vertex at its south-west corner
  let used = 0;
  const square = (a) => {
    if (a % nx === nx - 1 || a + nx >= n) return;
    const p = vert[a], q = vert[a + 1], r = vert[a + nx], s = vert[a + nx + 1];
    idx[used++] = p; idx[used++] = q; idx[used++] = r; idx[used++] = q; idx[used++] = s; idx[used++] = r;
  };
  const seen = new Uint8Array(n);
  for (const k of cells) {                                  // the 4 squares around each cell, once
    const i = k % nx;
    for (const a of [k, i > 0 ? k - 1 : -1, k - nx, i > 0 ? k - nx - 1 : -1]) if (a >= 0 && !seen[a]) { seen[a] = 1; square(a); }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  addWaterAttr(geometry, count).array.set(aw);
  geometry.setIndex(new BufferAttribute(idx.slice(0, used), 1));
  geometry.computeBoundingSphere();
  return { geometry, node };
}

export function lakeGeometry(cells, size, toLocal, { ground = null, lift = 0.05 } = {}) {
  if (!cells?.length) return null;
  const E0 = cells[0].E, N0 = cells[0].N, key = (i, j) => `${i},${j}`;
  const lake = new Map();
  for (const c of cells) lake.set(key(Math.round((c.E - E0) / size), Math.round((c.N - N0) / size)), c);
  const node = new Map();                          // key -> vertex index
  const pos = [], aw = [];
  const addNode = (i, j) => {
    const k = key(i, j);
    if (node.has(k)) return;
    const E = E0 + i * size, N = N0 + j * size, c = lake.get(k);
    let level, depth;
    if (c) {
      level = c.level;
      const g = ground ? ground(E, N) : null;
      depth = Number.isFinite(c.depth) ? c.depth : (Number.isFinite(g) ? Math.max(0, c.level - g) : 1);
    } else {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = lake.get(key(i + di, j + dj)); if (q) { s += q.level; n++; } }
      level = s / n;
      const g = ground ? ground(E, N) : null;           // the shore node: below 0 by how high the ground is over it
      depth = Number.isFinite(g) ? Math.min(-0.02, level - g) : -0.05;
    }
    const p = toLocal(E, N, level + lift);
    node.set(k, pos.length / 3);
    pos.push(p.x, p.y, p.z);
    aw.push(depth, 0, 0);
  };
  for (const k of lake.keys()) {
    const [i, j] = k.split(",").map(Number);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) addNode(i + di, j + dj);
  }
  const idx = [];
  const seen = new Set();
  for (const k of lake.keys()) {
    const [i, j] = k.split(",").map(Number);
    for (const [si, sj] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {      // the 4 squares around the cell
      const sk = key(si, sj);
      if (seen.has(sk)) continue;
      seen.add(sk);
      const a = node.get(key(si, sj)), b = node.get(key(si + 1, sj)), c = node.get(key(si, sj + 1)), d = node.get(key(si + 1, sj + 1));
      if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
      idx.push(a, b, c, b, d, c);                    // counter-clockwise from above: the face looks up (lit)
    }
  }
  const geo = new BufferGeometry();
  const n = pos.length / 3;
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  addWaterAttr(geo, n).array.set(aw);
  geo.setIndex(n > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : new BufferAttribute(new Uint16Array(idx), 1));
  geo.computeBoundingSphere();
  return geo;
}
