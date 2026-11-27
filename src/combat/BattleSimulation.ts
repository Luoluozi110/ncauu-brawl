import { Box3D, boxesOverlap3D } from '../core/Collision3D';
import { CombatEvents, EventBus } from '../core/EventBus';
import {
  InputManager,
  InputSimulationSnapshot,
  PlayerInputSnapshot,
} from '../core/InputManager';
import { sound } from '../core/SoundSynth';
import {
  clampStagePosition,
  LANE_CENTER_Y,
  STAGE_WIDTH,
} from '../core/Space25D';
import { AIDifficulty, DuelAI } from '../ai/DuelAI';
import {
  Fighter,
  FighterSnapshot,
  KNOCKDOWN_LANDING_GRACE_FRAMES,
  KNOCKDOWN_PROTECTED_DURATION_FRAMES,
  PROTECTED_WAKEUP_INVULN_FRAMES,
  QUICK_WAKEUP_COOLDOWN_FRAMES,
  QUICK_WAKEUP_DURATION_FRAMES,
  QUICK_WAKEUP_INVULN_FRAMES,
  QUICK_WAKEUP_NEUTRAL_DURATION_FRAMES,
  SUBSTITUTE_COOLDOWN_FRAMES,
  SUBSTITUTE_INVULN_FRAMES,
  WAKEUP_DURATION_FRAMES,
  WAKEUP_INVULN_FRAMES,
} from './Fighter';
import {
  ActiveProjectile,
  cloneProjectile,
  getProjectileBox,
  spawnProjectilesForSpec,
  tickProjectile,
} from './Projectile';
import { FIGHTER_ROSTER } from '../fighters/roster';
import { HitboxSpec, SecretScrollId } from './types';

export type BattleMode = 'pve' | 'pvp' | 'training' | 'online';

export interface DecoyEffect {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  kind:
    | 'wood_log'
    | 'grey_plush'
    | 'canele_plate'
    | 'hexa_cube'
    | 'coffee_badge'
    | 'tarot_card'
    | 'navel_orange';
}

export interface BattleConfig {
  mode: BattleMode;
  p1FighterId: string;
  p2FighterId: string;
  p1Scroll: SecretScrollId;
  p2Scroll: SecretScrollId;
  aiDifficulty: AIDifficulty;
}

export interface SimulationSnapshot {
  simTick: number;
  frameCount: number;
  roundTimerFrames: number;
  hitstopFrames: number;
  ultimateFreezeFrames: number;
  ultimateCasterSlot: 0 | 1 | null;
  koSlowmoFrames: number;
  roundOver: boolean;
  winnerSlot: 0 | 1 | 'draw' | null;
  lastKoEvent: CombatEvents['ko'] | null;
  grantedProjectileCastGroups: string[];
  hitProjectileCastGroups: string[];
  nextProjectileCastGroup: number;
  nextProjectileId: number;
  fighters: [FighterSnapshot, FighterSnapshot];
  projectiles: ActiveProjectile[];
  decoys: DecoyEffect[];
  inputState: InputSimulationSnapshot;
}

function hashInt(h: number, v: number): number {
  let x = (h ^ (v | 0)) >>> 0;
  x = Math.imul(x, 16777619) >>> 0;
  return x;
}

function hashFloat(h: number, v: number): number {
  return hashInt(h, Math.round(v * 1000));
}

function hashString(h: number, s: string): number {
  let x = h;
  for (let i = 0; i < s.length; i++) {
    x = hashInt(x, s.charCodeAt(i));
  }
  return x;
}

export class BattleSimulation {
  public readonly events = new EventBus();
  public fighters: [Fighter, Fighter];
  public projectiles: ActiveProjectile[] = [];
  public decoys: DecoyEffect[] = [];

  public mode: BattleMode;
  public ai: DuelAI;
  public infiniteTraining = false;

  /** Monotonic network/rollback simulation step counter (advances +1 on every tick call). */
  public simTick = 0;
  public frameCount = 0;
  public roundTimerFrames = 60 * 60;
  public hitstopFrames = 0;
  public ultimateFreezeFrames = 0;
  public ultimateCasterSlot: 0 | 1 | null = null;
  public koSlowmoFrames = 0;
  public roundOver = false;
  public winnerSlot: 0 | 1 | 'draw' | null = null;
  public lastKoEvent: CombatEvents['ko'] | null = null;

  /** When true (during rollback re-simulation), SFX and presentation events are muted. */
  public suppressPresentation = false;

  private grantedProjectileCastGroups = new Set<string>();
  private hitProjectileCastGroups = new Set<string>();
  private nextProjectileCastGroup = 1;
  private nextProjectileId = 1;

  private readonly allocProjectileId = (): number => this.nextProjectileId++;

  constructor(
    public readonly input: InputManager,
    public config: BattleConfig
  ) {
    this.mode = config.mode;
    this.ai = new DuelAI(config.aiDifficulty);
    this.infiniteTraining = config.mode === 'training';

    const def1 = FIGHTER_ROSTER[config.p1FighterId] ?? FIGHTER_ROSTER.scholar_puppeteer;
    const def2 = FIGHTER_ROSTER[config.p2FighterId] ?? FIGHTER_ROSTER.balloon_brawler;

    this.fighters = [
      new Fighter(0, def1, config.p1Scroll, STAGE_WIDTH * 0.5 - 240, LANE_CENTER_Y + 12),
      new Fighter(1, def2, config.p2Scroll, STAGE_WIDTH * 0.5 + 240, LANE_CENTER_Y - 12),
    ];
  }

  public restartMatch(newConfig?: Partial<BattleConfig>): void {
    if (newConfig) {
      this.config = { ...this.config, ...newConfig };
      this.mode = this.config.mode;
      this.ai.difficulty = this.config.aiDifficulty;
      this.infiniteTraining = this.mode === 'training';
      this.fighters[0].def =
        FIGHTER_ROSTER[this.config.p1FighterId] ?? FIGHTER_ROSTER.scholar_puppeteer;
      this.fighters[1].def =
        FIGHTER_ROSTER[this.config.p2FighterId] ?? FIGHTER_ROSTER.balloon_brawler;
      this.fighters[0].scrollId = this.config.p1Scroll;
      this.fighters[1].scrollId = this.config.p2Scroll;
    }

    this.fighters[0].resetForRound(STAGE_WIDTH * 0.5 - 240, LANE_CENTER_Y + 12);
    this.fighters[1].resetForRound(STAGE_WIDTH * 0.5 + 240, LANE_CENTER_Y - 12);
    this.projectiles = [];
    this.decoys = [];
    this.grantedProjectileCastGroups.clear();
    this.hitProjectileCastGroups.clear();
    this.nextProjectileCastGroup = 1;
    this.nextProjectileId = 1;
    this.simTick = 0;
    this.frameCount = 0;
    this.roundTimerFrames = 60 * 60;
    this.hitstopFrames = 0;
    this.ultimateFreezeFrames = 0;
    this.ultimateCasterSlot = null;
    this.koSlowmoFrames = 0;
    this.roundOver = false;
    this.winnerSlot = null;
    this.lastKoEvent = null;
    this.input.clearBuffer(0);
    this.input.clearBuffer(1);
    this.input.clearHardwarePulses();
  }

  public tick(): void {
    this.stepInternal();
  }

  /**
   * Advances exactly one deterministic simulation step using packed 32-bit network inputs
   * for P1 (slot 0) and P2 (slot 1). Used by the Rollback Netcode engine and parity tests.
   */
  public tickWithInputs(p0Packed: number, p1Packed: number): void {
    this.stepInternal([p0Packed, p1Packed]);
  }

