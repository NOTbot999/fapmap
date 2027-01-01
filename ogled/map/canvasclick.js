// Several drawing surfaces of Leaflet lie over each other (the route and the drawings in the pane "vectors", the shapes of the mods under them).
// The browser gives a click only to the top one, so with a way or a drawing on the map the shapes below could not be clicked (28. 12. 2026: the game
// Osvoji občine did nothing). A click where the top one has no shape goes on to the next, and so does the mouse over a shape (its name on hover).
//
// Contract:
//   passClicks(L)   once after Leaflet is loaded: for every L.Canvas
//   shapeAt(canvas, e) -> the topmost clickable shape of this surface under the mouse, or null

export function shapeAt(canvas, e) {
  const at = canvas._map.mouseEventToLayerPoint(e), tap = e.type === "click" || e.type === "preclick";
  let hit = null;
  for (let o = canvas._drawFirst; o; o = o.next) {
    const s = o.layer;
    if (s.options.interactive && s._containsPoint(at) && !(tap && canvas._map._draggableMoved(s))) hit = s;
  }
  return hit;
}

const height = (c) => +globalThis.getComputedStyle(c.getPane()).zIndex || 0;

export function passClicks(L) {
  const own = L.Canvas.prototype._onClick, move = L.Canvas.prototype._onMouseMove, out = L.Canvas.prototype._handleMouseOut;
  const under = (top, e) => {                                // the first surface below with a shape here
    const others = [];
    top._map.eachLayer((r) => { if (r !== top && r instanceof L.Canvas && r._container && r._drawFirst) others.push(r); });
    others.sort((a, b) => height(b) - height(a));
    for (const r of others) { const hit = shapeAt(r, e); if (hit) return { r, hit }; }
    return null;
  };
  const leave = (top, e) => {
    const r = top._below;
    top._below = null;
    if (!r) return;
    top._container?.classList.remove("leaflet-interactive");
    if (r._map) out.call(r, e);
  };
  L.Canvas.include({
    _onClick(e) {
      if (!shapeAt(this, e)) {
        const low = under(this, e);
        if (low) { this._fireEvent([low.hit], e); return; }
      }
      own.call(this, e);
    },
    _onMouseMove(e) {
      if (!this._map || this._map.dragging.moving() || this._map._animatingZoom) return;
      if (e.timeStamp - (this._lookedAt ?? -99) < 32) return;             // as often as Leaflet looks at its own shapes
      this._lookedAt = e.timeStamp;
      const low = shapeAt(this, e) ? null : under(this, e);
      if (this._below !== low?.r) leave(this, e);
      if (!low) { move.call(this, e); return; }
      out.call(this, e);                                                    // from a shape of its own to one below
      this._below = low.r;
      this._container.classList.add("leaflet-interactive");
      low.r._handleMouseHover(e, this._map.mouseEventToLayerPoint(e));
    },
    _handleMouseOut(e) { leave(this, e); out.call(this, e); },
  });
}
