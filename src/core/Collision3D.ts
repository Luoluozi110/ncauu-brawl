export interface Box3D {
  x: number;      // Center X
  y: number;      // Center Y (lane depth)
  z: number;      // Bottom Z altitude
  halfW: number;  // Half-width along X
  halfY: number;  // Half-thickness along Y lane (crucial for "大Y轴" jutsu!)
  height: number; // Height span along Z
}

export function boxesOverlap3D(a: Box3D, b: Box3D): boolean {
  const overlapX = Math.abs(a.x - b.x) <= a.halfW + b.halfW;
  if (!overlapX) return false;

  const overlapY = Math.abs(a.y - b.y) <= a.halfY + b.halfY;
  if (!overlapY) return false;

  const overlapZ = a.z < b.z + b.height && a.z + a.height > b.z;
  return overlapZ;
}