  private stepInternal(packedOverride?: [number, number]): void {
    const prevSoundMuted = sound.muted;
    const prevEventsMuted = this.events.muted;
    if (this.suppressPresentation) {
      sound.muted = true;
      this.events.muted = true;
    }

    try {
      this.simTick++;

      if (this.koSlowmoFrames > 0) {
        this.koSlowmoFrames--;
        if (this.koSlowmoFrames % 3 !== 0) return;
      }

      if (this.ultimateFreezeFrames > 0) {
        this.ultimateFreezeFrames--;
        return;
      }

      let in0: PlayerInputSnapshot;
      let in1: PlayerInputSnapshot;

      if (packedOverride) {
        in0 = this.input.tickSlotFromPacked(0, packedOverride[0]);
        in1 = this.input.tickSlotFromPacked(1, packedOverride[1]);
      } else {
        const aiCmd =
          this.mode === 'pve'
            ? this.ai.decide(this.fighters[1], this.fighters[0])
            : this.mode === 'training'
            ? { dx: 0, dy: 0, press: [] }
            : undefined;

        in0 = this.input.tickSlot(0);
        in1 = this.input.tickSlot(1, aiCmd);
      }

      if (this.hitstopFrames > 0) {
        this.hitstopFrames--;
        // Still animate hit vibration and allow crisp Substitution escape during hitstop!
        if (this.fighters[0].hitShakeFrames > 0) this.fighters[0].hitShakeFrames--;
        if (this.fighters[1].hitShakeFrames > 0) this.fighters[1].hitShakeFrames--;
        this.checkSubstitutionInput(0);
        this.checkSubstitutionInput(1);
        return;
      }

      // Snapshot positions BEFORE movement for buttery-smooth 120Hz/144Hz render interpolation!
      this.fighters[0].capturePrevPosition();
      this.fighters[1].capturePrevPosition();

      this.frameCount++;

      if (!this.roundOver && this.mode !== 'training') {
        if (this.roundTimerFrames > 0) {
          this.roundTimerFrames--;
          if (this.roundTimerFrames === 0) {
            this.resolveTimeOver();
          }
        }
      }

      if (this.mode === 'training') {
        for (const f of this.fighters) {
          if (f.state === 'idle' && f.hp < f.def.maxHp) {
            f.hp = Math.min(f.def.maxHp, f.hp + 15);
            f.trailHp = f.hp;
          }
        }
      }

      this.decoys = this.decoys.filter((d) => {
        d.age++;
        return d.age < d.maxAge;
      });

      this.updateFighter(this.fighters[0], this.fighters[1], in0.dx, in0.dy, in0.held.attack);
      this.updateFighter(this.fighters[1], this.fighters[0], in1.dx, in1.dy, in1.held.attack);

      this.resolveBodyPushbox();

      this.checkMeleeHits(this.fighters[0], this.fighters[1]);
      this.checkMeleeHits(this.fighters[1], this.fighters[0]);
      this.updateAndCheckProjectiles();
    } finally {
      sound.muted = prevSoundMuted;
      this.events.muted = prevEventsMuted;
    }
  }

  public saveState(): SimulationSnapshot {
    return {
      simTick: this.simTick,
      frameCount: this.frameCount,
      roundTimerFrames: this.roundTimerFrames,
      hitstopFrames: this.hitstopFrames,
      ultimateFreezeFrames: this.ultimateFreezeFrames,
      ultimateCasterSlot: this.ultimateCasterSlot,
      koSlowmoFrames: this.koSlowmoFrames,
      roundOver: this.roundOver,
      winnerSlot: this.winnerSlot,
      lastKoEvent: this.lastKoEvent ? { ...this.lastKoEvent } : null,
      grantedProjectileCastGroups: Array.from(this.grantedProjectileCastGroups),
      hitProjectileCastGroups: Array.from(this.hitProjectileCastGroups),
      nextProjectileCastGroup: this.nextProjectileCastGroup,
      nextProjectileId: this.nextProjectileId,
      fighters: [this.fighters[0].saveState(), this.fighters[1].saveState()],
      projectiles: this.projectiles.map(cloneProjectile),
      decoys: this.decoys.map((d) => ({ ...d })),
      inputState: this.input.saveSimulationState(),
    };
  }

  public loadState(snap: SimulationSnapshot): void {
    this.simTick = snap.simTick;
    this.frameCount = snap.frameCount;
    this.roundTimerFrames = snap.roundTimerFrames;
    this.hitstopFrames = snap.hitstopFrames;
    this.ultimateFreezeFrames = snap.ultimateFreezeFrames;
    this.ultimateCasterSlot = snap.ultimateCasterSlot;
    this.koSlowmoFrames = snap.koSlowmoFrames;
    this.roundOver = snap.roundOver;
    this.winnerSlot = snap.winnerSlot;
    this.lastKoEvent = snap.lastKoEvent ? { ...snap.lastKoEvent } : null;
    this.grantedProjectileCastGroups = new Set(snap.grantedProjectileCastGroups);
    this.hitProjectileCastGroups = new Set(snap.hitProjectileCastGroups);
    this.nextProjectileCastGroup = snap.nextProjectileCastGroup;
    this.nextProjectileId = snap.nextProjectileId;
    this.fighters[0].loadState(snap.fighters[0]);
    this.fighters[1].loadState(snap.fighters[1]);
    this.projectiles = snap.projectiles.map(cloneProjectile);
    this.decoys = snap.decoys.map((d) => ({ ...d }));
    this.input.loadSimulationState(snap.inputState);
  }

  /**
   * Computes a fast 32-bit FNV-1a checksum over all deterministic gameplay state
   * for real-time online desync detection.
   */
  public computeChecksum(): number {
    let h = 2166136261 >>> 0;
    h = hashInt(h, this.simTick);
    h = hashInt(h, this.frameCount);
    h = hashInt(h, this.roundTimerFrames);
    h = hashInt(h, this.hitstopFrames);
    h = hashInt(h, this.ultimateFreezeFrames);
    h = hashInt(h, this.koSlowmoFrames);
    h = hashInt(h, this.roundOver ? 1 : 0);
    h = hashInt(h, this.winnerSlot === 'draw' ? 2 : this.winnerSlot ?? -1);
    h = hashInt(h, this.nextProjectileCastGroup);
    h = hashInt(h, this.nextProjectileId);

    for (const f of this.fighters) {
      h = hashString(h, f.def.id);
      h = hashFloat(h, f.pos.x);
      h = hashFloat(h, f.pos.y);
      h = hashFloat(h, f.pos.z);
      h = hashFloat(h, f.vel.x);
      h = hashFloat(h, f.vel.y);
      h = hashFloat(h, f.vel.z);
      h = hashInt(h, f.facing);
      h = hashInt(h, f.hp);
      h = hashInt(h, f.chakraDots);
      h = hashInt(h, f.subCooldown);
      h = hashInt(h, f.quickWakeupCooldown);
      h = hashInt(h, f.skill1Cooldown);
      h = hashInt(h, f.skill2Cooldown);
      h = hashInt(h, f.scrollCooldown);
      h = hashString(h, f.state);
      h = hashInt(h, f.stateFrame);
      h = hashString(h, f.currentAction?.id ?? '');
      h = hashInt(h, f.currentActionCastId);
      h = hashInt(h, f.invulnFrames);
      h = hashInt(h, f.superArmorFrames);
      h = hashInt(h, f.comboHitsTaken);
      h = hashInt(h, f.comboDamageTaken);
      h = hashInt(h, f.knockdownCount);
      h = hashInt(h, f.knockdownProtected ? 1 : 0);
      h = hashInt(h, f.immortalUsedThisRound ? 1 : 0);
      h = hashInt(h, f.tarotCycleIndex);
      const buf = this.input.getBufferTimers(f.slot);
      h = hashInt(h, buf.attack);
      h = hashInt(h, buf.skill1);
      h = hashInt(h, buf.skill2);
      h = hashInt(h, buf.ultimate);
      h = hashInt(h, buf.substitute);
      h = hashInt(h, buf.scroll);
    }

    h = hashInt(h, this.projectiles.length);
    for (const p of this.projectiles) {
      h = hashInt(h, p.id);
      h = hashInt(h, p.ownerSlot);
      h = hashString(h, p.kind);
      h = hashFloat(h, p.pos.x);
      h = hashFloat(h, p.pos.y);
      h = hashFloat(h, p.pos.z);
      h = hashInt(h, p.age);
      h = hashInt(h, p.hitsDealt ?? 0);
    }

    return h >>> 0;
  }

