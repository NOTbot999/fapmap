// A QR code made here, without the internet (ISO/IEC 18004: byte mode, error correction M, versions 1–25, the best of the eight masks).
//
// Contract:
//   qr(text) -> [[bool …] …]      the square, true = black, without the quiet border; throws RangeError when the text is too long (about 990 bytes)
//   qrSvg(text, {label}) -> <svg> element with the quiet border of 4 squares, black on white
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28];                    // of each block, level M
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21];

const rawBits = (v) => { let n = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; } return n; };
const dataBytes = (v) => Math.floor(rawBits(v) / 8) - EC[v] * BLOCKS[v];
function mul(a, b) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; } return z; }
function divisor(n) {
  const r = new Array(n - 1).fill(0).concat(1);
  let root = 1;
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { r[j] = mul(r[j], root); if (j + 1 < n) r[j] ^= r[j + 1]; } root = mul(root, 2); }
  return r;
}
function rest(data, div) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
  return r;
}
const aligned = (v, size) => { if (v === 1) return []; const n = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2, r = [6]; for (let p = size - 7; r.length < n; p -= step) r.splice(1, 0, p); return r; };
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

function codewords(bytes, v) {
  const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }, cap = dataBytes(v) * 8;
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  const raw = Math.floor(rawBits(v) / 8), nb = BLOCKS[v], short = nb - (raw % nb), len = Math.floor(raw / nb), div = divisor(EC[v]), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = data.slice(k, (k += len - EC[v] + (i < short ? 0 : 1))), e = rest(d, div); if (i < short) d.push(null); blocks.push(d.concat(e)); }
  return blocks[0].flatMap((_, i) => blocks.map((b) => b[i])).filter((x) => x !== null);
}

function penalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  const line = (at) => {
    let run = 0, last = null, s = "";
    for (let i = 0; i < n; i++) { const c = at(i); s += c ? "1" : "0"; if (c === last) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { last = c; run = 1; } }
    for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === "10111010000" || w === "00001011101") p += 40; }
  };
  for (let i = 0; i < n; i++) { line((j) => m[i][j]); line((j) => m[j][i]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y][x]) dark++; if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3; }
  return p + 10 * Math.floor(Math.abs((dark * 20) / (n * n) - 10));
}

export function qr(text) {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v < EC.length && dataBytes(v) * 8 < 4 + (v < 10 ? 8 : 16) + bytes.length * 8) v++;
  if (v >= EC.length) throw new RangeError("too long for a QR code");
  const size = v * 4 + 17, m = Array.from({ length: size }, () => new Array(size).fill(false)), fixed = m.map((r) => r.map(() => false));
  const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = !!c; fixed[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const al = aligned(v, size), z = al.length - 1;
  al.forEach((y, i) => al.forEach((x, j) => { if ((i === 0 && (j === 0 || j === z)) || (i === z && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => {                                         // level M = 00
    let r = mask;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((mask << 10) | r) ^ 0x5412, bit = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, (b >>> i) & 1); set(c, a, (b >>> i) & 1); } }
  const code = codewords(bytes, v);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k; if (!fixed[y][x] && i < code.length * 8) { m[y][x] = !!((code[i >>> 3] >>> (7 - (i & 7))) & 1); i++; } }
  }
  const flip = (f) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && f(x, y) === 0) m[y][x] = !m[y][x]; };
  let best = 0, least = Infinity;
  MASKS.forEach((f, k) => { flip(f); format(k); const p = penalty(m); if (p < least) { least = p; best = k; } flip(f); });
  flip(MASKS[best]); format(best);
  return m;
}

export function qrSvg(text, { label = "QR" } = {}) {
  const m = qr(text), n = m.length + 8, NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path"), back = document.createElementNS(NS, "rect");
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${n} ${n}`, role: "img", "aria-label": label, "shape-rendering": "crispEdges" })) svg.setAttribute(k, v);
  for (const [k, v] of Object.entries({ width: n, height: n, fill: "#fff" })) back.setAttribute(k, v);
  path.setAttribute("d", m.flatMap((r, y) => r.map((c, x) => (c ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join(""));
  path.setAttribute("fill", "#000");
  svg.append(back, path);
  return svg;
}
