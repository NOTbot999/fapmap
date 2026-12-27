// Terrain materials: relief colours, the draped image on top, and the analysis layers computed per pixel on the
// GPU (height bands, slope, aspect, contour lines, fade with distance). Everything here is live: changing a
// setting only changes a shared uniform, nothing is rebuilt.
//
// Contract:
//   createUniforms() -> shared uniform objects (one set for the whole terrain)
//   setAnalysis(u, {mode, mix, contour, h0, h1, band, fade})   mode: none | height | slope | aspect
//   setImagery(u, {relief: bool, photo: 0..1})
//   setGround(u, colour | null)   one plain ground colour under the pictures instead of the relief colours
//   setMaketa(u, {on, textures: {grass, forest, rock, gravel, earth} (three textures, a missing one: flat colour),
//              terrain: {tile_m, rock_slope_deg, saturation, strength}})   🚂 Maketa (looks.js, 2026-12-13): the
//              terrain looks like a model railway layout – painted plaster rock on steep slopes (and on bare grey
//              rock high up), flock grass on meadows, dark flock under forest, light ballast gravel on roads and
//              paths, ochre scatter on fields; classified per pixel from the draped photo's colour and the
//              true slope (water and shadows keep the photo's colour, a little more saturated). Off = one uniform branch, nothing sampled.
//   setLand(u, {value, colours: {meadow, field, forest, water, rock, asphalt} "#rrggbb", textures})   🏞 the double
//              layer's slider "Barve tal" (2026-12-13): the land cover classes (landtex.js: 4 m near the camera,
//              32 m farther, 128 m for all of Slovenia) painted in flat model colours – fields brown, meadows light
//              green, forest dark green, water blue, rock (steep or bare high ground) grey, asphalt dark grey – with
//              the fine grain of the look's pictures; value 0 = off (one uniform branch, nothing sampled)
//   setGlow(u, {strength, contour_m, contour, contour_major, grid_m, grid, edge} | null)   a 3D look's glowing lines
//              (2026-12-15, e.g. the neon look): contour lines (every 5th in the major colour), a square ground grid
//              and steep edges, added as light after the lighting (they shine at night, the fog still swallows them);
//              each line has a thin bright core and a soft halo; null / strength 0 = off (one uniform branch)
//   setSnow(u, {cover, colour, max_slope_deg, min_alt_m} | null)   a 3D look's snow on the ground (2026-12-15, e.g.
//              Božič): gentle slopes from a height up turn white before lighting (the relief still shades it); forest
//              keeps dark gaps, water stays open; null / cover 0 = off (one uniform branch)
//   🧱 steep faces of mods' height edits (fapEditFace, 2026-12-21): where a mod's height edit moved the ground (the
//              terrain's aEdit attribute, terrain.js) and the true slope is over 50°, bare earth on the face instead of
//              the photo's streaks; no setter: unedited ground (aEdit 0) and natural cliffs are never touched
//   uWx, uWxBox, uWxOn   ▤ Vreme (weather3d.js): one picture over Slovenia (box x0, z0 = north-west corner in scene
//              metres, width, height) blended over the ground colour by its alpha, before lighting (the relief shades it);
//              uWxOn 0 = nothing sampled
//   uExt, uExtBox, uExtOn   one picture an extension drapes (any code mod; same box form,
//              row 0 = north), under the weather; uExtOn = its opacity, 0 = nothing sampled
//   terrainMaterial(u, texture = null, second = null) -> MeshLambertMaterial (all share one shader program per kind)
//     second = {tex, rep, ou, ov}: a second image of the patch (an old version of a layer, imagery.js compare),
//     shown right of u.uSplit (drawing-buffer pixels from the left; < 0 = only the first image)
//   The terrain group is scaled by the height exaggeration; uExag undoes it for heights and true slopes.

import { Color, DataTexture, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, Vector3, Vector4 } from "./three.js";
import { HOLES, HOLE_GLSL } from "./holes.js";
import { landUniforms } from "./landtex.js";

const MODES = { none: 0, height: 1, slope: 2, aspect: 3 };