  private checkSubstitutionInput(slot: 0 | 1): boolean {
    const f = this.fighters[slot];
    const enemy = this.fighters[slot === 0 ? 1 : 0];
    if (!f.canSubstitute()) return false;

    if (this.input.consumeBuffered(slot, 'substitute')) {
      const oldX = f.pos.x;
      const oldY = f.pos.y;

      f.spawnAfterimage(12);
      f.chakraDots = Math.max(0, f.chakraDots - 1);
      f.subCooldown = SUBSTITUTE_COOLDOWN_FRAMES;

      this.decoys.push({
        x: oldX,
        y: oldY,
        age: 0,
        maxAge: 42,
        kind:
          f.def.id === 'scholar_puppeteer'
            ? 'grey_plush'
            : f.def.id === 'canele_duelist'
            ? 'canele_plate'
            : f.def.id === 'qiyan_mecha'
            ? 'hexa_cube'
            : f.def.id === 'shanghai_salaryman'
            ? 'coffee_badge'
            : f.def.id === 'tarot_mystic'
            ? 'tarot_card'
            : f.def.id === 'shawshank_citrus'
            ? 'navel_orange'
            : 'wood_log',
      });

      const appearX = enemy.pos.x - enemy.facing * 128;
      f.pos.x = appearX;
      f.pos.y = enemy.pos.y;
      f.pos.z = 0;
      clampStagePosition(f.pos);
      f.capturePrevPosition(); // Snap cleanly on teleport so sprite doesn't smear across map
      f.vel = { x: 0, y: 0, z: 0 };
      f.facing = f.pos.x <= enemy.pos.x ? 1 : -1;

      f.state = 'substitute';
      f.stateFrame = 0;
      f.currentAction = null;
      f.knockdownProtected = false;
      f.invulnFromWakeup = false;
      f.ultimateHoldFrames = 0;
      f.invulnFrames = Math.max(f.invulnFrames, SUBSTITUTE_INVULN_FRAMES);
      f.hitShakeFrames = 0;
      f.flashWhiteFrames = 0;
      f.unsubstitutableFrames = 0;
      f.resetProtection();

      sound.playSubstitute();
      this.events.emit('substitute', {
        slot,
        oldX,
        oldY,
        newX: f.pos.x,
        newY: f.pos.y,
        remainingDots: f.chakraDots,
      });
      this.events.emit('callout', {
        text: '替身之术!',
        subtext: `${(SUBSTITUTE_INVULN_FRAMES / 60).toFixed(1)}s 无敌 · 15.0s CD`,
        accent: 'cyan',
        slot,
      });
      return true;
    }
    return false;
  }

  /**
   * Naruto-Mobile-style soft auto-tracking:
   * Turns toward opponent unless player explicitly holds the opposite direction (allowing "反向普攻拉身位"),
   * and gently nudges Y-lane alignment when close so melee combos feel buttery and never awkwardly whiff.
   */
  private applySoftComboTracking(self: Fighter, enemy: Fighter, dx: number, dy: number): void {
    if (dx !== 0) {
      self.facing = dx > 0 ? 1 : -1;
    } else if (Math.abs(enemy.pos.x - self.pos.x) > 6) {
      self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
    }

    // Gentle Y-axis nudge on melee swings within close range
    const absX = Math.abs(enemy.pos.x - self.pos.x);
    const diffY = enemy.pos.y - self.pos.y;
    if (absX < 150 && Math.abs(diffY) > 4 && Math.abs(diffY) < 46 && dy === 0) {
      self.pos.y += Math.sign(diffY) * Math.min(8, Math.abs(diffY) * 0.45);
      clampStagePosition(self.pos);
    } else if (dy !== 0) {
      // Allow subtle manual Y-steering during combo startups!
      self.pos.y += dy * 3.2;
      clampStagePosition(self.pos);
    }
  }

