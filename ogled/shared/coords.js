// Coordinates in the browser: WGS84 (lat/lon) <-> D96/TM (EPSG:3794, metres E/N).
// Transverse Mercator on GRS80 with the Krüger series to 6th order (Karney 2011), accurate to well under 1 mm
// inside Slovenia. The server does the same with pyproj (app/core/coords.py); tests check both agree within 1 mm.
//
// Contract:
//   wgs84ToD96(lat, lon)  -> {e, n}
//   d96ToWgs84(e, n)      -> {lat, lon}
//   convergence(lat, lon) -> degrees; grid north is this much east of true north (grid = true - convergence)
//   formatWgs84(lat, lon, digits=6), formatD96(e, n, digits=1) -> text for the screen

const A = 6378137.0;                 // GRS80
const F = 1 / 298.257222101;
const LON0 = 15.0;                   // D96/TM
const K0 = 0.9999;
const FE = 500000.0;
const FN = -5000000.0;

const DEG = Math.PI / 180;
const N = F / (2 - F);
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const N2 = N * N, N3 = N2 * N, N4 = N3 * N, N5 = N4 * N, N6 = N5 * N;
const AR = (A / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);      // rectifying radius

const ALPHA = [
  N / 2 - 2 * N2 / 3 + 5 * N3 / 16 + 41 * N4 / 180 - 127 * N5 / 288 + 7891 * N6 / 37800,
  13 * N2 / 48 - 3 * N3 / 5 + 557 * N4 / 1440 + 281 * N5 / 630 - 1983433 * N6 / 1935360,
  61 * N3 / 240 - 103 * N4 / 140 + 15061 * N5 / 26880 + 167603 * N6 / 181440,
  49561 * N4 / 161280 - 179 * N5 / 168 + 6601661 * N6 / 7257600,
  34729 * N5 / 80640 - 3418889 * N6 / 1995840,
  212378941 * N6 / 319334400,
];
const BETA = [
  N / 2 - 2 * N2 / 3 + 37 * N3 / 96 - N4 / 360 - 81 * N5 / 512 + 96199 * N6 / 604800,
  N2 / 48 + N3 / 15 - 437 * N4 / 1440 + 46 * N5 / 105 - 1118711 * N6 / 3870720,
  17 * N3 / 480 - 37 * N4 / 840 - 209 * N5 / 4480 + 5569 * N6 / 90720,
  4397 * N4 / 161280 - 11 * N5 / 504 - 830251 * N6 / 7257600,
  4583 * N5 / 161280 - 108847 * N6 / 3991680,
  20648693 * N6 / 638668800,
];

function finite(...xs) {
  for (const x of xs) if (typeof x !== "number" || !Number.isFinite(x)) throw new Error("coordinate is not a finite number");
}

// tau' (tangent of the conformal latitude) from tau (tangent of the geographic latitude)
function tauPrime(tau) {
  const sigma = Math.sinh(E * Math.atanh(E * tau / Math.hypot(1, tau)));
  return tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
}

export function wgs84ToD96(lat, lon) {
  finite(lat, lon);
  const phi = lat * DEG;
  const dl = (lon - LON0) * DEG;
  const tp = tauPrime(Math.tan(phi));
  const xi1 = Math.atan2(tp, Math.cos(dl));
  const eta1 = Math.asinh(Math.sin(dl) / Math.hypot(tp, Math.cos(dl)));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 6; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  }
  return { e: FE + K0 * AR * eta, n: FN + K0 * AR * xi };
}

export function d96ToWgs84(e, n) {
  finite(e, n);
  const xi = (n - FN) / (K0 * AR);
  const eta = (e - FE) / (K0 * AR);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 6; j++) {
    xi1 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sx = Math.sin(xi1), cx = Math.cos(xi1), she = Math.sinh(eta1);
  const tp = sx / Math.hypot(she, cx);                              // tau' of the point
  const dl = Math.atan2(she, cx);
  let tau = tp;                                                     // Newton: solve tauPrime(tau) = tp
  for (let i = 0; i < 6; i++) {
    const tpi = tauPrime(tau);
    const d = (tp - tpi) / Math.hypot(1, tpi) * (1 + (1 - E2) * tau * tau) / ((1 - E2) * Math.hypot(1, tau));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  return { lat: Math.atan(tau) / DEG, lon: LON0 + dl / DEG };
}

export function convergence(lat, lon) {
  finite(lat, lon);
  const phi = lat * DEG;
  const dl = (lon - LON0) * DEG;
  const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const eta2 = (E2 / (1 - E2)) * c * c;
  const g = dl * s * (1 + (dl * dl * c * c / 3) * (1 + 3 * eta2 + 2 * eta2 * eta2)
                      + (Math.pow(dl, 4) * Math.pow(c, 4) / 15) * (2 - t * t));
  return g / DEG;
}

export function formatWgs84(lat, lon, digits = 6) {
  return `${lat.toFixed(digits)}, ${lon.toFixed(digits)}`;
}

export function formatD96(e, n, digits = 1) {
  return `E ${e.toFixed(digits)}, N ${n.toFixed(digits)}`;
}
