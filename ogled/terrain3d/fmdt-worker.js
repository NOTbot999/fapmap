// Decodes FMDT terrain tiles off the main thread (format: app/terrain/fmdt.py).
// In: {id, url}. Out: {id, n, h: Float32Array (row 0 = north, NaN = no data), min, max} or {id, missing} / {id, error}.

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

self.onmessage = async (e) => {
  const { id, url } = e.data;
  try {
    const r = await fetch(url);
    if (!r.ok) { self.postMessage({ id, missing: r.status === 404, error: r.status === 404 ? undefined : r.status }); return; }
    const buf = await r.arrayBuffer();
    const dv = new DataView(buf);
    const per = dv.getUint8(5) > 5 ? 10 : 100;             // whole numbers in a metre: the far levels (tools/viewer_terrain.py) are in dm
    const n = dv.getUint16(6, true), base = dv.getInt32(16, true), flags = dv.getUint8(20), blen = dv.getUint32(24, true);
    const d = new Int16Array((await inflate(new Uint8Array(buf, 28, blen))).buffer);
    const h = new Float32Array(n * n);
    let rowStart = 0;
    for (let row = 0; row < n; row++) {
      const o = row * n;
      rowStart += d[o];                        // the first node of a row is a delta from the row above
      let v = rowStart;
      h[o] = (v + base) / per;
      for (let c = 1; c < n; c++) { v += d[o + c]; h[o + c] = (v + base) / per; }
    }
    if (flags & 1) {
      const m = await inflate(new Uint8Array(buf, 28 + blen));
      for (let i = 0; i < n * n; i++) if ((m[i >> 3] >> (7 - (i & 7))) & 1) h[i] = NaN;
    }
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < n * n; i++) { const v = h[i]; if (v < min) min = v; if (v > max) max = v; }
    self.postMessage({ id, n, h, min, max }, [h.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