  private updateFighter(
    self: Fighter,
    enemy: Fighter,
    dx: number,
    dy: number,
    holdingAttack: boolean
  ): void {
    self.tickCooldownsAndTrails(this.infiniteTraining);

    if (self.state === 'ko') {
      self.stateFrame++;
      self.integratePhysics();
      return;
    }

    if (this.checkSubstitutionInput(self.slot)) {
      return;
    }

    self.stateFrame++;

    switch (self.state) {
      case 'idle':
      case 'walk': {
        if (dx !== 0) {
          self.facing = dx > 0 ? 1 : -1;
        } else if (Math.abs(enemy.pos.x - self.pos.x) > 18) {
          // Hysteresis deadzone prevents rapid left/right flip-flopping when stacked on X!
          self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
        }

        if (!this.roundOver) {
          if (this.tryConsumeActionInputs(self, enemy, dx, dy, holdingAttack)) break;
        }

        if (dx !== 0 || dy !== 0) {
          if (self.state !== 'walk') {
            self.state = 'walk';
            self.stateFrame = 0;
          }
          const targetVx = dx * self.def.walkSpeedX;
          const targetVy = dy * self.def.walkSpeedY;
          self.vel.x += (targetVx - self.vel.x) * 0.55;
          self.vel.y += (targetVy - self.vel.y) * 0.55;
        } else {
          if (self.state !== 'idle') {
            self.state = 'idle';
            self.stateFrame = 0;
          }
          self.vel.x *= 0.45;
          self.vel.y *= 0.45;
          if (Math.abs(self.vel.x) < 0.2) self.vel.x = 0;
          if (Math.abs(self.vel.y) < 0.2) self.vel.y = 0;
        }
        break;
      }

      case 'substitute': {
        // Allow acting quickly right after substitute flash!
        if (self.stateFrame >= 6 && !this.roundOver) {
          if (this.tryConsumeActionInputs(self, enemy, dx, dy, holdingAttack)) break;
        }
        if (self.stateFrame >= 9) {
          self.state = 'idle';
          self.stateFrame = 0;
        }
        break;
      }

      case 'action': {
        const act = self.currentAction!;

        // Scripted forward lunge / jump + slick afterimages on fast rushes
        if (
          act.moveVel &&
          self.stateFrame >= act.moveVel.startFrame &&
          self.stateFrame <= act.moveVel.endFrame
        ) {
          self.vel.x = act.moveVel.vx * self.facing;
          if (act.moveVel.vz && self.stateFrame === act.moveVel.startFrame) {
            self.vel.z = act.moveVel.vz;
          }
          if (Math.abs(act.moveVel.vx) >= 7.0 && self.stateFrame % 3 === 0) {
            self.spawnAfterimage(8);
          }
        }

        // 小梅 奥义专属演出：张开双臂摆出《肖申克的救赎》海报姿态飞上天 -> 滞空定格 -> 陨石落地!!
        if (act.id === 'ultimate' && self.def.id === 'shawshank_citrus') {
          if (self.stateFrame >= 10 && self.stateFrame <= 30) {
            const dx = enemy.pos.x - self.pos.x;
            const dy = enemy.pos.y - self.pos.y;
            self.vel.x = Math.max(-8.5, Math.min(8.5, dx * 0.085));
            self.vel.y = Math.max(-4.0, Math.min(4.0, dy * 0.095));
            self.vel.z = 14.2;
            if (self.stateFrame % 3 === 0) {
              self.spawnAfterimage(10);
            }
          } else if (self.stateFrame >= 31 && self.stateFrame <= 38) {
            self.vel.x = 0;
            self.vel.y = 0;
            self.vel.z = 0;
          } else if (self.stateFrame >= 39 && self.stateFrame <= 48) {
            self.vel.x = 0;
            self.vel.y = 0;
            if (self.pos.z > 36) {
              self.vel.z = -36;
              if (self.stateFrame % 2 === 0) {
                self.spawnAfterimage(8);
              }
            } else {
              self.pos.z = 0;
              self.vel.z = 0;
            }
            if (self.stateFrame === 48) {
              self.pos.z = 0;
              self.vel.z = 0;
              sound.playShawshankLand();
              this.events.emit('callout', {
                text: '肖申克的救赎!!',
                subtext: 'FREEDOM SKY SLAM!',
                accent: 'yellow',
                slot: self.slot,
              });
            }
          } else if (self.stateFrame > 48) {
            self.pos.z = 0;
            self.vel.z = 0;
          }
        }

        if (act.id === 'scroll' && self.stateFrame === 5) {
          this.executeSecretScrollEffect(self);
        }

        // Spawn Projectiles (including 米老鼠's 鬼叫, 凛凛's 银盘, 七言六方's 浮游炮, 老不死's 冰美式, 冷锋's 命运塔罗抽牌!)
        if (act.spawns) {
          for (const sp of act.spawns) {
            if (sp.spawnFrame === self.stateFrame) {
              const castGroup = self.currentActionCastId;

              if (sp.kind === 'tarot_draw') {
                const cardIdx = self.tarotCycleIndex % 3;
                self.tarotCycleIndex = (self.tarotCycleIndex + 1) % 3;

                if (cardIdx === 0) {
                  // XVI · 高塔 (THE TOWER): semi-tracking lightning strike on opponent!
                  const rawDx = enemy.pos.x - self.pos.x;
                  const clampedDx =
                    Math.abs(rawDx) <= 420 ? rawDx : Math.sign(rawDx || self.facing) * 420;
                  const targetPos = {
                    x: self.pos.x + clampedDx,
                    y: enemy.pos.y,
                    z: 0,
                  };
                  clampStagePosition(targetPos);
                  this.projectiles.push(
                    ...spawnProjectilesForSpec(
                      self.slot,
                      castGroup,
                      targetPos,
                      self.facing,
                      {
                        spawnFrame: sp.spawnFrame,
                        kind: 'tarot_tower',
                        offsetX: 0,
                        offsetZ: 0,
                      },
                      this.allocProjectileId
                    )
                  );
                  sound.playTarotTower();
                  this.events.emit('callout', {
                    text: '塔罗·高塔!!',
                    subtext: 'XVI · THE TOWER LIGHTNING',
                    accent: 'amber',
                    slot: self.slot,
                  });
                } else if (cardIdx === 1) {
                  // XVIII · 月亮 (THE MOON): crescent invuln shield +45 HP heal + wide-Y wave!
                  const healAmt = 45;
                  self.hp = Math.min(self.def.maxHp, self.hp + healAmt);
                  self.trailHp = Math.max(self.trailHp, self.hp);
                  self.invulnFrames = Math.max(self.invulnFrames, 24);
                  this.projectiles.push(
                    ...spawnProjectilesForSpec(
                      self.slot,
                      castGroup,
                      self.pos,
                      self.facing,
                      {
                        spawnFrame: sp.spawnFrame,
                        kind: 'tarot_moon',
                        offsetX: 18,
                        offsetZ: 0,
                      },
                      this.allocProjectileId
                    )
                  );
                  sound.playTarotMoon();
                  this.events.emit('heal', {
                    slot: self.slot,
                    amount: healAmt,
                    x: self.pos.x,
                    y: self.pos.y,
                    z: self.pos.z + 82,
                  });
                  this.events.emit('callout', {
                    text: '塔罗·月亮!',
                    subtext: `XVIII · THE MOON +${healAmt} HP`,
                    accent: 'cyan',
                    slot: self.slot,
                  });
                } else {
                  // X · 命运之轮 (WHEEL OF FORTUNE): giant astrological wheel + refund 3.5s Skill 1 CD!
                  self.skill1Cooldown = Math.max(0, self.skill1Cooldown - 210);
                  this.projectiles.push(
                    ...spawnProjectilesForSpec(
                      self.slot,
                      castGroup,
                      self.pos,
                      self.facing,
                      {
                        spawnFrame: sp.spawnFrame,
                        kind: 'tarot_wheel',
                        offsetX: 54,
                        offsetZ: 0,
                      },
                      this.allocProjectileId
                    )
                  );
                  sound.playTarotWheel();
                  this.events.emit('callout', {
                    text: '塔罗·命运之轮!',
                    subtext: 'X · WHEEL OF FORTUNE · 减CD',
                    accent: 'pink',
                    slot: self.slot,
                  });
                }
                continue;
              }

              const spawned = spawnProjectilesForSpec(
                self.slot,
                castGroup,
                self.pos,
                self.facing,
                sp,
                this.allocProjectileId
              );
              this.projectiles.push(...spawned);

              if (sp.kind === 'ghost_screech') {
                sound.playGhostScreech();
                this.events.emit('callout', {
                  text: '魔音鬼叫!!',
                  subtext: '啊啊啊啊啊 · SONIC SCREECH',
                  accent: 'pink',
                  slot: self.slot,
                });
              } else if (sp.kind === 'silver_saucer') {
                sound.playSilverSlash();
              } else if (sp.kind === 'canele_bomb') {
                sound.playFlashStep();
                this.events.emit('callout', {
                  text: '焦糖瞬步!',
                  subtext: 'CANELÉ FLASH TRAP',
                  accent: 'amber',
                  slot: self.slot,
                });
              } else if (sp.kind === 'hexa_funnels') {
                sound.playMechaFunnels();
                this.events.emit('callout', {
                  text: '六方浮游炮!',
                  subtext: 'HEXA FUNNEL ARRAY',
                  accent: 'cyan',
                  slot: self.slot,
                });
              } else if (sp.kind === 'visor_beam') {
                sound.playMechaBeam();
                this.events.emit('callout', {
                  text: '墨镜光束!!',
                  subtext: 'V-FIN VISOR BEAM',
                  accent: 'red',
                  slot: self.slot,
                });
              } else if (sp.kind === 'rolling_suitcase') {
                sound.playSuitcaseRoll();
                this.events.emit('callout', {
                  text: '借过借过!',
                  subtext: 'RUSH HOUR LUGGAGE',
                  accent: 'amber',
                  slot: self.slot,
                });
              } else if (sp.kind === 'coffee_splash') {
                const healAmt = 55;
                self.hp = Math.min(self.def.maxHp, self.hp + healAmt);
                self.trailHp = Math.max(self.trailHp, self.hp);
                sound.playCoffeeBoost();
                this.events.emit('heal', {
                  slot: self.slot,
                  amount: healAmt,
                  x: self.pos.x,
                  y: self.pos.y,
                  z: self.pos.z + 82,
                });
                this.events.emit('callout', {
                  text: '冰美式续命!',
                  subtext: `+${healAmt} HP · CAFFEINE BURST`,
                  accent: 'cyan',
                  slot: self.slot,
                });
              } else if (sp.kind === 'metro_rush_train') {
                sound.playMetroHorn();
              } else if (sp.kind === 'tarot_cards') {
                sound.playTarotFlip();
              } else if (sp.kind === 'tarot_judgment') {
                sound.playTarotMoon();
              } else if (sp.kind === 'navel_orange_volley') {
                sound.playOrangePop();
                this.events.emit('callout', {
                  text: '脐橙暴击!!',
                  subtext: 'NAVEL ORANGE VOLLEY',
                  accent: 'amber',
                  slot: self.slot,
                });
              } else if (sp.kind === 'white_night_sun') {
                sound.playWhiteNight();
                this.events.emit('callout', {
                  text: '白夜行!',
                  subtext: 'MIDNIGHT SUN ECLIPSE',
                  accent: 'cyan',
                  slot: self.slot,
                });
              } else if (sp.kind === 'shawshank_redemption') {
                sound.playShawshankAscend();
                this.events.emit('callout', {
                  text: '自由起飞!!',
                  subtext: 'SHAWSHANK ASCENSION',
                  accent: 'yellow',
                  slot: self.slot,
                });
              } else if (sp.kind === 'drill_burrow') {
                sound.playDrillRev(false);
                this.events.emit('callout', {
                  text: '嘘——钻地袭!',
                  subtext: 'SUBTERRANEAN DRILL',
                  accent: 'amber',
                  slot: self.slot,
                });
              } else if (sp.kind === 'giga_drill_beam') {
                sound.playDrillRev(true);
              } else {
                sound.playWhoosh();
              }
            }
          }
        }

        // Reactive Cancel Rules:
        // 1) Skills/Ultimate/Scroll can cancel Normal Attacks from frame 3 onward!
        // 2) Next A-string step chains seamlessly on cancelWindowStart (tap OR hold J!).
        // 3) Movement Walk-Cancel in final 4 recovery frames of normal attacks so zero end-lag feel!
        if (!this.roundOver) {
          if (this.tryCancelFromAction(self, enemy, dx, dy, holdingAttack)) {
            break;
          }
          const isNormal = act.id.startsWith('attack');
          if (
            isNormal &&
            self.stateFrame >= act.totalFrames - 4 &&
            (dx !== 0 || dy !== 0)
          ) {
            self.state = 'walk';
            self.stateFrame = 0;
            self.currentAction = null;
            self.facing = dx !== 0 ? (dx > 0 ? 1 : -1) : self.facing;
            self.vel.x = dx * self.def.walkSpeedX;
            self.vel.y = dy * self.def.walkSpeedY;
            break;
          }
        }

        if (self.stateFrame >= act.totalFrames) {
          self.state = 'idle';
          self.stateFrame = 0;
          self.currentAction = null;
        }
        break;
      }

      case 'hitstun': {
        if (self.stateFrame >= self.hitstunDuration) {
          self.state = 'idle';
          self.stateFrame = 0;
          self.resetProtection();
        }
        break;
      }

      case 'launched': {
        if (self.pos.z <= 0 && self.vel.z <= 0 && self.stateFrame > 2) {
          self.pos.z = 0;
          self.vel.z = 0;
          self.knockdownCount++;
          self.knockdownInstanceId++;
          const kdKind = self.pendingKnockdown ?? 'soft';
          self.pendingKnockdown = null;

          const shouldProtect =
            self.ultimateHoldFrames === 0 && self.shouldTriggerKnockdownProtection();

          self.state = 'knockdown';
          self.stateFrame = 0;
          self.knockdownKind = kdKind;
          self.knockdownProtected = shouldProtect;

          sound.playKnockdown(kdKind === 'hard', shouldProtect);
          this.events.emit('knockdown', {
            slot: self.slot,
            x: self.pos.x,
            y: self.pos.y,
            kind: kdKind,
            isProtected: shouldProtect,
          });

          if (shouldProtect) {
            self.invulnFrames = Math.max(
              self.invulnFrames,
              KNOCKDOWN_PROTECTED_DURATION_FRAMES + 10
            );
            self.invulnFromWakeup = true;
            self.resetProtection();
            this.events.emit('callout', {
              text: '倒地保护!',
              subtext: '无敌护体 · 按普攻快速起身',
              accent: 'cyan',
              slot: self.slot,
            });
          }
        }
        break;
      }

      case 'knockdown': {
        // Quick Wakeup (快速起身 / 方向翻滚受身): tap Attack (J/M) or Sub (when Sub unavailable) during window!
        if (!this.roundOver && self.canQuickWakeup()) {
          const quickPressed =
            this.input.consumeBuffered(self.slot, 'attack') ||
            this.input.consumeBuffered(self.slot, 'substitute');
          if (quickPressed) {
            this.executeQuickWakeup(self, enemy, dx, dy);
            break;
          }
        }

        if (self.stateFrame >= self.getKnockdownDuration()) {
          const wasProtected = self.knockdownProtected;
          self.state = 'wakeup';
          self.stateFrame = 0;
          self.wakeupKind = wasProtected ? 'protected' : 'normal';
          self.knockdownProtected = false;
          self.quickWakeupDir = { x: 0, y: 0 };
          self.invulnFrames = Math.max(
            self.invulnFrames,
            wasProtected ? PROTECTED_WAKEUP_INVULN_FRAMES : WAKEUP_INVULN_FRAMES
          );
          self.invulnFromWakeup = true;
          self.resetProtection();
        }
        break;
      }

      case 'wakeup': {
        if (self.wakeupKind === 'quick') {
          const hasDir = self.quickWakeupDir.x !== 0 || self.quickWakeupDir.y !== 0;
          if (hasDir && self.stateFrame <= 8) {
            self.vel.x = self.quickWakeupDir.x * 11.4;
            self.vel.y = self.quickWakeupDir.y * 7.2;
            if (self.stateFrame % 2 === 0) {
              self.spawnAfterimage(8);
            }
          }
          const cancelFrame = hasDir
            ? QUICK_WAKEUP_DURATION_FRAMES - 2
            : QUICK_WAKEUP_NEUTRAL_DURATION_FRAMES - 2;
          if (!this.roundOver && self.stateFrame >= cancelFrame) {
            if (this.tryConsumeActionInputs(self, enemy, dx, dy, holdingAttack)) {
              break;
            }
          }
          const totalDur = hasDir
            ? QUICK_WAKEUP_DURATION_FRAMES
            : QUICK_WAKEUP_NEUTRAL_DURATION_FRAMES;
          if (self.stateFrame >= totalDur) {
            self.state = 'idle';
            self.stateFrame = 0;
            self.quickWakeupDir = { x: 0, y: 0 };
            if (Math.abs(enemy.pos.x - self.pos.x) > 10) {
              self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
            }
          }
        } else {
          const totalDur =
            self.wakeupKind === 'protected'
              ? WAKEUP_DURATION_FRAMES - 2
              : WAKEUP_DURATION_FRAMES;
          if (!this.roundOver && self.stateFrame >= totalDur - 2) {
            if (this.tryConsumeActionInputs(self, enemy, dx, dy, holdingAttack)) {
              break;
            }
          }
          if (self.stateFrame >= totalDur) {
            self.state = 'idle';
            self.stateFrame = 0;
            if (Math.abs(enemy.pos.x - self.pos.x) > 10) {
              self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
            }
          }
        }
        break;
      }
    }

    self.integratePhysics();
  }

