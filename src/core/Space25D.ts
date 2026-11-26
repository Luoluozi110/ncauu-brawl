export const VIEWPORT_WIDTH = 1280;
export const VIEWPORT_HEIGHT = 720;

export const STAGE_WIDTH = 1920;
export const STAGE_MIN_X = 95;
export const STAGE_MAX_X = STAGE_WIDTH - 95;

// 2.5D Ground walkable Y corridor (like Naruto Mobile's Duel Field)
export const LANE_MIN_Y = 435;
export const LANE_MAX_Y = 665;
export const LANE_CENTER_Y = (LANE_MIN_Y + LANE_MAX_Y) * 0.5;

export interface Vec3 {
  x: number; // Horizontal stage axis
  y: number; // Depth lane axis (larger = closer to foreground)
  z: number; // Altitude above ground (0 = on ground, >0 = airborne)
}

export interface ScreenPoint {
  sx: number;
  sy: number;
  groundSy: number;
  depthScale: number;
}

/**
 * Projects 2.5D world coordinates (x, y, z) onto 1280x720 logical canvas coordinates.
 */
export function project25D(pos: Vec3, camX: number, camY: number): ScreenPoint {
  const t = (pos.y - LANE_MIN_Y) / (LANE_MAX_Y - LANE_MIN_Y);
  const clampedT = Math.max(0, Math.min(1, t));
  const depthScale = 0.91 + clampedT * 0.14; // Subtle perspective scale from back lane to front lane
  return {
    sx: pos.x - camX,
    sy: pos.y - pos.z - camY,
    groundSy: pos.y - camY,
    depthScale,
  };
}

export function clampStagePosition(pos: Vec3): void {
  if (pos.x < STAGE_MIN_X) pos.x = STAGE_MIN_X;
  if (pos.x > STAGE_MAX_X) pos.x = STAGE_MAX_X;
  if (pos.y < LANE_MIN_Y) pos.y = LANE_MIN_Y;
  if (pos.y > LANE_MAX_Y) pos.y = LANE_MAX_Y;
  if (pos.z < 0) pos.z = 0;
}
