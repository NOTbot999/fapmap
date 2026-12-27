// "🖥 Zmogljivost računalnika" in the 🧊 3D menu (STATUS M-4): one table that sets how much Slovenija 3D draws, so a
// weak computer stays smooth and a strong one shows more. Pure code (no scene, no DOM except readHardware), tested in
// node (tests/test_quality.py). "medium" (Srednji, the default) is exactly what the app did before the setting.
//
// Contract:
//   QUALITY_IDS = ["weak", "medium", "strong", "ultra"]   (Šibek, Srednji, Močan, Zelo močan); DEFAULT_QUALITY "medium"
//   QUALITY[id] = {
//     caveFullM   a big workshop cave's full shell up to this distance (m), its simplified far shell beyond
//                 (caves3d.js; the packs' LOD is 1200 m and the full shell went to a quarter of it: 300 m)
//     maxRatio    the renderer's highest pixel ratio (engine.js; never above the screen's own; the engine still
//                 lowers it while the frames are slow)
//     trees       {instances, near, far}: tree budget (trees.js): most instances, 3D trees up to near m, billboards up
//                 to far m (fewer cells within far = fewer draw calls)
//     loadK       buildings, bridges and tunnels: their load radius (from "Razdalja prikaza") times this
//     terrainK    terrain detail: the range's lodFactor times this (terrain.js)
//     workshopK   workshop objects: their LOD distances (model.lods) times this (lod.js)
//     range       the suggested "Razdalja prikaza" (0..4) at this level }
//   (fog is not in the table: it costs nothing on the graphics card, engine.js setFog)
//   qualityOf(id) -> the row (unknown or missing id: medium)
//   caveFullK(id) -> factor on the cave's full-shell distance (caveFullM / CAVE_FULL_BASE_M; medium 1)
//   followDefaults(S, from, to) -> {range?}   when the level changes from `from` to `to`, "Razdalja prikaza" moves to
//       the new level's value only when the user kept the old level's value (a distance the user picked stays)
//   suggestQuality(hw) -> id   a cautious guess from hw = {cores, memory (GB), maxTexture, renderer (string)};
//       missing values are ignored; only shown to the user as a suggestion ("Predlagam: Šibek"), never applied by itself
//   readHardware(gl) -> hw   from the browser (navigator.hardwareConcurrency, navigator.deviceMemory) and the
//       renderer's WebGL context (MAX_TEXTURE_SIZE, the unmasked renderer string when the browser gives it)

export const QUALITY_IDS = ["weak", "medium", "strong", "ultra"];
export const DEFAULT_QUALITY = "medium";
export const CAVE_FULL_BASE_M = 300;

export const QUALITY = {
  weak: { caveFullM: 100, maxRatio: 1, trees: { instances: 60000, near: 200, far: 1000 },
    loadK: 0.7, terrainK: 0.85, workshopK: 0.5, range: 1 },
  medium: { caveFullM: 300, maxRatio: 1.5, trees: { instances: 150000, near: 300, far: 1500 },
    loadK: 1, terrainK: 1, workshopK: 1, range: 2 },
  strong: { caveFullM: 600, maxRatio: 1.75, trees: { instances: 220000, near: 400, far: 2000 },
    loadK: 1.25, terrainK: 1.1, workshopK: 1.5, range: 3 },
  ultra: { caveFullM: 1200, maxRatio: 2, trees: { instances: 320000, near: 500, far: 2500 },
    loadK: 1.5, terrainK: 1.2, workshopK: 2, range: 3 },
};

export function qualityOf(id) {
  return QUALITY[QUALITY_IDS.includes(id) ? id : DEFAULT_QUALITY];
}

export function caveFullK(id) {
  return qualityOf(id).caveFullM / CAVE_FULL_BASE_M;
}

export function followDefaults(S, from, to) {
  const a = qualityOf(from), b = qualityOf(to), out = {};
  if (S.range === a.range && b.range !== a.range) out.range = b.range;
  return out;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i;
const INTEL = /intel/i;
const INTEL_ARC = /intel.*\barc\b/i;
// a graphics card of its own (not the processor's built-in graphics such as "AMD Radeon(TM) Graphics")
const DISCRETE = /nvidia|geforce|quadro|\brtx\b|\bgtx\b|radeon\s*(?:rx|pro|r9)|\brx\s?\d{3,4}|apple m\d/i;
const HIGH_END = /rtx\s?(?:[3-9]0[7-9]0|a\d{4})|\brx\s?(?:6[7-9]|7[7-9]|9\d)\d{2}|apple m\d\s?(?:pro|max|ultra)/i;
const num = (v) => (Number.isFinite(+v) && +v > 0 ? +v : null);

export function suggestQuality(hw = {}) {
  const cores = num(hw.cores), mem = num(hw.memory), tex = num(hw.maxTexture), gpu = String(hw.renderer || "");
  if (SOFTWARE.test(gpu)) return "weak";                     // no graphics card at all: drawn by the processor
  if ((cores !== null && cores <= 2) || (mem !== null && mem <= 2) || (tex !== null && tex < 4096)) return "weak";
  if (INTEL.test(gpu) && !INTEL_ARC.test(gpu)) {           // the built-in Intel graphics
    return (cores !== null && cores <= 4) || (mem !== null && mem <= 4) ? "weak" : "medium";
  }
  if (DISCRETE.test(gpu) || INTEL_ARC.test(gpu)) {
    const big = (cores === null || cores >= 8) && (mem === null || mem >= 8) && (tex === null || tex >= 16384);
    if (!big) return "medium";
    return HIGH_END.test(gpu) ? "ultra" : "strong";
  }
  return "medium";
}

export function readHardware(gl = null) {
  const nav = globalThis.navigator || {};
  const hw = { cores: nav.hardwareConcurrency ?? null, memory: nav.deviceMemory ?? null, maxTexture: null, renderer: "" };
  try {
    if (gl) {
      hw.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      hw.renderer = String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "");
    }
  } catch { /* no context: cores and memory only */ }
  return hw;
}
