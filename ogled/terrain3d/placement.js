// Where a cave (or any object in local metres) sits in the world: the formula of SPEC Part 3.3
// (the same as app/caves/world.py):
//   E = e + de + x·cos r + y·sin r      N = n + dn − x·sin r + y·cos r      H = h + dh + z     (r clockwise)
//
// Contract:
//   worldPoint(placement, h, [x, y, z]) -> [E, N, H]     h = placement.h, or the terrain height for h_mode "terrain"
//   placeGroup(group, frame, placement, h)   puts a group whose children use scene axes (x east, y up, z south)
//                                            at the entrance, turned by rotation_deg; the group lives in the
//                                            world group (true heights, the exaggeration is the parent's)
//   localToScene([x, y, z]) -> [x, z, -y]    local cave axes (x east, y north, z up) to scene axes

export function worldPoint(placement, h, [x, y, z]) {
  const off = placement.offset || {}, r = ((placement.rotation_deg || 0) * Math.PI) / 180;
  return [
    placement.e + (off.de || 0) + x * Math.cos(r) + y * Math.sin(r),
    placement.n + (off.dn || 0) - x * Math.sin(r) + y * Math.cos(r),
    h + (off.dh || 0) + z,
  ];
}

export function placeGroup(group, frame, placement, h) {
  const [E, N, H] = worldPoint(placement, h, [0, 0, 0]);
  group.position.copy(frame.toLocal(E, N, H));
  // a clockwise turn by r of (x east, y north) is a turn of −r about the scene's up axis
  group.rotation.set(0, (-(placement.rotation_deg || 0) * Math.PI) / 180, 0);
}

export const localToScene = ([x, y, z]) => [x, z, -y];
