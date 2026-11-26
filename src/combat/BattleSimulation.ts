import { Box3D, boxesOverlap3D } from '../core/Collision3D';
import { EventBus } from '../core/EventBus';
import { InputManager } from '../core/InputManager';
import { sound } from '../core/SoundSynth';
import {
  clampStagePosition,
  LANE_CENTER_Y,
  STAGE_WIDTH,
} from '../core/Space25D';
import { AIDifficulty, DuelAI } from '../ai/DuelAI';
import {
  Fighter,
  KNOCKDOWN_DURATION_FRAMES,
  SUBSTITUTE_COOLDOWN_FRAMES,
  SUBSTITUTE_INVULN_FRAMES,
  WAKEUP_INVULN_FRAMES,
} from './Fighter';
import {
  ActiveProjectile,
  getProjectileBox,
  spawnProjectilesForSpec,
  tickProjectile,
} from './Projectile';
import { FIGHTER_ROSTER } from '../fighters/roster';
import { HitboxSpec, SecretScrollId } from './types';

export type BattleMode = 'pve' | 'pvp' | 'training';

export interface DecoyEffect {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  kind: 'wood_log' | 'grey_plush' | 'canele_plate';
}

export interface BattleConfig {
  mode: BattleMode;
  p1FighterId: string;
  p2FighterId: string;
  p1Scroll: SecretScrollId;
  p2Scroll: SecretScrollId;
  aiDifficulty: AIDifficulty;
}

export class BattleSimulation {
  public readonly events = new EventBus();
  public fighters: [Fighter, Fighter];
  public projectiles: ActiveProjectile[] = [];
  public decoys: DecoyEffect[] = [];

  public mode: BattleMode;
  public ai: DuelAI;
  public infiniteTraining = false;

  public frameCount = 0;
  public roundTimerFrames = 60 * 60;
  public hitstopFrames = 0;
  public ultimateFreezeFrames = 0;
  public ultimateCasterSlot: 0 | 1 | null = null;
  public koSlowmoFrames = 0;
  public roundOver = false;
  public winnerSlot: 0 | 1 | 'draw' | null = null;

