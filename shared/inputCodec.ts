export type NetActionButton =
  | 'attack'
  | 'skill1'
  | 'skill2'
  | 'ultimate'
  | 'substitute'
  | 'scroll';

export const NET_ACTION_BUTTONS: readonly NetActionButton[] = [
  'attack',
  'skill1',
  'skill2',
  'ultimate',
  'substitute',
  'scroll',
] as const;

export const BUTTON_BITS: Record<NetActionButton, number> = {
  attack: 1 << 0,
  skill1: 1 << 1,
  skill2: 1 << 2,
  ultimate: 1 << 3,
  substitute: 1 << 4,
  scroll: 1 << 5,
};

export interface QuantizedFrameInput {
  /** Quantized horizontal axis in [-127, 127]. Exact 0 = neutral. */
  qx: number;
  /** Quantized vertical axis in [-127, 127]. Exact 0 = neutral. */
  qy: number;
  /** 6-bit bitmask of buttons currently held this frame. */
  heldMask: number;
  /** 6-bit bitmask of sub-frame tap pulses captured before this tick. */
  pulseMask: number;
}

export interface DecodedFrameInput {
  dx: number;
  dy: number;
  held: Record<NetActionButton, boolean>;
  pulse: Record<NetActionButton, boolean>;
}

const AXIS_MAX = 127;
const AXIS_BIAS = 127;

/**
 * Quantizes a normalized float axis [-1, 1] into a deterministic int8 in [-127, 127].
 */
export function quantizeAxis(v: number): number {
  if (!Number.isFinite(v) || Math.abs(v) < 0.005) return 0;
  const clamped = Math.max(-1, Math.min(1, v));
  return Math.round(clamped * AXIS_MAX);
}

/**
 * Dequantizes a deterministic int8 [-127, 127] back into an exact IEEE-754 float in [-1, 1].
 */
export function dequantizeAxis(q: number): number {
  if (q === 0) return 0;
  if (q >= AXIS_MAX) return 1;
  if (q <= -AXIS_MAX) return -1;
  return q / AXIS_MAX;
}

/**
 * Packs a single frame's full player input into a single unsigned 32-bit integer:
 * - bits  0..5 : heldMask (6 action buttons)
 * - bits  6..11: pulseMask (6 sub-frame tap pulses)
 * - bits 12..19: qx + 127 (0..254)
 * - bits 20..27: qy + 127 (0..254)
 * - bits 28..31: reserved (0)
 */
export function packFrameInput(input: QuantizedFrameInput): number {
  const held = input.heldMask & 0x3f;
  const pulse = input.pulseMask & 0x3f;
  const qx = Math.max(-AXIS_MAX, Math.min(AXIS_MAX, Math.round(input.qx))) + AXIS_BIAS;
  const qy = Math.max(-AXIS_MAX, Math.min(AXIS_MAX, Math.round(input.qy))) + AXIS_BIAS;
  return (held | (pulse << 6) | ((qx & 0xff) << 12) | ((qy & 0xff) << 20)) >>> 0;
}

export const NEUTRAL_PACKED_INPUT = packFrameInput({
  qx: 0,
  qy: 0,
  heldMask: 0,
  pulseMask: 0,
});

export function unpackFrameInput(packed: number): QuantizedFrameInput {
  const u = packed >>> 0;
  const heldMask = u & 0x3f;
  const pulseMask = (u >>> 6) & 0x3f;
  const qx = ((u >>> 12) & 0xff) - AXIS_BIAS;
  const qy = ((u >>> 20) & 0xff) - AXIS_BIAS;
  return {
    qx: Math.max(-AXIS_MAX, Math.min(AXIS_MAX, qx)),
    qy: Math.max(-AXIS_MAX, Math.min(AXIS_MAX, qy)),
    heldMask,
    pulseMask,
  };
}

export function decodePackedInput(packed: number): DecodedFrameInput {
  const q = unpackFrameInput(packed);
  return {
    dx: dequantizeAxis(q.qx),
    dy: dequantizeAxis(q.qy),
    held: {
      attack: (q.heldMask & BUTTON_BITS.attack) !== 0,
      skill1: (q.heldMask & BUTTON_BITS.skill1) !== 0,
      skill2: (q.heldMask & BUTTON_BITS.skill2) !== 0,
      ultimate: (q.heldMask & BUTTON_BITS.ultimate) !== 0,
      substitute: (q.heldMask & BUTTON_BITS.substitute) !== 0,
      scroll: (q.heldMask & BUTTON_BITS.scroll) !== 0,
    },
    pulse: {
      attack: (q.pulseMask & BUTTON_BITS.attack) !== 0,
      skill1: (q.pulseMask & BUTTON_BITS.skill1) !== 0,
      skill2: (q.pulseMask & BUTTON_BITS.skill2) !== 0,
      ultimate: (q.pulseMask & BUTTON_BITS.ultimate) !== 0,
      substitute: (q.pulseMask & BUTTON_BITS.substitute) !== 0,
      scroll: (q.pulseMask & BUTTON_BITS.scroll) !== 0,
    },
  };
}

/**
 * GGPO-style input prediction: repeat the last confirmed directional & held state,
 * while stripping transient pulse bits so single taps do not phantom-repeat.
 */
export function predictNextPackedInput(lastConfirmedPacked: number): number {
  return (lastConfirmedPacked & ~(0x3f << 6)) >>> 0;
}

export function encodeButtonsMask(map: Record<NetActionButton, boolean>): number {
  let mask = 0;
  for (const btn of NET_ACTION_BUTTONS) {
    if (map[btn]) mask |= BUTTON_BITS[btn];
  }
  return mask;
}
