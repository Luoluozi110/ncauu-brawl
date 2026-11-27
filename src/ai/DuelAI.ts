import { ActionButton } from '../core/InputManager';
import { LANE_MAX_Y, LANE_MIN_Y, STAGE_MAX_X, STAGE_MIN_X } from '../core/Space25D';
import { Fighter } from '../combat/Fighter';

export type AIDifficulty = 'easy' | 'normal' | 'master';

interface AIProfile {
  decisionMinFrames: number;
  decisionMaxFrames: number;
  idlePauseChance: number;
  subCheckInterval: number;
  subMinHits: number;
  subDamageRatio: number;
  subChance: number;
  quickWakeupChance: number;
  quickWakeupRollChance: number;
  comboContinueChance: number;
  comboRespectRedProt: boolean;
  comboCancelUltChance: number;
  skill1Chance: number;
  skill2Chance: number;
  meleeChance: number;
  ultimateChance: number;
  scrollChance: number;
  retreatOnInvulnChance: number;
  moveSpeedScale: number;
}

const AI_PROFILES: Record<AIDifficulty, AIProfile> = {
  easy: {
    decisionMinFrames: 24,
    decisionMaxFrames: 34,
    idlePauseChance: 0.24,
    subCheckInterval: 18,
    subMinHits: 4,
    subDamageRatio: 0.22,
    subChance: 0.16,
    quickWakeupChance: 0.25,
    quickWakeupRollChance: 0.3,
    comboContinueChance: 0.58,
    comboRespectRedProt: false,
    comboCancelUltChance: 0,
    skill1Chance: 0.38,
    skill2Chance: 0.35,
    meleeChance: 0.58,
    ultimateChance: 0.16,
    scrollChance: 0.06,
    retreatOnInvulnChance: 0.35,
    moveSpeedScale: 0.78,
  },
  normal: {
    decisionMinFrames: 16,
    decisionMaxFrames: 24,
    idlePauseChance: 0.12,
    subCheckInterval: 14,
    subMinHits: 4,
    subDamageRatio: 0.18,
    subChance: 0.28,
    quickWakeupChance: 0.6,
    quickWakeupRollChance: 0.65,
    comboContinueChance: 0.78,
    comboRespectRedProt: true,
    comboCancelUltChance: 0.28,
    skill1Chance: 0.56,
    skill2Chance: 0.52,
    meleeChance: 0.72,
    ultimateChance: 0.22,
    scrollChance: 0.09,
    retreatOnInvulnChance: 0.65,
    moveSpeedScale: 0.88,
  },
  master: {
    decisionMinFrames: 10,
    decisionMaxFrames: 15,
    idlePauseChance: 0.04,
    subCheckInterval: 10,
    subMinHits: 3,
    subDamageRatio: 0.15,
    subChance: 0.38,
    quickWakeupChance: 0.86,
    quickWakeupRollChance: 0.88,
    comboContinueChance: 0.92,
    comboRespectRedProt: true,
    comboCancelUltChance: 0.65,
    skill1Chance: 0.78,
    skill2Chance: 0.74,
    meleeChance: 0.88,
    ultimateChance: 0.3,
    scrollChance: 0.12,
    retreatOnInvulnChance: 0.9,
    moveSpeedScale: 0.96,
  },
};

export class DuelAI {
  private decisionCooldown = 0;
  private subCheckTimer = 0;
  private lastComboDecisionCastId = -1;
  private lastWakeupKnockdownId = -1;
  private strafeDirY: -1 | 0 | 1 = 1;
  private cachedMove: { dx: number; dy: number } = { dx: 0, dy: 0 };

  constructor(public difficulty: AIDifficulty = 'normal') {}

  private rollDecisionCooldown(profile: AIProfile): number {
    const span = profile.decisionMaxFrames - profile.decisionMinFrames;
    return profile.decisionMinFrames + Math.floor(Math.random() * (span + 1));
  }

