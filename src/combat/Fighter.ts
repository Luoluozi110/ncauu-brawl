import { Box3D } from '../core/Collision3D';
import { ProtectionLevel } from '../core/EventBus';
import { clampStagePosition, Vec3 } from '../core/Space25D';
import {
  ActionFrameData,
  ActionSlotType,
  FighterDefinition,
  FighterStateKind,
  KnockdownKind,
  ProtectionSnapshot,
  SecretScrollId,
  SECRET_SCROLLS,
  SpritePose,
  WakeupKind,
} from './types';

export const MAX_CHAKRA_DOTS = 4;
export const INITIAL_CHAKRA_DOTS = 2;
export const SUBSTITUTE_COOLDOWN_FRAMES = 15 * 60; // Classic 15.0s Naruto Mobile rule
export const SUBSTITUTE_INVULN_FRAMES = 72; // 1.2s brief invincibility after Substitution Jutsu
export const KNOCKDOWN_SOFT_DURATION_FRAMES = 30;
export const KNOCKDOWN_HARD_DURATION_FRAMES = 38;
export const KNOCKDOWN_PROTECTED_DURATION_FRAMES = 20;
export const KNOCKDOWN_LANDING_GRACE_FRAMES = 5; // Brief ground-impact bounce grace before OTG hits
export const QUICK_WAKEUP_SOFT_WINDOW_FRAME = 6;
export const QUICK_WAKEUP_HARD_WINDOW_FRAME = 14;
export const QUICK_WAKEUP_PROTECTED_WINDOW_FRAME = 5;
export const QUICK_WAKEUP_COOLDOWN_FRAMES = 3 * 60; // 3.0s CD (always free during 倒地保护!)
export const QUICK_WAKEUP_DURATION_FRAMES = 11;
export const QUICK_WAKEUP_NEUTRAL_DURATION_FRAMES = 9;
export const QUICK_WAKEUP_INVULN_FRAMES = 22;
export const WAKEUP_DURATION_FRAMES = 12;
export const WAKEUP_INVULN_FRAMES = 34;
export const PROTECTED_WAKEUP_INVULN_FRAMES = 38;
export const NORMAL_RECOVERY_COOLDOWN_FRAMES = 12; // ~200ms spacing after ending/canceling a normal string
export const NORMAL_FINISHER_COOLDOWN_FRAMES = 18; // ~300ms spacing after finishing 4A before restarting 1A
export const BASE_GRAVITY = 0.7;

export interface AfterimageGhost {
  x: number;
  y: number;
  z: number;
  facing: 1 | -1;
  pose: SpritePose;
  color: string;
  age: number;
  maxAge: number;
}

export interface FighterSnapshot {
  fighterId: string;
  scrollId: SecretScrollId;
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  facing: 1 | -1;
  hp: number;
  trailHp: number;
  trailHoldFrames: number;
  chakraDots: number;
  subCooldown: number;
  quickWakeupCooldown: number;
  skill1Cooldown: number;
  skill2Cooldown: number;
  scrollCooldown: number;
  attackCooldown: number;
  state: FighterStateKind;
  stateFrame: number;
  hitstunDuration: number;
  unsubstitutableFrames: number;
  knockdownKind: KnockdownKind;
  pendingKnockdown: KnockdownKind | null;
  knockdownProtected: boolean;
  knockdownInstanceId: number;
  wakeupKind: WakeupKind;
  quickWakeupDir: { x: number; y: number };
  invulnFromWakeup: boolean;
  ultimateHoldFrames: number;
  currentActionId: ActionSlotType | null;
  currentActionCastId: number;
  actionGrantedDot: boolean;
  hitRegistry: Array<[number, number]>;
  invulnFrames: number;
  superArmorFrames: number;
  flashWhiteFrames: number;
  hitShakeFrames: number;
  walkAnimPhase: number;
  visualWalkBlend: number;
  afterimages: AfterimageGhost[];
  comboHitsTaken: number;
  comboDamageTaken: number;
  otgDamageTaken: number;
  otgPickupCount: number;
  knockdownCount: number;
  groundHitstunHits: number;
  wasOtgThisAirborne: boolean;
  protectionLevel: ProtectionLevel;
  activeComboCount: number;
  activeComboDamage: number;
  comboDisplayTimer: number;
  immortalUsedThisRound: boolean;
  tarotCycleIndex: number;
}

