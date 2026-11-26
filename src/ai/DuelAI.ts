import { ActionButton } from '../core/InputManager';
import { LANE_MAX_Y, LANE_MIN_Y } from '../core/Space25D';
import { Fighter } from '../combat/Fighter';

export type AIDifficulty = 'easy' | 'normal' | 'master';

export class DuelAI {
  private decisionCooldown = 0;
  private strafeDirY: -1 | 0 | 1 = 1;
  private cachedMove: { dx: number; dy: number } = { dx: 0, dy: 0 };

  constructor(public difficulty: AIDifficulty = 'normal') {}

  public decide(
    self: Fighter,
    enemy: Fighter
  ): { dx: number; dy: number; press: ActionButton[] } {
    const press: ActionButton[] = [];

    if (self.state === 'ko' || enemy.state === 'ko') {
      return { dx: 0, dy: 0, press };
    }

    // 1. Smart Substitution Jutsu Logic (骗替身 & 防高伤斩杀!)
    if (self.canSubstitute()) {
      const takingHeavyCombo =
        self.comboHitsTaken >= 3 || self.comboDamageTaken > self.def.maxHp * 0.14;
      const subChance =
        this.difficulty === 'master' ? 0.22 : this.difficulty === 'normal' ? 0.12 : 0.04;
      if (takingHeavyCombo && Math.random() < subChance) {
        press.push('substitute');
        return { dx: 0, dy: 0, press };
      }
    }

    const distX = enemy.pos.x - self.pos.x;
    const absX = Math.abs(distX);
    const distY = enemy.pos.y - self.pos.y;
    const absY = Math.abs(distY);
    const dirToEnemyX = distX >= 0 ? 1 : -1;

    // Continue combo string if currently hitting or close during attack!
    if (self.state === 'action' && self.currentAction) {
      const act = self.currentAction;
      if (
        act.nextComboAction &&
        self.stateFrame >= (act.cancelWindowStart ?? 10) &&
        absX < 145 &&
        absY < 58 &&
        enemy.protectionLevel !== 'red' // High IQ: respect Red Protection & reset!
      ) {
        press.push('attack');
      } else if (
        act.id === 'attack4' &&
        self.stateFrame >= (act.cancelWindowStart ?? 12) &&
        self.chakraDots >= 4 &&
        enemy.subCooldown > 180 // Enemy has no Substitution! Ultimate kill window!
      ) {
        press.push('ultimate');
      }
      return { dx: dirToEnemyX, dy: 0, press };
    }

    if (this.decisionCooldown > 0) {
      this.decisionCooldown--;
      return { ...this.cachedMove, press };
    }

    this.decisionCooldown = this.difficulty === 'master' ? 6 : 11;

    // 2. Respect Red Protection (见好就收，拉开Y轴防反打!)
    if (enemy.protectionLevel === 'red' || enemy.invulnFrames > 8) {
      this.cachedMove = {
        dx: -dirToEnemyX * 0.85,
        dy: self.pos.y > (LANE_MIN_Y + LANE_MAX_Y) * 0.5 ? -0.9 : 0.9,
      };
      return { ...this.cachedMove, press };
    }

    // 3. Ultimate Finisher Check (满4豆斩杀或对手无替身爆发)
    if (
      self.chakraDots >= 4 &&
      absX < 280 &&
      absY < 85 &&
      enemy.invulnFrames === 0 &&
      (enemy.hp < enemy.def.maxHp * 0.42 || enemy.subCooldown > 200) &&
      Math.random() < 0.35
    ) {
      press.push('ultimate');
      return { dx: dirToEnemyX, dy: 0, press };
    }

    // 4. Secret Scroll Usage
    if (self.scrollCooldown === 0 && Math.random() < 0.14) {
      if (self.scrollId === 'chakra_charge' && self.chakraDots < 4 && absX > 260) {
        press.push('scroll');
        return { dx: 0, dy: 0, press };
      }
      if (self.scrollId === 'earth_slam' && absX < 155 && absY < 80) {
        press.push('scroll');
        return { dx: 0, dy: 0, press };
      }
      if (self.scrollId === 'super_armor' && absX < 240) {
        press.push('scroll');
      }
    }

    // 5. Skill 2 Logic: 米老鼠 uses「鬼叫」at close-mid range (anti-rush / OTG), 猪猪糖 uses Star Fan at range
    const isScreech = self.def.id === 'balloon_brawler';
    if (self.skill2Cooldown === 0) {
      if (isScreech && absX < 215 && absY < 105 && enemy.invulnFrames === 0) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
      if (!isScreech && absX > 150 && absX < 460 && absY < 75) {
        press.push('skill2');
        this.cachedMove = { dx: dirToEnemyX, dy: 0 };
        return { ...this.cachedMove, press };
      }
    }

    // 6. Skill 1 Engagement (includes OTG 扫地 when enemy is knocked down!)
    if (
      self.skill1Cooldown === 0 &&
      absX < 310 &&
      absY < 56 &&
      (enemy.state !== 'wakeup' && enemy.invulnFrames === 0)
    ) {
      press.push('skill1');
      this.cachedMove = { dx: dirToEnemyX, dy: 0 };
      return { ...this.cachedMove, press };
    }

    // 7. Close-range Melee A-String Starter
    if (absX < 105 && absY < 40 && enemy.state !== 'knockdown' && enemy.invulnFrames === 0) {
      press.push('attack');
      this.cachedMove = { dx: dirToEnemyX, dy: 0 };
      return { ...this.cachedMove, press };
    }

    // 8. Z-Pattern Y-axis weaving movement (with melee deadzone so AI never ping-pongs across player X!)
    if (Math.random() < 0.22) {
      this.strafeDirY = this.strafeDirY === 1 ? -1 : 1;
    }
    if (self.pos.y <= LANE_MIN_Y + 18) this.strafeDirY = 1;
    if (self.pos.y >= LANE_MAX_Y - 18) this.strafeDirY = -1;

    let moveX = absX > 88 ? dirToEnemyX : absX < 62 ? -dirToEnemyX * 0.5 : 0;
    let moveY: number = this.strafeDirY * 0.7;

    // Align Y smoothly when within engagement range
    if (absX < 190) {
      moveY = Math.abs(distY) > 18 ? (distY > 0 ? 0.85 : -0.85) : 0;
    }

    this.cachedMove = { dx: moveX, dy: moveY };
    return { ...this.cachedMove, press };
  }
}