  private executeQuickWakeup(
    self: Fighter,
    enemy: Fighter,
    dx: number,
    dy: number
  ): void {
    const wasProtected = self.knockdownProtected;
    const hasDir = Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15;
    let rollX = 0;
    let rollY = 0;
    if (hasDir) {
      const len = Math.hypot(dx, dy);
      rollX = dx / len;
      rollY = dy / len;
    }

    self.state = 'wakeup';
    self.stateFrame = 0;
    self.wakeupKind = 'quick';
    self.knockdownProtected = false;
    self.quickWakeupDir = { x: rollX, y: rollY };

    if (!wasProtected && !this.infiniteTraining) {
      self.quickWakeupCooldown = QUICK_WAKEUP_COOLDOWN_FRAMES;
    }

    self.invulnFrames = wasProtected ? 30 : QUICK_WAKEUP_INVULN_FRAMES;
    self.invulnFromWakeup = true;
    self.hitShakeFrames = 0;
    self.flashWhiteFrames = 0;
    self.unsubstitutableFrames = 0;
    self.resetProtection();

    if (Math.abs(rollX) > 0.2) {
      self.facing = rollX > 0 ? 1 : -1;
    } else if (Math.abs(enemy.pos.x - self.pos.x) > 8) {
      self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
    }

    self.spawnAfterimage(10);
    sound.playQuickWakeup(hasDir);

    this.events.emit('quick_wakeup', {
      slot: self.slot,
      x: self.pos.x,
      y: self.pos.y,
      dirX: rollX,
      dirY: rollY,
      directional: hasDir,
      fromProtected: wasProtected,
    });
    this.events.emit('callout', {
      text: hasDir ? '翻滚起身!' : '快速起身!',
      subtext: hasDir ? 'QUICK ROLL TECH' : 'QUICK WAKEUP',
      accent: 'cyan',
      slot: self.slot,
    });
  }

