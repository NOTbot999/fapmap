// The event bus: the only way parts of the page talk to each other (SPEC Part 1.10).
// Parts never call each other's functions; they send and listen to these events.
//
// Contract:
//   bus.on(event, fn)    -> function that removes the listener
//   bus.once(event, fn)  -> same, the listener runs only once
//   bus.emit(event, data)   unknown event names throw (a typo would otherwise fail silently)
//   bus.last(event)      -> the data of the last emit of that event, or undefined
//   bus.register(names)     adds event names (an extension's own events, web/shared/extensions.js); a name must look
//                        like "part:what"
//   createBus()          -> a separate bus (used by the self-test)

export const EVENTS = Object.freeze([
  "view:open",          // {view: "map"|"3d"|"caves"|"builder"|"library"|"info", at?}
  "mod:open",           // {id, done} a click on a mod in the window Modi (collections.js): a mod with a window of its own in every view opens it and sets done = true
  "view:prepare",       // {view} load a view hidden in the background (it is not shown)
  "layers:changed",     // {base: id, overlays: [{id, opacity}]}
  "poi:changed",        // {categories: [id]}
  "settings:changed",   // {key, value}
  "pin",                // {lat, lon, e, n, h?}
  "workshop:installed", // {id, version, enabled} (version null: deleted); many at once: {id: "*", type: "all", switched: [{id, version, enabled, type}]}
  "workshop:autoupdated", // {updated: [{id, name, from, to}], line} subscribed mods updated themselves (autoupdate.js)
  "library:find",       // {id, name} open 🧩 Modi at that mod (web/shared/modlink.js: the ✓ / ✗ link of a needed mod)
  // cave:focus {id}, cave:saved {id}, cave:placed {id, placement} and plan:overlay {key, plan, e, n, overlay} belong to
  // the mod Jame (mods/jame/mod.json "events", added with bus.register when the mod is there)
  "lidar:uploads",      // {version} the terrain changed (own lidar files, or the terrain of a mod: terrainpacks.js): the 3D reloads those tiles
  "lidar:open",         // {} open the window »Lidar« on the map: own files and the download of 0.5 m (from Slovenija 3D)
  "lidar:points",       // {id, name, center: {e, n}, on} show (or hide) an own lidar file's points in Slovenija 3D
  "pick:request",       // {id, title, at?: {e, n}|{lat, lon}, time} ask Slovenija 3D for one click on the terrain
  "pick:result",        // {id, e, n, h, lat, lon} the clicked spot, or {id, cancelled: true}
  "map:network",        // {offline} the "Brez povezave" switch changed (map shows / hides its offline pill)
  "route:shown",        // {alts: [{pts, colour, gravel, name, len, time, walks}], sel, A, B} the map's 🧭 ways (3D draws them)
  "route:pick",         // {i} choose way i (from Slovenija 3D)
  "route:set",          // {which: "A"|"B", lat, lon} set A or B (a click on the 3D terrain); the map computes again
  "route:edit",         // {} open 🧭 Navigacija on the map
]);

export function createBus(events = EVENTS) {
  const known = new Set(events);
  const listeners = new Map();
  const lastData = new Map();

  function check(event) {
    if (!known.has(event)) throw new Error(`unknown bus event: ${event}`);
  }

  function on(event, fn) {
    check(event);
    if (typeof fn !== "function") throw new Error("listener must be a function");
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  function once(event, fn) {
    const off = on(event, (data) => { off(); fn(data); });
    return off;
  }

  function emit(event, data = {}) {
    check(event);
    lastData.set(event, data);
    for (const fn of [...(listeners.get(event) || [])]) {
      try {
        fn(data);
      } catch (err) {
        console.error(`bus listener for ${event} failed`, err);   // one broken part must not stop the others
      }
    }
  }

  function register(names) {
    for (const n of names || []) {
      if (typeof n !== "string" || !/^[a-z][a-z0-9]{0,30}:[a-z][a-z0-9-]{0,30}$/.test(n)) throw new Error(`bad bus event name: ${n}`);
      known.add(n);
    }
  }

  return { on, once, emit, register, last: (event) => lastData.get(event), get events() { return [...known]; } };
}

export const bus = createBus();
export default bus;
