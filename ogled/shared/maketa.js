// A small 3D model of a real place in a canvas of its own: the terrain, the houses, the roads and streams, a flag pole, and a sun that casts
// real shadows. It has nothing to do with the state of Slovenija 3D (nothing there is changed or hidden).
//
// Contract:
//   createMaketa(canvas, {pole: m = 15}) -> K
//   K.load({api, e, n, size = 400, count = 65}) -> Promise<{houses, late}>      throws like readGrid (.empty: no terrain); the newest load wins (an older one gives null)
//   K.sun(azimuth, altitude)     degrees; the azimuth from grid north, clockwise; below the horizon it is dusk without shadows
//   K.look({yaw, pitch, dist})   yaw = the direction the camera looks to (0 = north is up); any part may be left out;  K.yaw (0 … 360)
//   K.north(on)                  the arrow with the letter S on the ground
//   K.onTurn = fn()              the user turned the model (drag, arrow keys; the wheel or +/− = nearer)
//   K.wild(count, seed) -> [{x, y, z (m above the sea), on: "road" | "house" | "open"}]     places where plants may grow (never in water); after a load
//   K.age({road: 0 … 1 (how green the roads are), plants: Float32Array (heights in m, for the places of wild), houses: [{roof: bool, wall: 0 … 1}]}) | null = as today
//        the houses in the order of K.homes (their count)
//   K.dispose()
import { WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Mesh, MeshLambertMaterial, BufferGeometry, BufferAttribute, ShapeGeometry, Shape, Vector2, Group, Color,
  CylinderGeometry, ConeGeometry, InstancedMesh, Matrix4, CanvasTexture, SRGBColorSpace, PCFSoftShadowMap, DoubleSide, PlaneGeometry } from "/terrain3d/three.js";
import { readGrid } from "/shared/grid.js";
import { buildingsIn, waysIn } from "/shared/atlas.js";

const D = Math.PI / 180, TEX = 1024;
const WALLS = ["#f4ead6", "#eadfca", "#f1e2c4", "#e6e0d6"], ROOFS = ["#a8462f", "#94402c", "#b5553a", "#7d5144"];

// walls and a flat top slightly inside, as one shape; ring = [[x east, y north] …] from the middle, base and top in m
function house(ring, base, top) {
  const pos = [], n = ring.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
    pos.push(ax, base, -ay, bx, base, -by, bx, top, -by, ax, base, -ay, bx, top, -by, ax, top, -ay);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(pos), 3));
  g.computeVertexNormals();
  const lid = new ShapeGeometry(new Shape(ring.map(([x, y]) => new Vector2(x, y))));
  lid.rotateX(-Math.PI / 2); lid.translate(0, top, 0);
  return [g, lid];
}

