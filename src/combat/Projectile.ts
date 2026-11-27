import { Box3D } from '../core/Collision3D';
import { STAGE_MAX_X, STAGE_MIN_X, Vec3 } from '../core/Space25D';
import { KnockdownKind, ProjectileSpawnSpec } from './types';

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
  knockdown?: KnockdownKind;
  canHitGrounded: boolean;
  grantsChakraDot: boolean;
  ignoreProtectionScaling?: boolean;
  piercing: boolean;
  rehitInterval: number;
  lastHitFrame: number;
  maxHits?: number;
  hitsDealt?: number;
  singleHitPerCastGroup?: boolean;
  activeStartAge?: number;
  delayedVel?: Vec3;
  wavePhase?: number;
  waveAmp?: number;
  bouncesLeft?: number;
  colorPrimary: string;
  colorSecondary: string;
}

let nextProjId = 1;

export function cloneProjectile(p: ActiveProjectile): ActiveProjectile {
  return {
    ...p,
    pos: { ...p.pos },
    prevPos: { ...p.prevPos },
    vel: { ...p.vel },
    delayedVel: p.delayedVel ? { ...p.delayedVel } : undefined,
  };
}

export function spawnProjectilesForSpec(
  ownerSlot: 0 | 1,
  castGroupId: number,
  origin: Vec3,
  facing: 1 | -1,
  spec: ProjectileSpawnSpec,
  allocId?: () => number
): ActiveProjectile[] {
  const list = buildProjectilesForSpec(ownerSlot, castGroupId, origin, facing, spec);
  if (allocId) {
    for (const proj of list) {
      proj.id = allocId();
    }
  }
  return list;
}

