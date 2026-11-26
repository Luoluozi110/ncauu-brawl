import { Box3D } from '../core/Collision3D';
import { ProtectionLevel } from '../core/EventBus';
import { clampStagePosition, Vec3 } from '../core/Space25D';
import {
  ActionFrameData,
  ActionSlotType,
  FighterDefinition,
  FighterStateKind,
  ProtectionSnapshot,
  SecretScrollId,
  SECRET_SCROLLS,
  SpritePose,
} from './types';

export const MAX_CHAKRA_DOTS = 4;
export const INITIAL_CHAKRA_DOTS = 2;
export const SUBSTITUTE_COOLDOWN_FRAMES = 15 * 60; // Classic 15.0s Naruto Mobile rule
export const SUBSTITUTE_INVULN_FRAMES = 72; // 1.2s brief invincibility after Substitution Jutsu
export const KNOCKDOWN_DURATION_FRAMES = 38;
export const WAKEUP_INVULN_FRAMES = 28;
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
  public skill1Cooldown = 0;
  public skill2Cooldown = 0;
  public scrollCooldown = 0;

  public state: FighterStateKind = 'idle';
  public stateFrame = 0;
  public hitstunDuration = 0;
  public unsubstitutableFrames = 0;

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

  // Anti-infinite Protection tracking (白 -> 黄 -> 红 + 扫地保护)
  public comboHitsTaken = 0;
  public comboDamageTaken = 0;
  public otgDamageTaken = 0;
  public wasOtgThisAirborne = false;
  public protectionLevel: ProtectionLevel = 'none';

  // Active combo counter dealt by this fighter
  public activeComboCount = 0;
  public activeComboDamage = 0;
  public comboDisplayTimer = 0;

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
    this.skill1Cooldown = 0;
    this.skill2Cooldown = 0;
    this.scrollCooldown = 0;
    this.state = 'idle';
    this.stateFrame = 0;
    this.currentAction = null;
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
  }

  public resetProtection(): void {
    this.comboHitsTaken = 0;
    this.comboDamageTaken = 0;
    this.otgDamageTaken = 0;
    this.wasOtgThisAirborne = false;
    this.protectionLevel = 'none';
  }

  public getProtectionSnapshot(): ProtectionSnapshot {
    const ratio = this.comboDamageTaken / this.def.maxHp;
    if (ratio >= 0.38) {
      return { level: 'red', gravityScale: 2.25, damageScale: 0.55 };
    }
    if (ratio >= 0.22) {
      return { level: 'yellow', gravityScale: 1.48, damageScale: 0.8 };
    }
    return { level: 'none', gravityScale: 1.0, damageScale: 1.0 };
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
    return (
      this.state === 'hitstun' ||
      this.state === 'launched' ||
      this.state === 'knockdown'
    );
  }

  public startAction(actionType: ActionSlotType): boolean {
    const act = this.def.actions[actionType];
    if (!act) return false;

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

    if (act.invulnEndFrame && act.invulnEndFrame > this.invulnFrames) {
      this.invulnFrames = act.invulnEndFrame;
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
      case 'wakeup':
        return 'idle';
      case 'walk':
        return 'run';
      case 'substitute':
        return this.stateFrame < 8 ? 'skill' : 'idle';
      case 'hitstun':
        return 'hit';
      case 'launched':
        return this.vel.z > -2 ? 'hit' : 'knockdown';
      case 'knockdown':
      case 'ko':
        return 'knockdown';
      case 'action':
        return this.currentAction?.pose ?? 'attack';
    }
  }

  public tickCooldownsAndTrails(infiniteResources = false): void {
    if (infiniteResources) {
      this.chakraDots = MAX_CHAKRA_DOTS;
      this.subCooldown = 0;
      this.skill1Cooldown = 0;
      this.skill2Cooldown = 0;
      this.scrollCooldown = 0;
    } else {
      if (this.subCooldown > 0) this.subCooldown--;
      if (this.skill1Cooldown > 0) this.skill1Cooldown--;
      if (this.skill2Cooldown > 0) this.skill2Cooldown--;
      if (this.scrollCooldown > 0) this.scrollCooldown--;
    }

    if (this.invulnFrames > 0) this.invulnFrames--;
    if (this.superArmorFrames > 0) this.superArmorFrames--;
    if (this.flashWhiteFrames > 0) this.flashWhiteFrames--;
    if (this.hitShakeFrames > 0) this.hitShakeFrames--;
    if (this.unsubstitutableFrames > 0) this.unsubstitutableFrames--;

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
      // Do not fight active walk velocity with friction; apply crisp stop damping when not walking
      if (this.state !== 'walk') {
        this.vel.x *= 0.68;
        this.vel.y *= 0.68;
        if (Math.abs(this.vel.x) < 0.15) this.vel.x = 0;
        if (Math.abs(this.vel.y) < 0.15) this.vel.y = 0;
      }
    } else {
      const prot = this.getProtectionSnapshot();
      const gScale = this.state === 'launched' ? prot.gravityScale : 1.0;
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
}