export function createUniforms() {
  return {
    uRelief: { value: 1 }, uPhoto: { value: 1 }, uGround: { value: new Color(0xffffff) }, uGroundK: { value: 0 },
    uMode: { value: 0 }, uMix: { value: 0.7 }, uContour: { value: 0 }, uExag: { value: 1 },
    uH0: { value: 0 }, uH1: { value: 2900 }, uBand: { value: 100 }, uFade: { value: 0 },
    uSplit: { value: -1 },
    uMaketa: { value: 0 }, uMkTile: { value: 7 }, uMkRock: { value: 34 }, uMkSat: { value: 1.25 },
    uMkGrass: { value: flat(MK_FLAT.grass) }, uMkForest: { value: flat(MK_FLAT.forest) }, uMkRockTex: { value: flat(MK_FLAT.rock) },
    uMkGravel: { value: flat(MK_FLAT.gravel) }, uMkEarth: { value: flat(MK_FLAT.earth) },
    uMkField: { value: flat(MK_FLAT.field) }, uMkWater: { value: flat(MK_FLAT.water) },
    uLand: { value: 0 }, uLandCol: { value: Array.from({ length: 6 }, () => new Color(0x808080)) },
    uLandMean: { value: Array.from({ length: 5 }, () => new Vector3(1, 1, 1)) },
    ...landUniforms(),
    // ▤ Vreme (weather3d.js): the live weather pictures over Slovenia, laid on the ground before lighting
    uWx: { value: flat([0, 0, 0]) }, uWxBox: { value: new Vector4(0, 0, 1, 1) }, uWxOn: { value: 0 },
    // an extension's draped picture (hook API, any code mod), under the weather
    uExt: { value: flat([0, 0, 0]) }, uExtBox: { value: new Vector4(0, 0, 1, 1) }, uExtOn: { value: 0 },
    // a 3D look's glowing lines (setGlow)
    uGlow: { value: 0 }, uGlowCont: { value: 0 }, uGlowGrid: { value: 0 },
    uGlowContCol: { value: new Color(0x00e5ff) }, uGlowMajCol: { value: new Color(0xff2bd6) },
    uGlowGridCol: { value: new Color(0xb84dff) }, uGlowEdgeCol: { value: new Color(0xff2bd6) },
    // a 3D look's snow on the ground (setSnow)
    uSnow: { value: 0 }, uSnowCol: { value: new Color(0xf4f8ff) }, uSnowSlope: { value: 35 }, uSnowAlt: { value: 0 },
  };
}

// a missing maketa picture: one pixel of the class's colour (sRGB)
const MK_FLAT = { grass: [104, 160, 66], forest: [52, 82, 40], rock: [176, 172, 164], gravel: [205, 197, 180], earth: [164, 130, 82],
  field: [120, 82, 48], water: [58, 124, 200] };
const MK_KEYS = { grass: "uMkGrass", forest: "uMkForest", rock: "uMkRockTex", gravel: "uMkGravel", earth: "uMkEarth",
  field: "uMkField", water: "uMkWater" };
const LAND_KEYS = ["meadow", "field", "forest", "water", "rock", "asphalt"];
const MEAN_KEYS = ["grass", "field", "forest", "water", "rock"];      // uLandMean: the pictures' mean colours
const flatCache = new Map();
function flat(rgb) {
  const k = rgb.join();
  if (!flatCache.has(k)) {
    const t = new DataTexture(new Uint8Array([...rgb, 255]), 1, 1);
    Object.assign(t, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, needsUpdate: true });
    flatCache.set(k, t);
  }
  return flatCache.get(k);
}

export function setMaketa(u, { on, textures = null, terrain = null } = {}) {
  u.uMaketa.value = on ? Math.max(0.05, Math.min(1, terrain?.strength ?? 1)) : 0;
  if (terrain) {
    u.uMkTile.value = terrain.tile_m || 7;
    u.uMkRock.value = terrain.rock_slope_deg || 34;
    u.uMkSat.value = terrain.saturation ?? 1.25;
  }
  for (const [k, key] of Object.entries(MK_KEYS)) u[key].value = textures?.[k] || flat(MK_FLAT[k]);
}

// the mean colour of a loaded picture (linear), so the shader keeps only its grain: colour × picture / mean
function meanOf(tex) {
  const img = tex?.image;
  if (!img || !img.width) return null;
  if (tex.userData.mean) return tex.userData.mean;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data, m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += (d[i + k] / 255) ** 2.2;
    tex.userData.mean = new Vector3(m[0] / 256, m[1] / 256, m[2] / 256);
    return tex.userData.mean;
  } catch {
    return null;
  }
}