  private grantedProjectileCastGroups = new Set<string>();
  private nextProjectileCastGroup = 1;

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
    this.frameCount = 0;
    this.roundTimerFrames = 60 * 60;
    this.hitstopFrames = 0;
    this.ultimateFreezeFrames = 0;
    this.ultimateCasterSlot = null;
    this.koSlowmoFrames = 0;
    this.roundOver = false;
    this.winnerSlot = null;
    this.input.clearBuffer(0);
    this.input.clearBuffer(1);
  }

  public tick(): void {
    if (this.koSlowmoFrames > 0) {
      this.koSlowmoFrames--;
      if (this.koSlowmoFrames % 3 !== 0) return;
    }

    if (this.ultimateFreezeFrames > 0) {
      this.ultimateFreezeFrames--;
      return;
    }

    const aiCmd =
      this.mode === 'pve'
        ? this.ai.decide(this.fighters[1], this.fighters[0])
        : this.mode === 'training'
        ? { dx: 0, dy: 0, press: [] }
        : undefined;

    const in0 = this.input.tickSlot(0);
    const in1 = this.input.tickSlot(1, aiCmd);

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

        if (act.id === 'scroll' && self.stateFrame === 5) {
          this.executeSecretScrollEffect(self);
        }

        // Spawn Projectiles (including 米老鼠's 鬼叫 & 凛凛's 银盘/可露丽爆弹!)
        if (act.spawns) {
          for (const sp of act.spawns) {
            if (sp.spawnFrame === self.stateFrame) {
              const castGroup = self.currentActionCastId;
              const spawned = spawnProjectilesForSpec(
                self.slot,
                castGroup,
                self.pos,
                self.facing,
                sp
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

          if (self.otgDamageTaken >= self.def.maxHp * 0.18) {
            self.state = 'wakeup';
            self.stateFrame = 0;
            self.invulnFrames = WAKEUP_INVULN_FRAMES;
            self.resetProtection();
            this.events.emit('callout', {
              text: '扫地保护!',
              subtext: 'FORCED WAKEUP',
              accent: 'yellow',
              slot: self.slot,
            });
          } else {
            self.state = 'knockdown';
            self.stateFrame = 0;
          }
        }
        break;
      }

      case 'knockdown': {
        if (self.stateFrame >= KNOCKDOWN_DURATION_FRAMES) {
          self.state = 'wakeup';
          self.stateFrame = 0;
          self.invulnFrames = WAKEUP_INVULN_FRAMES;
          self.resetProtection();
        }
        break;
      }

      case 'wakeup': {
        if (self.stateFrame >= 14) {
          self.state = 'idle';
          self.stateFrame = 0;
        }
        break;
      }
    }

    self.integratePhysics();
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
        const proj = spawnProjectilesForSpec(self.slot, castGroup, self.pos, self.facing, {
          spawnFrame: 5,
          kind: 'earth_tremor',
          offsetX: 0,
          offsetZ: 0,
        });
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

      if (defender.state === 'knockdown' && !hb.canHitGrounded) {
        return;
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
      }

      const attacker = this.fighters[p.ownerSlot];
      const defender = this.fighters[p.ownerSlot === 0 ? 1 : 0];
      let consumed = false;

      if (
        !this.roundOver &&
        p.age >= (p.activeStartAge ?? 0) &&
        defender.invulnFrames === 0 &&
        defender.state !== 'wakeup' &&
        defender.state !== 'ko' &&
        p.age - p.lastHitFrame >= p.rehitInterval &&
        (defender.state !== 'knockdown' || p.canHitGrounded)
      ) {
        const pBox = getProjectileBox(p);
        const hurtbox = defender.getHurtbox();
        if (boxesOverlap3D(pBox, hurtbox)) {
          p.lastHitFrame = p.age;

          const groupKey = `${p.ownerSlot}:${p.castGroupId}`;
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
            p.kind === 'ghost_screech' || p.kind === 'canele_bomb'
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
              canHitGrounded: p.canHitGrounded,
              ignoreProtectionScaling: p.ignoreProtectionScaling,
            },
            Boolean(p.ignoreProtectionScaling),
            pushDir
          );

          if (!p.piercing) {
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
    if (isOtg || defender.wasOtgThisAirborne) {
      defender.wasOtgThisAirborne = true;
      defender.otgDamageTaken += finalDamage;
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
    sound.playHit(hb.damage >= 45 || hb.launchVz > 0);

    const hasSuperArmor = defender.superArmorFrames > 0 && !isUltimate;

    if (!hasSuperArmor) {
      defender.currentAction = null;
      defender.facing = -pushDir as 1 | -1;
      if (hb.unsubstitutable) {
        defender.unsubstitutableFrames = Math.max(defender.unsubstitutableFrames, 20);
      }

      if (hb.launchVz > 0 || defender.pos.z > 0 || isOtg) {
        defender.state = 'launched';
        defender.stateFrame = 0;
        const launchScale =
          updatedProt.level === 'red' ? 0.62 : updatedProt.level === 'yellow' ? 0.82 : 1.0;
        defender.vel.x = hb.pushVx * pushDir;
        defender.vel.z = Math.max(4.5, (hb.launchVz || 7.2) * launchScale);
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
    this.events.emit('ko', {
      winnerSlot: winner.slot,
      loserSlot: loser.slot,
      byUltimate,
      winnerName: winner.def.codename,
      finishTitle: winner.def.ultimateName,
      finishQuote: winner.def.finishQuote,
      finishImage: winner.def.assets.ultimateSplashUrl,
    });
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
      this.events.emit('ko', {
        winnerSlot: win.slot,
        loserSlot: lose.slot,
        byUltimate: false,
        winnerName: win.def.codename,
        finishTitle: 'TIME OVER 判定胜!',
        finishQuote: win.def.finishQuote,
        finishImage: win.def.assets.ultimateSplashUrl,
      });
    }
  }
}
