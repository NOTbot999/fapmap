// Words shown to the user live in sl.json (one file per part); code asks for them by key.
//
// Contract:
//   await loadTexts(url = "/shared/sl.json")
//   t("views.map")                     -> "Zemljevid"
//   t("sources.count", {n: 119})       -> "119 slojev"   ({name} is replaced)
//   A missing key returns the key itself and warns once in the console.
//   await loadPartTexts("terrain3d", "/terrain3d/sl.json")   a part's own text file, under its name (merged with
//                                      what an extension already added for that part)
//   all() -> the whole tree of words, only for reading
//   mergeTexts(obj) -> undo()          deep-merges more texts (an extension's text file, web/shared/extensions.js)

let texts = {}, core = {}, added = [];             // texts = core with everything in added laid over it
const build = () => { texts = added.reduce(deepMerge, core); };
const warned = new Set();

export async function loadTexts(url = "/shared/sl.json") {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`texts not loaded: ${r.status}`);
  setTexts(await r.json());
  return texts;
}

export function setTexts(obj) {
  core = obj;
  added = [];
  texts = obj;
}

export const all = () => texts;                  // everything, only for reading (the mod Zapiski: which words are the app's own)

export function has(key) {
  return typeof lookup(key) === "string";
}

function lookup(key) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), texts);
}

export function t(key, vars = {}) {
  const v = lookup(key);
  if (typeof v !== "string") {
    if (!warned.has(key)) { warned.add(key); console.warn(`missing text: ${key}`); }
    return key;
  }
  return v.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
}

export async function loadPartTexts(part, url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`texts not loaded: ${r.status}`);
  core = { ...core, [part]: deepMerge(await r.json(), core[part]) };
  build();                                                                // an extension's words for the part win
}

function deepMerge(a, b) {
  const out = { ...(a && typeof a === "object" && !Array.isArray(a) ? a : {}) };
  for (const [k, v] of Object.entries(b || {})) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}

export function mergeTexts(obj) {
  added.push(obj);
  build();
  return () => { added = added.filter((x) => x !== obj); build(); };
}

export function list(key) {
  const v = lookup(key);
  return Array.isArray(v) ? v : [];
}
