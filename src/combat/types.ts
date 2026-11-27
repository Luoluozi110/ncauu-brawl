import { ProtectionLevel } from '../core/EventBus';

export type SpritePose =
  | 'idle'
  | 'run'
  | 'attack'
  | 'skill'
  | 'hit'
  | 'knockdown';

export type FighterStateKind =
  | 'idle'
  | 'walk'
  | 'action'      // Executing normal attack, skill1, skill2, scroll, or ultimate
  | 'hitstun'     // Grounded hitstun
  | 'launched'    // Airborne juggle
  | 'knockdown'   // Lying on ground (can be hit by OTG / 扫地)
  | 'wakeup'      // Invulnerable rising animation
  | 'substitute'  // 15s Substitution Jutsu vanish/reappear
  | 'ko';         // Defeated

export type ActionSlotType =
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'attack4'
  | 'skill1'
  | 'skill2'
  | 'scroll'
  | 'ultimate';

export type KnockdownKind = 'soft' | 'hard';

export type WakeupKind = 'normal' | 'protected' | 'quick';

export interface HitboxSpec {
  startFrame: number;
  endFrame: number;
  offsetX: number;       // Forward offset (multiplied by facing)
  offsetZ: number;       // Bottom Z offset relative to fighter z
  halfW: number;         // X half-width
  halfY: number;         // Y-lane half-thickness ("大Y轴" control!)
  height: number;        // Z height
  damage: number;
  hitstunFrames: number;
  hitstopFrames: number;
  pushVx: number;        // Horizontal knockback (multiplied by attacker facing)
  launchVz: number;      // Vertical launch (>0 sends into airborne juggle)
  knockdown?: KnockdownKind;       // Direct knockdown ('soft' = fast techable, 'hard' = heavy slam)
  canHitGrounded?: boolean;        // 扫地 (OTG)!
  ignoreProtectionScaling?: boolean; // True for Ultimates
  unsubstitutable?: boolean;       // Brief grab/cinematic lock
  rehitInterval?: number;          // Optional multi-hit interval within same hitbox
}

export interface ProjectileSpawnSpec {
  spawnFrame: number;
  kind:
    | 'grey_puppet'
    | 'pixel_star_fan'
    | 'bouncing_balloon'
    | 'ghost_screech'
    | 'drill_burrow'
    | 'giga_drill_beam'
    | 'earth_tremor'
    | 'master_spark_beam'
    | 'pink_meteor'
    | 'silver_saucer'
    | 'canele_bomb'
    | 'canele_feast'
    | 'hexa_funnels'
    | 'visor_beam'
    | 'qiyan_gundam_cannon'
    | 'rolling_suitcase'
    | 'coffee_splash'
    | 'metro_rush_train'
    | 'tarot_cards'
    | 'tarot_draw'
    | 'tarot_tower'
    | 'tarot_moon'
    | 'tarot_wheel'
    | 'tarot_judgment'
    | 'navel_orange_volley'
    | 'white_night_sun'
    | 'shawshank_redemption'
    | 'poetic_chord_wave'
    | 'livehouse_encore'
    | 'literary_live_finale'
    | 'berry_knuckle_blast'
    | 'berry_tornado_kick'
    | 'berry_brawler_rush'
    | 'sago_pearl_burst'
    | 'shutter_flash_freeze'
    | 'mango_sago_tsunami'
    | 'turbo_tire_launch'
    | 'korean_drift_surge'
    | 'secretary_n_supercar';
  offsetX: number;
  offsetZ: number;
}

export interface ActionFrameData {
  id: ActionSlotType;
  name: string;
  totalFrames: number;
  pose: SpritePose;
  cooldownFrames?: number;        // For skills & scrolls (60 frames = 1s)
  chakraCost?: number;            // 4 for Ultimate
  grantsChakraDotOnHit?: boolean; // True for Skill 1 & Skill 2
  superArmorEndFrame?: number;    // Golden body frames
  invulnEndFrame?: number;        // Complete invulnerability frames
  cancelWindowStart?: number;     // Earliest frame to cancel into next A-string or Skill/Ult
  recoveryCooldownFrames?: number; // Cooldown before restarting 1A after this normal ends/cancels
  nextComboAction?: ActionSlotType;
  moveVel?: {
    startFrame: number;
    endFrame: number;
    vx: number; // Forward dash velocity
    vz?: number;
  };
  hitboxes: HitboxSpec[];
  spawns?: ProjectileSpawnSpec[];
  vfxTag?:
    | 'slash_cyan'
    | 'slash_pink'
    | 'slash_amber'
    | 'slash_crimson'
    | 'slash_teal'
    | 'slash_violet'
    | 'slash_orange'
    | 'slash_indigo'
    | 'slash_berry'
    | 'slash_mango'
    | 'slash_turbo'
    | 'spark_gold'
    | 'balloon_slam'
    | 'chakra_burst';
}

export interface FighterAssetsConfig {
  portraitUrl: string;
  ultimateSplashUrl: string;
  poses: Record<SpritePose, string>;
}

export interface FighterDefinition {
  id: string;
  codename: string;
  title: string;
  themeColor: string;
  secondaryColor: string;
  maxHp: number;
  walkSpeedX: number;
  walkSpeedY: number;
  skill1IconLabel: string;
  skill2IconLabel: string;
  ultimateName: string;
  ultimateQuote: string;
  finishQuote: string;
  assets: FighterAssetsConfig;
  actions: Record<ActionSlotType, ActionFrameData>;
}

export type SecretScrollId = 'super_armor' | 'chakra_charge' | 'earth_slam';

export interface SecretScrollSpec {
  id: SecretScrollId;
  name: string;
  shortLabel: string;
  cooldownFrames: number;
  description: string;
}

export const SECRET_SCROLLS: Record<SecretScrollId, SecretScrollSpec> = {
  super_armor: {
    id: 'super_armor',
    name: '禁术·阴愈伤灭(霸体)',
    shortLabel: '霸体',
    cooldownFrames: 22 * 60,
    description: '4秒内获得金身霸体，免疫常规受击硬直与击飞',
  },
  earth_slam: {
    id: 'earth_slam',
    name: '土遁·地动(扫地)',
    shortLabel: '地动',
    cooldownFrames: 13 * 60,
    description: '震碎周身大Y轴地面，自带强力扫地浮空追击',
  },
  chakra_charge: {
    id: 'chakra_charge',
    name: '秘卷·查克拉',
    shortLabel: '凝豆',
    cooldownFrames: 18 * 60,
    description: '瞬间凝聚查克拉，立即回复 1 颗奥义点',
  },
};

export interface ProtectionSnapshot {
  level: ProtectionLevel;
  gravityScale: number;
  damageScale: number;
  launchScale: number;
}