  private tryConsumeActionInputs(
    self: Fighter,
    enemy: Fighter,
    dx: number,
    dy: number,
    holdingAttack: boolean
  ): boolean {
    const slot = self.slot;

    const faceSmart = () => {
      if (dx !== 0) {
        self.facing = dx > 0 ? 1 : -1;
      } else if (Math.abs(enemy.pos.x - self.pos.x) > 8) {
        self.facing = enemy.pos.x >= self.pos.x ? 1 : -1;
      }
    };

    if (self.chakraDots >= 4 && this.input.consumeBuffered(slot, 'ultimate')) {
      faceSmart();
      if (self.startAction('ultimate')) {
        this.triggerUltimateFreeze(self);
        return true;
      }
    }

    if (self.skill1Cooldown === 0 && this.input.consumeBuffered(slot, 'skill1')) {
      faceSmart();
      if (self.startAction('skill1')) {
        if (self.def.id === 'drill_breaker') sound.playDrillRev(false);
        else sound.playWhoosh();
        return true;
      }
    }

    if (self.skill2Cooldown === 0 && this.input.consumeBuffered(slot, 'skill2')) {
      faceSmart();
      if (self.startAction('skill2')) {
        sound.playWhoosh();
        return true;
      }
    }

    if (self.scrollCooldown === 0 && this.input.consumeBuffered(slot, 'scroll')) {
      faceSmart();
      if (self.startAction('scroll')) {
        return true;
      }
    }

    if (this.input.consumeBuffered(slot, 'attack') || holdingAttack) {
      this.applySoftComboTracking(self, enemy, dx, dy);
      if (self.startAction('attack1')) {
        sound.playWhoosh();
        return true;
      }
    }

    return false;
  }

  private tryCancelFromAction(
    self: Fighter,
    enemy: Fighter,
    dx: number,
    dy: number,
    holdingAttack: boolean
  ): boolean {
    const act = self.currentAction!;
    const slot = self.slot;
    const isNormal = act.id.startsWith('attack');

    // Ultimate can cancel any Skill (after cancelWindow) or Normal (from frame 3!)
    const canUltCancel =
      act.id !== 'ultimate' &&
      (isNormal ? self.stateFrame >= 3 : self.stateFrame >= (act.cancelWindowStart ?? 14));
    if (canUltCancel && self.chakraDots >= 4 && this.input.consumeBuffered(slot, 'ultimate')) {
      if (dx !== 0) self.facing = dx > 0 ? 1 : -1;
      if (self.startAction('ultimate')) {
        this.triggerUltimateFreeze(self);
        return true;
      }
    }

    if (isNormal && self.stateFrame >= 3) {
      if (self.skill1Cooldown === 0 && this.input.consumeBuffered(slot, 'skill1')) {
        this.applySoftComboTracking(self, enemy, dx, dy);
        if (self.startAction('skill1')) {
          sound.playWhoosh();
          return true;
        }
      }
      if (self.skill2Cooldown === 0 && this.input.consumeBuffered(slot, 'skill2')) {
        this.applySoftComboTracking(self, enemy, dx, dy);
        if (self.startAction('skill2')) {
          sound.playWhoosh();
          return true;
        }
      }
      if (self.scrollCooldown === 0 && this.input.consumeBuffered(slot, 'scroll')) {
        if (self.startAction('scroll')) {
          return true;
        }
      }

      // Smooth 1A->2A->3A->4A->5A chaining via buffered tap OR holding Attack button!
      if (
        act.nextComboAction &&
        act.cancelWindowStart &&
        self.stateFrame >= act.cancelWindowStart &&
        (this.input.consumeBuffered(slot, 'attack') || holdingAttack)
      ) {
        this.applySoftComboTracking(self, enemy, dx, dy);
        if (self.startAction(act.nextComboAction)) {
          sound.playWhoosh();
          return true;
        }
      }
    }

    return false;
  }

  private executeSecretScrollEffect(self: Fighter): void {
    switch (self.scrollId) {
      case 'super_armor':
        self.superArmorFrames = 4 * 60;
        sound.playChakraGain();
        this.events.emit('callout', {
          text: '秘卷·霸体!',
          subtext: '4.0s SUPER ARMOR',
          accent: 'yellow',
          slot: self.slot,
        });
        break;
      case 'chakra_charge':
        if (self.addChakraDots(1)) {
          sound.playChakraGain();
          this.events.emit('chakra_gain', {
            slot: self.slot,
            dots: self.chakraDots,
            reason: 'scroll',
          });
        }
        this.events.emit('callout', {
          text: '秘卷·查克拉!',
          subtext: '+1 奥义点',
          accent: 'cyan',
          slot: self.slot,
        });
        break;
      case 'earth_slam': {
        const castGroup = this.nextProjectileCastGroup++;
        const proj = spawnProjectilesForSpec(
          self.slot,
          castGroup,
          self.pos,
          self.facing,
          {
            spawnFrame: 5,
            kind: 'earth_tremor',
            offsetX: 0,
            offsetZ: 0,
          },
          this.allocProjectileId
        );
        this.projectiles.push(...proj);
        sound.playHit(true);
        this.events.emit('callout', {
          text: '土遁·地动!',
          subtext: 'OTG SHOCKWAVE',
          accent: 'yellow',
          slot: self.slot,
        });
        break;
      }
    }
  }

  private triggerUltimateFreeze(caster: Fighter): void {
    this.ultimateFreezeFrames = 26;
    this.ultimateCasterSlot = caster.slot;
    sound.playUltimateActivate();
    this.events.emit('ultimate_cast', {
      slot: caster.slot,
      fighterId: caster.def.id,
      fighterName: caster.def.codename,
      skillName: caster.def.ultimateName,
      quote: caster.def.ultimateQuote,
      cutinImage: caster.def.assets.portraitUrl,
    });
  }

  private resolveBodyPushbox(): void {
    const [a, b] = this.fighters;
    if (a.pos.z > 40 || b.pos.z > 40) return;
    if (a.state === 'substitute' || b.state === 'substitute') return;
    if (a.invulnFrames > 0 || b.invulnFrames > 0) return;
    if (Math.abs(a.pos.y - b.pos.y) > 28) return;

    const minDistX = 58;
    const dx = b.pos.x - a.pos.x;
    if (Math.abs(dx) < minDistX) {
      const sign = dx === 0 ? (a.slot === 0 ? 1 : -1) : dx > 0 ? 1 : -1;
      const overlap = minDistX - Math.abs(dx);
      const half = overlap * 0.5;

      const oldAx = a.pos.x;
      const oldBx = b.pos.x;
      a.pos.x -= sign * half;
      b.pos.x += sign * half;
      clampStagePosition(a.pos);
      clampStagePosition(b.pos);

      // If one fighter hit a wall, cleanly shift the other fighter the remaining overlap so zero bounce jitter!
      const rem = minDistX - Math.abs(b.pos.x - a.pos.x);
      if (rem > 0.01) {
        if (Math.abs(b.pos.x - oldBx) < half - 0.1) {
          a.pos.x -= sign * rem;
        } else if (Math.abs(a.pos.x - oldAx) < half - 0.1) {
          b.pos.x += sign * rem;
        }
        clampStagePosition(a.pos);
        clampStagePosition(b.pos);
      }
    }
  }

