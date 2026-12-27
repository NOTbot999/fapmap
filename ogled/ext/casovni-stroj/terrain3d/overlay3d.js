// The counted change of »Časovni stroj« laid on the 3D terrain: one see-through sheet over the square (a grid of
// 65 × 65 points at the terrain's true heights, a little above the ground) with the change picture as its texture.
// Where the terrain is not loaded yet the sheet is built again a few times until it is.
//
// Contract: const O = createOverlay3d({engine, heightAt})   O.draw(analysis)   O.clear()   O.shown() -> bool

import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Mesh, MeshBasicMaterial, Group, CanvasTexture,
  SRGBColorSpace } from "/terrain3d/three.js";

const N = 65, LIFT = 1.5, RETRIES = 8, RETRY_MS = 1500;

export function createOverlay3d({ engine: eng, heightAt }) {
  const group = new Group();
  group.name = "Časovni stroj";
  eng.world.add(group);
  let mesh = null, tex = null, timer = 0, gen = 0;

  function clear() {
    gen++;
    clearTimeout(timer);
    if (mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; }
    tex?.dispose(); tex = null;
    eng.markDirty();
  }

  function build(a, my, tries) {
    if (my !== gen) return;
    const { e0, n0, s } = a.box, f = eng.frame;
    const pos = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2);
    let missing = 0, known = 0, sum = 0;
    const hs = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const E = e0 + (i / (N - 1)) * s, Nn = n0 + s - (j / (N - 1)) * s;     // row 0 = north, as the picture
        const z = heightAt(E, Nn);
        if (Number.isFinite(z)) { hs[j * N + i] = z; known++; sum += z; } else { hs[j * N + i] = NaN; missing++; }
      }
    }
    if (!known) { if (tries < RETRIES) timer = setTimeout(() => build(a, my, tries + 1), RETRY_MS); return; }
    const mean = sum / known;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i, E = e0 + (i / (N - 1)) * s, Nn = n0 + s - (j / (N - 1)) * s;
        const z = (Number.isFinite(hs[k]) ? hs[k] : mean) + LIFT + s * 0.0004;
        const p = f.toLocal(E, Nn, z);
        pos.set([p.x, p.y, p.z], k * 3);
        uv.set([i / (N - 1), 1 - j / (N - 1)], k * 2);
      }
    }
    const idx = [];
    for (let j = 0; j + 1 < N; j++) for (let i = 0; i + 1 < N; i++) {
      const a0 = j * N + i, b0 = a0 + 1, c0 = a0 + N, d0 = c0 + 1;
      idx.push(a0, c0, b0, b0, c0, d0);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geo.setIndex(new Uint32BufferAttribute(idx, 1));
    if (!tex) { tex = new CanvasTexture(a.canvas); tex.colorSpace = SRGBColorSpace; }
    const mat = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    if (mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    mesh = new Mesh(geo, mat);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    group.add(mesh);
    eng.markDirty();
    if (missing && tries < RETRIES) timer = setTimeout(() => build(a, my, tries + 1), RETRY_MS);   // the rest of the ground later
  }

  return {
    draw(a) { clear(); if (a) build(a, gen, 0); },
    clear,
    shown: () => !!mesh,
  };
}
