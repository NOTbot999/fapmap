// A "solo" view of the map (user decision I-2b: "🗺 Samo prva pomoč", firstaid.js): every other layer leaves the map
// for a while and comes back exactly as it was. Pure (no DOM, no Leaflet: layers are any objects), so the tests run it
// in node (tests/test_firstaid_ui.py). The shared state (base, overlays, markers) is never changed by it, so the 3D
// view and a reload keep showing the user's own layers.
//
// Contract:
//   const S = createSolo()
//   S.on                                   true between enter and leave
//   S.enter({onMap, keep, managed, children, state}) -> the layers to take off the map ([] when already on)
//       onMap     every layer on the map now (Leaflet's eachLayer: groups and their members)
//       keep      layers that stay (their members too)
//       managed   layers the map keeps itself (base, overlays, markers): they come back only while still wanted
//       children(layer) -> the members of a group ([] for a plain layer); members leave and come back with their group
//       state     {base, overlays, poi} of the shared state now (compared at leave)
//   S.leave({onMap, owned, state}) -> {back, changed} or null when not on
//       back      the hidden layers to put back, in their order: not on the map again already, and a managed one only
//                 when owned(layer) (the user did not switch it off meanwhile; a fading old base map stays away)
//       changed   which of base / overlays / poi differ from the state at enter (the map syncs them again)

export const SOLO_KEYS = ["base", "overlays", "poi"];

export function createSolo() {
  let saved = null;

  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  return {
    get on() { return saved !== null; },

    enter({ onMap = [], keep = [], managed = [], children = () => [], state = {} } = {}) {
      if (saved) return [];
      const inner = new Set(), kept = new Set();
      const walk = (l, into) => {
        for (const c of children(l) || []) if (!into.has(c)) { into.add(c); walk(c, into); }
      };
      for (const l of onMap) walk(l, inner);
      for (const l of keep) if (l) { kept.add(l); walk(l, kept); }
      const hidden = onMap.filter((l) => !inner.has(l) && !kept.has(l));
      saved = { hidden, managed: new Set(managed), state: JSON.parse(JSON.stringify(state)) };
      return hidden.slice();
    },

    leave({ onMap = [], owned = () => true, state = {} } = {}) {
      if (!saved) return null;
      const now = new Set(onMap);
      const back = saved.hidden.filter((l) => !now.has(l) && (!saved.managed.has(l) || owned(l)));
      const changed = SOLO_KEYS.filter((k) => !same(saved.state[k], state[k]));
      saved = null;
      return { back, changed };
    },
  };
}