  private checkMeleeHits(attacker: Fighter, defender: Fighter): void {
    if (this.roundOver) return;
    if (attacker.state !== 'action' || !attacker.currentAction) return;
    if (defender.invulnFrames > 0 || defender.state === 'wakeup' || defender.state === 'ko') {
      return;
    }

    const act = attacker.currentAction;
    const hurtbox = defender.getHurtbox();

    act.hitboxes.forEach((hb, idx) => {
      if (attacker.stateFrame < hb.startFrame || attacker.stateFrame > hb.endFrame) return;

      const prevHitFrame = attacker.hitRegistry.get(idx);
      if (prevHitFrame !== undefined) {
        if (!hb.rehitInterval || attacker.stateFrame - prevHitFrame < hb.rehitInterval) {
          return;
        }
      }

      if (defender.state === 'knockdown') {
        if (!hb.canHitGrounded) return;
        if (
          act.id !== 'ultimate' &&
          defender.stateFrame < KNOCKDOWN_LANDING_GRACE_FRAMES
        ) {
          return;
        }
      }

      const atkBox: Box3D = {
        x: attacker.pos.x + hb.offsetX * attacker.facing,
        y: attacker.pos.y,
        z: attacker.pos.z + hb.offsetZ,
        halfW: hb.halfW,
        halfY: hb.halfY,
        height: hb.height,
      };

      if (boxesOverlap3D(atkBox, hurtbox)) {
        attacker.hitRegistry.set(idx, attacker.stateFrame);

        if (act.grantsChakraDotOnHit && !attacker.actionGrantedDot) {
          const groupKey = `${attacker.slot}:${attacker.currentActionCastId}`;
          attacker.actionGrantedDot = true;
          if (!this.grantedProjectileCastGroups.has(groupKey)) {
            this.grantedProjectileCastGroups.add(groupKey);
            if (attacker.addChakraDots(1)) {
              sound.playChakraGain();
              this.events.emit('chakra_gain', {
                slot: attacker.slot,
                dots: attacker.chakraDots,
                reason: 'skill_hit',
              });
            }
          }
        }

        this.applyHit(attacker, defender, hb, act.id === 'ultimate');
      }
    });
  }

  private updateAndCheckProjectiles(): void {
    const alive: ActiveProjectile[] = [];

    for (const p of this.projectiles) {
      const stillActive = tickProjectile(p);
      if (!stillActive) continue;

      if (p.kind === 'canele_bomb' && p.age === p.activeStartAge) {
        sound.playCaramelPop();
      } else if (p.kind === 'hexa_funnels' && p.age === p.activeStartAge && p.delayedVel?.y === 0) {
        sound.playWhoosh();
      }

      const attacker = this.fighters[p.ownerSlot];
      const defender = this.fighters[p.ownerSlot === 0 ? 1 : 0];
      let consumed = false;
      const groupKey = `${p.ownerSlot}:${p.castGroupId}`;
      const blockedByCastGroupHit =
        Boolean(p.singleHitPerCastGroup) && this.hitProjectileCastGroups.has(groupKey);
      const reachedMaxHits =
        p.maxHits !== undefined && (p.hitsDealt ?? 0) >= p.maxHits;

      if (
        !this.roundOver &&
        !blockedByCastGroupHit &&
        !reachedMaxHits &&
        p.age >= (p.activeStartAge ?? 0) &&
        defender.invulnFrames === 0 &&
        defender.state !== 'wakeup' &&
        defender.state !== 'ko' &&
        (p.lastHitFrame < 0 || p.age - p.lastHitFrame >= p.rehitInterval) &&
        (defender.state !== 'knockdown' ||
          (p.canHitGrounded &&
            (Boolean(p.ignoreProtectionScaling) ||
              defender.stateFrame >= KNOCKDOWN_LANDING_GRACE_FRAMES)))
      ) {
        const pBox = getProjectileBox(p);
        const hurtbox = defender.getHurtbox();
        if (boxesOverlap3D(pBox, hurtbox)) {
          p.lastHitFrame = p.age;
          p.hitsDealt = (p.hitsDealt ?? 0) + 1;
          if (p.singleHitPerCastGroup) {
            this.hitProjectileCastGroups.add(groupKey);
          }

          if (p.grantsChakraDot && !this.grantedProjectileCastGroups.has(groupKey)) {
            this.grantedProjectileCastGroups.add(groupKey);
            if (attacker.addChakraDots(1)) {
              sound.playChakraGain();
              this.events.emit('chakra_gain', {
                slot: attacker.slot,
                dots: attacker.chakraDots,
                reason: 'skill_hit',
              });
            }
          }

          // Omni-directional blasts push away from epicenter; returning silver saucer pulls enemy back in!
          const pushDir: 1 | -1 =
            p.kind === 'ghost_screech' ||
            p.kind === 'canele_bomb' ||
            p.kind === 'coffee_splash' ||
            p.kind === 'tarot_moon' ||
            p.kind === 'tarot_tower' ||
            p.kind === 'white_night_sun'
              ? defender.pos.x >= p.pos.x
                ? 1
                : -1
              : p.kind === 'silver_saucer' && p.age >= 25
              ? (-p.facing as 1 | -1)
              : p.facing;

          this.applyHit(
            attacker,
            defender,
            {
              startFrame: 0,
              endFrame: 1,
              offsetX: 0,
              offsetZ: 0,
              halfW: p.halfW,
              halfY: p.halfY,
              height: p.height,
              damage: p.damage,
              hitstunFrames: p.hitstunFrames,
              hitstopFrames: p.hitstopFrames,
              pushVx: p.pushVx,
              launchVz: p.launchVz,
              knockdown: p.knockdown,
              canHitGrounded: p.canHitGrounded,
              ignoreProtectionScaling: p.ignoreProtectionScaling,
            },
            Boolean(p.ignoreProtectionScaling),
            pushDir
          );

          if (!p.piercing || (p.maxHits !== undefined && p.hitsDealt >= p.maxHits)) {
            consumed = true;
          }
        }
      }

      if (!consumed) {
        alive.push(p);
      }
    }

    this.projectiles = alive;
  }