export class Fighter {
  public readonly slot: 0 | 1;
  public def: FighterDefinition;
  public scrollId: SecretScrollId;

  public pos: Vec3;
  public prevPos: Vec3;
  public vel: Vec3 = { x: 0, y: 0, z: 0 };
  public facing: 1 | -1;

  public hp: number;
  public trailHp: number;
  public trailHoldFrames = 0;

  public chakraDots: number = INITIAL_CHAKRA_DOTS;
  public subCooldown = 0;
  public quickWakeupCooldown = 0;
  public skill1Cooldown = 0;
  public skill2Cooldown = 0;
  public scrollCooldown = 0;
  public attackCooldown = 0;

  public state: FighterStateKind = 'idle';
  public stateFrame = 0;
  public hitstunDuration = 0;
  public unsubstitutableFrames = 0;

  // Knockdown & Quick Wakeup state
  public knockdownKind: KnockdownKind = 'soft';
  public pendingKnockdown: KnockdownKind | null = null;
  public knockdownProtected = false;
  public knockdownInstanceId = 0;
  public wakeupKind: WakeupKind = 'normal';
  public quickWakeupDir: { x: number; y: number } = { x: 0, y: 0 };
  public invulnFromWakeup = false;
  public ultimateHoldFrames = 0;

  public currentAction: ActionFrameData | null = null;
  public currentActionCastId = 0;
  public actionGrantedDot = false;
  public hitRegistry = new Map<number, number>();

  // Status buffs & game feel timers
  public invulnFrames = 0;
  public superArmorFrames = 0;
  public flashWhiteFrames = 0;
  public hitShakeFrames = 0;
  public walkAnimPhase = 0;
  public visualWalkBlend = 0;
  public afterimages: AfterimageGhost[] = [];

  // Anti-infinite Protection tracking (白 -> 黄 -> 红 + 倒地保护 + 扫地保护)
  public comboHitsTaken = 0;
  public comboDamageTaken = 0;
  public otgDamageTaken = 0;
  public otgPickupCount = 0;
  public knockdownCount = 0;
  public groundHitstunHits = 0;
  public wasOtgThisAirborne = false;
  public protectionLevel: ProtectionLevel = 'none';

  // Active combo counter dealt by this fighter
  public activeComboCount = 0;
  public activeComboDamage = 0;
  public comboDisplayTimer = 0;

  // Signature once-per-round passive & deck cycle state
  public immortalUsedThisRound = false;
  public tarotCycleIndex = 0;

  constructor(
    slot: 0 | 1,
    def: FighterDefinition,
    scrollId: SecretScrollId,
    startX: number,
    startY: number
  ) {
    this.slot = slot;
    this.def = def;
    this.scrollId = scrollId;
    this.pos = { x: startX, y: startY, z: 0 };
    this.prevPos = { x: startX, y: startY, z: 0 };
    this.facing = slot === 0 ? 1 : -1;
    this.hp = def.maxHp;
    this.trailHp = def.maxHp;
  }

  public capturePrevPosition(): void {
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
  }

  public spawnAfterimage(maxAge = 10): void {
    this.afterimages.push({
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      facing: this.facing,
      pose: this.getCurrentPose(),
      color: this.def.themeColor,
      age: 0,
      maxAge,
    });
    if (this.afterimages.length > 6) {
      this.afterimages.shift();
    }
  }

