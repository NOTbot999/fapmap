// Open cave entrances and the terrain cut along a cave: one shared set of uniforms, used by the terrain shader
// (shaders.js), the cave rock shader (caveskin.js), the other cave shells (GLB, tube: cutShader) and the trees
// (trees.js: no tree stands over an opening).
// Both are cuts from terraincut.js (an atlas texture of cut cells): where the shell reaches the surface the terrain is
// cut away over the shell's footprint and the shell's roof there (above ground − CUT_MARGIN, never its floor) is cut
// away too, so the passage shows open from above. "Odprti vhodi jam" cuts only at the entrance station, inside a
// disc about the passage's size (terraincut.limitToEntrance); "Odreži teren nad jamo" cuts along the whole cave.
// (Until 2026-12-11 an open entrance was a round 6 m hole around the cave's origin: much bigger than a small passage,
// with nothing under it, so the sky showed through and the shell inside it was cut away.)
//
// Tunnel portals (🚇 Predori, tunnels.js) open the terrain too, but not as a plan cut: a mouth in a hillside is a
// hole in a slope, not a column. fapInPortal(xz, h) is true for a terrain point inside a tube's outline (+ pad) between
// the portal's collar and its depth (tunneltube.js inPortal is the same test in JS).
//
// Contract:
//   HOLES                         shared uniforms {uCut*, uPort*} (scene coordinates)
//   setCuts(cuts, exag)           cuts from terraincut.cropCut (at most MAX_CUTS); [] = no cut
//   setCutExag(exag)              the height exaggeration (the cut levels are true metres)
//   HOLE_GLSL                     declarations + bool fapInHole(vec2 xz) (terrain open: inside a cut)
//                                 + bool fapCut(vec3 p, bool wall) (cave shell cut away; wall = a steep surface,
//                                 cut at the ground only) + vec4 fapCutAt(vec2 xz)
//   cutShader(material)           adds the shell cut to any three.js material (GLB and tube caves); once per material
//   MAX_PORTALS, setPortals(list, exag)   list = [[a, b, c], …] (tunneltube.portalUniforms), the nearest first
//   setPortalExag(exag)
//   HOLE_GLSL also has bool fapInPortal(vec2 xz, float h)   (h = true height): the terrain opens at a tunnel mouth

import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector2, Vector4 } from "./three.js";

export const MAX_CUTS = 12;
export const MAX_PORTALS = 16;

function emptyTexture() {
  const t = new DataTexture(new Float32Array([0, 1e6, 0, 1e6]), 1, 1, RGBAFormat, FloatType);
  t.needsUpdate = true;
  return t;
}

export const HOLES = {
  uCutBox: { value: Array.from({ length: MAX_CUTS }, () => new Vector4(0, 0, 1, 0)) },
  uCutAt: { value: Array.from({ length: MAX_CUTS }, () => new Vector4(0, 0, 1, 1)) },
  uCutN: { value: 0 },
  uCutTex: { value: emptyTexture() },
  uCutSize: { value: new Vector2(1, 1) },
  uCutExag: { value: 1 },
  uPortA: { value: Array.from({ length: MAX_PORTALS }, () => new Vector4()) },
  uPortB: { value: Array.from({ length: MAX_PORTALS }, () => new Vector4()) },
  uPortC: { value: Array.from({ length: MAX_PORTALS }, () => new Vector4()) },
  uPortN: { value: 0 },
  uPortExag: { value: 1 },
};

export function setPortals(list, exag = 1) {
  const n = Math.min(list.length, MAX_PORTALS);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = list[i];
    HOLES.uPortA.value[i].set(...a);
    HOLES.uPortB.value[i].set(...b);
    HOLES.uPortC.value[i].set(...c);
  }
  HOLES.uPortN.value = n;
  setPortalExag(exag);
}

export function setPortalExag(exag) { HOLES.uPortExag.value = exag; }

export function setCuts(cuts, exag = 1) {
  const list = cuts.slice(0, MAX_CUTS);
  const old = HOLES.uCutTex.value;
  if (!list.length) {
    HOLES.uCutN.value = 0;
    HOLES.uCutTex.value = emptyTexture();
    HOLES.uCutSize.value.set(1, 1);
  } else {
    const pack = packAtlas(list);
    const tex = new DataTexture(atlasData(list, pack), pack.w, pack.h, RGBAFormat, FloatType);
    tex.minFilter = tex.magFilter = NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    list.forEach((c, i) => {
      HOLES.uCutBox.value[i].set(c.x0, c.z0, c.cell, 0);
      HOLES.uCutAt.value[i].set(pack.at[i].ox, pack.at[i].oy, c.nx, c.nz);
    });
    HOLES.uCutN.value = list.length;
    HOLES.uCutTex.value = tex;
    HOLES.uCutSize.value.set(pack.w, pack.h);
  }
  old.dispose();
  setCutExag(exag);
}

export function setCutExag(exag) { HOLES.uCutExag.value = exag; }