export function setLand(u, { value = 0, colours = null, textures = null } = {}) {
  u.uLand.value = Math.max(0, Math.min(1, +value || 0));
  if (colours) LAND_KEYS.forEach((k, i) => { if (colours[k]) u.uLandCol.value[i].set(colours[k]); });
  if (textures) {
    for (const k of ["field", "water"]) u[MK_KEYS[k]].value = textures[k] || flat(MK_FLAT[k]);
    MEAN_KEYS.forEach((k, i) => {
      const t = textures[k], m = t ? meanOf(t) : null;
      u.uLandMean.value[i].copy(m || new Vector3(-1, -1, -1));        // < 0: no picture, the flat colour
    });
  }
}

export function setGlow(u, g = null) {
  u.uGlow.value = g ? Math.max(0, Math.min(3, +(g.strength ?? 1))) : 0;
  if (!g) return;
  u.uGlowCont.value = +g.contour_m || 0;
  u.uGlowGrid.value = +g.grid_m || 0;
  if (g.contour) u.uGlowContCol.value.set(g.contour);
  if (g.contour_major) u.uGlowMajCol.value.set(g.contour_major);
  if (g.grid) u.uGlowGridCol.value.set(g.grid);
  if (g.edge) u.uGlowEdgeCol.value.set(g.edge);
}

export function setSnow(u, sn = null) {
  u.uSnow.value = sn ? Math.max(0, Math.min(1, +(sn.cover ?? 0.8))) : 0;
  if (!sn) return;
  if (sn.colour) u.uSnowCol.value.set(sn.colour);
  u.uSnowSlope.value = +sn.max_slope_deg || 35;
  u.uSnowAlt.value = +sn.min_alt_m || 0;
}

export function setAnalysis(u, { mode, mix, contour, h0, h1, band, fade } = {}) {
  if (mode !== undefined) u.uMode.value = MODES[mode] ?? 0;
  if (mix !== undefined) u.uMix.value = mix;
  if (contour !== undefined) u.uContour.value = contour;
  if (h0 !== undefined) u.uH0.value = h0;
  if (h1 !== undefined) u.uH1.value = h1;
  if (band !== undefined) u.uBand.value = band;
  if (fade !== undefined) u.uFade.value = fade ? 1 : 0;
}

export function setGround(u, colour) {
  if (colour) u.uGround.value.set(colour);
  u.uGroundK.value = colour ? 1 : 0;
}

export function setImagery(u, { relief, photo }) {
  if (relief !== undefined) u.uRelief.value = relief ? 1 : 0;
  if (photo !== undefined) u.uPhoto.value = Math.max(0, Math.min(1, photo));
}

const NEUTRAL = "vec3(0.62, 0.62, 0.6)";   // ground colour when relief colours are off

