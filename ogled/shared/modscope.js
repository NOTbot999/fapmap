// What one mod with code registered in the page, so that switching it off takes all of it away (user 24. 12. 2026: »popoln
// vklop/izklop moda brez ponovnega zagona aplikacije, in da se popolnoma ugasnejo vsi gradniki«). A mod gets its host API
// through a scope: what it registers there is written down and undone in reverse order at the end; one failing cleanup
// does not stop the rest. Used by web/shared/extensions.js; the map's and the 3D view's parts: web/map/modmap.js,
// web/terrain3d/modview.js.
//
// Contract:
//   createScope(id) -> S
//     S.own(fn) -> drop()     fn runs when the mod goes off (after the end: at once); drop() forgets it
//     S.signal                an AbortSignal, aborted at the end: addEventListener(…, {signal}), fetch(…, {signal})
//     S.live                  false once the mod is off
//     S.end() -> [errors]     undoes everything
//     S.run(fn)               fn runs with this scope as current(): for the registries a mod calls by itself (sources.js)
//     S.whole                 true: a part of the core that makes the mod's things (modkit.js) undoes them itself, so a hook
//                             module without detach is clean too
//     S.asks                  [fn() -> text] what a switch-off would lose, for a part of the core that knows it (modkit.js)
//   current() -> S or null
//   scopedBase(host, S) -> the parts every host has: bus, state, api (reads stop with the mod, those of /api/store/ and writes go on), every, toast,
//                          and the two for the mod: signal, own
//   proxied(target, S, special) -> the same object for the mod: its methods run on the real one, special[name] (a value) stands
//                          in place of a member. What the mod sets on it goes with the mod: a replaced method works as before
//                          again, a new member is deleted (a changed value of the host stays as it is)
//   real(obj) -> the object behind a proxied one (itself, when it is none): what mods share has one place for all of them
//   calls(S, on, off) -> {on, off}   pairs like map.on / map.off: what is still on is taken off at the end

let now = null;
const behind = new WeakMap();
export const real = (x) => behind.get(x) || x;
export const current = () => now;

export function createScope(id) {
  const ctl = new AbortController();
  let list = [];
  const S = {
    id, signal: ctl.signal, live: true, whole: false, asks: [],
    own(fn) {
      if (typeof fn !== "function") return () => {};
      if (!S.live) { try { fn(); } catch (err) { console.error(`mod ${id}: cleanup`, err); } return () => {}; }
      const entry = { fn };
      list.push(entry);
      return () => { list = list.filter((x) => x !== entry); };
    },
    run(fn) { const was = now; now = S; try { return fn(); } finally { now = was; } },
    end() {
      if (!S.live) return [];
      S.live = false;
      const errors = [], all = list;
      list = [];
      for (const { fn } of all.reverse()) {
        try { fn(); } catch (err) { errors.push(err); console.error(`mod ${id}: cleanup`, err); }
      }
      ctl.abort();
      return errors;
    },
  };
  return S;
}

export function calls(S, on, off) {
  let kept = [];
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  S.own(() => { for (const a of kept.reverse()) off(...a); kept = []; });
  return {
    on(...a) { if (S.live) { kept.push(a); on(...a); } },
    off(...a) { const i = kept.findIndex((k) => same(k, a)); if (i >= 0) kept.splice(i, 1); off(...a); },
  };
}

// a function that registers something and gives back its off(); used again and again it leaves nothing behind
export function registering(S, fn) {
  return (...a) => {
    if (!S.live) return () => {};
    const off = fn(...a), drop = S.own(off);
    return () => { drop(); return off?.(); };
  };
}

export function scopedBase(host, S) {
  const out = { signal: S.signal, own: S.own, scope: S };
  const { bus, state, api, every, toast } = host;
  if (bus) out.bus = proxied(bus, S, { on: registering(S, bus.on), once: registering(S, bus.once) });
  if (state) out.state = proxied(state, S, { subscribe: registering(S, state.subscribe) });
  if (api) {
    // the user's own data is read to the end: a save that reads first (keep.js) must arrive also while the mod goes off
    const read = (fn) => (path, opts = {}) => fn(path, String(path).startsWith("/api/store/") ? opts : { signal: S.signal, ...opts });
    out.api = proxied(api, S, { get: read(api.get), ...(api.bg ? { bg: read(api.bg) } : {}) });
  }
  if (every) out.every = registering(S, every);
  if (toast) out.toast = (...a) => { if (S.live) toast(...a); };
  return out;
}

export function proxied(target, S, special = {}) {
  const bound = new Map(), set = new Map();                 // member -> {fn, b}; member -> what the mod put there
  const has = (k) => Object.prototype.hasOwnProperty.call(special, k);
  const get = (o, k) => {
    if (has(k)) return special[k];
    const mine = set.get(k);
    if (mine?.fn && o[k] === mine.shown) return mine.fn;    // the mod sees its own function
    const v = Reflect.get(o, k, o);
    if (typeof v !== "function" || k === "constructor") return v;
    const was = bound.get(k);
    if (was?.fn === v) return was.b;
    const b = v.bind(o);
    bound.set(k, { fn: v, b });
    return b;
  };
  const put = (o, k, v) => {
    if (has(k)) { special[k] = v; return true; }
    if (!S.live) return true;
    const mine = set.get(k);
    if (typeof v === "function" && (v === mine?.before || (!mine && v === bound.get(k)?.b))) { mine?.back(); return true; }     // put back by the mod itself
    if (typeof v === "function") {
      if (mine?.fn) { mine.fn = v; return true; }
      const own = Object.prototype.hasOwnProperty.call(o, k), old = Reflect.get(o, k, o);
      const rec = { fn: v, before: typeof old === "function" ? get(o, k) : old };
      // a replaced method: later replacements of others may stand on this one, so it stays a passage to the one before it
      rec.shown = function (...a) { return (rec.fn && S.live ? rec.fn : typeof old === "function" ? old : () => {}).apply(this, a); };
      rec.back = () => { rec.fn = null; set.delete(k); if (o[k] === rec.shown) { if (own) o[k] = old; else delete o[k]; } drop(); };
      const drop = S.own(() => rec.back());
      set.set(k, rec);
      o[k] = rec.shown;
      return true;
    }
    if (!mine && !(k in o)) {
      const rec = { value: v };
      set.set(k, rec);
      S.own(() => { if (o[k] === rec.value) delete o[k]; });
    } else if (mine) mine.value = v;
    o[k] = v;
    return true;
  };
  const p = new Proxy(target, { get, set: put, has: (o, k) => has(k) || k in o });
  behind.set(p, real(target));
  return p;
}
