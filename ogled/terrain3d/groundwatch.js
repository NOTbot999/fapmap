// Things laid on the terrain once (drawings, ways, a look's props) and not drawn again by themselves: did the ground
// under them change since? A place whose terrain is not there (abroad) is no reason to lay them again.
//
// Contract:
//   const G = new GroundWatch(tiles, tol)   tiles: the TileStore (tiles.js); tol: a smaller change (m) does not count
//   G.clear()              before they are laid again
//   G.add(E, N, z)         a place and its height, right after tiles.heightAt gave it (null: no terrain there)
//   G.changed() -> bool    terrain arrived where there was none, or finer (or edited) terrain moved a place; looks at
//                          no more than MAX_LOOKED places at a time, the next ones in the next call. Coarser terrain
//                          (the fine tile was dropped) does not count, and looking does not keep the tiles.

const MAX_LOOKED = 300;

export class GroundWatch {
  constructor(tiles, tol = 1) {
    this.tiles = tiles;
    this.tol = tol;
    this.at = [];                     // E, N, z, level of every place, one after another
    this.turn = 0;
  }

  clear() { this.at.length = 0; }

  add(E, N, z) { this.at.push(E, N, z ?? null, this.tiles?.level ?? 0); }

  changed() {
    const a = this.at, step = Math.ceil(a.length / 4 / MAX_LOOKED) || 1;
    this.turn = (this.turn + 1) % step;
    for (let i = this.turn * 4; i < a.length; i += step * 4) {
      const z = this.tiles?.heightAt(a[i], a[i + 1], false) ?? null;
      if (z === null) continue;
      if (a[i + 2] === null || (this.tiles.level <= a[i + 3] && Math.abs(z - a[i + 2]) > this.tol)) return true;
    }
    return false;
  }
}
