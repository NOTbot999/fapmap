// The fixed flight of the speed probe (docs/PLAN_JEDRO_ENGINA.md, step 0): the same path every time, so the numbers
// of two runs (and of two versions of the engine) can be compared. Started by view.js only with ?test=1&flight=1
// (tools/perf_flight.py opens the app so); it drives the camera itself, reads the probe (perfprobe.js) and sends the
// result to the server (PUT /api/debug/perf/result, on only while the server counters are on).
//
// The path (D96/TM; ground heights fixed, so the path does not depend on what is loaded):
//   ljubljana     jump to Ljubljana's centre, 320 m above the ground, and wait until the screen is complete
//   turn          a slow 360° turn on the spot (24 s)
//   to_bohinj     fly to Bohinj (Ribčev Laz), arcing up to ~1.5 km over the hills (30 s)
//   to_jesenice   fly to Jesenice (20 s)
//   zoom_out      straight up to 20 km above Jesenice (15 s)
//   zoom_in       and back down to 320 m (15 s)
// The Kranj path (?flight=kranj, tools/perf_flight.py --path kranj; engine core step 2: the user saw 6–24 fps there):
//   kranj         jump over Kranj's centre, 320 m above the ground, and wait until the screen is complete
//   kranj_turn    a slow 360° turn on the spot (24 s)
//   to_trzic      fly to Tržič (20 s)
//   to_kranj      and back to Kranj (20 s)
// After every leg the camera waits until no patch on screen is bare or shows a stand-in ("settle", at most 45 s).
// The camera is never lower than 150 m above the ground where the height is already known.
//
// Contract:
//   runFlight(view, {settleMaxS, send}) -> Promise<result>      result: {env, settle, probe (probe.stats()), server}
//   runFlight(view, {path: "kranj"})                            the Kranj path
//   flightLegs(places) -> [{name, dur, at(s) -> {E, N, z, tE, tN, tz}}]   pure (node tests)
//   kranjLegs(places)  -> the same for the Kranj path
//   PLACES                                      {name: [lat, lon, ground m]}

import { wgs84ToD96 } from "../shared/coords.js";
import { readHardware } from "./quality.js";

export const PLACES = { ljubljana: [46.0511, 14.5058, 295], bohinj: [46.2780, 13.8860, 526], jesenice: [46.4363, 14.0526, 585],
  kranj: [46.2389, 14.3556, 386], trzic: [46.3636, 14.3089, 515] };
export const ABOVE = 320, HIGH = 20000, SETTLE_MAX_S = 45;
const MIN_CLEARANCE = 150;

const ease = (s) => s * s * (3 - 2 * s);
const lerp = (a, b, s) => a + (b - a) * s;

// the legs of the flight; places: {name: {E, N, g}} (ground height g)
export function flightLegs(P) {
  const L = P.ljubljana, B = P.bohinj, J = P.jesenice;
  const travel = (A, Z, arc, dur, name) => {
    const dE = Z.E - A.E, dN = Z.N - A.N, d = Math.hypot(dE, dN), uE = dE / d, uN = dN / d;
    return { name, dur, at: (s) => {
      const e = ease(s), E = lerp(A.E, Z.E, e), N = lerp(A.N, Z.N, e);
      const z = lerp(A.g, Z.g, e) + ABOVE + arc * Math.sin(Math.PI * e);
      return { E, N, z, tE: E + uE * 3000, tN: N + uN * 3000, tz: z - 700 };
    } };
  };
  const vertical = (from, to, dur, name) => ({ name, dur, at: (s) => {
    const h = lerp(from, to, ease(s));
    return { E: J.E, N: J.N - h * 0.6, z: J.g + h, tE: J.E, tN: J.N, tz: J.g };
  } });
  return [
    { name: "turn", dur: 24, at: (s) => {
      const a = ((200 + 360 * s) * Math.PI) / 180;
      return { E: L.E, N: L.N, z: L.g + ABOVE, tE: L.E + Math.sin(a) * 1500, tN: L.N + Math.cos(a) * 1500, tz: L.g };
    } },
    travel(L, B, 1500, 30, "to_bohinj"),
    travel(B, J, 1200, 20, "to_jesenice"),
    vertical(ABOVE, HIGH, 15, "zoom_out"),
    vertical(HIGH, ABOVE, 15, "zoom_in"),
  ];
}