const ANALYSIS_GLSL = /* glsl */ `
uniform float uMode, uMix, uContour, uExag, uH0, uH1, uBand, uFade;
varying float vH;
varying float vEdit;
varying vec3 vNw;
varying float vDist;
vec3 fapRamp(float t) {                                       // green - yellow - brown - white
  vec3 a = vec3(0.20, 0.55, 0.30), b = vec3(0.93, 0.87, 0.45), c = vec3(0.62, 0.38, 0.22), d = vec3(0.97);
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.66 ? mix(b, c, (t - 0.33) / 0.33) : mix(c, d, (t - 0.66) / 0.34);
}
float fapFade() {                                             // analysis fades out between 3 and 25 km
  return uFade > 0.5 ? 1.0 - smoothstep(3000.0, 25000.0, vDist) : 1.0;
}
vec3 fapLayer(vec3 col) {
  if (uMode < 0.5) return col;
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));   // the true slope, not the exaggerated one
  vec3 a;
  if (uMode < 1.5) {                                          // height bands
    float h = uBand > 0.0 ? (floor(vH / uBand) + 0.5) * uBand : vH;
    a = fapRamp(clamp((h - uH0) / max(uH1 - uH0, 1.0), 0.0, 1.0));
  } else if (uMode < 2.5) {                                   // slope: green < 15° < yellow < 30° < orange < 35° < red < 45° < purple
    a = slope < 15.0 ? mix(vec3(0.75, 0.90, 0.70), vec3(0.35, 0.75, 0.30), slope / 15.0)
      : slope < 30.0 ? mix(vec3(0.95, 0.90, 0.30), vec3(0.98, 0.70, 0.15), (slope - 15.0) / 15.0)
      : slope < 35.0 ? vec3(0.96, 0.45, 0.10)
      : slope < 45.0 ? vec3(0.85, 0.12, 0.12)
      : vec3(0.50, 0.15, 0.55);
  } else {                                                    // aspect: N blue, E yellow, S red, W green; flat grey
    float q = fract(atan(n.x, -n.z) / 6.2831853) * 4.0;       // 0 = north, clockwise
    vec3 N = vec3(0.20, 0.40, 0.90), E = vec3(0.95, 0.85, 0.20), S = vec3(0.90, 0.20, 0.15), W = vec3(0.25, 0.70, 0.30);
    a = q < 1.0 ? mix(N, E, q) : q < 2.0 ? mix(E, S, q - 1.0) : q < 3.0 ? mix(S, W, q - 2.0) : mix(W, N, q - 3.0);
    a = mix(vec3(0.75), a, smoothstep(2.0, 6.0, slope));
  }
  return mix(col, a, uMix * fapFade());
}
// 🚂 Maketa: the colour of the ground as a model railway layout (see setMaketa)
uniform float uMaketa, uMkTile, uMkRock, uMkSat;
uniform sampler2D uMkGrass, uMkForest, uMkRockTex, uMkGravel, uMkEarth;
vec3 fapMaketa(vec3 col) {
  if (uMaketa <= 0.0) return col;
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));
  vec3 s = sqrt(max(col, vec3(0.0)));                         // about sRGB: the classes are read like a photo
  float lum = dot(s, vec3(0.299, 0.587, 0.114));
  float mx = max(max(s.r, s.g), s.b), mn = min(min(s.r, s.g), s.b), sat = (mx - mn) / max(mx, 1e-3);
  // greenish, relative to the brightness (a dark forest has little colour); dark ground is forest or a shadow
  float veg = smoothstep(0.02, 0.08, (s.g - max(s.r, s.b)) / max(lum, 0.15));
  float dark = 1.0 - smoothstep(0.20, 0.30, lum);
  float forest = max(veg * (1.0 - smoothstep(0.26, 0.38, lum)), dark * 0.9);
  float grass = max(veg - forest, 0.0);
  float grey = (1.0 - smoothstep(0.07, 0.17, sat)) * (1.0 - veg);
  float high = smoothstep(1300.0, 1700.0, vH);                // bare grey ground high up is rock, not a road
  float gravel = grey * smoothstep(0.40, 0.55, lum) * (1.0 - high);
  // steep and not green (a forest or a meadow on a steep slope stays green), or bare grey ground high up
  float rock = max(smoothstep(uMkRock - 6.0, uMkRock + 4.0, slope) * (1.0 - veg) * (1.0 - dark),
                   grey * high * smoothstep(0.30, 0.45, lum));
  float earth = (1.0 - veg) * (1.0 - grey) * (1.0 - dark) * smoothstep(0.03, 0.10, s.r - s.b);
  vec2 p = vXZ / uMkTile;
  vec3 tG = texture2D(uMkGrass, p).rgb, tF = texture2D(uMkForest, p * 0.7).rgb;
  vec3 tV = texture2D(uMkGravel, p * 1.6).rgb, tE = texture2D(uMkEarth, p).rgb;
  vec3 tRx = texture2D(uMkRockTex, vec2(vXZ.y / uMkTile * 0.8, -vH / uMkTile * 0.8)).rgb;
  vec3 tRz = texture2D(uMkRockTex, vec2(vXZ.x / uMkTile * 0.8, -vH / uMkTile * 0.8)).rgb;
  vec3 tRy = texture2D(uMkRockTex, p * 0.8).rgb;
  vec3 aw = abs(n) + 1e-3; aw /= aw.x + aw.y + aw.z;
  vec3 tR = tRx * aw.x + tRy * aw.y + tRz * aw.z;
  float shade = clamp(lum / 0.42, 0.65, 1.35);                // keep the photo's light and dark patches
  vec3 grey3 = vec3(dot(col, vec3(0.299, 0.587, 0.114)));
  vec3 base = max(mix(grey3, col, uMkSat), 0.0);              // painted: a little more colour
  vec3 m = base;
  m = mix(m, tE * clamp(lum / 0.45, 0.75, 1.25), earth);
  m = mix(m, tG * shade, grass);
  m = mix(m, tF * clamp(lum / 0.26, 0.75, 1.3), forest);
  m = mix(m, tV * clamp(lum / 0.6, 0.75, 1.2), gravel);
  m = mix(m, tR * clamp(lum / 0.5, 0.7, 1.2), rock);
  // far away the photo is too coarse to read classes from: the look fades out (8–20 km)
  return mix(col, m, uMaketa * (1.0 - smoothstep(8000.0, 20000.0, vDist)));
}
// 🏞 Barve tal: land cover classes painted in model colours (see setLand)
uniform float uLand;
uniform vec3 uLandCol[6];
uniform vec3 uLandMean[5];
uniform sampler2D uLcNear, uLcFar, uLcWide, uMkField, uMkWater;
uniform vec4 uLcNearBox, uLcFarBox, uLcWideBox;
void fapLcAdd(float c, float w, inout vec4 a, inout vec2 b) {    // a = meadow, field, forest, water; b = asphalt, none
  if (c < 0.5) b.y += w; else if (c < 1.5) a.x += w; else if (c < 2.5) a.y += w; else if (c < 3.5) a.z += w;
  else if (c < 4.5) a.w += w; else b.x += w;
}
// the classes around a point, blended from the 4 nearest cells (soft edges instead of 4 m blocks)
void fapLcRead(sampler2D tex, vec4 box, float px, inout vec4 a, inout vec2 b) {
  vec2 t = (vXZ - box.xy) / box.z * px - 0.5, i = floor(t), f = t - i;
  vec2 c0 = (i + 0.5) / px, c1 = (i + 1.5) / px;
  fapLcAdd(floor(textureLod(tex, vec2(c0.x, c0.y), 0.0).r * 255.0 + 0.5), (1.0 - f.x) * (1.0 - f.y), a, b);
  fapLcAdd(floor(textureLod(tex, vec2(c1.x, c0.y), 0.0).r * 255.0 + 0.5), f.x * (1.0 - f.y), a, b);
  fapLcAdd(floor(textureLod(tex, vec2(c0.x, c1.y), 0.0).r * 255.0 + 0.5), (1.0 - f.x) * f.y, a, b);
  fapLcAdd(floor(textureLod(tex, vec2(c1.x, c1.y), 0.0).r * 255.0 + 0.5), f.x * f.y, a, b);
}
bool fapLcIn(vec4 box, float margin) {
  vec2 uv = (vXZ - box.xy) / box.z;
  return box.w > 0.5 && uv.x > margin && uv.y > margin && uv.x < 1.0 - margin && uv.y < 1.0 - margin;
}
vec3 fapGrain(vec3 col, vec3 tex, vec3 mean) {                     // the colour with the picture's grain
  return mean.x < 0.0 ? col : col * clamp(tex / max(mean, vec3(0.02)), 0.55, 1.6);
}
vec3 fapLand(vec3 col, vec3 photo) {
  if (uLand <= 0.0) return col;
  vec4 a = vec4(0.0); vec2 b = vec2(0.0);
  if (fapLcIn(uLcNearBox, 0.002)) fapLcRead(uLcNear, uLcNearBox, 2048.0, a, b);
  else if (fapLcIn(uLcFarBox, 0.002)) fapLcRead(uLcFar, uLcFarBox, 1024.0, a, b);
  else if (fapLcIn(uLcWideBox, 0.001)) fapLcRead(uLcWide, uLcWideBox, 2048.0, a, b);
  else b.y = 1.0;                                                // no map here (abroad, not loaded yet): as it is
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));
  vec3 s2 = sqrt(max(photo, vec3(0.0)));
  float mx = max(max(s2.r, s2.g), s2.b), sat = (mx - min(min(s2.r, s2.g), s2.b)) / max(mx, 1e-3);
  // rock: steep ground that is not forest or water, or bare grey ground high up
  float rock = max(smoothstep(uMkRock - 6.0, uMkRock + 4.0, slope), (1.0 - smoothstep(0.07, 0.17, sat)) * smoothstep(1300.0, 1700.0, vH) * b.y)
             * (1.0 - a.z) * (1.0 - a.w);
  vec2 p = vXZ / uMkTile;
  vec3 cM = fapGrain(uLandCol[0], texture2D(uMkGrass, p).rgb, uLandMean[0]);
  vec3 cF = fapGrain(uLandCol[1], texture2D(uMkField, p).rgb, uLandMean[1]);
  vec3 cW = fapGrain(uLandCol[2], texture2D(uMkForest, p * 0.7).rgb, uLandMean[2]);
  vec3 cV = fapGrain(uLandCol[3], texture2D(uMkWater, p * 0.5).rgb, uLandMean[3]);
  vec3 cR = fapGrain(uLandCol[4], texture2D(uMkRockTex, p * 0.8).rgb, uLandMean[4]);
  float cover = min(1.0, a.x + a.y + a.z + a.w + b.x);
  vec3 m = (cM * a.x + cF * a.y + cW * a.z + cV * a.w + uLandCol[5] * b.x) / max(cover, 1e-3);
  m = mix(m, cR, rock);
  cover = max(cover, rock);
  return mix(col, m, uLand * cover);
}
// ▤ Vreme: radar, temperature, clouds (weather3d.js)
uniform sampler2D uWx;
uniform vec4 uWxBox;
uniform float uWxOn;
vec3 fapWx(vec3 col) {
  if (uWxOn < 0.5) return col;
  vec2 uv = (vXZ - uWxBox.xy) / uWxBox.zw;
  vec4 w = texture2D(uWx, clamp(uv, 0.0, 1.0));
  float inside = step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0);
  return mix(col, w.rgb, w.a * inside);
}
// an extension's draped picture (any code mod): uExtOn = its opacity, 0 = off
uniform sampler2D uExt;
uniform vec4 uExtBox;
uniform float uExtOn;
vec3 fapExt(vec3 col) {
  if (uExtOn <= 0.0) return col;
  vec2 uv = (vXZ - uExtBox.xy) / uExtBox.zw;
  vec4 w = texture2D(uExt, clamp(uv, 0.0, 1.0));
  float inside = step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0);
  return mix(col, w.rgb, w.a * inside * min(1.0, uExtOn * 1.4));
}
// a 3D look's snow on the ground (see setSnow)
uniform float uSnow, uSnowSlope, uSnowAlt;
uniform vec3 uSnowCol;
float fapSnowN(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
float fapSnowNoise(vec2 p) {                                   // smooth value noise
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fapSnowN(i), fapSnowN(i + vec2(1, 0)), f.x), mix(fapSnowN(i + vec2(0, 1)), fapSnowN(i + vec2(1, 1)), f.x), f.y);
}
vec3 fapSnow(vec3 col, vec3 photo) {
  if (uSnow <= 0.0) return col;
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));
  vec3 s = sqrt(max(photo, vec3(0.0)));
  float lum = dot(s, vec3(0.299, 0.587, 0.114));
  float water = smoothstep(0.06, 0.14, s.b - s.r) * step(s.g - 0.02, s.b);   // blue in the picture (photo or map)
  vec4 lca = vec4(0.0); vec2 lcb = vec2(0.0);                    // the land cover map: its water stays open too
  if (fapLcIn(uLcNearBox, 0.002)) fapLcRead(uLcNear, uLcNearBox, 2048.0, lca, lcb);
  else if (fapLcIn(uLcFarBox, 0.002)) fapLcRead(uLcFar, uLcFarBox, 1024.0, lca, lcb);
  else if (fapLcIn(uLcWideBox, 0.001)) fapLcRead(uLcWide, uLcWideBox, 2048.0, lca, lcb);
  water = max(water, smoothstep(0.3, 0.7, lca.w));
  float forest = (1.0 - smoothstep(0.18, 0.3, lum)) * step(s.b, s.g + 0.02);
  float k = uSnow * (1.0 - smoothstep(uSnowSlope - 8.0, uSnowSlope + 4.0, slope)) * smoothstep(uSnowAlt - 80.0, uSnowAlt + 80.0, vH);
  float drift = 0.85 + 0.15 * fapSnowNoise(vXZ / 6.0);           // soft drifts, a little bluish in the hollows
  vec3 snow = uSnowCol * drift * mix(vec3(0.92, 0.95, 1.0), vec3(1.0), fapSnowNoise(vXZ / 23.0));
  float gaps = forest * (0.55 + 0.35 * fapSnowNoise(vXZ / 3.0));  // dark trunks and crowns show through in forest
  return mix(col, snow, clamp(k * (1.0 - water) * (1.0 - gaps), 0.0, 1.0));
}
// a 3D look's glowing lines (see setGlow): light added after the lighting
uniform float uGlow, uGlowCont, uGlowGrid;
uniform vec3 uGlowContCol, uGlowMajCol, uGlowGridCol, uGlowEdgeCol;
float fapGlowLine(float x) {                                  // a line at every whole x: bright core + soft halo
  float w = max(fwidth(x), 1e-4);
  float d = abs(fract(x - 0.5) - 0.5);
  float core = 1.0 - min(d / (w * 1.2), 1.0);
  float halo = exp(-d / max(w * 5.0, 0.02)) * 0.35;
  return (core + halo) * (1.0 - smoothstep(0.08, 0.3, w));   // lines closer than a few pixels fade out
}
vec3 fapGlow() {
  if (uGlow <= 0.0) return vec3(0.0);
  vec3 e = vec3(0.0);
  if (uGlowCont > 0.0) {
    float minor = fapGlowLine(vH / uGlowCont), major = fapGlowLine(vH / (uGlowCont * 5.0));
    float near = 1.0 - smoothstep(2500.0, 9000.0, vDist);   // far away the lines crowd: only the major ones, dimmer
    e += uGlowContCol * minor * 0.55 * near + uGlowMajCol * major * mix(0.35, 1.1, near);
  }
  if (uGlowGrid > 0.0) {
    vec2 g = vXZ / uGlowGrid;
    e += uGlowGridCol * max(fapGlowLine(g.x), fapGlowLine(g.y)) * 0.7 * (1.0 - smoothstep(4000.0, 15000.0, vDist));
  }
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));
  e += uGlowEdgeCol * smoothstep(38.0, 60.0, slope) * 0.22;
  return e * uGlow * (1.0 - smoothstep(12000.0, 40000.0, vDist));
}
vec3 fapContour(vec3 col) {                                   // contour lines, every 5th one stronger
  if (uContour <= 0.0) return col;
  float h = vH / uContour, w = max(fwidth(h), 1e-4);
  float line = 1.0 - min(abs(fract(h - 0.5) - 0.5) / w, 1.0);
  float h5 = vH / (uContour * 5.0), w5 = max(fwidth(h5), 1e-4);
  float major = 1.0 - min(abs(fract(h5 - 0.5) - 0.5) / (w5 * 2.0), 1.0);
  line *= 1.0 - smoothstep(0.12, 0.35, w);                    // lines closer than a few pixels: faded out
  major *= 1.0 - smoothstep(0.12, 0.35, w5);
  return mix(col, vec3(0.38, 0.22, 0.08), max(line * 0.75, major * 0.95) * fapFade());
}
// 🧱 a steep face a mod built (fapEditFace; user 21. 12.: "zidu dodaj teren … teksturo"): the draped photo is seen
// from above, so on the near vertical side of a 🏞 Teren in voda wall or pit its edge pixels run down in streaks. Where
// a height edit moved the ground (vEdit, terrain.js aEdit) and the true slope is 50°–65° or more, the photo gives way
// to bare ground: earth tinted by the ground around (the photo blurred), with a grain, soft beds and patches of green
// laid on the face itself (two side projections blended by the normal: no seam). Natural cliffs keep their photo.
vec3 fapEditFace(vec3 photo, vec3 around) {
  if (vEdit <= 0.0) return photo;
  vec3 n = normalize(vNw);
  float slope = degrees(atan(length(n.xz) / max(n.y / uExag, 1e-4)));
  float st = smoothstep(50.0, 65.0, slope) * clamp(vEdit, 0.0, 1.0);
  if (st <= 0.0) return photo;
  float near = 1.0 - smoothstep(150.0, 600.0, vDist);       // the fine grain and the beds fade with distance
  vec2 wx = vec2(n.x * n.x, n.z * n.z); wx /= max(wx.x + wx.y, 1e-4);
  vec3 earth = vec3(0.0);
  for (int k = 0; k < 2; k++) {                              // the face seen from the east (k 0) and from the south (k 1)
    vec2 p = mod(vec2(k == 0 ? vXZ.y : vXZ.x, vH), 1024.0);  // small arguments for the hash on every GPU
    float g = fapSnowNoise(p * 0.6) * 0.5 + (fapSnowNoise(p * 2.2) * 0.3 + fapSnowNoise(p * 7.0) * 0.2) * near + 0.25 * (1.0 - near);
    float layer = mix(0.5, 0.5 + 0.5 * sin(vH * 2.4 + fapSnowNoise(p * vec2(0.15, 0.5)) * 5.0), near);
    vec3 e = mix(vec3(0.30, 0.21, 0.12), around, 0.35) * (0.6 + 0.8 * g) * (0.85 + 0.25 * layer);
    float grass = smoothstep(0.55, 0.8, fapSnowNoise(p * 0.25 + 17.0)) * 0.7;
    earth += mix(e, around * (0.8 + 0.4 * g), grass) * (k == 0 ? wx.x : wx.y);
  }
  return mix(photo, earth, st);
}
`;

