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
  activeStartAge?: number;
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
          vel: { x: 10.8 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 56,
          halfW: 60,
          halfY: 60,
          height: 112,
          damage: 48,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 7.4,
          launchVz: 9.0,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 11,
          lastHitFrame: -99,
          colorPrimary: '#9CA3AF',
          colorSecondary: '#00F0FF',
        },
      ];

    case 'pixel_star_fan': {
      // 猪猪糖 2技能：像素魔理沙三向大Y轴星弹 (闪避后撤 + 可扫地)
      const laneOffsets = [-1.45, 0, 1.45];
      const colors = ['#FFE600', '#FF2A85', '#00F0FF'];
      return laneOffsets.map((vy, idx) => {
        const p = { x: basePos.x, y: basePos.y + vy * 11, z: basePos.z + 8 };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'pixel_star_fan',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 14.6 * facing, y: vy, z: 0 },
          facing,
          age: 0,
          maxAge: 56,
          halfW: 50,
          halfY: 66,
          height: 105,
          damage: 66,
          hitstunFrames: 26,
          hitstopFrames: 4,
          pushVx: 6.2,
          launchVz: 8.0,
          canHitGrounded: true,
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
      // 米老鼠 2技能：「鬼叫」全周身大Y轴魔音震荡波 (3段破防 + 扫地 + 脱手蹭豆)
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'ghost_screech',
          pos: { x: origin.x + 28 * facing, y: origin.y, z: 0 },
          prevPos: { x: origin.x + 28 * facing, y: origin.y, z: 0 },
          vel: { x: 1.0 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 25,
          halfW: 150,
          halfY: 84, // Wide Y-axis scream, while still leaving room to Y-dodge
          height: 165,
          damage: 30,
          hitstunFrames: 26,
          hitstopFrames: 2,
          pushVx: 4.8,
          launchVz: 8.6,
          canHitGrounded: true, // Full OTG 扫地!
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 8,
          lastHitFrame: -99,
          colorPrimary: '#C026D3',
          colorSecondary: '#E8FF00',
        },
      ];

    case 'drill_burrow': {
      // 钻头 2技能：「嘘——潜地破土钻」地下高速穿行，随后破土冲天钻柱 (大Y轴 + 全程扫地 + 脱手蹭豆!)
      const p = { x: origin.x + 65 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'drill_burrow',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 11.6 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 46,
          halfW: 68,
          halfY: 88, // Generous Y-axis subterranean fissure!
          height: 145,
          damage: 48,
          hitstunFrames: 28,
          hitstopFrames: 4,
          pushVx: 4.5,
          launchVz: 12.0, // Erupts opponent high into juggle!
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 15,
          lastHitFrame: -99,
          colorPrimary: '#FF8800',
          colorSecondary: '#00D4FF',
        },
      ];
    }

    case 'giga_drill_beam': {
      // 钻头 奥义大招：「超银河巨钻突破」超巨型黄金螺旋钻正面高速贯通碾压!
      const p = { x: origin.x + 190 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'giga_drill_beam',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 4.2 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 255,
          halfY: 132,
          height: 210,
          damage: 44,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 3.4,
          launchVz: 10.6,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 7,
          lastHitFrame: -99,
          colorPrimary: '#FF9500',
          colorSecondary: '#00E5FF',
        },
      ];
    }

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
      const p = { x: origin.x + 400 * facing, y: origin.y, z: 0 };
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
          halfW: 440,
          halfY: 130,
          height: 240,
          damage: 44,
          hitstunFrames: 36,
          hitstopFrames: 2,
          pushVx: 4.0,
          launchVz: 6.6,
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
          halfW: 210,
          halfY: 125,
          height: 220,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 3.0,
          launchVz: 10.4,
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

    case 'silver_saucer': {
      // 凛凛 1技能：银盘回旋镖 (高速飞出再回旋拉回敌人 + 多段扫地 + 脱手蹭豆)
      const p = { x: basePos.x, y: basePos.y, z: basePos.z + 16 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'silver_saucer',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 21.0 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 52,
          halfW: 56,
          halfY: 64,
          height: 112,
          damage: 40,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 5.6,
          launchVz: 8.6,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 10,
          lastHitFrame: -99,
          colorPrimary: '#E2E8F0',
          colorSecondary: '#FFB800',
        },
      ];
    }

    case 'canele_bomb': {
      // 凛凛 2技能：延时焦糖可露丽爆弹 (瞬步途中留下一颗悬浮可露丽，短延迟后大Y轴焦糖星爆扫地!)
      const p = { x: basePos.x, y: basePos.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'canele_bomb',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          facing,
          age: 0,
          activeStartAge: 16,
          maxAge: 34,
          halfW: 118,
          halfY: 84,
          height: 155,
          damage: 58,
          hitstunFrames: 30,
          hitstopFrames: 5,
          pushVx: 5.2,
          launchVz: 10.8,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#FFB800',
          colorSecondary: '#A855F7',
        },
      ];
    }

    case 'canele_feast': {
      // 凛凛 奥义：午后茶会·千刃可露丽盛宴 (巨型银盘可露丽领域 + 环绕银质刀叉千刃风暴!)
      const p = { x: origin.x + 185 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'canele_feast',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0.9 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 225,
          halfY: 132,
          height: 235,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 2.2,
          launchVz: 9.2,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#FFB800',
          colorSecondary: '#A855F7',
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

  if (p.kind === 'silver_saucer') {
    // Boomerang deceleration -> crisp reversal right back to caster!
    p.vel.x -= 0.84 * p.facing;
  }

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