export function createMaketa(canvas, { pole = 15 } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 1, 5000), sun = new DirectionalLight(0xffffff, 3), sky = new HemisphereLight(0xdbe9ff, 0x8a8068, 1.1);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  scene.background = new Color("#bcd3e6");
  scene.add(sun, sun.target, sky);
  const wallM = WALLS.map((color) => new MeshLambertMaterial({ color, side: DoubleSide })), roofM = ROOFS.map((color) => new MeshLambertMaterial({ color, side: DoubleSide }));
  const mossM = new MeshLambertMaterial({ color: "#7c8a62", side: DoubleSide });
  let world = null, arrow = null, now = null, size = 400, job = 0, dead = false, asked = 0, drag = null;
  const cam = { yaw: 0, pitch: 38, dist: 430 };
  const K = { onTurn: null, load, sun: setSun, look, north(on) { K.showNorth = on; if (arrow) arrow.visible = on; draw(); }, showNorth: false, get yaw() { return cam.yaw; }, cancel() { job++; }, dispose, wild, age, get homes() { return now?.homes.length || 0; } };

  function free(g) { g?.traverse((m) => { m.geometry?.dispose(); if (m.isInstancedMesh) m.dispose(); if (m.userData.own) { m.material.map?.dispose(); m.material.dispose(); } }); }
  // is the pole (0, 0) in the house or closer than 4 m to a wall?
  function atPole(r) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[j], [bx, by] = r[i], dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(ax + k * dx, ay + k * dy) < 4) return true;
      if ((ay > 0) !== (by > 0) && ax - ay * dx / dy > 0) inside = !inside;
    }
    return inside;
  }
  function texture(half, ways, green = 0) {
    const c = document.createElement("canvas"), g = c.getContext("2d"), k = TEX / (2 * half);
    c.width = c.height = TEX;
    g.fillStyle = "#8fb06a"; g.fillRect(0, 0, TEX, TEX);
    g.lineCap = g.lineJoin = "round";
    const line = (pts, w, color) => { g.strokeStyle = color; g.lineWidth = Math.max(1.5, w * k); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo((x + half) * k, (half - y) * k) : g.moveTo((x + half) * k, (half - y) * k))); g.stroke(); };
    for (const w of ways.water) line(w.pts, 4, "#6ea8cf");
    for (const w of ways.roads) line(w.pts, /motorway|trunk|primary|secondary|tertiary/.test(w.type) ? 7 : /path|foot|track|steps/.test(w.type) ? 2 : 4.5, `rgb(${[[217, 143], [212, 176], [199, 106]].map(([a, b]) => Math.round(a + (b - a) * green)).join(",")})`);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  function letter() {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = 128; c.height = 256;
    g.fillStyle = "#e11d48"; g.beginPath(); g.moveTo(64, 0); g.lineTo(120, 90); g.lineTo(80, 80); g.lineTo(80, 150); g.lineTo(48, 150); g.lineTo(48, 80); g.lineTo(8, 90); g.fill();
    g.font = "bold 90px system-ui"; g.textAlign = "center"; g.fillText("S", 64, 240);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
    return t;
  }
  async function load({ api, e, n, size: s = 400, count = 65 }) {
    const my = ++job, half = s / 2, box = [e - half, n - half, e + half, n + half];
    const [G, homes, ways] = await Promise.all([readGrid(api, { e, n, size: s, count }), buildingsIn(box).catch((err) => { console.warn("maketa houses", err.message); return null; }), waysIn(box)]);
    if (my !== job || dead) return null;
    size = s;
    const at = (x, y) => {                                         // the height at x east, y north of the middle
      const c = Math.max(0, Math.min(count - 1.001, (x + half) / G.step - 0.5)), r = Math.max(0, Math.min(count - 1.001, (half - y) / G.step - 0.5)), i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, q = j * count + i;
      return (G.h[q] * (1 - u) + G.h[q + 1] * u) * (1 - v) + (G.h[q + count] * (1 - u) + G.h[q + count + 1] * u) * v;
    };
    const zero = at(0, 0), next = new Group(), ground = new PlaneGeometry(s, s, count - 1, count - 1), P = ground.attributes.position;
    ground.rotateX(-Math.PI / 2);
    for (let i = 0; i < P.count; i++) P.setY(i, at(P.getX(i), -P.getZ(i)) - zero);
    ground.computeVertexNormals();
    const local = (l) => l.map((w) => ({ ...w, pts: w.pts.map(([x, y]) => [x - e, y - n]) }));
    const floor = new Mesh(ground, new MeshLambertMaterial({ map: texture(half, { roads: local(ways.roads), water: local(ways.water) }) }));
    floor.userData.own = true; floor.receiveShadow = floor.castShadow = true;
    next.add(floor);
    let houses = 0;
    const kept = [], drawn = { roads: local(ways.roads), water: local(ways.water) };
    for (const { ring, height } of homes || []) {
      const r = ring.map(([x, y]) => [x - e, y - n]), g = Math.min(...r.map(([x, y]) => at(x, y))) - zero;
      if (r.some(([x, y]) => Math.abs(x) > half || Math.abs(y) > half) || (pole > 1 && atPole(r))) continue;      // the pole stands free
      const k = houses++ % 4, [walls, lid] = house(r, g, g + Math.max(2.5, height)), a = new Mesh(walls, wallM[k]), b = new Mesh(lid, roofM[k]);
      a.castShadow = a.receiveShadow = b.castShadow = b.receiveShadow = true;
      next.add(a, b); kept.push({ walls: a, lid: b, base: g, skin: wallM[k], ring: r });
    }
    for (let i = 0; i < 5; i++) {                                   // red and white, 5 parts
      const m = new Mesh(new CylinderGeometry(0.6, 0.6, pole / 5, 10), new MeshLambertMaterial({ color: i % 2 ? "#ffffff" : "#d62828" }));
      m.position.y = (i + 0.5) * pole / 5; m.castShadow = true; m.userData.own = true; next.add(m);
    }
    arrow = new Mesh(new PlaneGeometry(30, 60), new MeshLambertMaterial({ map: letter(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    arrow.rotation.x = -Math.PI / 2; arrow.userData.own = true; arrow.visible = K.showNorth;
    const ay = half - 40; arrow.position.set(0, Math.max(at(0, ay), at(-15, ay), at(15, ay), at(0, ay + 28), at(0, ay - 28)) - zero + 1.5, -ay);
    next.add(arrow);
    if (world) { scene.remove(world); free(world); }
    world = next; scene.add(world);
    now = { homes: kept, half, ways: drawn, floor, at: (x, y) => at(x, y) - zero, zero, trees: null, spots: null, green: 0 };
    const sc = sun.shadow.camera, w = half * 1.5;
    Object.assign(sc, { left: -w, right: w, top: w, bottom: -w, near: 10, far: 3000 }); sc.updateProjectionMatrix();
    draw();
    return { houses, late: ways.late || !homes };
  }
  // what lies where: a small picture of the roads, streams and houses that is only read
  function wild(count, seed) {
    if (!now) return [];
    const { half, ways, homes } = now, n = 512, c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), k = n / (2 * half);
    c.width = c.height = n; g.lineCap = "round";
    const line = (pts, w, color) => { g.strokeStyle = color; g.lineWidth = Math.max(1.5, w * k); g.beginPath(); for (const [x, y] of pts) g.lineTo((x + half) * k, (half - y) * k); g.stroke(); };
    for (const w of ways.roads) line(w.pts, 6, "#f00");
    g.fillStyle = "#0f0"; for (const { ring } of homes) { g.beginPath(); for (const [x, y] of ring) g.lineTo((x + half) * k, (half - y) * k); g.fill(); }
    for (const w of ways.water) line(w.pts, 6, "#00f");
    const px = g.getImageData(0, 0, n, n).data, out = [];
    let a = seed >>> 0;
    const rand = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
    for (let i = 0; i < count * 3 && out.length < count; i++) {
      const x = (rand() * 2 - 1) * half * 0.99, y = (rand() * 2 - 1) * half * 0.99, q = (Math.floor((half - y) * k) * n + Math.floor((x + half) * k)) * 4;
      if (px[q + 2] > 90 || Math.hypot(x, y) < 3) continue;
      out.push({ x, y, z: now.at(x, y) + now.zero, on: px[q + 1] > 90 ? "house" : px[q] > 90 ? "road" : "open" });
    }
    return (now.spots = out);
  }
  function age(v) {
    if (!now) return;
    const green = v ? Math.round(v.road * 20) / 20 : 0;
    if (green !== now.green) { now.green = green; now.floor.material.map.dispose(); now.floor.material.map = texture(now.half, now.ways, green); now.floor.material.needsUpdate = true; }
    now.homes.forEach((q, i) => {
      const s = v?.houses[i] || { roof: true, wall: 1 };
      q.lid.visible = s.roof; q.walls.visible = s.wall > 0.02; q.walls.scale.y = s.wall; q.walls.position.y = q.base * (1 - s.wall); q.walls.material = s.roof && s.wall === 1 ? q.skin : mossM;
    });
    const spots = now.spots || [];
    if (v && !now.trees && spots.length) {
      const cone = new ConeGeometry(0.28, 1, 6), ball = new ConeGeometry(0.42, 0.95, 7); cone.translate(0, 0.5, 0); ball.translate(0, 0.48, 0);
      now.trees = [[cone, "#2f5d3a"], [ball, "#5f8f45"]].map(([g, color]) => { const m = new InstancedMesh(g, new MeshLambertMaterial({ color }), spots.length); m.castShadow = true; m.frustumCulled = false; m.userData.own = true; world.add(m); return m; });
    }
    if (now.trees) {
      const m = new Matrix4(), used = [0, 0];
      if (v) spots.forEach((p, i) => { const h = v.plants[i]; if (!(h > 0.15)) return; const k = p.z > 1100 || i % 3 === 0 ? 0 : 1; m.makeScale(h, h, h).setPosition(p.x, now.at(p.x, p.y) - 0.1, -p.y); now.trees[k].setMatrixAt(used[k]++, m); });
      now.trees.forEach((t, k) => { t.count = used[k]; t.instanceMatrix.needsUpdate = true; });
    }
    draw();
  }
  function setSun(az, alt) {
    const up = alt > 0, h = Math.max(alt, 1) * D, a = az * D;
    sun.position.set(Math.sin(a) * Math.cos(h) * 1500, Math.sin(h) * 1500, -Math.cos(a) * Math.cos(h) * 1500);
    sun.intensity = up ? 3 * Math.min(1, 0.35 + alt / 15) : 0;
    sun.color.set(alt < 12 ? "#ffd2a1" : "#fff6e6");
    sky.intensity = up ? 1.1 : 0.45;
    scene.background.set(up ? (alt < 8 ? "#e8c9a8" : "#bcd3e6") : "#33415c");
    draw();
  }
  function look(v) {
    if (v.yaw !== undefined) cam.yaw = ((v.yaw % 360) + 360) % 360;
    if (v.pitch !== undefined) cam.pitch = Math.max(8, Math.min(89, v.pitch));
    if (v.dist !== undefined) cam.dist = Math.max(60, Math.min(size * 2.5, v.dist));
    draw();
  }
  function draw() { if (!asked && !dead) asked = requestAnimationFrame(paint); }
  function paint() {
    asked = 0;
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    if (dead || !w || !h) return;
    renderer.setPixelRatio(Math.min(2, (devicePixelRatio || 1) * Math.max(1, canvas.currentCSSZoom || 1))); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const y = cam.yaw * D, p = cam.pitch * D;
    camera.position.set(-Math.sin(y) * Math.cos(p) * cam.dist, Math.sin(p) * cam.dist, Math.cos(y) * Math.cos(p) * cam.dist);
    camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0);
    if (!renderer.getContext().isContextLost()) renderer.render(scene, camera);      // (lost: the window was made anew)
  }
  const turned = (v) => { look(v); K.onTurn?.(); };
  const down = (ev) => { drag = [ev.clientX, ev.clientY]; try { canvas.setPointerCapture(ev.pointerId); } catch { /* a made-up pointer in a test */ } };
  const move = (ev) => { if (!drag) return; const dx = ev.clientX - drag[0], dy = ev.clientY - drag[1]; drag = [ev.clientX, ev.clientY]; turned({ yaw: cam.yaw - dx * 0.4, pitch: cam.pitch + dy * 0.3 }); };
  const up = () => { drag = null; };
  const wheel = (ev) => { ev.preventDefault(); look({ dist: cam.dist * (ev.deltaY > 0 ? 1.12 : 0.89) }); };
  const KEYS = { ArrowLeft: { yaw: 5 }, ArrowRight: { yaw: -5 }, ArrowUp: { pitch: 4 }, ArrowDown: { pitch: -4 } };
  const key = (ev) => {
    const k = KEYS[ev.key];
    if (k) turned({ yaw: cam.yaw + (k.yaw || 0), pitch: cam.pitch + (k.pitch || 0) });
    else if (ev.key === "+" || ev.key === "-") look({ dist: cam.dist * (ev.key === "-" ? 1.12 : 0.89) });
    else return;
    ev.preventDefault(); ev.stopPropagation();
  };
  canvas.style.touchAction = "none"; canvas.tabIndex = 0;
  const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, keydown: key };
  for (const [k, f] of Object.entries(events)) canvas.addEventListener(k, f);
  canvas.addEventListener("wheel", wheel, { passive: false });
  const watch = new ResizeObserver(draw);
  watch.observe(canvas);
  function dispose() {
    dead = true; job++;
    cancelAnimationFrame(asked); watch.disconnect(); free(world);
    for (const [k, f] of Object.entries(events)) canvas.removeEventListener(k, f);
    canvas.removeEventListener("wheel", wheel);
    for (const m of [...wallM, ...roofM, mossM]) m.dispose();
    renderer.dispose();
  }
  return K;
}