function buildProjectilesForSpec(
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
      // 猪猪糖 1技能：灰毛绒手偶突袭 (稳定2段撕咬 + 扫地 + 脱手蹭豆)
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'grey_puppet',
          pos: { x: basePos.x, y: basePos.y, z: 0 },
          prevPos: { x: basePos.x, y: basePos.y, z: 0 },
          vel: { x: 10.8 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 52,
          halfW: 48,
          halfY: 46,
          height: 128,
          damage: 36,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 7.4,
          launchVz: 6.4,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 10,
          lastHitFrame: -99,
          maxHits: 2,
          hitsDealt: 0,
          colorPrimary: '#9CA3AF',
          colorSecondary: '#00F0FF',
        },
      ];

    case 'pixel_star_fan': {
      // 猪猪糖 2技能：像素魔理沙三向大Y轴星弹 (闪避后撤 + 击倒 + 可扫地，同次施放不重叠瞬秒)
      const laneOffsets = [-2.2, 0, 2.2];
      const colors = ['#FFE600', '#FF2A85', '#00F0FF'];
      return laneOffsets.map((vy, idx) => {
        const p = { x: basePos.x, y: basePos.y + vy * 11, z: 0 };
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
          halfW: 36,
          halfY: 36,
          height: 115,
          damage: 66,
          hitstunFrames: 26,
          hitstopFrames: 4,
          pushVx: 6.4,
          launchVz: 6.4,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: false,
          singleHitPerCastGroup: true,
          rehitInterval: 1,
          lastHitFrame: -99,
          colorPrimary: colors[idx],
          colorSecondary: '#FFFFFF',
        };
      });
    }

    case 'ghost_screech':
      // 米老鼠 2技能：「鬼叫」全周身大Y轴魔音震荡波 (3段破防 + 击倒 + 扫地 + 脱手蹭豆)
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
          damage: 22,
          hitstunFrames: 26,
          hitstopFrames: 2,
          pushVx: 5.2,
          launchVz: 6.6,
          knockdown: 'soft',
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
          knockdown: 'hard',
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
          launchVz: 7.4,
          knockdown: 'soft',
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
      const p = { x: origin.x + 420 * facing, y: origin.y, z: 0 };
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
          halfW: 400,
          halfY: 130,
          height: 240,
          damage: 44,
          hitstunFrames: 36,
          hitstopFrames: 2,
          pushVx: 4.0,
          launchVz: 6.6,
          knockdown: 'hard',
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
          knockdown: 'hard',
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
          pushVx: 5.8,
          launchVz: 7.2,
          knockdown: 'hard',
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
          knockdown: 'hard',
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

    case 'hexa_funnels': {
      // 七言六方 1技能：六方浮游炮阵 (3台六方机甲立方体悬停锁定 -> 收束突射光束击倒扫地!)
      const formations: Array<{ dx: number; dy: number; vy: number; c1: string; c2: string }> = [
        { dx: 102, dy: -56, vy: 1.25, c1: '#FF3B30', c2: '#38BDF8' },
        { dx: 146, dy: 0, vy: 0, c1: '#38BDF8', c2: '#FF3B30' },
        { dx: 102, dy: 56, vy: -1.25, c1: '#FF3B30', c2: '#38BDF8' },
      ];
      return formations.map((f) => {
        const p = {
          x: origin.x + f.dx * facing,
          y: origin.y + f.dy,
          z: Math.max(0, origin.z + 24),
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'hexa_funnels',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          delayedVel: { x: 17.6 * facing, y: f.vy, z: 0 },
          facing,
          age: 0,
          activeStartAge: 8,
          maxAge: 42,
          halfW: 54,
          halfY: 50,
          height: 112,
          damage: 36,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 5.8,
          launchVz: 6.4,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 18,
          lastHitFrame: -99,
          colorPrimary: f.c1,
          colorSecondary: f.c2,
        };
      });
    }

    case 'visor_beam': {
      // 七言六方 2技能：高达墨镜激光冲 (瞬发炽红墨镜光束，自带远距重击倒与扫地!)
      const p = { x: origin.x + 225 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'visor_beam',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 2.4 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 18,
          halfW: 188,
          halfY: 56,
          height: 138,
          damage: 52,
          hitstunFrames: 28,
          hitstopFrames: 4,
          pushVx: 7.4,
          launchVz: 6.8,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#FF3B30',
          colorSecondary: '#38BDF8',
        },
      ];
    }

    case 'qiyan_gundam_cannon': {
      // 七言六方 奥义：七言绝句·六方高达降临 (六方结界巨门 + 6台浮游立方 + 超级光束水墨炮!)
      const p = { x: origin.x + 255 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'qiyan_gundam_cannon',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 295,
          halfY: 132,
          height: 235,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 3.2,
          launchVz: 8.2,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#FF3B30',
          colorSecondary: '#38BDF8',
        },
      ];
    }

    case 'rolling_suitcase': {
      // 老不死 1技能：早高峰拉杆箱冲锋 (高速滚压出差硬壳箱，多段撞击 + 击倒 + 扫地 + 蹭豆!)
      const p = { x: basePos.x, y: basePos.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'rolling_suitcase',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 13.8 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 52,
          halfW: 54,
          halfY: 62,
          height: 108,
          damage: 38,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 6.4,
          launchVz: 6.6,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 10,
          lastHitFrame: -99,
          colorPrimary: '#2DD4BF',
          colorSecondary: '#FB923C',
        },
      ];
    }

    case 'coffee_splash': {
      // 老不死 2技能：冰美式续命爆 (喝冰美式回复55血 + 周身大Y轴冰块咖啡因重击倒震荡波扫地!)
      const p = { x: origin.x + 24 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'coffee_splash',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0.5 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 34,
          halfW: 152,
          halfY: 90,
          height: 158,
          damage: 64,
          hitstunFrames: 30,
          hitstopFrames: 5,
          pushVx: 7.2,
          launchVz: 7.2,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#2DD4BF',
          colorSecondary: '#FB923C',
        },
      ];
    }

    case 'metro_rush_train': {
      // 老不死 奥义：魔都早高峰·二号线终极打卡 (上海地铁二号线极速列车冲撞陆家嘴!)
      const p = { x: origin.x + 330 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'metro_rush_train',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 2.6 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 375,
          halfY: 132,
          height: 230,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 1.8,
          launchVz: 8.4,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#2DD4BF',
          colorSecondary: '#FB923C',
        },
      ];
    }

    case 'tarot_cards': {
      // 冷锋 1技能：冷锋三连飞牌 (3张锐利星金紫刃塔罗牌，高速穿透扇斩 + 击倒 + 扫地 + 蹭豆!)
      const fan: Array<{ dx: number; vy: number; c1: string }> = [
        { dx: 0, vy: -0.95, c1: '#C084FC' },
        { dx: 26, vy: 0, c1: '#FDE047' },
        { dx: 0, vy: 0.95, c1: '#38BDF8' },
      ];
      return fan.map((card) => {
        const p = {
          x: basePos.x + card.dx * facing,
          y: basePos.y + card.vy * 14,
          z: basePos.z + 18,
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'tarot_cards',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 16.4 * facing, y: card.vy, z: 0 },
          facing,
          age: 0,
          maxAge: 46,
          halfW: 48,
          halfY: 54,
          height: 108,
          damage: 36,
          hitstunFrames: 25,
          hitstopFrames: 3,
          pushVx: 5.4,
          launchVz: 6.4,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 20,
          lastHitFrame: -99,
          colorPrimary: card.c1,
          colorSecondary: '#FDE047',
        };
      });
    }

    case 'tarot_draw':
      // Actual Major Arcana card (tower / moon / wheel) is dispatched dynamically in BattleSimulation!
      return [];

    case 'tarot_tower': {
      // 冷锋 2技能·抽牌①「XVI·高塔」：追踪天降紫金星雷柱 (高伤重击倒 + 扫地!)
      const p = { x: origin.x, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'tarot_tower',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0, y: 0, z: 0 },
          facing,
          age: 0,
          activeStartAge: 6,
          maxAge: 34,
          halfW: 96,
          halfY: 80,
          height: 230,
          damage: 76,
          hitstunFrames: 32,
          hitstopFrames: 5,
          pushVx: 5.4,
          launchVz: 7.4,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#FDE047',
          colorSecondary: '#C084FC',
        },
      ];
    }

    case 'tarot_moon': {
      // 冷锋 2技能·抽牌②「XVIII·月亮」：星月护体回血 + 大Y轴弦月重击倒冲击波 (无敌+扫地!)
      const p = { x: origin.x + 18 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'tarot_moon',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0.4 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 32,
          halfW: 152,
          halfY: 92,
          height: 162,
          damage: 54,
          hitstunFrames: 28,
          hitstopFrames: 4,
          pushVx: 7.4,
          launchVz: 7.0,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#C084FC',
          colorSecondary: '#38BDF8',
        },
      ];
    }

    case 'tarot_wheel': {
      // 冷锋 2技能·抽牌③「X·命运之轮」：巨型星盘金轮滚切 + 立刻减一技能3.5秒CD!
      const p = { x: basePos.x, y: basePos.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'tarot_wheel',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 9.8 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 48,
          halfW: 74,
          halfY: 76,
          height: 140,
          damage: 32,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 5.2,
          launchVz: 8.6,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 10,
          lastHitFrame: -99,
          colorPrimary: '#FDE047',
          colorSecondary: '#C084FC',
        },
      ];
    }

    case 'tarot_judgment': {
      // 冷锋 奥义：大阿卡纳·命运审判终局 (巨型星盘法阵 + 七张大阿卡纳神谕光柱!)
      const p = { x: origin.x + 280 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'tarot_judgment',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.2 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 345,
          halfY: 132,
          height: 240,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 1.6,
          launchVz: 8.8,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#C084FC',
          colorSecondary: '#FDE047',
        },
      ];
    }

    case 'navel_orange_volley': {
      // 小梅 1技能：鲜榨脐橙连环弹 (双颗弹跳大脐橙，落地弹射溅射橙汁 + 多段扫地蹭豆!)
      const pitches = [
        { vx: 10.6, vz: 9.8, dy: -16 },
        { vx: 15.0, vz: 7.4, dy: 16 },
      ];
      return pitches.map((pitch) => {
        const p = {
          x: basePos.x,
          y: basePos.y + pitch.dy,
          z: basePos.z + 52,
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'navel_orange_volley',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: pitch.vx * facing, y: 0, z: pitch.vz },
          facing,
          age: 0,
          maxAge: 100,
          halfW: 52,
          halfY: 64,
          height: 108,
          damage: 46,
          hitstunFrames: 28,
          hitstopFrames: 4,
          pushVx: 5.8,
          launchVz: 9.2,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 18,
          lastHitFrame: -99,
          bouncesLeft: 2,
          colorPrimary: '#FF7A00',
          colorSecondary: '#FDE047',
        };
      });
    }

    case 'white_night_sun': {
      // 小梅 2技能：白夜行·幻日影步 (苍白冷日黑蚀领域 + 双段暗影剪纸斩，大Y轴扫地!)
      const p = { x: origin.x + 115 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'white_night_sun',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.0 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 30,
          halfW: 158,
          halfY: 94,
          height: 175,
          damage: 36,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 4.6,
          launchVz: 9.2,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 10,
          lastHitFrame: -99,
          colorPrimary: '#F8FAFC',
          colorSecondary: '#9333EA',
        },
      ];
    }

    case 'shawshank_redemption': {
      // 小梅 奥义：肖申克的救赎·飞天自由圣降 (暴雨雷光升空连击 + 飞天重坠冲击波!)
      const p = { x: origin.x + 195 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'shawshank_redemption',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.8 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 66,
          halfW: 285,
          halfY: 132,
          height: 260,
          damage: 34,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 1.4,
          launchVz: 8.6,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 10,
          maxHits: 4,
          lastHitFrame: -99,
          colorPrimary: '#38BDF8',
          colorSecondary: '#FDE047',
        },
      ];
    }

    case 'poetic_chord_wave': {
      // 耶耶 1技能：诗经重金属·音符浪潮 (3枚正弦波律动音符诗笺，大Y轴波浪穿行扫地+蹭豆!)
      const waves = [
        { dx: 0, phase: 0, c1: '#6366F1' },
        { dx: 34, phase: 2.1, c1: '#F472B6' },
        { dx: 68, phase: 4.2, c1: '#FACC15' },
      ];
      return waves.map((w) => {
        const p = {
          x: basePos.x + w.dx * facing,
          y: basePos.y,
          z: basePos.z + 18,
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'poetic_chord_wave',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 13.6 * facing, y: 0, z: 0 },
          wavePhase: w.phase,
          waveAmp: 4.8,
          facing,
          age: 0,
          maxAge: 52,
          halfW: 48,
          halfY: 56,
          height: 112,
          damage: 36,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 5.4,
          launchVz: 8.4,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 18,
          lastHitFrame: -99,
          colorPrimary: w.c1,
          colorSecondary: '#FFFFFF',
        };
      });
    }

    case 'livehouse_encore': {
      // 耶耶 2技能：一辈子组乐队·Cos闪耀换装冲 (Livehouse音箱三段重低音震荡波 + 应援荧光棒扫地!)
      const p = { x: origin.x + 38 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'livehouse_encore',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0.6 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 30,
          halfW: 155,
          halfY: 92,
          height: 175,
          damage: 30,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 4.4,
          launchVz: 8.8,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 9,
          maxHits: 3,
          lastHitFrame: -99,
          colorPrimary: '#6366F1',
          colorSecondary: '#F472B6',
        },
      ];
    }

    case 'literary_live_finale': {
      // 耶耶 奥义：汉语言终极安可·破阵子Live! (全屏聚光灯五线谱 + 风雅颂诗词音符狂潮!)
      const p = { x: origin.x + 285 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'literary_live_finale',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.4 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 58,
          halfW: 355,
          halfY: 134,
          height: 240,
          damage: 46,
          hitstunFrames: 38,
          hitstopFrames: 2,
          pushVx: 1.6,
          launchVz: 8.8,
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 9,
          lastHitFrame: -99,
          colorPrimary: '#6366F1',
          colorSecondary: '#F472B6',
        },
      ];
    }

    case 'berry_knuckle_blast': {
      // 草莓袜子 1技能：铁拳崩山·气功爆裂冲 (霸体突进轰出炽红巨型冲击铁拳波，强击倒+扫地!)
      const p = { x: basePos.x + 28 * facing, y: basePos.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'berry_knuckle_blast',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 16.5 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 28,
          halfW: 72,
          halfY: 62,
          height: 132,
          damage: 58,
          hitstunFrames: 30,
          hitstopFrames: 5,
          pushVx: 8.8,
          launchVz: 7.4,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 99,
          lastHitFrame: -99,
          colorPrimary: '#E11D48',
          colorSecondary: '#FBBF24',
        },
      ];
    }

    case 'berry_tornado_kick': {
      // 草莓袜子 2技能：草莓袜旋风·连环升龙踢 (无敌升龙旋风腿四段连击 + 大Y轴浮空扫地!)
      const p = { x: origin.x + 42 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'berry_tornado_kick',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 3.4 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 28,
          halfW: 152,
          halfY: 92,
          height: 185,
          damage: 28,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 3.8,
          launchVz: 9.8,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 6,
          maxHits: 4,
          lastHitFrame: -99,
          colorPrimary: '#E11D48',
          colorSecondary: '#FBBF24',
        },
      ];
    }

    case 'berry_brawler_rush': {
      // 草莓袜子 奥义：武神终极奥义·百裂草莓无双乱舞! (百裂拳脚狂轰 + 天降流星崩山终结一击!)
      const p = { x: origin.x + 255 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'berry_brawler_rush',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.0 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 62,
          halfW: 345,
          halfY: 134,
          height: 245,
          damage: 48,
          hitstunFrames: 40,
          hitstopFrames: 3,
          pushVx: 2.2,
          launchVz: 8.6,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 8,
          lastHitFrame: -99,
          colorPrimary: '#E11D48',
          colorSecondary: '#FBBF24',
        },
      ];
    }

    case 'sago_pearl_burst': {
      // 西米露 1技能：爆珠西米露·椰奶散射波 (4枚晶莹西米爆珠与金芒块呈扇形大Y轴迸射，自带扫地!)
      const fan: Array<{ dy: number; vy: number; c1: string; c2: string }> = [
        { dy: -36, vy: -1.85, c1: '#F59E0B', c2: '#FFFBEB' },
        { dy: -12, vy: -0.58, c1: '#FFFBEB', c2: '#38BDF8' },
        { dy: 12, vy: 0.58, c1: '#F59E0B', c2: '#FFFBEB' },
        { dy: 36, vy: 1.85, c1: '#FFFBEB', c2: '#F59E0B' },
      ];
      return fan.map((s) => {
        const p = {
          x: basePos.x + 18 * facing,
          y: basePos.y + s.dy,
          z: basePos.z + 18,
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'sago_pearl_burst',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 14.5 * facing, y: s.vy, z: 0 },
          facing,
          age: 0,
          maxAge: 42,
          halfW: 42,
          halfY: 46,
          height: 108,
          damage: 34,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 5.2,
          launchVz: 7.4,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: false,
          rehitInterval: 18,
          lastHitFrame: -99,
          colorPrimary: s.c1,
          colorSecondary: s.c2,
        };
      });
    }

    case 'shutter_flash_freeze': {
      // 西米露 2技能：白机身连拍·全幅闪光定格 (取景框闪光二连拍，超长硬直定格+大Y轴扫地!)
      const p = { x: origin.x + 205 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'shutter_flash_freeze',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 0.5 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 22,
          halfW: 210,
          halfY: 96,
          height: 185,
          damage: 34,
          hitstunFrames: 38,
          hitstopFrames: 4,
          pushVx: 2.2,
          launchVz: 5.5,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 9,
          maxHits: 2,
          lastHitFrame: -99,
          colorPrimary: '#38BDF8',
          colorSecondary: '#F59E0B',
        },
      ];
    }

    case 'mango_sago_tsunami': {
      // 西米露 奥义：终极出片·杨枝甘露巨浪连拍! (漫天杨枝甘露金芒西米海啸 + 拍立得相框高频闪光连拍!)
      const p = { x: origin.x + 280 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'mango_sago_tsunami',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.2 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 60,
          halfW: 355,
          halfY: 136,
          height: 245,
          damage: 46,
          hitstunFrames: 40,
          hitstopFrames: 2,
          pushVx: 1.8,
          launchVz: 8.8,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 8,
          lastHitFrame: -99,
          colorPrimary: '#F59E0B',
          colorSecondary: '#38BDF8',
        },
      ];
    }

    case 'turbo_tire_launch': {
      // 书记 1技能：齐鲁涡轮增压·双缸活塞炮 (2枚狂啸炽焰性能轮胎沿赛道极速呼啸碾压，自带扫地击倒!)
      const tires: Array<{ dx: number; dy: number; vx: number }> = [
        { dx: 24, dy: -22, vx: 15.8 },
        { dx: -14, dy: 22, vx: 14.2 },
      ];
      return tires.map((tr) => {
        const p = {
          x: basePos.x + tr.dx * facing,
          y: basePos.y + tr.dy,
          z: 0,
        };
        return {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'turbo_tire_launch',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: tr.vx * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 38,
          halfW: 52,
          halfY: 50,
          height: 112,
          damage: 38,
          hitstunFrames: 26,
          hitstopFrames: 4,
          pushVx: 6.4,
          launchVz: 7.2,
          knockdown: 'soft',
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: false,
          rehitInterval: 18,
          lastHitFrame: -99,
          colorPrimary: '#0EA5E9',
          colorSecondary: '#EF4444',
        };
      });
    }

    case 'korean_drift_surge': {
      // 书记 2技能：韩企性能N系·极速甩尾冲 (霸体冲锋卷起蓝红漂移胎烟旋风，三段回火放炮扫地浮空!)
      const p = { x: origin.x + 48 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'korean_drift_surge',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 4.0 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 28,
          halfW: 162,
          halfY: 90,
          height: 175,
          damage: 32,
          hitstunFrames: 26,
          hitstopFrames: 3,
          pushVx: 4.5,
          launchVz: 9.2,
          canHitGrounded: true,
          grantsChakraDot: true,
          piercing: true,
          rehitInterval: 7,
          maxHits: 3,
          lastHitFrame: -99,
          colorPrimary: '#0EA5E9',
          colorSecondary: '#EF4444',
        },
      ];
    }

    case 'secretary_n_supercar': {
      // 书记 奥义：书记终极试驾·齐鲁泰山超跑零百轰鸣! (性能蓝韩企N系钢炮全场漂移碾压 + 红线转速表 + 回火爆燃!)
      const p = { x: origin.x + 265 * facing, y: origin.y, z: 0 };
      return [
        {
          id: nextProjId++,
          ownerSlot,
          castGroupId,
          kind: 'secretary_n_supercar',
          pos: { ...p },
          prevPos: { ...p },
          vel: { x: 1.6 * facing, y: 0, z: 0 },
          facing,
          age: 0,
          maxAge: 62,
          halfW: 355,
          halfY: 136,
          height: 240,
          damage: 48,
          hitstunFrames: 40,
          hitstopFrames: 3,
          pushVx: 2.2,
          launchVz: 8.8,
          knockdown: 'hard',
          canHitGrounded: true,
          grantsChakraDot: false,
          ignoreProtectionScaling: true,
          piercing: true,
          rehitInterval: 8,
          lastHitFrame: -99,
          colorPrimary: '#0EA5E9',
          colorSecondary: '#EF4444',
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
  if (p.delayedVel && p.activeStartAge !== undefined && p.age === p.activeStartAge) {
    p.vel.x = p.delayedVel.x;
    p.vel.y = p.delayedVel.y;
    p.vel.z = p.delayedVel.z;
  }
  p.pos.x += p.vel.x;
  p.pos.y += p.vel.y;
  p.pos.z += p.vel.z;

  if (p.kind === 'silver_saucer') {
    // Boomerang deceleration -> crisp reversal right back to caster!
    p.vel.x -= 0.84 * p.facing;
  } else if (p.kind === 'poetic_chord_wave' && p.waveAmp !== undefined && p.wavePhase !== undefined) {
    // Rhythmic sine-wave Y-axis guitar soundwave weaving!
    p.vel.y = Math.cos(p.age * 0.28 + p.wavePhase) * p.waveAmp;
  }

  if (p.kind === 'bouncing_balloon' || p.kind === 'navel_orange_volley') {
    p.vel.z -= p.kind === 'navel_orange_volley' ? 0.62 : 0.58;
    if (p.pos.z <= 0) {
      p.pos.z = 0;
      if ((p.bouncesLeft ?? 0) > 0) {
        p.bouncesLeft!--;
        p.vel.z = p.kind === 'navel_orange_volley' ? 9.4 : 9.2;
      } else {
        return false;
      }
    }
  }

  if (p.pos.x + p.halfW < STAGE_MIN_X - 300 || p.pos.x - p.halfW > STAGE_MAX_X + 300) {
    return false;
  }
  return p.age < p.maxAge;
}