export const HOLE_GLSL = /* glsl */`
uniform vec4 uCutBox[${MAX_CUTS}];
uniform vec4 uCutAt[${MAX_CUTS}];
uniform int uCutN;
uniform sampler2D uCutTex;
uniform vec2 uCutSize;
uniform float uCutExag;
vec4 fapCutTexel(vec4 a, vec2 ij) {
  return texture2D(uCutTex, (a.xy + clamp(ij, vec2(0.0), a.zw - 1.0) + 0.5) / uCutSize);
}
vec4 fapCutAt(vec2 xz) {                    // x shell cut 0..1, y the shell's cut level (scene y; the cell's own),
                                            // z terrain cut 0..1 (x, z bilinear), w the ground (scene y)
  for (int i = 0; i < ${MAX_CUTS}; i++) {
    if (i >= uCutN) break;
    vec4 b = uCutBox[i], a = uCutAt[i];
    vec2 g = (xz - b.xy) / b.z - 0.5;
    if (g.x < -0.5 || g.y < -0.5 || g.x > a.z - 0.5 || g.y > a.w - 0.5) continue;
    vec2 i0 = floor(g), f = g - i0;
    vec4 t00 = fapCutTexel(a, i0), t10 = fapCutTexel(a, i0 + vec2(1.0, 0.0));
    vec4 t01 = fapCutTexel(a, i0 + vec2(0.0, 1.0)), t11 = fapCutTexel(a, i0 + vec2(1.0, 1.0));
    float m = mix(mix(t00.r, t10.r, f.x), mix(t01.r, t11.r, f.x), f.y);
    if (m <= 0.0) continue;
    vec4 tn = f.y < 0.5 ? (f.x < 0.5 ? t00 : t10) : (f.x < 0.5 ? t01 : t11);
    float o = mix(mix(t00.b, t10.b, f.x), mix(t01.b, t11.b, f.x), f.y);
    float gw = tn.a, lv = tn.g;              // the ground bilinear when all four are known (as smooth as the terrain)
    if (max(max(t00.a, t10.a), max(t01.a, t11.a)) < 1e5) gw = mix(mix(t00.a, t10.a, f.x), mix(t01.a, t11.a, f.x), f.y);
    if (abs(tn.g - tn.a) < 1e-3) lv = gw;    // cut at the ground: follow it
    return vec4(m, lv * uCutExag, o, gw * uCutExag);
  }
  return vec4(0.0, 1e9, 0.0, 1e9);
}
uniform vec4 uPortA[${MAX_PORTALS}];       // x, z (scene), floor (true m), grade
uniform vec4 uPortB[${MAX_PORTALS}];       // direction into the tube (scene x, z), from, to (m along)
uniform vec4 uPortC[${MAX_PORTALS}];       // half width, walls' height, arch's height, floor margin (m)
uniform int uPortN;
uniform float uPortExag;
bool fapInPortal(vec2 xz, float h) {        // terrain at true height h: inside a tunnel's mouth
  for (int i = 0; i < ${MAX_PORTALS}; i++) {
    if (i >= uPortN) break;
    vec4 a = uPortA[i], b = uPortB[i], c = uPortC[i];
    vec2 r = xz - a.xy;
    float along = dot(r, b.xy);
    if (along < b.z || along > b.w) continue;
    float across = abs(r.x * b.y - r.y * b.x);
    if (across > c.x) continue;
    float up = (h - a.z - a.w * along) * uPortExag;
    if (up < c.w) continue;
    if (up <= c.y) return true;
    float q = across / c.x, t = (up - c.y) / c.z;
    if (q * q + t * t <= 1.0) return true;
  }
  return false;
}
bool fapInHole(vec2 xz) {                   // terrain: inside an open entrance or along a cut
  return uCutN > 0 && fapCutAt(xz).z > 0.5;
}
bool fapCut(vec3 p, bool wall) {            // cave shell: above the cut level of an open entrance or a cut
  if (uCutN > 0) {
    vec4 c = fapCutAt(p.xz);                // wider than the terrain cut: the ground overhangs the cut walls
    if (c.x > 0.01 && p.y > (wall ? max(c.y, c.w) : c.y)) return true;   // roof under ground − margin, walls to the ground
  }
  return false;
}
`;

// the shell cut for any material (a GLB's or the tube's): the fragment is dropped where fapCut says so
export const CUT_DISCARD = "if (fapCut(vCavePos, abs(normalize(cross(dFdx(vCavePos), dFdy(vCavePos))).y) < 0.85)) discard;";

export function cutShader(material) {
  if (!material || material.userData.fapCut) return material;
  material.userData.fapCut = true;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (sh, renderer) => {
    before?.call(material, sh, renderer);
    Object.assign(sh.uniforms, HOLES);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCavePos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCavePos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCavePos;\n" + HOLE_GLSL)
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n  " + CUT_DISCARD);
  };
  material.customProgramCacheKey = () => (key ? key() : "") + "|fapCut";
  material.needsUpdate = true;
  return material;
}

// ------------------------------------------------------------------ the cut atlas (were in terraincut.js, now the mod Jame)
// packAtlas(cuts, width) -> {w, h, at: [{ox, oy}]}: the cut grids side by side in one texture; atlasData -> its RGBA floats
export function packAtlas(cuts, width = 1024) {
  const w = Math.max(width, ...cuts.map((c) => c.nx));
  const at = [];
  let x = 0, y = 0, row = 0;
  for (const c of cuts) {
    if (x + c.nx > w) { x = 0; y += row; row = 0; }
    at.push({ ox: x, oy: y });
    x += c.nx;
    row = Math.max(row, c.nz);
  }
  return { w, h: Math.max(1, y + row), at };
}

export function atlasData(cuts, pack) {
  const d = new Float32Array(pack.w * pack.h * 4);
  for (let k = 0; k < d.length; k += 4) { d[k + 1] = 1e6; d[k + 3] = 1e6; }
  cuts.forEach((c, n) => {
    const { ox, oy } = pack.at[n];
    for (let j = 0; j < c.nz; j++) {
      for (let i = 0; i < c.nx; i++) {
        const s = j * c.nx + i, t = ((oy + j) * pack.w + ox + i) * 4, h = c.level[s];
        d[t] = c.mask[s] ? 1 : 0;
        d[t + 1] = Number.isFinite(h) ? h : 1e6;
        d[t + 2] = c.open?.[s] ? 1 : 0;
        d[t + 3] = Number.isFinite(c.ground?.[s]) ? c.ground[s] : 1e6;
      }
    }
  });
  return d;
}