  public resetForRound(startX: number, startY: number): void {
    this.pos = { x: startX, y: startY, z: 0 };
    this.prevPos = { x: startX, y: startY, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.facing = this.slot === 0 ? 1 : -1;
    this.hp = this.def.maxHp;
    this.trailHp = this.def.maxHp;
    this.trailHoldFrames = 0;
    this.chakraDots = INITIAL_CHAKRA_DOTS;
    this.subCooldown = 0;
    this.quickWakeupCooldown = 0;
    this.skill1Cooldown = 0;
    this.skill2Cooldown = 0;
    this.scrollCooldown = 0;
    this.attackCooldown = 0;
    this.state = 'idle';
    this.stateFrame = 0;
    this.hitstunDuration = 0;
    this.unsubstitutableFrames = 0;
    this.knockdownKind = 'soft';
    this.pendingKnockdown = null;
    this.knockdownProtected = false;
    this.knockdownInstanceId = 0;
    this.wakeupKind = 'normal';
    this.quickWakeupDir = { x: 0, y: 0 };
    this.invulnFromWakeup = false;
    this.ultimateHoldFrames = 0;
    this.currentAction = null;
    this.currentActionCastId = 0;
    this.actionGrantedDot = false;
    this.hitRegistry.clear();
    this.invulnFrames = 0;
    this.superArmorFrames = 0;
    this.flashWhiteFrames = 0;
    this.hitShakeFrames = 0;
    this.walkAnimPhase = 0;
    this.visualWalkBlend = 0;
    this.afterimages = [];
    this.resetProtection();
    this.activeComboCount = 0;
    this.activeComboDamage = 0;
    this.comboDisplayTimer = 0;
    this.immortalUsedThisRound = false;
    this.tarotCycleIndex = 0;
  }

  public resetProtection(): void {
    this.comboHitsTaken = 0;
    this.comboDamageTaken = 0;
    this.otgDamageTaken = 0;
    this.otgPickupCount = 0;
    this.knockdownCount = 0;
    this.groundHitstunHits = 0;
    this.wasOtgThisAirborne = false;
    this.pendingKnockdown = null;
    this.protectionLevel = 'none';
  }

  public getProtectionSnapshot(): ProtectionSnapshot {
    const ratio = this.comboDamageTaken / this.def.maxHp;
    if (ratio >= 0.25 || this.comboHitsTaken >= 8) {
      return { level: 'red', gravityScale: 2.35, damageScale: 0.55, launchScale: 0.58 };
    }
    if (ratio >= 0.15 || this.comboHitsTaken >= 5) {
      return { level: 'yellow', gravityScale: 1.55, damageScale: 0.78, launchScale: 0.8 };
    }
    return { level: 'none', gravityScale: 1.0, damageScale: 1.0, launchScale: 1.0 };
  }

  public shouldTriggerKnockdownProtection(): boolean {
    if (this.protectionLevel === 'red') return true;
    if (this.otgDamageTaken >= this.def.maxHp * 0.12 || this.otgPickupCount >= 2) return true;
    if (this.otgPickupCount >= 1 && this.protectionLevel === 'yellow') return true;
    if (this.knockdownCount >= 2) return true;
    return false;
  }

  public getKnockdownDuration(): number {
    if (this.knockdownProtected) return KNOCKDOWN_PROTECTED_DURATION_FRAMES;
    return this.knockdownKind === 'hard'
      ? KNOCKDOWN_HARD_DURATION_FRAMES
      : KNOCKDOWN_SOFT_DURATION_FRAMES;
  }

  public canQuickWakeup(): boolean {
    if (this.state !== 'knockdown') return false;
    if (this.unsubstitutableFrames > 0) return false;
    if (!this.knockdownProtected && this.quickWakeupCooldown > 0) return false;
    const minFrame = this.knockdownProtected
      ? QUICK_WAKEUP_PROTECTED_WINDOW_FRAME
      : this.knockdownKind === 'hard'
      ? QUICK_WAKEUP_HARD_WINDOW_FRAME
      : QUICK_WAKEUP_SOFT_WINDOW_FRAME;
    return this.stateFrame >= minFrame;
  }

  public getHurtbox(): Box3D {
    const isDown = this.state === 'knockdown';
    return {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      halfW: isDown ? 58 : 38,
      halfY: 34,
      height: isDown ? 36 : 128,
    };
  }

  public canSubstitute(): boolean {
    if (this.chakraDots < 1 || this.subCooldown > 0) return false;
    if (this.unsubstitutableFrames > 0) return false;
    if (this.knockdownProtected || this.invulnFrames > 0) return false;
    return (
      this.state === 'hitstun' ||
      this.state === 'launched' ||
      this.state === 'knockdown'
    );
  }

  public startAction(actionType: ActionSlotType): boolean {
    const act = this.def.actions[actionType];
    if (!act) return false;

    if (actionType === 'attack1' && this.attackCooldown > 0) return false;
    if (actionType === 'skill1' && this.skill1Cooldown > 0) return false;
    if (actionType === 'skill2' && this.skill2Cooldown > 0) return false;
    if (actionType === 'scroll' && this.scrollCooldown > 0) return false;
    if (actionType === 'ultimate' && this.chakraDots < (act.chakraCost ?? 4)) {
      return false;
    }

    if (actionType === 'skill1') this.skill1Cooldown = act.cooldownFrames ?? 480;
    if (actionType === 'skill2') this.skill2Cooldown = act.cooldownFrames ?? 540;
    if (actionType === 'scroll') {
      this.scrollCooldown = SECRET_SCROLLS[this.scrollId].cooldownFrames;
    }
    if (actionType === 'ultimate') {
      this.chakraDots = Math.max(0, this.chakraDots - (act.chakraCost ?? 4));
    }

    this.state = 'action';
    this.stateFrame = 0;
    this.currentAction = act;
    this.currentActionCastId++;
    this.actionGrantedDot = false;
    this.hitRegistry.clear();

    if (act.invulnEndFrame) {
      this.invulnFromWakeup = false;
      if (act.invulnEndFrame > this.invulnFrames) {
        this.invulnFrames = act.invulnEndFrame;
      }
    } else if (this.invulnFromWakeup) {
      // Attacking out of wakeup invuln trims remaining protection so wakeup mash isn't a free invincible punish
      this.invulnFrames = Math.min(this.invulnFrames, 4);
      this.invulnFromWakeup = false;
    }
    if (act.superArmorEndFrame && act.superArmorEndFrame > this.superArmorFrames) {
      this.superArmorFrames = act.superArmorEndFrame;
    }

    return true;
  }

  public addChakraDots(amount: number): boolean {
    const before = this.chakraDots;
    this.chakraDots = Math.min(MAX_CHAKRA_DOTS, this.chakraDots + amount);
    return this.chakraDots > before;
  }

  public getCurrentPose(): SpritePose {
    switch (this.state) {
      case 'idle':
        return 'idle';
      case 'wakeup':
        if (
          this.wakeupKind === 'quick' &&
          this.stateFrame < 6 &&
          (this.quickWakeupDir.x !== 0 || this.quickWakeupDir.y !== 0)
        ) {
          return 'run';
        }
        return 'idle';
      case 'walk':
        return 'run';
      case 'substitute':
        return this.stateFrame < 8 ? 'skill' : 'idle';
      case 'hitstun':
        return 'hit';
      case 'launched':
        if (this.pendingKnockdown !== null && this.stateFrame >= 3) {
          return 'knockdown';
        }
        return this.vel.z > -2 ? 'hit' : 'knockdown';
      case 'knockdown':
      case 'ko':
        return 'knockdown';
      case 'action': {
        const act = this.currentAction;
        if (act && act.id.startsWith('attack')) {
          const firstHb = act.hitboxes[0];
          if (firstHb && this.stateFrame < Math.max(1, firstHb.startFrame - 1)) {
            return 'idle';
          }
        }
        return act?.pose ?? 'attack';
      }
    }
  }

  public tickCooldownsAndTrails(infiniteResources = false): void {
    if (infiniteResources) {
      this.chakraDots = MAX_CHAKRA_DOTS;
      this.subCooldown = 0;
      this.quickWakeupCooldown = 0;
      this.skill1Cooldown = 0;
      this.skill2Cooldown = 0;
      this.scrollCooldown = 0;
    } else {
      if (this.subCooldown > 0) this.subCooldown--;
      if (this.quickWakeupCooldown > 0) this.quickWakeupCooldown--;
      if (this.skill1Cooldown > 0) this.skill1Cooldown--;
      if (this.skill2Cooldown > 0) this.skill2Cooldown--;
      if (this.scrollCooldown > 0) this.scrollCooldown--;
    }

    // Normal-attack re-entry cooldown always ticks identically (including training mode)
    if (this.attackCooldown > 0) this.attackCooldown--;

    if (this.invulnFrames > 0) {
      this.invulnFrames--;
      if (this.invulnFrames === 0) {
        this.invulnFromWakeup = false;
      }
    }
    if (this.superArmorFrames > 0) this.superArmorFrames--;
    if (this.flashWhiteFrames > 0) this.flashWhiteFrames--;
    if (this.hitShakeFrames > 0) this.hitShakeFrames--;
    if (this.unsubstitutableFrames > 0) this.unsubstitutableFrames--;
    if (this.ultimateHoldFrames > 0) this.ultimateHoldFrames--;

    if (this.afterimages.length > 0) {
      this.afterimages = this.afterimages.filter((g) => {
        g.age++;
        return g.age < g.maxAge;
      });
    }

    if (this.comboDisplayTimer > 0) {
      this.comboDisplayTimer--;
      if (this.comboDisplayTimer === 0) {
        this.activeComboCount = 0;
        this.activeComboDamage = 0;
      }
    }

    if (this.trailHoldFrames > 0) {
      this.trailHoldFrames--;
    } else if (this.trailHp > this.hp) {
      this.trailHp = Math.max(this.hp, this.trailHp - this.def.maxHp * 0.011);
    }
  }

  public integratePhysics(): void {
    this.pos.x += this.vel.x;
    this.pos.y += this.vel.y;
    this.pos.z += this.vel.z;

    if (this.pos.z <= 0) {
      // Do not fight active walk or quick-wakeup roll velocity with friction
      const isQuickRolling =
        this.state === 'wakeup' &&
        this.wakeupKind === 'quick' &&
        this.stateFrame <= 8 &&
        (this.quickWakeupDir.x !== 0 || this.quickWakeupDir.y !== 0);
      if (this.state !== 'walk' && !isQuickRolling) {
        const drag = this.state === 'knockdown' ? 0.8 : 0.68;
        this.vel.x *= drag;
        this.vel.y *= drag;
        if (Math.abs(this.vel.x) < 0.15) this.vel.x = 0;
        if (Math.abs(this.vel.y) < 0.15) this.vel.y = 0;
      }
    } else {
      const prot = this.getProtectionSnapshot();
      const gScale =
        this.state === 'launched'
          ? this.ultimateHoldFrames > 0
            ? 1.0
            : prot.gravityScale
          : 1.0;
      this.vel.z -= BASE_GRAVITY * gScale;
    }

    clampStagePosition(this.pos);

    // Smooth actual-displacement walk blend (prevents any animation jitter when pinned against walls!)
    const movedDist = Math.hypot(this.pos.x - this.prevPos.x, this.pos.y - this.prevPos.y);
    const isActuallyMoving = this.state === 'walk' && movedDist > 0.35;
    const targetBlend = isActuallyMoving ? Math.min(1, movedDist / 4.2) : 0;
    this.visualWalkBlend += (targetBlend - this.visualWalkBlend) * 0.28;
    if (this.visualWalkBlend < 0.01) this.visualWalkBlend = 0;
    if (isActuallyMoving) {
      this.walkAnimPhase += 0.24 * this.visualWalkBlend;
    }
  }

  public saveState(): FighterSnapshot {
    return {
      fighterId: this.def.id,
      scrollId: this.scrollId,
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      prevPos: { x: this.prevPos.x, y: this.prevPos.y, z: this.prevPos.z },
      vel: { x: this.vel.x, y: this.vel.y, z: this.vel.z },
      facing: this.facing,
      hp: this.hp,
      trailHp: this.trailHp,
      trailHoldFrames: this.trailHoldFrames,
      chakraDots: this.chakraDots,
      subCooldown: this.subCooldown,
      quickWakeupCooldown: this.quickWakeupCooldown,
      skill1Cooldown: this.skill1Cooldown,
      skill2Cooldown: this.skill2Cooldown,
      scrollCooldown: this.scrollCooldown,
      attackCooldown: this.attackCooldown,
      state: this.state,
      stateFrame: this.stateFrame,
      hitstunDuration: this.hitstunDuration,
      unsubstitutableFrames: this.unsubstitutableFrames,
      knockdownKind: this.knockdownKind,
      pendingKnockdown: this.pendingKnockdown,
      knockdownProtected: this.knockdownProtected,
      knockdownInstanceId: this.knockdownInstanceId,
      wakeupKind: this.wakeupKind,
      quickWakeupDir: { x: this.quickWakeupDir.x, y: this.quickWakeupDir.y },
      invulnFromWakeup: this.invulnFromWakeup,
      ultimateHoldFrames: this.ultimateHoldFrames,
      currentActionId: this.currentAction ? this.currentAction.id : null,
      currentActionCastId: this.currentActionCastId,
      actionGrantedDot: this.actionGrantedDot,
      hitRegistry: Array.from(this.hitRegistry.entries()),
      invulnFrames: this.invulnFrames,
      superArmorFrames: this.superArmorFrames,
      flashWhiteFrames: this.flashWhiteFrames,
      hitShakeFrames: this.hitShakeFrames,
      walkAnimPhase: this.walkAnimPhase,
      visualWalkBlend: this.visualWalkBlend,
      afterimages: this.afterimages.map((g) => ({ ...g })),
      comboHitsTaken: this.comboHitsTaken,
      comboDamageTaken: this.comboDamageTaken,
      otgDamageTaken: this.otgDamageTaken,
      otgPickupCount: this.otgPickupCount,
      knockdownCount: this.knockdownCount,
      groundHitstunHits: this.groundHitstunHits,
      wasOtgThisAirborne: this.wasOtgThisAirborne,
      protectionLevel: this.protectionLevel,
      activeComboCount: this.activeComboCount,
      activeComboDamage: this.activeComboDamage,
      comboDisplayTimer: this.comboDisplayTimer,
      immortalUsedThisRound: this.immortalUsedThisRound,
      tarotCycleIndex: this.tarotCycleIndex,
    };
  }

  public loadState(s: FighterSnapshot): void {
    this.scrollId = s.scrollId;
    this.pos = { x: s.pos.x, y: s.pos.y, z: s.pos.z };
    this.prevPos = { x: s.prevPos.x, y: s.prevPos.y, z: s.prevPos.z };
    this.vel = { x: s.vel.x, y: s.vel.y, z: s.vel.z };
    this.facing = s.facing;
    this.hp = s.hp;
    this.trailHp = s.trailHp;
    this.trailHoldFrames = s.trailHoldFrames;
    this.chakraDots = s.chakraDots;
    this.subCooldown = s.subCooldown;
    this.quickWakeupCooldown = s.quickWakeupCooldown;
    this.skill1Cooldown = s.skill1Cooldown;
    this.skill2Cooldown = s.skill2Cooldown;
    this.scrollCooldown = s.scrollCooldown;
    this.attackCooldown = s.attackCooldown;
    this.state = s.state;
    this.stateFrame = s.stateFrame;
    this.hitstunDuration = s.hitstunDuration;
    this.unsubstitutableFrames = s.unsubstitutableFrames;
    this.knockdownKind = s.knockdownKind;
    this.pendingKnockdown = s.pendingKnockdown;
    this.knockdownProtected = s.knockdownProtected;
    this.knockdownInstanceId = s.knockdownInstanceId;
    this.wakeupKind = s.wakeupKind;
    this.quickWakeupDir = { x: s.quickWakeupDir.x, y: s.quickWakeupDir.y };
    this.invulnFromWakeup = s.invulnFromWakeup;
    this.ultimateHoldFrames = s.ultimateHoldFrames;
    this.currentAction = s.currentActionId ? this.def.actions[s.currentActionId] : null;
    this.currentActionCastId = s.currentActionCastId;
    this.actionGrantedDot = s.actionGrantedDot;
    this.hitRegistry = new Map(s.hitRegistry);
    this.invulnFrames = s.invulnFrames;
    this.superArmorFrames = s.superArmorFrames;
    this.flashWhiteFrames = s.flashWhiteFrames;
    this.hitShakeFrames = s.hitShakeFrames;
    this.walkAnimPhase = s.walkAnimPhase;
    this.visualWalkBlend = s.visualWalkBlend;
    this.afterimages = s.afterimages.map((g) => ({ ...g }));
    this.comboHitsTaken = s.comboHitsTaken;
    this.comboDamageTaken = s.comboDamageTaken;
    this.otgDamageTaken = s.otgDamageTaken;
    this.otgPickupCount = s.otgPickupCount;
    this.knockdownCount = s.knockdownCount;
    this.groundHitstunHits = s.groundHitstunHits;
    this.wasOtgThisAirborne = s.wasOtgThisAirborne;
    this.protectionLevel = s.protectionLevel;
    this.activeComboCount = s.activeComboCount;
    this.activeComboDamage = s.activeComboDamage;
    this.comboDisplayTimer = s.comboDisplayTimer;
    this.immortalUsedThisRound = s.immortalUsedThisRound;
    this.tarotCycleIndex = s.tarotCycleIndex;
  }
}
