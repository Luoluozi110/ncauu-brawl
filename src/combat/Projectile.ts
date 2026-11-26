import { Box3D } from '../core/Collision3D';
import { STAGE_MAX_X, STAGE_MIN_X, Vec3 } from '../core/Space25D';
import { ProjectileSpawnSpec } from './types';

export interface ActiveProjectile {
  id: number;
  ownerSlot: 0 | 1;
  castGroupId: number;
  kind: ProjectileSpawnSpec['kind'];
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  facing: 1 | -1;
  age: number;
  maxAge: number;
  halfW: number;
  halfY: number;
  height: number;
  damage: number;
  hitstunFrames: number;
  hitstopFrames: number;
  pushVx: number;
  launchVz: number;
  canHitGrounded: boolean;
  grantsChakraDot: boolean;
  ignoreProtectionScaling?: boolean;
  piercing: boolean;
  rehitInterval: number;
  lastHitFrame: number;
  bouncesLeft?: number;
  colorPrimary: string;
  colorSecondary: string;
}

let nextProjId = 1;

export function spawnProjectilesForSpec(
  ownerSlot: 0 | 1,
  castGroupId: number,
  origin: Vec3,
  facing: 1 | -1,
  spec: ProjectileSpawnSpec
): ActiveProjectile[] {
  const basePos = {
    x: origin.x + spec.offsetX * facing,
    y: origin.y,
    z: Math.max(0, origin.z + spec.offsetZ),
  };

  switch (spec.kind) {
    case 'grey_puppet':
      // 猪猪糖 1技能：灰毛绒手偶突袭 (多段撕咬 + 扫地 + 脱手蹭豆)
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'grey_puppet',
          pos: { ...basePos },
          prevPos: { ...basePos },
          vel: { x: 11.4 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 50,
          halfW: 54,
          halfY: 54,
          height: 108,
          damage: 42,
          hitstunFrames: 25,
          hitstopFrames: 3,
          pushVx: 7.2,
          launchVz: 8.8,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 13,
          lastHitFrame: -99,
          colorPrimary: '#9CA3AF',
          colorSecondary: '#00F0FF',
        },
      ];

    case 'pixel_star_fan': {
      // 猪猪糖 2技能：像素魔理沙三向大Y轴星弹
      const laneOffsets = [-2.1, 0, 2.1];
      const colors = ['#FFE600', '#FF2A85', '#00F0FF'];
      return laneOffsets.map((vy, idx) => {
        const p = { x: basePos.x, y: basePos.y + vy * 11, z: basePos.z + 45 };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'pixel_star_fan',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 13.0 * facing, y: vy, z: 0 },
          facing,
          age: 0,
          maxAge: 56,
          halfW: 38,
          halfY: 58,
          height: 82,
          damage: 52,
          hitstunFrames: 26,
          hitstopFrames: 4,
          pushVx: 6.2,
          launchVz: 7.5,
          canHitGrounded: false,
          grantsChakraDot: true,
          piercing: false,
          rehitInterval: 999,
          lastHitFrame: -99,
          colorPrimary: colors[idx],
          colorSecondary: '#FFFFFF',
        };
      });
    }

    case 'ghost_screech':
      // 米老鼠 2技能：「鬼叫」全周身大Y轴魔音震荡波 (4段高频破防 + 全程扫地 + 脱手蹭豆!)
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'ghost_screech',
          pos: { x: origin.x + 28 * facing, y: origin.y, z: 0 },
          prevPos: { x: origin.x + 28 * facing, y: origin.y, z: 0 },
          vel: { x: 1.2 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 34,
          halfW: 215,
          halfY: 126, // Massive Y-axis omni-directional scream!
          height: 175,
          damage: 34,
          hitstunFrames: 28,
          hitstopFrames: 2,
          pushVx: 4.8,
          launchVz: 9.4,
          canHitGrounded: true, // Full OTG 扫地!
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 7,
          lastHitFrame: -99,
          colorPrimary: '#C026D3',
          colorSecondary: '#E8FF00',
        },
      ];

    case 'bouncing_balloon': {
      const p = { x: basePos.x, y: basePos.y, z: basePos.z + 65 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'bouncing_balloon',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 7.8 * facing, y: 0, z: 9.5 },
          facing,
          age: 0,
          maxAge: 130,
          halfW: 64,
          halfY: 66,
          height: 118,
          damage: 58,
          hitstunFrames: 30,
          hitstopFrames: 5,
          pushVx: 6.2,
          launchVz: 10.5,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 24,
          lastHitFrame: -99,
          bouncesLeft: 3,
          colorPrimary: '#FF66B5',
          colorSecondary: '#FFE600',
        },
      ];
    }

    case 'earth_tremor': {
      const p = { x: origin.x + 35 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'earth_tremor',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 22,
          halfW: 160,
          halfY: 102,
          height: 120,
          damage: 75,
          hitstunFrames: 32,
          hitstopFrames: 5,
          pushVx: 5.0,
          launchVz: 12.2,
          canHitGrounded: true,
          grantsChakraDot: false,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#E8FF00',
          colorSecondary: '#FF5500',
        },
      ];
    }

    case 'master_spark_beam': {
      const p = { x: origin.x + 420 * facing, y: origin.y, z: 10 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'master_spark_beam',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 56,
          halfW: 430,
          halfY: 130,
          height: 180,
          damage: 46,
          hitstunFrames: 36,
          hitstopFrames: 2,
          pushVx: 4.5,
          launchVz: 9.2,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 8,
          lastHitFrame: -99,
          colorPrimary: '#FFE600',
          colorSecondary: '#FF2A85',
        },
      ];
    }

    case 'pink_meteor': {
      const p = { x: origin.x + 165 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'pink_meteor',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 2.2 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 230,
          halfY: 135,
          height: 220,
          damage: 50,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 3.0,
          launchVz: 11.0,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#FF3E9D',
          colorSecondary: '#00F0FF',
        },
      ];
    }
  }
}

export function getProjectileBox(p: ActiveProjectile): Box3D {
  return {
    x: p.pos.x,
    y: p.pos.y,
    z: p.pos.z,
    halfW: p.halfW,
    halfY: p.halfY,
    height: p.height,
  };
}

export function tickProjectile(p: ActiveProjectile): boolean {
  p.prevPos.x = p.pos.x;
  p.prevPos.y = p.pos.y;
  p.prevPos.z = p.pos.z;

  p.age++;
  p.pos.x += p.vel.x;
  p.pos.y += p.vel.y;
  p.pos.z += p.vel.z;

  if (p.kind === 'bouncing_balloon') {
    p.vel.z -= 0.58;
    if (p.pos.z <= 0) {
      p.pos.z = 0;
      if ((p.bouncesLeft ?? 0) > 0) {
        p.bouncesLeft!--;
        p.vel.z = 9.2;
      } else {
        return false;
      }
    }
  }

  if (p.pos.x < STAGE_MIN_X - 300 || p.pos.x > STAGE_MAX_X + 300) {
    return false;
  }
  return p.age < p.maxAge;
}