function patch(u, photo, second = null) {
  return (shader) => {
    Object.assign(shader.uniforms, u, HOLES);
    if (second) {
      shader.uniforms.uMap2 = { value: second.tex };
      shader.uniforms.uMap2Tr = { value: new Vector4(second.rep, second.rep, second.ou, second.ov) };
    }
    const v2 = second ? "uniform vec4 uMap2Tr;\nvarying vec2 vMap2Uv;\n" : "";
    shader.vertexShader = v2 + "attribute float aEdit;\nvarying float vEdit;\nuniform float uExag;\nvarying float vH;\nvarying vec3 vNw;\nvarying float vDist;\nvarying vec2 vXZ;\n" +
      shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
        ${second ? "vMap2Uv = uv * uMap2Tr.xy + uMap2Tr.zw;" : ""}
        vXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        vH = (modelMatrix * vec4(transformed, 1.0)).y / uExag;
        vNw = normalize(mat3(modelMatrix) * objectNormal);
        vEdit = aEdit;
        vDist = length(mvPosition.xyz);`);
    const base = `vec3 baseCol = mix(mix(${NEUTRAL}, vColor.rgb, uRelief), uGround, uGroundK);`;
    const pick = second   // both images are read everywhere (no texture lookups in a branch), the split chooses
      ? "\n  vec4 photo2 = texture2D(uMap2, vMap2Uv);\n  vec3 around2 = texture2D(uMap2, vMap2Uv, 5.0).rgb;" +
        "\n  if (uSplit >= 0.0 && gl_FragCoord.x >= uSplit) { photo = photo2; around = around2; }"
      : "";
    const colour = photo
      ? `${base}\n  vec4 photo = texture2D(map, vMapUv);\n  vec3 around = texture2D(map, vMapUv, 5.0).rgb;${pick}\n  photo.rgb = fapEditFace(photo.rgb, around);` +
        `\n  diffuseColor.rgb = mix(baseCol, photo.rgb, uPhoto * photo.a);`
      : `${base}\n  diffuseColor.rgb = baseCol;`;
    const f2 = second ? "uniform sampler2D uMap2;\nuniform float uSplit;\nvarying vec2 vMap2Uv;\n" : "";
    shader.fragmentShader = f2 + "uniform float uRelief, uPhoto, uGroundK;\nuniform vec3 uGround;\nvarying vec2 vXZ;\n" + HOLE_GLSL + ANALYSIS_GLSL + shader.fragmentShader
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n  if (fapInHole(vXZ) || (uPortN > 0 && fapInPortal(vXZ, vH))) discard;")
      .replace("#include <map_fragment>", "")
      .replace("#include <color_fragment>", colour)
      .replace("#include <emissivemap_fragment>", "diffuseColor.rgb = fapWx(fapExt(fapLayer(fapSnow(fapLand(fapMaketa(diffuseColor.rgb), diffuseColor.rgb), diffuseColor.rgb))));\n#include <emissivemap_fragment>")
      .replace("#include <opaque_fragment>", "outgoingLight = fapContour(outgoingLight) + fapGlow();\n#include <opaque_fragment>");
  };
}

export function terrainMaterial(u, texture = null, second = null) {
  const m = new MeshLambertMaterial({ vertexColors: true, map: texture });
  const two = !!(texture && second);
  m.onBeforeCompile = patch(u, !!texture, two ? second : null);
  const key = two ? "fap-terrain-photo2" : texture ? "fap-terrain-photo" : "fap-terrain";
  m.customProgramCacheKey = () => key;
  return m;
}