  private applyHit(
    attacker: Fighter,
    defender: Fighter,
    hb: HitboxSpec,
    isUltimate: boolean,
    overridePushDir?: 1 | -1
  ): void {
    const pushDir = overridePushDir ?? attacker.facing;
    const isCounter = defender.state === 'action';
    const isOtg = defender.state === 'knockdown' && Boolean(hb.canHitGrounded);

    const prevProt = defender.protectionLevel;
    const protSnap = defender.getProtectionSnapshot();
    const scale = hb.ignoreProtectionScaling ? 1.0 : protSnap.damageScale;
    const counterBonus = isCounter ? 1.12 : 1.0;
    const finalDamage = Math.max(4, Math.round(hb.damage * scale * counterBonus));

    defender.hp = Math.max(0, defender.hp - finalDamage);
    defender.trailHoldFrames = 24;
    defender.flashWhiteFrames = 5;
    defender.hitShakeFrames = Math.max(4, hb.hitstopFrames + 2);

    defender.comboHitsTaken++;
    defender.comboDamageTaken += finalDamage;
    if (isOtg) {
      defender.otgPickupCount++;
      defender.knockdownProtected = false;
    }
    if (isOtg || defender.wasOtgThisAirborne) {
      defender.wasOtgThisAirborne = true;
      defender.otgDamageTaken += finalDamage;
    }
    if (isUltimate) {
      defender.ultimateHoldFrames = Math.max(defender.ultimateHoldFrames, 14);
    }

    const updatedProt = defender.getProtectionSnapshot();
    defender.protectionLevel = updatedProt.level;
    if (updatedProt.level !== prevProt) {
      this.events.emit('protection_change', {
        slot: defender.slot,
        level: updatedProt.level,
      });
    }

    attacker.activeComboCount++;
    attacker.activeComboDamage += finalDamage;
    attacker.comboDisplayTimer = 95;

    this.hitstopFrames = Math.max(this.hitstopFrames, hb.hitstopFrames);
    sound.playHit(hb.damage >= 45 || hb.launchVz > 0 || Boolean(hb.knockdown));

    const hasSuperArmor = defender.superArmorFrames > 0 && !isUltimate;

    if (!hasSuperArmor) {
      defender.currentAction = null;
      defender.facing = -pushDir as 1 | -1;
      if (hb.unsubstitutable) {
        defender.unsubstitutableFrames = Math.max(defender.unsubstitutableFrames, 20);
      }

      let effectiveKnockdown = hb.knockdown ?? (isUltimate ? 'hard' : null);
      if (
        !effectiveKnockdown &&
        hb.launchVz === 0 &&
        defender.pos.z <= 0 &&
        !isOtg
      ) {
        defender.groundHitstunHits++;
        // Anti-infinite standing protection: 5th consecutive grounded hit or Red Prot forces knockdown!
        if (defender.groundHitstunHits >= 5 || updatedProt.level === 'red') {
          effectiveKnockdown = 'soft';
          defender.groundHitstunHits = 0;
        }
      } else {
        defender.groundHitstunHits = 0;
      }

      const launchScale = hb.ignoreProtectionScaling ? 1.0 : updatedProt.launchScale;

      if (effectiveKnockdown !== null) {
        defender.state = 'launched';
        defender.stateFrame = 0;
        defender.pendingKnockdown =
          defender.pendingKnockdown === 'hard' || effectiveKnockdown === 'hard'
            ? 'hard'
            : 'soft';
        const minPush = effectiveKnockdown === 'hard' ? 5.6 : 4.6;
        defender.vel.x = Math.max(Math.abs(hb.pushVx), minPush) * pushDir;
        const baseVz =
          hb.launchVz > 0
            ? hb.ignoreProtectionScaling
              ? hb.launchVz
              : Math.min(hb.launchVz, effectiveKnockdown === 'hard' ? 7.4 : 7.8)
            : effectiveKnockdown === 'hard'
            ? 5.2
            : 4.5;
        defender.vel.z = Math.max(3.4, baseVz * launchScale);
        if (defender.pos.z <= 0) defender.pos.z = 2;
      } else if (hb.launchVz > 0 || defender.pos.z > 0 || isOtg) {
        defender.state = 'launched';
        defender.stateFrame = 0;
        if (isOtg) {
          defender.pendingKnockdown = 'soft';
        }
        defender.vel.x = hb.pushVx * pushDir;
        const rawVz = hb.launchVz > 0 ? hb.launchVz : 5.8;
        const minVz = hb.ignoreProtectionScaling
          ? 5.0
          : updatedProt.level === 'red'
          ? 2.4
          : updatedProt.level === 'yellow'
          ? 3.4
          : 4.2;
        defender.vel.z = Math.max(minVz, rawVz * launchScale);
        if (defender.pos.z <= 0) defender.pos.z = 2;
      } else {
        defender.state = 'hitstun';
        defender.stateFrame = 0;
        defender.hitstunDuration = hb.hitstunFrames;
        defender.vel.x = hb.pushVx * pushDir;
      }
    }

    this.events.emit('hit', {
      attackerSlot: attacker.slot,
      defenderSlot: defender.slot,
      damage: finalDamage,
      comboHits: attacker.activeComboCount,
      isCounter,
      isOtg,
      isUltimate,
      x: defender.pos.x,
      y: defender.pos.y,
      z: defender.pos.z + 65,
    });

    if (isCounter && attacker.activeComboCount === 1) {
      this.events.emit('callout', {
        text: 'COUNTER!',
        subtext: '破招先手!',
        accent: 'red',
        slot: attacker.slot,
      });
    } else if (isOtg) {
      this.events.emit('callout', {
        text: '扫地追击!',
        subtext: 'OTG PICKUP',
        accent: 'yellow',
        slot: attacker.slot,
      });
    }

    if (defender.hp <= 0) {
      if (this.mode === 'training') {
        defender.hp = defender.def.maxHp;
        defender.trailHp = defender.def.maxHp;
      } else if (
        defender.def.id === 'shanghai_salaryman' &&
        !defender.immortalUsedThisRound
      ) {
        // 老不死专属被动：每回合一次「拒绝下班·锁血续命」!
        defender.immortalUsedThisRound = true;
        defender.hp = 120;
        defender.trailHp = 120;
        defender.invulnFrames = 34;
        defender.invulnFromWakeup = false;
        defender.knockdownProtected = false;
        defender.ultimateHoldFrames = 0;
        defender.superArmorFrames = 90;
        defender.state = 'idle';
        defender.stateFrame = 0;
        defender.currentAction = null;
        defender.vel = { x: -pushDir * 5.0, y: 0, z: 0 };
        defender.pos.z = 0;
        defender.resetProtection();
        sound.playImmortalPunchCard();
        this.events.emit('heal', {
          slot: defender.slot,
          amount: 120,
          x: defender.pos.x,
          y: defender.pos.y,
          z: 86,
          isRevive: true,
        });
        this.events.emit('callout', {
          text: '老不死发动!!',
          subtext: '还能再加一小时! +120 HP',
          accent: 'yellow',
          slot: defender.slot,
        });
      } else {
        this.triggerKO(attacker, defender, isUltimate);
      }
    }
  }

  private triggerKO(winner: Fighter, loser: Fighter, byUltimate: boolean): void {
    this.roundOver = true;
    this.winnerSlot = winner.slot;
    this.koSlowmoFrames = 48;
    loser.state = 'ko';
    loser.stateFrame = 0;
    loser.vel.x = -loser.facing * 9.5;
    loser.vel.z = 10.5;

    sound.playKO();
    const koPayload: CombatEvents['ko'] = {
      winnerSlot: winner.slot,
      loserSlot: loser.slot,
      byUltimate,
      winnerName: winner.def.codename,
      finishTitle: winner.def.ultimateName,
      finishQuote: winner.def.finishQuote,
      finishImage: winner.def.assets.ultimateSplashUrl,
    };
    this.lastKoEvent = koPayload;
    this.events.emit('ko', koPayload);
  }

  private resolveTimeOver(): void {
    this.roundOver = true;
    const r0 = this.fighters[0].hp / this.fighters[0].def.maxHp;
    const r1 = this.fighters[1].hp / this.fighters[1].def.maxHp;
    if (Math.abs(r0 - r1) < 0.001) {
      this.winnerSlot = 'draw';
      this.events.emit('callout', {
        text: 'TIME UP · DRAW',
        subtext: '平局!',
        accent: 'yellow',
        slot: 0,
      });
    } else {
      const win = r0 > r1 ? this.fighters[0] : this.fighters[1];
      const lose = r0 > r1 ? this.fighters[1] : this.fighters[0];
      this.winnerSlot = win.slot;
      const koPayload: CombatEvents['ko'] = {
        winnerSlot: win.slot,
        loserSlot: lose.slot,
        byUltimate: false,
        winnerName: win.def.codename,
        finishTitle: 'TIME OVER 判定胜!',
        finishQuote: win.def.finishQuote,
        finishImage: win.def.assets.ultimateSplashUrl,
      };
      this.lastKoEvent = koPayload;
      this.events.emit('ko', koPayload);
    }
  }
}