// the Kranj path: the same moves as the main path's turn and travel, over Kranj and Tržič
export function kranjLegs(P) {
  const K = P.kranj, Z = P.trzic;
  const travel = (A, B, arc, dur, name) => {
    const dE = B.E - A.E, dN = B.N - A.N, d = Math.hypot(dE, dN), uE = dE / d, uN = dN / d;
    return { name, dur, at: (s) => {
      const e = ease(s), E = lerp(A.E, B.E, e), N = lerp(A.N, B.N, e);
      const z = lerp(A.g, B.g, e) + ABOVE + arc * Math.sin(Math.PI * e);
      return { E, N, z, tE: E + uE * 3000, tN: N + uN * 3000, tz: z - 700 };
    } };
  };
  return [
    { name: "kranj_turn", dur: 24, at: (s) => {
      const a = ((200 + 360 * s) * Math.PI) / 180;
      return { E: K.E, N: K.N, z: K.g + ABOVE, tE: K.E + Math.sin(a) * 1500, tN: K.N + Math.cos(a) * 1500, tz: K.g };
    } },
    travel(K, Z, 400, 20, "to_trzic"),
    travel(Z, K, 400, 20, "to_kranj"),
  ];
}

function places() {
  const out = {};
  for (const [k, [lat, lon, g]] of Object.entries(PLACES)) { const p = wgs84ToD96(lat, lon); out[k] = { E: p.e, N: p.n, g }; }
  return out;
}

const frameP = () => new Promise((ok) => requestAnimationFrame(ok));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function measureHz(frames = 120) {
  const d = [];
  let prev = await frameP();
  for (let i = 0; i < frames; i++) { const t = await frameP(); d.push(t - prev); prev = t; }
  d.sort((a, b) => a - b);
  const med = d[Math.floor(d.length / 2)];
  return { medianMs: Math.round(med * 100) / 100, hz: Math.round(1000 / med) };
}

export async function runFlight(view, { settleMaxS = SETTLE_MAX_S, send = true, path = "main" } = {}) {
  const probe = view.probe, eng = view.eng, f = eng.frame, ctl = view.controls;
  const put = (p) => {
    let { z } = p;
    const g = view.heightAt(p.E, p.N);
    if (g !== null && z < g + MIN_CLEARANCE) z = g + MIN_CLEARANCE;
    ctl.look(f.toWorld(p.E, p.N, z), f.toWorld(p.tE, p.tN, p.tz));
  };
  const animate = (dur, at) => new Promise((ok) => {
    const t0 = performance.now();
    const step = () => {
      const s = Math.min(1, (performance.now() - t0) / (dur * 1000));
      put(at(s));
      if (s < 1) requestAnimationFrame(step); else ok();
    };
    requestAnimationFrame(step);
  });
  // waits until every patch on screen shows its own image -> {ms | null (did not settle), screen}
  const settle = async (name) => {
    probe.segment(`${name}_settle`);
    const t0 = performance.now();
    for (;;) {
      await frameP();
      const sc = probe.screen();
      if (sc.shown > 0 && sc.bare === 0 && sc.standIn === 0) return { ms: Math.round(performance.now() - t0), screen: sc };
      if (performance.now() - t0 > settleMaxS * 1000) return { ms: null, screen: sc };
    }
  };

  ctl.setMode("free");
  await sleep(1500);                                   // the app's own start settles down
  const hz = await measureHz();
  try { await fetch("/api/debug/perf/reset", { method: "POST", headers: { "X-FAP": "1" } }); } catch { /* counters off */ }
  const kranj = path === "kranj", start = kranj ? "kranj" : "ljubljana";
  const P = places(), legs = kranj ? kranjLegs(P) : flightLegs(P);
  const out = { path, settle: {}, legs: legs.map((l) => ({ name: l.name, seconds: l.dur })) };
  const t0 = performance.now();
  probe.reset();
  probe.segment(start);
  put(legs[0].at(0));
  out.settle[start] = await settle(start);
  for (const leg of legs) {
    probe.segment(leg.name);
    await animate(leg.dur, leg.at);
    out.settle[leg.name] = await settle(leg.name);
  }
  out.flightSeconds = Math.round((performance.now() - t0) / 100) / 10;
  out.probe = probe.stats();
  probe.stop();
  try { out.server = await (await fetch("/api/debug/perf?top=10", { cache: "no-store" })).json(); } catch { out.server = null; }
  let hw = null;
  try { hw = readHardware(eng.renderer.getContext()); } catch { /* unknown */ }
  out.env = { screen: hz, window: { w: innerWidth, h: innerHeight }, canvas: { w: view.canvas.clientWidth, h: view.canvas.clientHeight },
    devicePixelRatio, pixelRatio: eng.ratio, maxRatio: eng.maxRatio, quality: view.S.quality, range: view.S.range,
    hardware: hw, userAgent: navigator.userAgent, places: P };
  globalThis.__fapFlight = out;
  if (send) {
    try {
      await fetch("/api/debug/perf/result", { method: "PUT", headers: { "Content-Type": "application/json", "X-FAP": "1" },
        body: JSON.stringify(out) });
    } catch (err) { console.warn("flight result not sent", err); }
  }
  return out;
}
