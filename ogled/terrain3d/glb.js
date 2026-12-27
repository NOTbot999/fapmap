// A small reader for GLB files (binary glTF 2.0): the cave meshes the builder writes and the workshop's objects.
// Triangle meshes with POSITION, optional NORMAL / COLOR_0 / TEXCOORD_0 and indices (also interleaved buffers);
// node translation / rotation / scale / matrix; materials: baseColorFactor, an embedded baseColorTexture (PNG /
// JPEG inside the GLB), doubleSided, alphaMode. No external files (the library refuses them), no animation.
// (three.js's full GLTFLoader is not vendored.)
// Contract: await loadGlb(url) -> Group (scene axes as in the file: metres, +X east, +Y up, −Z north); its error has
//           again = true when the server did not answer (network, 5xx), not when the file is missing or damaged

import { BufferAttribute, BufferGeometry, Color, DoubleSide, FrontSide, Group, Matrix4, Mesh, MeshLambertMaterial, Quaternion,
  SRGBColorSpace, Texture, Vector3 } from "./three.js";

const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export async function loadGlb(url) {
  let buf;
  try {
    const r = await fetch(url);
    if (!r.ok) throw Object.assign(new Error(`GLB ${r.status}`), { again: r.status >= 500 });
    buf = await r.arrayBuffer();
  } catch (err) {
    err.again ??= true;
    throw err;
  }
  return parseGlb(buf);
}

export async function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error("not a glTF 2.0 binary");
  let o = 12, json = null, bin = null;
  while (o < buf.byteLength) {
    const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, len)));
    if (type === 0x004e4942) bin = buf.slice(o + 8, o + 8 + len);
    o += 8 + len;
  }
  if (!json || !bin) throw new Error("GLB without JSON or binary chunk");
  const access = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], T = ARRAYS[a.componentType], n = SIZE[a.type];
    const start = (v.byteOffset || 0) + (a.byteOffset || 0), elem = n * T.BYTES_PER_ELEMENT;
    if (!v.byteStride || v.byteStride === elem) return new T(bin, start, a.count * n);
    const out = new T(a.count * n), src = new DataView(bin);             // interleaved: copy out
    const get = { 5121: "getUint8", 5120: "getInt8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[a.componentType];
    for (let k = 0; k < a.count; k++) {
      for (let c = 0; c < n; c++) out[k * n + c] = src[get](start + k * v.byteStride + c * T.BYTES_PER_ELEMENT, true);
    }
    return out;
  };
  const textures = new Map();
  const texture = async (ti) => {
    if (textures.has(ti)) return textures.get(ti);
    const p = (async () => {
      const img = json.images?.[json.textures?.[ti]?.source];
      if (!img || img.bufferView === undefined) return null;
      const v = json.bufferViews[img.bufferView];
      const blob = new Blob([new Uint8Array(bin, v.byteOffset || 0, v.byteLength)], { type: img.mimeType || "image/png" });
      const tex = new Texture(await createImageBitmap(blob));
      tex.flipY = false;
      tex.colorSpace = SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    })().catch(() => null);
    textures.set(ti, p);
    return p;
  };
  const materials = new Map();
  const material = async (mi, vertexColors) => {
    const key = `${mi}:${vertexColors}`;
    if (materials.has(key)) return materials.get(key);
    const m = mi === undefined ? null : json.materials?.[mi];
    const pbr = m?.pbrMetallicRoughness || {};
    const f = pbr.baseColorFactor || [1, 1, 1, 1];
    const mat = new MeshLambertMaterial({ vertexColors, side: !m || m.doubleSided ? DoubleSide : FrontSide,
      color: new Color().setRGB(f[0], f[1], f[2]) });
    if (f[3] < 1 || m?.alphaMode === "BLEND") { mat.transparent = true; mat.opacity = f[3]; }
    if (m?.alphaMode === "MASK") mat.alphaTest = m.alphaCutoff ?? 0.5;
    if (m?.name) mat.name = m.name;                     // the material slot (tools/glbkit.py): the 3D editor's textures
    if (pbr.baseColorTexture) {
      const tex = await texture(pbr.baseColorTexture.index);
      if (tex) { mat.map = tex; mat.needsUpdate = true; }
    }
    materials.set(key, mat);
    return mat;
  };
  const group = new Group();
  const meshNode = async (node, parent) => {
    const m = new Matrix4();
    if (node.matrix) m.fromArray(node.matrix);
    else m.compose(new Vector3(...(node.translation || [0, 0, 0])), new Quaternion(...(node.rotation || [0, 0, 0, 1])), new Vector3(...(node.scale || [1, 1, 1])));
    const g = new Group();
    g.applyMatrix4(m);
    parent.add(g);
    for (const prim of json.meshes?.[node.mesh]?.primitives || []) {
      if ((prim.mode ?? 4) !== 4) continue;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(access(prim.attributes.POSITION), 3));
      if (prim.attributes.NORMAL !== undefined) geo.setAttribute("normal", new BufferAttribute(access(prim.attributes.NORMAL), 3));
      if (prim.attributes.TEXCOORD_0 !== undefined) {
        const a = json.accessors[prim.attributes.TEXCOORD_0];
        geo.setAttribute("uv", new BufferAttribute(access(prim.attributes.TEXCOORD_0), 2, !!a.normalized));
      }
      if (prim.attributes.COLOR_0 !== undefined) {
        const a = json.accessors[prim.attributes.COLOR_0];
        geo.setAttribute("color", new BufferAttribute(access(prim.attributes.COLOR_0), SIZE[a.type], !!a.normalized));
      }
      if (prim.indices !== undefined) geo.setIndex(new BufferAttribute(access(prim.indices), 1));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const mesh = new Mesh(geo, await material(prim.material, !!geo.attributes.color));
      mesh.name = json.meshes[node.mesh].name || "";
      g.add(mesh);
    }
    for (const c of node.children || []) await meshNode(json.nodes[c], g);
  };
  for (const n of json.scenes?.[json.scene || 0]?.nodes || []) await meshNode(json.nodes[n], group);
  return group;
}