  public decide(
    self: Fighter,
    enemy: Fighter
  ): { dx: number; dy: number; press: ActionButton[] } {
    const press: ActionButton[] = [];

    if (self.state === 'ko' || enemy.state === 'ko') {
      return { dx: 0, dy: 0, press };
    }

    if (self.knockdownInstanceId === 0) {
      this.lastWakeupKnockdownId = -1;
    }

    const profile = AI_PROFILES[this.difficulty];

    // 1. Human-paced Substitution Jutsu Logic (throttled reaction check, no frame-1 instant sub!)
    if (self.canSubstitute()) {
      const takingHeavyCombo =
        self.comboHitsTaken >= profile.subMinHits ||
        self.comboDamageTaken > self.def.maxHp * profile.subDamageRatio;
      if (takingHeavyCombo) {
        if (this.subCheckTimer > 0) {
          this.subCheckTimer--;
        } else {
          this.subCheckTimer = profile.subCheckInterval;
          if (Math.random() < profile.subChance) {
            press.push('substitute');
            this.decisionCooldown = Math.max(this.decisionCooldown, 10);
            return { dx: 0, dy: 0, press };
          }
        }
      } else {
        // Give the player a short window once combo threshold is reached
        this.subCheckTimer = Math.floor(profile.subCheckInterval * 0.6);
      }
    } else {
      this.subCheckTimer = Math.floor(profile.subCheckInterval * 0.6);
    }

    // 1.5 Quick Wakeup / Directional Roll Recovery (rolled once per knockdown instance!)
    if (
      self.canQuickWakeup() &&
      self.knockdownInstanceId !== this.lastWakeupKnockdownId
    ) {
      this.lastWakeupKnockdownId = self.knockdownInstanceId;
      const chance = self.knockdownProtected
        ? Math.min(0.95, profile.quickWakeupChance + 0.24)
        : profile.quickWakeupChance;
      if (Math.random() < chance) {
        press.push('attack');
        let rollX = 0;
        let rollY = 0;
        if (Math.random() < profile.quickWakeupRollChance) {
          const toEnemyX = enemy.pos.x >= self.pos.x ? 1 : -1;
          const nearLeftCorner = self.pos.x < STAGE_MIN_X + 190;
          const nearRightCorner = self.pos.x > STAGE_MAX_X - 190;
          if (nearLeftCorner) rollX = 1;
          else if (nearRightCorner) rollX = -1;
          else rollX = -toEnemyX;

          rollY = self.pos.y > (LANE_MIN_Y + LANE_MAX_Y) * 0.5 ? -0.75 : 0.75;
        }
        this.decisionCooldown = Math.max(this.decisionCooldown, 8);
        return { dx: rollX, dy: rollY, press };
      }
    }

    const distX = enemy.pos.x - self.pos.x;
    const absX = Math.abs(distX);
    const distY = enemy.pos.y - self.pos.y;
    const absY = Math.abs(distY);
    const dirToEnemyX = distX >= 0 ? 1 : -1;

    // Continue combo string (rolled ONCE per action cast so difficulty drop rate is accurate!)
    if (self.state === 'action' && self.currentAction) {
      const act = self.currentAction;
      const cancelFrame = act.cancelWindowStart ?? 10;
      if (
        self.stateFrame >= cancelFrame &&
        self.currentActionCastId !== this.lastComboDecisionCastId
      ) {
        this.lastComboDecisionCastId = self.currentActionCastId;
        const canContinueAgainstProt =
          !profile.comboRespectRedProt || enemy.protectionLevel !== 'red';

        if (
          act.nextComboAction &&
          absX < 145 &&
          absY < 58 &&
          canContinueAgainstProt &&
          Math.random() < profile.comboContinueChance
        ) {
          press.push('attack');
        } else if (
          act.id === 'attack3' &&
          self.chakraDots >= 4 &&
          enemy.subCooldown > 180 &&
          Math.random() < profile.comboCancelUltChance
        ) {
          press.push('ultimate');
        }
      }
      return { dx: dirToEnemyX * profile.moveSpeedScale, dy: 0, press };
    }

    if (this.decisionCooldown > 0) {
      this.decisionCooldown--;
      return { ...this.cachedMove, press };
    }

    this.decisionCooldown = this.rollDecisionCooldown(profile);

    // Occasional brief hesitation/spacing pause so players have clear openings
    if (Math.random() < profile.idlePauseChance) {
      this.cachedMove = { dx: 0, dy: 0 };
      return { ...this.cachedMove, press };
    }

    // 2. Respect Red Protection / Knockdown Protection / Invuln (scaled by difficulty)
    if (
      (enemy.protectionLevel === 'red' ||
        enemy.knockdownProtected ||
        enemy.invulnFrames > 8) &&
      Math.random() < profile.retreatOnInvulnChance
    ) {
      this.cachedMove = {
        dx: -dirToEnemyX * 0.8 * profile.moveSpeedScale,
        dy:
          (self.pos.y > (LANE_MIN_Y + LANE_MAX_Y) * 0.5 ? -0.85 : 0.85) *
          profile.moveSpeedScale,
      };
      return { ...this.cachedMove, press };
    }

    // 3. Ultimate Finisher Check
    if (
      self.chakraDots >= 4 &&
      absX < 275 &&
      absY < 82 &&
      enemy.invulnFrames === 0 &&
      (enemy.hp < enemy.def.maxHp * 0.4 || enemy.subCooldown > 200) &&
      Math.random() < profile.ultimateChance
    ) {
      press.push('ultimate');
      return { dx: dirToEnemyX, dy: 0, press };
    }

    // 4. Secret Scroll Usage
    if (self.scrollCooldown === 0 && Math.random() < profile.scrollChance) {
      if (self.scrollId === 'chakra_charge' && self.chakraDots < 4 && absX > 260) {
        press.push('scroll');
        return { dx: 0, dy: 0, press };
      }
      if (self.scrollId === 'earth_slam' && absX < 155 && absY < 80) {
        press.push('scroll');
        return { dx: 0, dy: 0, press };
      }
      if (self.scrollId === 'super_armor' && absX < 230) {
        press.push('scroll');
      }
    }

    // 5. Skill 2 Logic:
    // 米老鼠 uses「鬼叫」at close-mid range, 凛凛 uses「焦糖瞬步斩」at mid-close gap-close range,
    // 钻头 uses「钻地袭」at mid-long Y-axis range, 猪猪糖 uses Star Fan at close-long range
    const isScreech = self.def.id === 'balloon_brawler';
    const isFlashStep = self.def.id === 'canele_duelist';
    const isDrillBurrow = self.def.id === 'drill_breaker';
    const isVisorBeam = self.def.id === 'qiyan_mecha';
    const isCoffeeHeal = self.def.id === 'shanghai_salaryman';
    const isTarotDraw = self.def.id === 'tarot_mystic';
    const isWhiteNight = self.def.id === 'shawshank_citrus';
    const isBandEncore = self.def.id === 'band_poet';
    const isBerryTornado = self.def.id === 'berry_striker';
    const isShutterSnap = self.def.id === 'sago_shutter';
    const isDriftSurge = self.def.id === 'auto_secretary';
    if (self.skill2Cooldown === 0 && enemy.invulnFrames === 0) {
      if (
        isDriftSurge &&
        absX < 315 &&
        absY < 88 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isShutterSnap &&
        absX < 365 &&
        absY < 92 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isBerryTornado &&
        absX < 285 &&
        absY < 88 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isBandEncore &&
        absX < 295 &&
        absY < 88 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isWhiteNight &&
        absX < 310 &&
        absY < 86 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isTarotDraw &&
        ((self.tarotCycleIndex % 3 === 1 && absX < 175 && absY < 90) ||
          (self.tarotCycleIndex % 3 !== 1 && absX < 410 && absY < 95)) &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isScreech &&
        absX < 155 &&
        absY < 80 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isCoffeeHeal &&
        ((absX < 165 && absY < 86) || (self.hp < self.def.maxHp * 0.65 && absX < 300)) &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isFlashStep &&
        absX < 285 &&
        absY < 68 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isDrillBurrow &&
        absX < 380 &&
        absY < 92 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        isVisorBeam &&
        absX < 340 &&
        absY < 62 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (
        !isScreech &&
        !isCoffeeHeal &&
        !isFlashStep &&
        !isDrillBurrow &&
        !isVisorBeam &&
        !isTarotDraw &&
        !isWhiteNight &&
        !isBandEncore &&
        !isBerryTornado &&
        !isShutterSnap &&
        !isDriftSurge &&
        absX < 460 &&
        absY < 85 &&
        Math.random() < profile.skill2Chance
      ) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
    }

    // 6. Skill 1 Engagement (includes OTG 扫地 when enemy is knocked down)
    const skill1RangeX =
      self.def.id === 'qiyan_mecha'
        ? 435
        : self.def.id === 'shanghai_salaryman' ||
          self.def.id === 'tarot_mystic' ||
          self.def.id === 'shawshank_citrus' ||
          self.def.id === 'band_poet' ||
          self.def.id === 'sago_shutter' ||
          self.def.id === 'auto_secretary'
        ? 410
        : self.def.id === 'canele_duelist' ||
          self.def.id === 'drill_breaker' ||
          self.def.id === 'berry_striker'
        ? 360
        : 300;
    const skill1RangeY = self.def.id === 'qiyan_mecha' ? 84 : 58;
    if (
      self.skill1Cooldown === 0 &&
      absX < skill1RangeX &&
      absY < skill1RangeY &&
      enemy.state !== 'wakeup' &&
      enemy.invulnFrames === 0 &&
      Math.random() < profile.skill1Chance
    ) {
      press.push('skill1');
      this.cachedMove = { dx: dirToEnemyX, dy: 0 };
      return { ...this.cachedMove, press };
    }

    // 7. Close-range Melee A-String Starter
    if (
      self.attackCooldown === 0 &&
      absX < 105 &&
      absY < 40 &&
      enemy.state !== 'knockdown' &&
      enemy.invulnFrames === 0 &&
      Math.random() < profile.meleeChance
    ) {
      press.push('attack');
      this.cachedMove = { dx: dirToEnemyX, dy: 0 };
      return { ...this.cachedMove, press };
    }

    // 8. Z-Pattern Y-axis weaving movement (with melee deadzone so AI never ping-pongs across player X!)
    if (Math.random() < 0.25) {
      this.strafeDirY = this.strafeDirY === 1 ? -1 : 1;
    }
    if (self.pos.y <= LANE_MIN_Y + 18) this.strafeDirY = 1;
    if (self.pos.y >= LANE_MAX_Y - 18) this.strafeDirY = -1;

    const moveX =
      (absX > 92 ? dirToEnemyX : absX < 62 ? -dirToEnemyX * 0.5 : 0) *
      profile.moveSpeedScale;
    let moveY: number = this.strafeDirY * 0.68 * profile.moveSpeedScale;

    // Align Y smoothly when within engagement range
    if (absX < 190) {
      moveY =
        Math.abs(distY) > 18
          ? (distY > 0 ? 0.8 : -0.8) * profile.moveSpeedScale
          : 0;
    }

    this.cachedMove = { dx: moveX, dy: moveY };
    return { ...this.cachedMove, press };
  }
}
