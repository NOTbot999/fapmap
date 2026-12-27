// Simple things in real size for a small 3D world (three.js): what plot.js has the sizes of. Loaded only when a yard opens.
//
// Contract:  makeThing(kind) -> Group (stands on y = 0, its middle in the middle, the front to the south);  freeThing(group)
import { Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, TorusGeometry, MeshLambertMaterial } from "/terrain3d/three.js";
import { KINDS } from "/shared/plot.js";
const WOOD = "#a9713d", STEEL = "#8b95a1", STONE = "#c9c4b8", GREEN = "#3f7d3a", SOIL = "#6b4a2f", ROOF = "#c2410c";
export function makeThing(kind) {
  const g = new Group(), { w, d, h } = KINDS[kind], put = (geo, color, x, y, z) => { const m = new Mesh(geo, new MeshLambertMaterial({ color })); m.position.set(x, y, z); g.add(m); return m; }, box = (a, b, c, color, x, y, z) => put(new BoxGeometry(a, b, c), color, x, y + b / 2, z), pole = (r, b, color, x, y, z) => put(new CylinderGeometry(r, r, b, 10), color, x, y + b / 2, z);
  const seat = (x, z, turn = 0) => { const s = Math.sin(turn), c = Math.cos(turn); box(0.45, 0.05, 0.45, "#334155", x, 0.42, z); box(Math.abs(c) > 0.5 ? 0.45 : 0.05, 0.45, Math.abs(c) > 0.5 ? 0.05 : 0.45, "#334155", x - s * 0.2, 0.45, z - c * 0.2); pole(0.04, 0.42, STEEL, x, 0, z); };
  if (kind === "tree") { pole(0.18, 3, "#6b4f35", 0, 0, 0); put(new SphereGeometry(2, 12, 9), GREEN, 0, 4.6, 0).scale.y = 1.2; put(new SphereGeometry(1.3, 10, 8), "#4e9147", 0.5, 5.6, 0.3); }
  else if (kind === "bench") { box(w, 0.06, 0.42, WOOD, 0, 0.42, 0.05); box(w, 0.4, 0.05, WOOD, 0, 0.45, -0.2); for (const x of [-0.7, 0.7]) box(0.08, 0.42, 0.4, STEEL, x, 0, 0.05); }
  else if (kind === "bed") { box(w, 0.4, d, WOOD, 0, 0, 0); box(w - 0.1, 0.05, d - 0.1, SOIL, 0, 0.39, 0); for (let i = 0; i < 8; i++) put(new SphereGeometry(0.16, 7, 5), i % 3 ? "#5aa14f" : "#b91c1c", -1 + (i % 4) * 0.66, 0.52, i < 4 ? -0.28 : 0.28); }
  else if (kind === "lawn") box(w, 0.12, d, "#5fae4d", 0, 0, 0);
  else if (kind === "fountain") { pole(1.5, 0.5, STONE, 0, 0, 0); pole(1.3, 0.06, "#4f93c4", 0, 0.48, 0); pole(0.18, 1.2, STONE, 0, 0, 0); put(new SphereGeometry(0.35, 10, 7), "#9ed0ee", 0, 1.35, 0); }
  else if (kind === "pond") { put(new CylinderGeometry(1, 1.05, 0.1, 28), STONE, 0, 0.05, 0).scale.set(w / 2, 1, d / 2); put(new CylinderGeometry(1, 1, 0.12, 28), "#4f93c4", 0, 0.07, 0).scale.set(w / 2 - 0.3, 1, d / 2 - 0.3); }
  else if (kind === "play") { box(w, 0.08, d, "#e2c48d", 0, 0, 0); for (const [x, z] of [[-2.6, -2.6], [-1.2, -2.6], [-2.6, -1.2], [-1.2, -1.2]]) pole(0.07, 2.4, WOOD, x, 0, z); box(1.6, 0.1, 1.6, WOOD, -1.9, 1.3, -1.9); put(new ConeGeometry(1.4, 0.7, 4), ROOF, -1.9, 2.7, -1.9).rotation.y = Math.PI / 4; const s = box(0.6, 0.06, 2.8, "#facc15", -1.9, 0.65, 0.2); s.rotation.x = 0.46; for (const x of [0.6, 3.4]) { const p = pole(0.06, 2.4, STEEL, x, 0, 1); p.rotation.z = 0; } box(2.9, 0.08, 0.08, STEEL, 2, 2.35, 1); for (const x of [1.4, 2.6]) { box(0.45, 0.05, 0.2, "#1d4ed8", x, 0.5, 1); box(0.02, 1.85, 0.02, STEEL, x - 0.2, 0.5, 1); box(0.02, 1.85, 0.02, STEEL, x + 0.2, 0.5, 1); } }
  else if (kind === "skate") { box(w, 0.12, d, "#a3a8ae", 0, 0, 0); for (const s of [-1, 1]) { const r = box(3.4, 0.12, d - 1, "#7c838b", s * (w / 2 - 1.7), 0.72, 0); r.rotation.z = s * 0.42; box(0.4, 1.4, d - 1, "#7c838b", s * (w / 2 - 0.2), 0.1, 0); } box(4, 0.5, 1.6, "#8f959c", 0, 0.1, -2.6); box(5, 0.05, 0.08, ROOF, 0, 0.5, 2.6); for (const x of [-2, 2]) pole(0.04, 0.45, ROOF, x, 0.08, 2.6); }
  else if (kind === "pitch") { box(w, 0.08, d, "#b4552d", 0, 0, 0); box(0.08, 0.02, d, "#fff", 0, 0.08, 0); const o = put(new TorusGeometry(1.8, 0.05, 6, 28), "#fff", 0, 0.09, 0); o.rotation.x = Math.PI / 2; for (const s of [-1, 1]) { pole(0.09, 3.2, STEEL, s * (w / 2 - 0.3), 0, 0); box(0.06, 1.05, 1.8, "#fff", s * (w / 2 - 1.2), 2.9, 0); box(0.9, 0.08, 0.08, STEEL, s * (w / 2 - 0.75), 3.1, 0); const q = put(new TorusGeometry(0.23, 0.025, 6, 16), ROOF, s * (w / 2 - 1.5), 3.05, 0); q.rotation.x = Math.PI / 2; } }
  else if (kind === "screen") { box(w, h - 1.6, 0.15, "#f8fafc", 0, 1.6, 0); for (const x of [-4.6, 0, 4.6]) { box(0.2, h, 0.2, "#1f2937", x, 0, -0.2); box(0.3, 0.15, d, "#1f2937", x, 0, 0); } }
  else if (kind === "chairs") for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) seat(-1.2 + i * 0.6, -1.5 + r, 0);
  else if (kind === "bikes") { for (let i = 0; i < 5; i++) { const x = -2 + i, a = put(new TorusGeometry(0.4, 0.03, 6, 14, Math.PI), STEEL, x, 0.45, 0); a.rotation.y = Math.PI / 2; for (const z of [-0.5, 0.5]) { const q = put(new TorusGeometry(0.33, 0.03, 6, 16), "#111827", x + 0.2, 0.34, z); q.rotation.y = Math.PI / 2; } box(0.05, 0.05, 1, i % 2 ? "#dc2626" : "#2563eb", x + 0.2, 0.65, 0); } }
  else if (kind === "cafe") { pole(0.04, 2.4, STEEL, 0, 0, 0); put(new ConeGeometry(1.5, 0.45, 10), "#fbbf24", 0, 2.35, 0); pole(0.45, 0.05, WOOD, 0, 0.7, 0); seat(0, -0.95, 0); seat(-0.95, 0, Math.PI / 2); seat(0.95, 0, -Math.PI / 2); }
  else if (kind === "lamp") { pole(0.07, 4.7, "#374151", 0, 0, 0); put(new SphereGeometry(0.2, 10, 8), "#fff3c4", 0, 4.8, 0); }
  else if (kind === "stage") { box(w, 1, d, "#374151", 0, 0, 0); for (const x of [-3.8, 3.8]) for (const z of [-2.8, 2.8]) pole(0.1, 4, STEEL, x, 1, z); box(w, 0.2, d, "#1d4ed8", 0, 4.8, 0); box(w - 0.4, 3.6, 0.06, "#0f172a", 0, 1.1, -2.8); }
  else if (kind === "stall") { for (const x of [-1.4, 1.4]) for (const z of [-1.15, 1.15]) pole(0.04, 2.1, STEEL, x, 0, z); put(new ConeGeometry(2, 0.55, 4), "#dc2626", 0, 2.35, 0).rotation.y = Math.PI / 4; box(2.7, 0.9, 0.6, WOOD, 0, 0, 0.85); }
  else if (kind === "set") { box(w, 0.05, 0.5, WOOD, 0, 0.73, 0); for (const z of [-0.65, 0.65]) box(w, 0.05, 0.25, WOOD, 0, 0.43, z); for (const x of [-0.8, 0.8]) { box(0.05, 0.73, 0.45, STEEL, x, 0, 0); for (const z of [-0.65, 0.65]) box(0.05, 0.43, 0.2, STEEL, x, 0, z); } }
  else if (kind === "toilet") { box(w, 2.15, d, "#2563eb", 0, 0, 0); box(w - 0.1, 0.15, d - 0.1, "#e5e7eb", 0, 2.15, 0); box(0.75, 1.9, 0.04, "#93c5fd", 0, 0.1, d / 2); }
  else box(w, h, d, STONE, 0, 0, 0);
  return g;
}
export function freeThing(g) { g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
