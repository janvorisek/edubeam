/** A direction in the model, x to the right and z down */
export interface Direction {
  readonly x: number;
  readonly z: number;
}

/**
 * Which way out of its wall a clamp's structure goes, as a unit vector: along its member where it
 * holds one alone; along the nearest of the node's own axes where those were turned, or where several
 * members meet and the mean of them is no direction of any. `angle` is the axes' turn from x to z, rad.
 */
export const clampDirection = (angle: number, members: readonly Direction[]): Direction => {
  const turned = Math.abs(angle) > 1e-9;
  if (!turned && members.length === 1) return members[0];

  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Up first: what stands on the ground when nothing else says
  const axes: Direction[] = [
    { x: s, z: -c },
    { x: -s, z: c },
    { x: c, z: s },
    { x: -c, z: -s },
  ];
  const sum = members.reduce((total, m) => ({ x: total.x + m.x, z: total.z + m.z }), { x: 0, z: 0 });
  const along = (axis: Direction) => axis.x * sum.x + axis.z * sum.z;
  return axes.reduce((best, axis) => (along(axis) > along(best) + 1e-9 ? axis : best));
};
