import { Box3D } from '../core/Collision3D';
import {
  LANE_MAX_Y,
  LANE_MIN_Y,
  project25D,
  STAGE_WIDTH,
  Vec3,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from '../core/Space25D';
import { BattleSimulation } from '../combat/BattleSimulation';
import { Fighter } from '../combat/Fighter';
import { ActiveProjectile, getProjectileBox } from '../combat/Projectile';
import { AssetLoader } from './AssetLoader';
import { Camera25D } from './Camera25D';

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  age: number;
  maxAge: number;
  kind: 'spark' | 'dust';
}

interface FloatingDamage {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  age: number;
  maxAge: number;
}

const SCREECH_WORDS = ['啊啊啊啊!!', '鬼叫警告!!', '破音!!', 'WAAAAGH!!'];
const FEAST_WORDS = ['千刃盛宴!!', '下午茶时间!!', '甜度满分!!', '优雅退场!!'];
const GUNDAM_WORDS = ['七言绝句!!', '六方炮阵!!', '一指破天!!', '高达出击!!'];
const METRO_WORDS = ['早高峰冲刺!!', '二号线别挤!!', '准点打卡!!', '陆家嘴见!!'];
const TAROT_WORDS = ['逆位审判!!', '命运已定!!', '冷锋降临!!', '星月终局!!'];
const SHAWSHANK_WORDS = ['自由了!!', '肖申克飞天!!', '希望永存!!', '救赎降临!!'];
const BAND_WORDS = ['破阵子LIVE!!', '一辈子乐队!!', '雅俗共赏!!', '安可终场!!'];
const POET_GLYPHS = ['风', '雅', '颂', '♪', '♫', '诗'];
const NOTE_SEALS = ['诗', '词', '赋'];
const BRAWLER_WORDS = ['霸道崩山!!', '莓袜无双!!', '一拳碎地!!', '武神降临!!'];
const BRAWLER_KANJI = ['霸', '崩', '碎', '极', '爆', '武'];
const SAGO_WORDS = ['满分出片!!', '杨枝巨浪!!', '咔嚓定格!!', '绝美构图!!'];
const TURBO_WORDS = ['稳如泰山!!', '零百2秒8!!', '涡轮满压!!', '老乡发车!!'];
const ARCANA_ROMANS = ['0', 'X', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export class BattleRenderer {
  public readonly camera = new Camera25D();
  public showDebugBoxes = false;

  private ctx: CanvasRenderingContext2D;
  private particles: SparkParticle[] = [];
  private dmgPopups: FloatingDamage[] = [];
  private bgCache: HTMLCanvasElement;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly assets: AssetLoader
  ) {
    this.canvas.width = VIEWPORT_WIDTH;
    this.canvas.height = VIEWPORT_HEIGHT;
    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;

    // Pre-render static sky + floor gradient to offscreen canvas for ultra-fast blitting!
    this.bgCache = document.createElement('canvas');
    this.bgCache.width = VIEWPORT_WIDTH;
    this.bgCache.height = VIEWPORT_HEIGHT;
    this.bakeStaticBackdrop();
  }

  private bakeStaticBackdrop(): void {
    const ctx = this.bgCache.getContext('2d');
    if (!ctx) return;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, LANE_MIN_Y);
    skyGrad.addColorStop(0, '#101326');
    skyGrad.addColorStop(0.55, '#251B42');
    skyGrad.addColorStop(1, '#FF477E');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, VIEWPORT_WIDTH, LANE_MIN_Y);

    const lakeGrad = ctx.createLinearGradient(0, 340, 0, LANE_MIN_Y);
    lakeGrad.addColorStop(0, '#1A2D4C');
    lakeGrad.addColorStop(1, '#0F1A2E');
    ctx.fillStyle = lakeGrad;
    ctx.fillRect(0, 340, VIEWPORT_WIDTH, LANE_MIN_Y - 340);

    const floorGrad = ctx.createLinearGradient(0, LANE_MIN_Y, 0, VIEWPORT_HEIGHT);
    floorGrad.addColorStop(0, '#262938');
    floorGrad.addColorStop(0.82, '#1A1D29');
    floorGrad.addColorStop(1, '#10121A');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, LANE_MIN_Y, VIEWPORT_WIDTH, VIEWPORT_HEIGHT - LANE_MIN_Y);

    // Subtle Y-lane horizontal perspective guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 2;
    for (let ly = LANE_MIN_Y + 45; ly <= LANE_MAX_Y; ly += 45) {
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(VIEWPORT_WIDTH, ly);
      ctx.stroke();
    }
  }

  public bindEvents(sim: BattleSimulation): void {
    sim.events.on('hit', (ev) => {
      this.camera.triggerShake(
        ev.isUltimate ? 14 : ev.damage >= 45 ? 8 : 4,
        ev.damage >= 45 ? 10 : 4.5
      );

      const sparkCount = ev.isUltimate ? 18 : 10;
      for (let i = 0; i < sparkCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 3.5 + Math.random() * 9.5;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          z: ev.z,
          vx: Math.cos(ang) * spd,
          vy: (Math.random() - 0.5) * 2.2,
          vz: Math.sin(ang) * spd + 2,
          size: 4 + Math.random() * 6,
          color: i % 2 === 0 ? '#E8FF00' : ev.attackerSlot === 0 ? '#00F0FF' : '#FF2A85',
          age: 0,
          maxAge: 14 + Math.floor(Math.random() * 10),
          kind: 'spark',
        });
      }

      this.dmgPopups.push({
        x: ev.x + (Math.random() * 34 - 17),
        y: ev.y,
        z: ev.z + 25,
        text: `-${ev.damage}`,
        color: ev.isUltimate ? '#FFE600' : ev.defenderSlot === 1 ? '#FF2442' : '#FFFFFF',
        age: 0,
        maxAge: 32,
      });
    });

    sim.events.on('substitute', (ev) => {
      for (let i = 0; i < 16; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * 5.5;
        this.particles.push({
          x: ev.oldX,
          y: ev.oldY,
          z: 42,
          vx: Math.cos(ang) * spd,
          vy: (Math.random() - 0.5) * 2,
          vz: Math.sin(ang) * spd,
          size: 14 + Math.random() * 12,
          color: '#E5E7EB',
          age: 0,
          maxAge: 22,
          kind: 'dust',
        });
      }
      // Cyan teleport arrival burst so the player immediately spots their reappear & invuln state
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const spd = 3 + Math.random() * 4.5;
        this.particles.push({
          x: ev.newX,
          y: ev.newY,
          z: 56,
          vx: Math.cos(ang) * spd,
          vy: (Math.random() - 0.5) * 1.5,
          vz: Math.sin(ang) * spd + 1.2,
          size: 5 + Math.random() * 5,
          color: i % 2 === 0 ? '#00F0FF' : '#FFFFFF',
          age: 0,
          maxAge: 16,
          kind: 'spark',
        });
      }
    });

    sim.events.on('callout', (ev) => {
      if (ev.text.includes('鬼叫')) {
        this.camera.triggerShake(26, 9);
      }
    });

    sim.events.on('heal', (ev) => {
      if (ev.isRevive) {
        this.camera.triggerShake(14, 9);
      }
      const count = ev.isRevive ? 22 : 12;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const spd = 2.8 + Math.random() * 5.2;
        this.particles.push({
          x: ev.x + (Math.random() - 0.5) * 40,
          y: ev.y,
          z: ev.z * 0.6,
          vx: Math.cos(ang) * spd,
          vy: (Math.random() - 0.5) * 1.5,
          vz: 2.5 + Math.random() * 4.5,
          size: 5 + Math.random() * 5,
          color: ev.isRevive ? (i % 2 === 0 ? '#E8FF00' : '#2DD4BF') : i % 2 === 0 ? '#2DD4BF' : '#FFFFFF',
          age: 0,
          maxAge: 22,
          kind: 'spark',
        });
      }
      this.dmgPopups.push({
        x: ev.x,
        y: ev.y,
        z: ev.z + 24,
        text: ev.isRevive ? `老不死 +${ev.amount}!` : `+${ev.amount} HP`,
        color: ev.isRevive ? '#E8FF00' : '#2DD4BF',
        age: 0,
        maxAge: 42,
      });
    });

    sim.events.on('knockdown', (ev) => {
      if (ev.kind === 'hard') {
        this.camera.triggerShake(6, 5.5);
      } else {
        this.camera.triggerShake(3, 3.0);
      }

      const dustCount = ev.kind === 'hard' ? 12 : 7;
      for (let i = 0; i < dustCount; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        this.particles.push({
          x: ev.x + (Math.random() - 0.5) * 44,
          y: ev.y + (Math.random() - 0.5) * 14,
          z: 4,
          vx: side * (2.6 + Math.random() * 4.8),
          vy: (Math.random() - 0.5) * 1.6,
          vz: 1.4 + Math.random() * 2.4,
          size: (ev.kind === 'hard' ? 13 : 9) + Math.random() * 8,
          color: ev.isProtected ? 'rgba(0, 240, 255, 0.72)' : 'rgba(226, 232, 240, 0.78)',
          age: 0,
          maxAge: 18 + Math.floor(Math.random() * 6),
          kind: 'dust',
        });
      }

      if (ev.isProtected) {
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          const spd = 2.8 + Math.random() * 4.5;
          this.particles.push({
            x: ev.x + Math.cos(ang) * 28,
            y: ev.y,
            z: 18,
            vx: Math.cos(ang) * spd,
            vy: (Math.random() - 0.5) * 1.4,
            vz: 2.2 + Math.random() * 3.8,
            size: 5 + Math.random() * 5,
            color: i % 2 === 0 ? '#00F0FF' : '#FFFFFF',
            age: 0,
            maxAge: 18,
            kind: 'spark',
          });
        }
      }
    });

    sim.events.on('quick_wakeup', (ev) => {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const spd = 2.6 + Math.random() * 4.4;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          z: 24,
          vx: Math.cos(ang) * spd - ev.dirX * 3.2,
          vy: (Math.random() - 0.5) * 1.6 - ev.dirY * 1.4,
          vz: 2.0 + Math.random() * 3.6,
          size: 5 + Math.random() * 5,
          color: i % 2 === 0 ? '#00F0FF' : '#E8FF00',
          age: 0,
          maxAge: 15,
          kind: 'spark',
        });
      }
      for (let i = 0; i < 6; i++) {
        this.particles.push({
          x: ev.x - ev.dirX * 16 + (Math.random() - 0.5) * 24,
          y: ev.y,
          z: 4,
          vx: -ev.dirX * (2.5 + Math.random() * 3.0) + (Math.random() - 0.5) * 2.2,
          vy: (Math.random() - 0.5) * 1.2,
          vz: 1.0 + Math.random() * 1.5,
          size: 11 + Math.random() * 7,
          color: 'rgba(226, 232, 240, 0.78)',
          age: 0,
          maxAge: 16,
          kind: 'dust',
        });
      }
    });
  }

  /** Step camera, running dust, and visual particles at deterministic 60Hz. */
  public stepEffects(sim: BattleSimulation): void {
    this.camera.step(sim.fighters[0].pos.x, sim.fighters[1].pos.x);

    // Spawn agile ninja footstep dust clouds only when actually translating across ground
    for (const f of sim.fighters) {
      if (f.state === 'walk' && f.visualWalkBlend > 0.35 && f.stateFrame % 10 === 1 && f.pos.z <= 1) {
        this.particles.push({
          x: f.pos.x - f.facing * 24,
          y: f.pos.y + 2,
          z: 4,
          vx: -f.facing * (1.2 + Math.random() * 1.4),
          vy: (Math.random() - 0.5) * 0.6,
          vz: 0.9 + Math.random() * 0.9,
          size: 9 + Math.random() * 7,
          color: 'rgba(226, 232, 240, 0.72)',
          age: 0,
          maxAge: 16,
          kind: 'dust',
        });
      }
    }

    // Spawn caramel-starburst particles on 凛凛's Canelé Bomb pop & Ultimate Feast
    for (const p of sim.projectiles) {
      if (p.kind === 'canele_bomb' && p.age === p.activeStartAge) {
        this.camera.triggerShake(10, 7.5);
        for (let i = 0; i < 18; i++) {
          const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
          const spd = 4.5 + Math.random() * 9.5;
          this.particles.push({
            x: p.pos.x,
            y: p.pos.y,
            z: 48,
            vx: Math.cos(ang) * spd,
            vy: (Math.random() - 0.5) * 3.0,
            vz: Math.sin(ang) * spd + 3.5,
            size: 5 + Math.random() * 7,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FFB800' : '#A855F7',
            age: 0,
            maxAge: 16 + Math.floor(Math.random() * 8),
            kind: 'spark',
          });
        }
      } else if (p.kind === 'canele_feast' && p.age % 3 === 0) {
        for (let i = 0; i < 3; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 45 + Math.random() * 150;
          this.particles.push({
            x: p.pos.x + Math.cos(ang) * r,
            y: p.pos.y + Math.sin(ang) * 42,
            z: 20 + Math.random() * 120,
            vx: (Math.random() - 0.5) * 6,
            vy: (Math.random() - 0.5) * 1.5,
            vz: 2.5 + Math.random() * 5,
            size: 4 + Math.random() * 5,
            color: i === 0 ? '#FFE600' : i === 1 ? '#E2E8F0' : '#A855F7',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'hexa_funnels' && p.age === p.activeStartAge) {
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          this.particles.push({
            x: p.pos.x,
            y: p.pos.y,
            z: p.pos.z + 40,
            vx: Math.cos(ang) * 5.2,
            vy: (Math.random() - 0.5) * 1.4,
            vz: Math.sin(ang) * 4.2 + 1.5,
            size: 5 + Math.random() * 4,
            color: i % 2 === 0 ? '#FF3B30' : '#38BDF8',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'visor_beam' && p.age === 1) {
        this.camera.triggerShake(8, 6);
        for (let i = 0; i < 12; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 240,
            y: p.pos.y + (Math.random() - 0.5) * 36,
            z: 45 + Math.random() * 50,
            vx: p.facing * (4 + Math.random() * 8),
            vy: (Math.random() - 0.5) * 2.4,
            vz: (Math.random() - 0.3) * 5,
            size: 4 + Math.random() * 5,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FF3B30' : '#38BDF8',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'qiyan_gundam_cannon' && p.age % 3 === 0) {
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 420,
            y: p.pos.y + (Math.random() - 0.5) * 70,
            z: 20 + Math.random() * 135,
            vx: p.facing * (6 + Math.random() * 7),
            vy: (Math.random() - 0.5) * 2,
            vz: (Math.random() - 0.4) * 5,
            size: 5 + Math.random() * 5,
            color: i === 0 ? '#FFFFFF' : i === 1 ? '#FF3B30' : i === 2 ? '#38BDF8' : '#111827',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'rolling_suitcase' && p.age % 3 === 0) {
        this.particles.push({
          x: p.pos.x - p.facing * 26,
          y: p.pos.y,
          z: 8,
          vx: -p.facing * (2.5 + Math.random() * 3.5),
          vy: (Math.random() - 0.5) * 1.4,
          vz: 2.2 + Math.random() * 3.2,
          size: 4 + Math.random() * 4,
          color: p.age % 6 === 0 ? '#FB923C' : '#2DD4BF',
          age: 0,
          maxAge: 14,
          kind: 'spark',
        });
      } else if (p.kind === 'metro_rush_train' && p.age % 3 === 0) {
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 460,
            y: p.pos.y + (Math.random() - 0.5) * 70,
            z: 10 + Math.random() * 90,
            vx: -p.facing * (7 + Math.random() * 6),
            vy: (Math.random() - 0.5) * 2,
            vz: 1.5 + Math.random() * 4,
            size: 4 + Math.random() * 5,
            color: i === 0 ? '#2DD4BF' : i === 1 ? '#FB923C' : '#FFFFFF',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'tarot_tower' && p.age === p.activeStartAge) {
        this.camera.triggerShake(11, 8);
        for (let i = 0; i < 18; i++) {
          const ang = (i / 18) * Math.PI * 2;
          const spd = 4 + Math.random() * 8;
          this.particles.push({
            x: p.pos.x,
            y: p.pos.y,
            z: 30 + Math.random() * 80,
            vx: Math.cos(ang) * spd,
            vy: (Math.random() - 0.5) * 2.2,
            vz: Math.sin(ang) * spd + 3,
            size: 5 + Math.random() * 6,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : '#C084FC',
            age: 0,
            maxAge: 18,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'tarot_wheel' && p.age % 3 === 0) {
        this.particles.push({
          x: p.pos.x + (Math.random() - 0.5) * 60,
          y: p.pos.y,
          z: 35 + Math.random() * 65,
          vx: -p.facing * (2 + Math.random() * 4),
          vy: (Math.random() - 0.5) * 1.6,
          vz: 1.8 + Math.random() * 3.5,
          size: 4 + Math.random() * 4,
          color: p.age % 6 === 0 ? '#FDE047' : '#C084FC',
          age: 0,
          maxAge: 15,
          kind: 'spark',
        });
      } else if (p.kind === 'tarot_judgment' && p.age % 3 === 0) {
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 480,
            y: p.pos.y + (Math.random() - 0.5) * 80,
            z: 20 + Math.random() * 145,
            vx: (Math.random() - 0.5) * 5,
            vy: (Math.random() - 0.5) * 1.8,
            vz: 2 + Math.random() * 5,
            size: 4 + Math.random() * 5,
            color: i === 0 ? '#FFFFFF' : i === 1 ? '#FDE047' : i === 2 ? '#C084FC' : '#38BDF8',
            age: 0,
            maxAge: 16,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'navel_orange_volley' && p.pos.z <= 2 && p.age > 3) {
        // Fresh citrus juice splash on every Navel Orange bounce!
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI;
          this.particles.push({
            x: p.pos.x,
            y: p.pos.y,
            z: 10,
            vx: Math.cos(ang) * (3 + Math.random() * 4.5),
            vy: (Math.random() - 0.5) * 2,
            vz: 3.5 + Math.random() * 5,
            size: 4 + Math.random() * 4,
            color: i % 2 === 0 ? '#FF7A00' : '#FDE047',
            age: 0,
            maxAge: 15,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'shawshank_redemption') {
        if (p.age === 38) {
          // Massive freedom landing earthquake + radial rain/gold crater burst!
          this.camera.triggerShake(18, 12);
          for (let i = 0; i < 24; i++) {
            const ang = (i / 24) * Math.PI * 2;
            const spd = 6 + Math.random() * 11;
            this.particles.push({
              x: p.pos.x,
              y: p.pos.y,
              z: 18,
              vx: Math.cos(ang) * spd,
              vy: (Math.random() - 0.5) * 3.2,
              vz: 4.5 + Math.random() * 8.5,
              size: 6 + Math.random() * 6,
              color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : '#38BDF8',
              age: 0,
              maxAge: 22,
              kind: 'spark',
            });
          }
        } else if (p.age % 2 === 0) {
          for (let i = 0; i < 3; i++) {
            this.particles.push({
              x: p.pos.x + (Math.random() - 0.5) * 460,
              y: p.pos.y + (Math.random() - 0.5) * 90,
              z: 140 + Math.random() * 160,
              vx: -2.4,
              vy: 0,
              vz: -12,
              size: 4,
              color: i === 0 ? '#FFFFFF' : '#38BDF8',
              age: 0,
              maxAge: 14,
              kind: 'spark',
            });
          }
        }
      } else if (p.kind === 'poetic_chord_wave' && p.age % 3 === 0) {
        this.particles.push({
          x: p.pos.x - p.facing * 16,
          y: p.pos.y,
          z: 48 + Math.random() * 28,
          vx: -p.facing * (2.2 + Math.random() * 2.5),
          vy: (Math.random() - 0.5) * 1.4,
          vz: 1.5 + Math.random() * 2.8,
          size: 4 + Math.random() * 4,
          color: p.age % 6 === 0 ? '#F472B6' : '#FACC15',
          age: 0,
          maxAge: 15,
          kind: 'spark',
        });
      } else if (p.kind === 'livehouse_encore' && (p.age === 1 || p.age % 6 === 0)) {
        if (p.age === 1) this.camera.triggerShake(9, 6.5);
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + p.age * 0.2;
          const spd = 4.2 + Math.random() * 6.5;
          this.particles.push({
            x: p.pos.x,
            y: p.pos.y,
            z: 44 + Math.random() * 40,
            vx: Math.cos(ang) * spd,
            vy: (Math.random() - 0.5) * 2.2,
            vz: Math.sin(ang) * spd + 3,
            size: 5 + Math.random() * 5,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#6366F1' : '#F472B6',
            age: 0,
            maxAge: 16,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'literary_live_finale' && p.age % 3 === 0) {
        if (p.age === 3) this.camera.triggerShake(16, 10);
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 520,
            y: p.pos.y + (Math.random() - 0.5) * 90,
            z: 25 + Math.random() * 165,
            vx: (Math.random() - 0.5) * 5.5,
            vy: (Math.random() - 0.5) * 1.8,
            vz: 2.2 + Math.random() * 5.5,
            size: 5 + Math.random() * 5,
            color: i === 0 ? '#FFFFFF' : i === 1 ? '#6366F1' : i === 2 ? '#F472B6' : '#FACC15',
            age: 0,
            maxAge: 18,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'berry_knuckle_blast' && (p.age === 1 || p.age % 2 === 0)) {
        if (p.age === 1) this.camera.triggerShake(10, 8);
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            x: p.pos.x - p.facing * 24,
            y: p.pos.y + (Math.random() - 0.5) * 38,
            z: 36 + Math.random() * 68,
            vx: -p.facing * (5 + Math.random() * 6),
            vy: (Math.random() - 0.5) * 2.2,
            vz: (Math.random() - 0.3) * 4.5,
            size: 5 + Math.random() * 5,
            color: i === 0 ? '#FFFFFF' : i === 1 ? '#E11D48' : '#FBBF24',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'berry_tornado_kick' && p.age % 3 === 0) {
        if (p.age === 3) this.camera.triggerShake(8, 6);
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + p.age * 0.45;
          this.particles.push({
            x: p.pos.x + Math.cos(ang) * 78,
            y: p.pos.y + Math.sin(ang) * 26,
            z: 24 + Math.random() * 110,
            vx: Math.cos(ang + 1.4) * 7,
            vy: (Math.random() - 0.5) * 2,
            vz: 3.5 + Math.random() * 4.5,
            size: 5 + Math.random() * 5,
            color: i % 2 === 0 ? '#E11D48' : '#FBBF24',
            age: 0,
            maxAge: 15,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'berry_brawler_rush') {
        if (p.age === 44) {
          // Colossal Martial-Arts Meteor Finisher earthquake & fiery debris burst!
          this.camera.triggerShake(18, 13);
          for (let i = 0; i < 24; i++) {
            const ang = (i / 24) * Math.PI * 2;
            const spd = 6.5 + Math.random() * 11;
            this.particles.push({
              x: p.pos.x,
              y: p.pos.y,
              z: 24,
              vx: Math.cos(ang) * spd,
              vy: (Math.random() - 0.5) * 3.2,
              vz: 5 + Math.random() * 9,
              size: 6 + Math.random() * 6,
              color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#E11D48' : '#FBBF24',
              age: 0,
              maxAge: 22,
              kind: 'spark',
            });
          }
        } else if (p.age % 2 === 0) {
          for (let i = 0; i < 4; i++) {
            this.particles.push({
              x: p.pos.x + (Math.random() - 0.5) * 460,
              y: p.pos.y + (Math.random() - 0.5) * 84,
              z: 22 + Math.random() * 165,
              vx: p.facing * (7 + Math.random() * 8),
              vy: (Math.random() - 0.5) * 2,
              vz: (Math.random() - 0.3) * 5,
              size: 5 + Math.random() * 5,
              color: i === 0 ? '#FFFFFF' : i % 2 === 0 ? '#E11D48' : '#FBBF24',
              age: 0,
              maxAge: 14,
              kind: 'spark',
            });
          }
        }
      } else if (p.kind === 'sago_pearl_burst' && p.age % 3 === 0) {
        this.particles.push({
          x: p.pos.x - p.facing * 12,
          y: p.pos.y,
          z: 42 + Math.random() * 26,
          vx: -p.facing * (2 + Math.random() * 2.4),
          vy: (Math.random() - 0.5) * 1.4,
          vz: 1.5 + Math.random() * 2.5,
          size: 4 + Math.random() * 4,
          color: p.age % 6 === 0 ? '#F59E0B' : '#FFFBEB',
          age: 0,
          maxAge: 14,
          kind: 'spark',
        });
      } else if (p.kind === 'shutter_flash_freeze' && (p.age === 1 || p.age === 10)) {
        this.camera.triggerShake(7, 5.5);
        for (let i = 0; i < 10; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 260,
            y: p.pos.y + (Math.random() - 0.5) * 70,
            z: 28 + Math.random() * 110,
            vx: (Math.random() - 0.5) * 6,
            vy: (Math.random() - 0.5) * 2,
            vz: 2 + Math.random() * 4.5,
            size: 5 + Math.random() * 5,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#38BDF8' : '#F59E0B',
            age: 0,
            maxAge: 14,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'mango_sago_tsunami' && p.age % 3 === 0) {
        if (p.age === 3) this.camera.triggerShake(14, 9.5);
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 520,
            y: p.pos.y + (Math.random() - 0.5) * 90,
            z: 20 + Math.random() * 150,
            vx: p.facing * (4 + Math.random() * 5),
            vy: (Math.random() - 0.5) * 2,
            vz: 2.5 + Math.random() * 5.5,
            size: 5 + Math.random() * 5,
            color: i === 0 ? '#FFFFFF' : i === 1 ? '#F59E0B' : i === 2 ? '#FFFBEB' : '#38BDF8',
            age: 0,
            maxAge: 16,
            kind: 'spark',
          });
        }
      } else if (p.kind === 'turbo_tire_launch' && p.age % 2 === 0) {
        this.particles.push({
          x: p.pos.x - p.facing * 24,
          y: p.pos.y,
          z: 10 + Math.random() * 16,
          vx: -p.facing * (4 + Math.random() * 4),
          vy: (Math.random() - 0.5) * 1.6,
          vz: 2 + Math.random() * 3.5,
          size: 5 + Math.random() * 4,
          color: p.age % 4 === 0 ? '#0EA5E9' : '#EF4444',
          age: 0,
          maxAge: 14,
          kind: 'spark',
        });
      } else if (p.kind === 'korean_drift_surge' && p.age % 3 === 0) {
        if (p.age === 3) this.camera.triggerShake(9, 6.5);
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + p.age * 0.4;
          this.particles.push({
            x: p.pos.x + Math.cos(ang) * 76,
            y: p.pos.y + Math.sin(ang) * 28,
            z: 14 + Math.random() * 80,
            vx: -p.facing * (4 + Math.random() * 5),
            vy: (Math.random() - 0.5) * 2,
            vz: 2.5 + Math.random() * 4,
            size: i === 0 ? 12 : 5 + Math.random() * 5,
            color: i === 0 ? 'rgba(226, 232, 240, 0.72)' : i % 2 === 0 ? '#0EA5E9' : '#EF4444',
            age: 0,
            maxAge: 16,
            kind: i === 0 ? 'dust' : 'spark',
          });
        }
      } else if (p.kind === 'secretary_n_supercar' && p.age % 2 === 0) {
        if (p.age === 2 || p.age === 32) this.camera.triggerShake(14, 10);
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: p.pos.x + (Math.random() - 0.5) * 480,
            y: p.pos.y + (Math.random() - 0.5) * 84,
            z: 10 + Math.random() * 90,
            vx: -p.facing * (7 + Math.random() * 7),
            vy: (Math.random() - 0.5) * 2.2,
            vz: 2.5 + Math.random() * 5.5,
            size: i === 0 ? 14 : 5 + Math.random() * 5,
            color:
              i === 0
                ? 'rgba(226, 232, 240, 0.72)'
                : i === 1
                ? '#0EA5E9'
                : i === 2
                ? '#EF4444'
                : '#FACC15',
            age: 0,
            maxAge: 16,
            kind: i === 0 ? 'dust' : 'spark',
          });
        }
      }
    }

    // Advance particles
    const nextParts: SparkParticle[] = [];
    for (const pt of this.particles) {
      pt.age++;
      if (pt.age >= pt.maxAge) continue;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.z = Math.max(0, pt.z + pt.vz);
      if (pt.kind === 'spark') pt.vz -= 0.45;
      else {
        pt.vx *= 0.92;
        pt.vz *= 0.92;
      }
      nextParts.push(pt);
    }
    this.particles = nextParts;

    // Advance damage popups
    const nextPopups: FloatingDamage[] = [];
    for (const d of this.dmgPopups) {
      d.age++;
      if (d.age >= d.maxAge) continue;
      d.z += 1.6;
      nextPopups.push(d);
    }
    this.dmgPopups = nextPopups;
  }

  public render(sim: BattleSimulation, rawAlpha: number): void {
    const ctx = this.ctx;
    // Clamp interpolation to 1 during hitstop / ultimate freeze / KO slowmo
    const alpha =
      sim.hitstopFrames > 0 || sim.ultimateFreezeFrames > 0 || sim.koSlowmoFrames > 0
        ? 1
        : Math.max(0, Math.min(1, rawAlpha));

    const { camX, camY } = this.camera.getRenderOffset(alpha);

    this.drawStageBackground(ctx, camX, sim.ultimateFreezeFrames > 0);

    type DrawItem = { sortY: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const d of sim.decoys) {
      drawList.push({
        sortY: d.y,
        draw: () => this.drawDecoy(ctx, d.x, d.y, d.age, d.maxAge, d.kind, camX, camY),
      });
    }

    for (const f of sim.fighters) {
      const interpPos = lerpVec3(f.prevPos, f.pos, alpha);
      const showQuickPrompt = f.slot === 0 || sim.mode === 'pvp';
      drawList.push({
        sortY: interpPos.y,
        draw: () => this.drawFighter(ctx, f, interpPos, camX, camY, showQuickPrompt),
      });
    }

    for (const p of sim.projectiles) {
      const interpPos = lerpVec3(p.prevPos, p.pos, alpha);
      drawList.push({
        sortY: interpPos.y + 2,
        draw: () => this.drawProjectile(ctx, p, interpPos, camX, camY),
      });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) {
      item.draw();
    }

    this.drawParticles(ctx, camX, camY);
    this.drawDamagePopups(ctx, camX, camY);

    if (this.showDebugBoxes) {
      this.drawDebugOverlay(ctx, sim, camX, camY);
    }
  }

  private drawStageBackground(
    ctx: CanvasRenderingContext2D,
    camX: number,
    ultDarken: boolean
  ): void {
    ctx.drawImage(this.bgCache, 0, 0);

    // Subtle parallax diagonal speed stripes in sky
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = '#E8FF00';
    const stripeShift = (camX * 0.15) % 90;
    for (let i = -180; i < VIEWPORT_WIDTH + 260; i += 90) {
      ctx.beginPath();
      ctx.moveTo(i - stripeShift, 0);
      ctx.lineTo(i + 26 - stripeShift, 0);
      ctx.lineTo(i - 120 - stripeShift, LANE_MIN_Y);
      ctx.lineTo(i - 146 - stripeShift, LANE_MIN_Y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Distant Campus Red-Brick Stairwell Silhouettes (Parallax 0.35x)
    const px = -camX * 0.35;
    ctx.fillStyle = '#1B1833';
    ctx.strokeStyle = '#09090D';
    ctx.lineWidth = 3;
    for (let bx = 120; bx < 1600; bx += 420) {
      const sx = bx + px;
      if (sx < -240 || sx > VIEWPORT_WIDTH + 40) continue;
      ctx.fillStyle = '#1B1833';
      ctx.fillRect(sx, 145, 220, 210);
      ctx.strokeRect(sx, 145, 220, 210);
      ctx.fillStyle = '#FFE600';
      for (let wy = 170; wy < 310; wy += 42) {
        for (let wx = sx + 24; wx < sx + 190; wx += 48) {
          ctx.fillRect(wx, wy, 28, 20);
        }
      }
    }

    // Lakeside Stone Balustrade & Bollards
    ctx.fillStyle = '#0B0C10';
    ctx.fillRect(0, LANE_MIN_Y - 14, VIEWPORT_WIDTH, 14);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000000';
    for (let postX = 40; postX < STAGE_WIDTH; postX += 160) {
      const sx = postX - camX;
      if (sx < -40 || sx > VIEWPORT_WIDTH + 40) continue;
      ctx.fillStyle = '#2B3040';
      ctx.fillRect(sx - 10, LANE_MIN_Y - 48, 20, 44);
      ctx.strokeRect(sx - 10, LANE_MIN_Y - 48, 20, 44);
      ctx.beginPath();
      ctx.arc(sx, LANE_MIN_Y - 54, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Perspective stone tiles
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 2;
    for (let gx = 0; gx <= STAGE_WIDTH; gx += 160) {
      const topSx = gx - camX;
      if (topSx < -200 || topSx > VIEWPORT_WIDTH + 200) continue;
      const botSx = gx - camX + (gx - STAGE_WIDTH * 0.5) * 0.16;
      ctx.beginPath();
      ctx.moveTo(topSx, LANE_MIN_Y);
      ctx.lineTo(botSx, VIEWPORT_HEIGHT);
      ctx.stroke();
    }

    // Center Arena Ring
    const centerSx = STAGE_WIDTH * 0.5 - camX;
    ctx.save();
    ctx.translate(centerSx, (LANE_MIN_Y + LANE_MAX_Y) * 0.5);
    ctx.scale(1, 0.36);
    ctx.strokeStyle = 'rgba(232, 255, 0, 0.18)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 150, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (ultDarken) {
      ctx.fillStyle = 'rgba(5, 6, 12, 0.72)';
      ctx.fillRect(0, 0, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    }
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    f: Fighter,
    renderPos: Vec3,
    camX: number,
    camY: number,
    showQuickPrompt = false
  ): void {
    const loaded = this.assets.getFighter(f.def.id);
    const drawW = 480 * 0.78;
    const drawH = 390 * 0.78;
    const footOffsetY = 14 * 0.78;

    // 0. Draw translucent speed Afterimage Ghosts first (zero filter overhead!)
    if (loaded && f.afterimages.length > 0) {
      for (const ghost of f.afterimages) {
        const gp = project25D(ghost, camX, camY);
        const ghostCanvas = loaded.ghostPoses[ghost.pose];
        if (!ghostCanvas) continue;
        ctx.save();
        ctx.globalAlpha = (1 - ghost.age / ghost.maxAge) * 0.42;
        ctx.translate(gp.sx, gp.sy);
        ctx.scale(ghost.facing * gp.depthScale, gp.depthScale);
        ctx.drawImage(ghostCanvas, -drawW * 0.5, -drawH + footOffsetY, drawW, drawH);
        ctx.restore();
      }
    }

    const proj = project25D(renderPos, camX, camY);
    const pose = f.getCurrentPose();

    // 1. Ground Shadow + Player Indicator Ring + Super Armor Golden Ground Aura
    const altitudeFactor = Math.max(0.38, 1 - renderPos.z / 340);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(
      proj.sx,
      proj.groundSy - 4,
      52 * proj.depthScale * altitudeFactor,
      15 * proj.depthScale * altitudeFactor,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.strokeStyle =
      f.invulnFrames > 0
        ? '#00F0FF'
        : f.superArmorFrames > 0
        ? '#FFE600'
        : f.slot === 0
        ? '#00F0FF'
        : '#FF2A85';
    ctx.lineWidth = f.invulnFrames > 0 || f.superArmorFrames > 0 ? 5 : 3;
    ctx.beginPath();
    ctx.ellipse(
      proj.sx,
      proj.groundSy - 4,
      58 * proj.depthScale,
      18 * proj.depthScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    // Crisp cyan-white Invincibility Barrier glow behind fighter (fades smoothly in final 12 frames)
    if (f.invulnFrames > 0) {
      const fade = Math.min(1, f.invulnFrames / 12);
      const pulse = 1 + Math.sin(f.invulnFrames * 0.45) * 0.06;
      const rad = 110 * proj.depthScale * pulse;
      const invGrad = ctx.createRadialGradient(
        proj.sx,
        proj.sy - 95,
        14,
        proj.sx,
        proj.sy - 95,
        rad
      );
      invGrad.addColorStop(0, `rgba(224, 251, 255, ${(0.42 * fade).toFixed(3)})`);
      invGrad.addColorStop(0.65, `rgba(0, 240, 255, ${(0.22 * fade).toFixed(3)})`);
      invGrad.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.fillStyle = invGrad;
      ctx.beginPath();
      ctx.arc(proj.sx, proj.sy - 95, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(0, 240, 255, ${(0.75 * fade).toFixed(3)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(
        proj.sx,
        proj.groundSy - 4,
        (68 + Math.sin(f.invulnFrames * 0.5) * 5) * proj.depthScale,
        22 * proj.depthScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    } else if (f.superArmorFrames > 0) {
      // Fast radial Super Armor Golden Body glow behind fighter (no slow shadowBlur!)
      const auraGrad = ctx.createRadialGradient(
        proj.sx,
        proj.sy - 95,
        15,
        proj.sx,
        proj.sy - 95,
        115 * proj.depthScale
      );
      auraGrad.addColorStop(0, 'rgba(255, 230, 0, 0.45)');
      auraGrad.addColorStop(0.65, 'rgba(255, 180, 0, 0.16)');
      auraGrad.addColorStop(1, 'rgba(255, 230, 0, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(proj.sx, proj.sy - 95, 115 * proj.depthScale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Heavenly Shawshank Redemption sky spotlight beaming onto 小梅 during his Ultimate flight!
    if (
      f.def.id === 'shawshank_citrus' &&
      f.state === 'action' &&
      f.currentAction?.id === 'ultimate' &&
      f.stateFrame >= 6
    ) {
      const beamGrad = ctx.createLinearGradient(proj.sx, 0, proj.sx, proj.groundSy + 10);
      beamGrad.addColorStop(0, 'rgba(253, 224, 71, 0.58)');
      beamGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.34)');
      beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(proj.sx - 56, 0);
      ctx.lineTo(proj.sx + 56, 0);
      ctx.lineTo(proj.sx + 140, proj.groundSy + 12);
      ctx.lineTo(proj.sx - 140, proj.groundSy + 12);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp Cyan Protective Dome while lying down with 倒地保护!
    if (f.state === 'knockdown' && f.knockdownProtected) {
      const pulse = 1 + Math.sin(f.stateFrame * 0.55) * 0.06;
      const rx = 86 * proj.depthScale * pulse;
      const ry = 66 * proj.depthScale * pulse;
      const domeGrad = ctx.createRadialGradient(
        proj.sx,
        proj.groundSy - 18,
        12,
        proj.sx,
        proj.groundSy - 18,
        rx
      );
      domeGrad.addColorStop(0, 'rgba(224, 251, 255, 0.42)');
      domeGrad.addColorStop(0.7, 'rgba(0, 240, 255, 0.24)');
      domeGrad.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.fillStyle = domeGrad;
      ctx.beginPath();
      ctx.ellipse(proj.sx, proj.groundSy - 10, rx, ry, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0, 240, 255, 0.92)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(proj.sx, proj.groundSy - 8, rx * 0.92, ry * 0.88, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
    } else if (f.state === 'knockdown' && f.canQuickWakeup()) {
      // Subtle pulsing tech-ring around ground shadow indicating Quick Wakeup is ready!
      const ringR = (66 + Math.sin(f.stateFrame * 0.5) * 6) * proj.depthScale;
      ctx.strokeStyle = 'rgba(232, 255, 0, 0.82)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(proj.sx, proj.groundSy - 4, ringR, 21 * proj.depthScale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Character Sprite with Disney 12-Principles Procedural Juice
    ctx.save();

    // Crisp hitstop micro-vibration on struck defender or scream vibration during「鬼叫」
    let vibX = 0;
    let vibY = 0;
    if (f.hitShakeFrames > 0) {
      vibX = (f.hitShakeFrames % 2 === 0 ? 1 : -1) * 5.5;
    } else if (
      f.state === 'action' &&
      f.currentAction?.id === 'skill2' &&
      f.def.id === 'balloon_brawler' &&
      f.stateFrame >= 10 &&
      f.stateFrame <= 32
    ) {
      vibX = (Math.random() - 0.5) * 9;
      vibY = (Math.random() - 0.5) * 6;
    }

    // Smooth procedural motion (scaled by actual movement speed so zero twitching!)
    let hopOffsetY = 0;
    let actionShiftX = 0;
    let squashX = 1;
    let squashY = 1;
    let tiltRad = 0;

    if (f.state === 'idle') {
      const breath = Math.sin(f.stateFrame * 0.08) * 0.015;
      squashX = 1 - breath;
      squashY = 1 + breath;
    } else if (f.state === 'walk') {
      // Smooth continuous stride bob driven by actual displacement (0 when pinned against wall!)
      const b = f.visualWalkBlend;
      hopOffsetY = -(Math.sin(f.walkAnimPhase) * 0.5 + 0.5) * 4.5 * b;
      tiltRad = 0.045 * b;
    } else if (f.state === 'action' && f.currentAction) {
      const act = f.currentAction;
      const isNormal = act.id.startsWith('attack');
      const firstHb = act.hitboxes[0];
      if (isNormal && firstHb) {
        const startup = firstHb.startFrame;
        const activeEnd = firstHb.endFrame;
        if (f.stateFrame < startup) {
          // Crisp Disney-style anticipation pullback before the strike releases
          const t = Math.min(1, f.stateFrame / Math.max(1, startup - 1));
          const coil = Math.sin(t * Math.PI * 0.5);
          const isHeavy = act.id === 'attack4' || act.id === 'attack3';
          actionShiftX = -coil * (isHeavy ? 11 : 8);
          squashX = 1 - coil * (isHeavy ? 0.13 : 0.1);
          squashY = 1 + coil * (isHeavy ? 0.1 : 0.07);
          tiltRad = -coil * (isHeavy ? 0.14 : 0.1);
        } else if (f.stateFrame <= activeEnd + 2) {
          // Explosive forward snap into active hit frames
          const t = Math.min(
            1,
            (f.stateFrame - startup) / Math.max(1, activeEnd - startup + 2)
          );
          const burst = 1 - t * 0.55;
          const isFinisher = act.id === 'attack4';
          actionShiftX = burst * (isFinisher ? 11 : 7);
          squashX = 1 + burst * (isFinisher ? 0.15 : 0.11);
          squashY = 1 - burst * (isFinisher ? 0.09 : 0.06);
          tiltRad = burst * (isFinisher ? 0.1 : 0.06);
        } else {
          // Smooth follow-through settle across recovery frames
          const recLen = Math.max(1, act.totalFrames - activeEnd - 2);
          const recT = Math.min(1, (f.stateFrame - activeEnd - 2) / recLen);
          const ease = 1 - recT;
          actionShiftX = ease * 3;
          squashX = 1 + ease * 0.03;
          squashY = 1 - ease * 0.02;
          tiltRad = ease * 0.025;
        }
      } else {
        if (f.stateFrame <= 2) {
          squashX = 0.94;
          squashY = 1.04;
        } else if (f.stateFrame <= 9) {
          squashX = 1.08;
          squashY = 0.95;
          tiltRad = 0.035;
        }
      }
    } else if (f.state === 'launched') {
      tiltRad = Math.max(-0.45, Math.min(0.45, -f.vel.z * 0.035));
    } else if (f.state === 'knockdown') {
      // Tactile floor-impact squash settling smoothly on frames 0..5
      if (f.stateFrame <= 5) {
        const bounce = 1 - f.stateFrame / 5;
        const amp = f.knockdownKind === 'hard' ? 0.16 : 0.1;
        squashX = 1 + bounce * amp;
        squashY = 1 - bounce * amp;
      }
    } else if (f.state === 'wakeup') {
      if (f.wakeupKind === 'quick') {
        const hasDir = f.quickWakeupDir.x !== 0 || f.quickWakeupDir.y !== 0;
        if (hasDir) {
          const t = Math.min(1, f.stateFrame / 10);
          const s = Math.sin(t * Math.PI);
          const rollSign = f.quickWakeupDir.x * f.facing >= 0 ? 1 : -1;
          hopOffsetY = -s * 18;
          squashX = 1 + s * 0.14;
          squashY = 1 - s * 0.16;
          tiltRad = rollSign * s * 0.55;
        } else {
          const t = Math.min(1, f.stateFrame / 8);
          const s = Math.sin(t * Math.PI);
          hopOffsetY = -s * 26;
          squashX = 1 - s * 0.1;
          squashY = 1 + s * 0.12;
        }
      } else {
        const t = Math.min(1, f.stateFrame / 11);
        squashX = 1.12 - t * 0.12;
        squashY = 0.84 + t * 0.16;
      }
    }

    ctx.translate(
      proj.sx + vibX + actionShiftX * f.facing * proj.depthScale,
      proj.sy + vibY + hopOffsetY
    );

    if (f.invulnFrames > 0) {
      ctx.globalAlpha = Math.floor(f.invulnFrames / 3) % 2 === 0 ? 0.56 : 0.86;
    }

    ctx.scale(f.facing * proj.depthScale * squashX, proj.depthScale * squashY);
    if (tiltRad !== 0) {
      ctx.rotate(tiltRad);
    }

    const img = loaded?.poses[pose];
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -drawW * 0.5, -drawH + footOffsetY, drawW, drawH);

      // Blazing-fast pre-baked white hit flash overlay (0ms cost!)
      if (f.flashWhiteFrames > 0 && loaded.flashPoses[pose]) {
        ctx.save();
        ctx.globalAlpha = 0.78;
        ctx.drawImage(loaded.flashPoses[pose], -drawW * 0.5, -drawH + footOffsetY, drawW, drawH);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = f.def.themeColor;
      ctx.fillRect(-35, -140, 70, 140);
    }

    if (f.state === 'action' && f.currentAction) {
      const act = f.currentAction;
      const isNormal = act.id.startsWith('attack');
      const firstHb = act.hitboxes[0];

      // Readable startup anticipation glint for normal attacks (converges inward right before swing)
      if (isNormal && firstHb && f.stateFrame >= 1 && f.stateFrame < firstHb.startFrame) {
        const progress = f.stateFrame / firstHb.startFrame;
        const ringR = (1 - progress) * 26 + 7;
        ctx.save();
        ctx.translate(-8, -94);
        ctx.globalAlpha = 0.35 + progress * 0.55;
        ctx.strokeStyle = f.def.themeColor;
        ctx.lineWidth = act.id === 'attack4' ? 4 : 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 3 + progress * 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (act.vfxTag) {
        const vfxStart = isNormal && firstHb ? firstHb.startFrame : 3;
        const vfxEnd = isNormal && firstHb ? firstHb.endFrame + 3 : 13;
        if (f.stateFrame >= vfxStart && f.stateFrame <= vfxEnd) {
          this.drawActionSlashVFX(
            ctx,
            act.vfxTag,
            f.stateFrame - vfxStart,
            Math.max(4, vfxEnd - vfxStart + 1),
            act.id
          );
        }
      }
    }

    // Iconic anime bottom-rim glasses glint flash for 凛凛 on flash-step / ultimate!
    if (
      f.def.id === 'canele_duelist' &&
      f.state === 'action' &&
      ((f.currentAction?.id === 'skill2' && f.stateFrame >= 1 && f.stateFrame <= 10) ||
        (f.currentAction?.id === 'ultimate' && f.stateFrame <= 18))
    ) {
      const pulse = 1 - Math.abs(f.stateFrame - 5) / 6;
      const glintR = 16 + Math.max(0, pulse) * 26;
      ctx.save();
      ctx.translate(14, -158);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#FFB800';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? glintR : glintR * 0.22;
        const ang = (i * Math.PI) / 4;
        const gx = Math.cos(ang) * rad;
        const gy = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Blazing Gundam V-fin visor flare for 七言六方 on Visor Beam / Ultimate!
    if (
      f.def.id === 'qiyan_mecha' &&
      f.state === 'action' &&
      ((f.currentAction?.id === 'skill2' && f.stateFrame >= 1 && f.stateFrame <= 14) ||
        (f.currentAction?.id === 'ultimate' && f.stateFrame <= 20))
    ) {
      const flare = 1 - Math.abs(f.stateFrame - 6) / 10;
      const w = 26 + Math.max(0, flare) * 34;
      ctx.save();
      ctx.translate(18, -162);
      ctx.fillStyle = '#FF3B30';
      ctx.beginPath();
      ctx.ellipse(0, 0, w, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.65, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(-4, -10, 5 + Math.max(0, flare) * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Fierce crimson-gold brawler glasses glint for 草莓袜子 on Super-Armor Iron Punch / Ultimate!
    if (
      f.def.id === 'berry_striker' &&
      f.state === 'action' &&
      ((f.currentAction?.id === 'skill1' && f.stateFrame >= 1 && f.stateFrame <= 12) ||
        (f.currentAction?.id === 'ultimate' && f.stateFrame <= 20))
    ) {
      const pulse = 1 - Math.abs(f.stateFrame - 5) / 8;
      const glintR = 18 + Math.max(0, pulse) * 28;
      ctx.save();
      ctx.translate(16, -158);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#E11D48';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? glintR : glintR * 0.22;
        const ang = (i * Math.PI) / 4;
        const gx = Math.cos(ang) * rad;
        const gy = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Dazzling DSLR camera shutter star-flash glint for 西米露 on Shutter Snap / Ultimate!
    if (
      f.def.id === 'sago_shutter' &&
      f.state === 'action' &&
      ((f.currentAction?.id === 'skill2' && f.stateFrame >= 2 && f.stateFrame <= 14) ||
        (f.currentAction?.id === 'ultimate' && f.stateFrame <= 22))
    ) {
      const pulse = 1 - Math.abs((f.stateFrame % 8) - 4) / 4;
      const flashR = 16 + pulse * 30;
      ctx.save();
      ctx.translate(34, -124);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? flashR : flashR * 0.24;
        const ang = (i * Math.PI) / 4;
        const gx = Math.cos(ang) * rad;
        const gy = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Compact in-world Quick Wakeup prompt badge above downed human fighter when tech window is open!
    if (showQuickPrompt && f.state === 'knockdown' && f.canQuickWakeup()) {
      const bob = Math.sin(f.stateFrame * 0.55) * 3.5;
      const bx = proj.sx;
      const by = proj.groundSy - 102 + bob;
      const label = f.knockdownProtected
        ? '⚡倒地保护 · 快速起身'
        : f.slot === 0
        ? '⚡快速起身 [J]'
        : '⚡快速起身 [M/1]';
      ctx.save();
      ctx.font = '900 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 18;
      const ph = 24;
      ctx.fillStyle = f.knockdownProtected ? '#00F0FF' : '#E8FF00';
      ctx.strokeStyle = '#090A0F';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(bx - pw * 0.5, by - ph * 0.5, pw, ph, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#090A0F';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by + 1);
      ctx.restore();
    }
  }

  private drawActionSlashVFX(
    ctx: CanvasRenderingContext2D,
    tag: string,
    vfxFrame: number,
    vfxSpan: number,
    actionId?: string
  ): void {
    ctx.save();
    const alpha = Math.max(0, 1 - vfxFrame / Math.max(1, vfxSpan));
    ctx.globalAlpha = alpha * 0.88;

    // Differentiate slash trajectory per combo step so 1A->2A->3A->4A read cleanly
    if (actionId === 'attack2') {
      ctx.translate(0, -82);
      ctx.scale(1, -1);
      ctx.translate(0, 82);
    } else if (actionId === 'attack3') {
      ctx.translate(28, -82);
      ctx.rotate(-0.42);
      ctx.translate(-28, 82);
    } else if (actionId === 'attack4') {
      ctx.translate(30, -82);
      ctx.rotate(0.36);
      ctx.scale(1.16, 1.16);
      ctx.translate(-30, 82);
    }

    if (tag === 'slash_cyan' || tag === 'slash_pink') {
      ctx.strokeStyle = tag === 'slash_cyan' ? '#00F0FF' : '#FF3E9D';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(28, -82, 86, -0.85, 0.85);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (tag === 'slash_amber') {
      // Twin crisp silverware fencing slash arcs in caramel gold + electric violet
      ctx.strokeStyle = '#FFB800';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.92, 0.72);
      ctx.stroke();
      ctx.strokeStyle = '#A855F7';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.75, 0.95);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.72, 0.56);
      ctx.stroke();
    } else if (tag === 'slash_crimson') {
      // Bold ink-wash black brush sweep + Gundam crimson beam-saber + sky-blue edge
      ctx.strokeStyle = '#090A0F';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(30, -84, 94, -0.92, 0.82);
      ctx.stroke();
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(30, -84, 90, -0.86, 0.76);
      ctx.stroke();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(22, -78, 76, -0.7, 0.88);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(30, -84, 90, -0.68, 0.6);
      ctx.stroke();
    } else if (tag === 'slash_teal') {
      // Shanghai metro-mint + sunset coral commuter arc
      ctx.strokeStyle = '#2DD4BF';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(30, -82, 88, -0.88, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#FB923C';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(22, -76, 74, -0.72, 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(30, -82, 88, -0.65, 0.55);
      ctx.stroke();
    } else if (tag === 'slash_violet') {
      // Mystic Tarot royal-violet + starlight-gold + frost-blue razor card arc
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.92, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.75, 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.68, 0.58);
      ctx.stroke();
    } else if (tag === 'slash_orange') {
      // Vibrant Navel Orange + golden yellow + plum-violet citrus slash arc
      ctx.strokeStyle = '#FF7A00';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(30, -84, 90, -0.9, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#9333EA';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(22, -78, 76, -0.74, 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(30, -84, 90, -0.66, 0.56);
      ctx.stroke();
    } else if (tag === 'slash_indigo') {
      // Electric cobalt-indigo guitar chord arc + Livehouse hot-pink & star-gold overdrive edge
      ctx.strokeStyle = '#6366F1';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.92, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#F472B6';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.76, 0.94);
      ctx.stroke();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.68, 0.58);
      ctx.stroke();
    } else if (tag === 'slash_berry') {
      // Heavy martial-arts crimson-red + fighting-gold shockwave impact arc + crisp white core!
      ctx.strokeStyle = '#090A0F';
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.arc(32, -84, 96, -0.92, 0.82);
      ctx.stroke();
      ctx.strokeStyle = '#E11D48';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.88, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.76, 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.66, 0.56);
      ctx.stroke();
    } else if (tag === 'slash_mango') {
      // Golden Mango-Sago + Camera-Flash Cyan + Coconut-Cream pearl light sweep!
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.9, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.76, 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#FFFBEB';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 92, -0.66, 0.56);
      ctx.stroke();
    } else if (tag === 'slash_turbo') {
      // Korean Motorsport Performance-Blue + Racing-Red + Turbo-Gold exhaust torque arc!
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(32, -84, 94, -0.92, 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(24, -76, 76, -0.76, 0.94);
      ctx.stroke();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(32, -84, 94, -0.66, 0.56);
      ctx.stroke();
    } else if (tag === 'balloon_slam') {
      ctx.strokeStyle = '#FFE600';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(72, -65, 62 + vfxFrame * 4.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (tag === 'spark_gold') {
      ctx.fillStyle = '#FFE600';
      ctx.beginPath();
      ctx.arc(82, -88, 24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawDecoy(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    age: number,
    maxAge: number,
    kind:
      | 'wood_log'
      | 'grey_plush'
      | 'canele_plate'
      | 'hexa_cube'
      | 'coffee_badge'
      | 'tarot_card'
      | 'navel_orange'
      | 'cos_mic_stand'
      | 'berry_sock_glove'
      | 'sago_cup_cam'
      | 'turbo_pancake_cone',
    camX: number,
    camY: number
  ): void {
    const p = project25D({ x, y, z: Math.max(0, 22 - age * 0.8) }, camX, camY);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.globalAlpha = Math.max(0, 1 - age / maxAge);
    ctx.rotate(age * 0.07);

    if (kind === 'grey_plush') {
      ctx.fillStyle = '#9CA3AF';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-24, -68, 48, 62, 16);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-18, -72, 12, 0, Math.PI * 2);
      ctx.arc(18, -72, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'canele_plate') {
      // 凛凛's signature steaming Canelé on a silver saucer decoy!
      ctx.fillStyle = '#CBD5E1';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, -18, 36, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Caramelized fluted Canelé body
      ctx.fillStyle = '#5C2C16';
      ctx.beginPath();
      ctx.moveTo(-18, -20);
      ctx.lineTo(-14, -56);
      ctx.quadraticCurveTo(0, -64, 14, -56);
      ctx.lineTo(18, -20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden yellow cream dollop on top
      ctx.fillStyle = '#FFE047';
      ctx.beginPath();
      ctx.ellipse(0, -58, 9, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'hexa_cube') {
      // 七言六方's spinning holographic 6-sided Mecha Cube decoy!
      const r = 30;
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const hx = Math.cos(a) * r;
        const hy = -44 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner 3D cube Y-wireframe in glowing electric blue
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 3; i++) {
        const a = (i * 2 * Math.PI) / 3 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(0, -44);
        ctx.lineTo(Math.cos(a) * r, -44 + Math.sin(a) * r);
        ctx.stroke();
      }
    } else if (kind === 'coffee_badge') {
      // 老不死's spinning Iced Americano cup + Shanghai office lanyard badge decoy!
      ctx.fillStyle = '#451A03';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-16, -64);
      ctx.lineTo(16, -64);
      ctx.lineTo(12, -16);
      ctx.lineTo(-12, -16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Clear cup lid + black straw + ice cubes
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-19, -69, 38, 7);
      ctx.strokeRect(-19, -69, 38, 7);
      ctx.fillStyle = '#111827';
      ctx.fillRect(-3, -86, 6, 20);
      ctx.fillStyle = '#2DD4BF';
      ctx.fillRect(-9, -56, 8, 8);
      ctx.fillRect(2, -52, 8, 8);

      // Office ID badge dangling beside cup
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 3;
      ctx.fillRect(14, -46, 18, 24);
      ctx.strokeRect(14, -46, 18, 24);
    } else if (kind === 'tarot_card') {
      // 冷锋's hovering gilded Mystic Tarot Card decoy!
      ctx.fillStyle = '#1E1B4B';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-22, -74, 44, 68, 6);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 3;
      ctx.strokeRect(-17, -69, 34, 58);

      // Golden celestial star + crescent emblem
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(0, -40, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#C084FC';
      ctx.beginPath();
      ctx.arc(4, -42, 7, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'navel_orange') {
      // 小梅's plump glossy Navel Orange decoy!
      ctx.fillStyle = '#FF7A00';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, -40, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Citrus highlight + navel dimple + stem
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.ellipse(-9, -49, 8, 5, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#78350F';
      ctx.fillRect(-3, -72, 6, 8);
      ctx.beginPath();
      ctx.arc(0, -18, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'cos_mic_stand') {
      // 耶耶's Livehouse stage microphone stand + fluttering classical poetry scroll decoy!
      // Mic stand tripod & vertical pole
      ctx.strokeStyle = '#090A0F';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, -74);
      ctx.lineTo(0, -10);
      ctx.moveTo(0, -24);
      ctx.lineTo(-18, -4);
      ctx.moveTo(0, -24);
      ctx.lineTo(18, -4);
      ctx.stroke();

      ctx.strokeStyle = '#6366F1';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -72);
      ctx.lineTo(0, -12);
      ctx.stroke();

      // Retro vocal mic head with hot-pink ribbon
      ctx.fillStyle = '#E2E8F0';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(0, -78, 10, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F472B6';
      ctx.beginPath();
      ctx.arc(0, -64, 5, 0, Math.PI * 2);
      ctx.fill();

      // Cream classical Chinese poetry scroll tied to stand
      ctx.fillStyle = '#FEF3C7';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.fillRect(6, -60, 20, 32);
      ctx.strokeRect(6, -60, 20, 32);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(4, -63, 24, 5);
      ctx.fillRect(4, -30, 24, 5);
    } else if (kind === 'berry_sock_glove') {
      // 草莓袜子's signature Strawberry-Patterned High Sock + Crimson Boxing Glove decoy!
      // White crew sock silhouette with crimson cuff stripes
      ctx.fillStyle = '#FFF1F2';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-16, -72, 32, 52, 8);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(6, -18, 22, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crimson athletic stripes & cute berry dots on sock
      ctx.fillStyle = '#E11D48';
      ctx.fillRect(-14, -64, 28, 5);
      ctx.fillRect(-14, -55, 28, 4);
      ctx.beginPath();
      ctx.arc(-5, -39, 5.5, 0, Math.PI * 2);
      ctx.arc(8, -32, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Crimson boxing glove knuckle topper poking out of the sock!
      ctx.fillStyle = '#E11D48';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, -76, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(-11, -67, 22, 5);
    } else if (kind === 'sago_cup_cam') {
      // 西米露's overflowing Mango Coconut Sago dessert cup + mini pearl-white DSLR camera decoy!
      // Dessert cup filled with golden mango puree & white coconut milk
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-20, -60);
      ctx.lineTo(20, -60);
      ctx.lineTo(14, -14);
      ctx.lineTo(-14, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White creamy coconut layer + glistening sago pearls on top
      ctx.fillStyle = '#FFFBEB';
      ctx.beginPath();
      ctx.ellipse(0, -60, 21, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (const [px, py] of [[-9, -63], [0, -66], [9, -62], [-4, -56], [6, -57]]) {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Mini pearl-white camera charm beside cup
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(12, -48, 22, 16);
      ctx.strokeRect(12, -48, 22, 16);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(23, -40, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'turbo_pancake_cone') {
      // 书记's Racing Pit Traffic Cone + Chrome Turbocharger + Golden Shandong Pancake Roll decoy!
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-22, -12);
      ctx.lineTo(-6, -68);
      ctx.lineTo(6, -68);
      ctx.lineTo(22, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White reflective motorsport cone stripes
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-13, -36, 26, 9);
      ctx.fillRect(-9, -52, 18, 7);

      // Chrome performance-blue turbo snail perched on cone tip!
      ctx.fillStyle = '#0EA5E9';
      ctx.beginPath();
      ctx.arc(0, -74, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, -74, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#8B5A2B';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.fillRect(-20, -72, 40, 68);
      ctx.strokeRect(-20, -72, 40, 68);
      ctx.fillStyle = '#DEB887';
      ctx.beginPath();
      ctx.ellipse(0, -72, 20, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    p: ActiveProjectile,
    renderPos: Vec3,
    camX: number,
    camY: number
  ): void {
    const pt = project25D(renderPos, camX, camY);
    ctx.save();

    if (
      p.kind !== 'ghost_screech' &&
      p.kind !== 'canele_feast' &&
      p.kind !== 'qiyan_gundam_cannon' &&
      p.kind !== 'metro_rush_train' &&
      p.kind !== 'tarot_judgment' &&
      p.kind !== 'shawshank_redemption' &&
      p.kind !== 'literary_live_finale' &&
      p.kind !== 'berry_brawler_rush' &&
      p.kind !== 'shutter_flash_freeze' &&
      p.kind !== 'mango_sago_tsunami' &&
      p.kind !== 'secretary_n_supercar'
    ) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(pt.sx, pt.groundSy - 3, p.halfW * 0.7, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(pt.sx, pt.sy);

    switch (p.kind) {
      case 'grey_puppet': {
        ctx.scale(p.facing, 1);
        ctx.strokeStyle = '#00F0FF';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-95, -55);
        ctx.lineTo(0, -55);
        ctx.stroke();

        ctx.fillStyle = '#9CA3AF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, -52, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-22, -82, 15, 0, Math.PI * 2);
        ctx.arc(22, -82, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#00F0FF';
        ctx.beginPath();
        ctx.arc(12, -56, 6, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'pixel_star_fan': {
        ctx.translate(0, -48);
        ctx.rotate(p.age * 0.3);
        ctx.fillStyle = p.colorPrimary;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 30 : 13;
          const a = (i * Math.PI) / 5;
          const sx = Math.cos(a) * r;
          const sy = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'ghost_screech': {
        // 米老鼠「魔音鬼叫」— Expanding jagged anime sonic shockwaves + flying comic scream words!
        const progress = p.age / p.maxAge;
        const fade = Math.max(0, 1 - progress * 0.85);
        ctx.globalAlpha = fade;

        // 3 staggered jagged neon soundwave rings radiating out
        for (let ring = 0; ring < 3; ring++) {
          const rp = ((p.age + ring * 10) % 24) / 24;
          const radX = 50 + rp * (p.halfW + 15);
          const radY = 38 + rp * 125;
          ctx.strokeStyle = ring === 0 ? '#E8FF00' : ring === 1 ? '#FF2A85' : '#A855F7';
          ctx.lineWidth = 8 * (1 - rp * 0.55);
          ctx.beginPath();
          const spikes = 28;
          for (let i = 0; i <= spikes; i++) {
            const ang = (i / spikes) * Math.PI * 2;
            const jag = i % 2 === 0 ? 1.13 : 0.88;
            const rx = Math.cos(ang) * radX * jag;
            const ry = -85 + Math.sin(ang) * radY * jag;
            if (i === 0) ctx.moveTo(rx, ry);
            else ctx.lineTo(rx, ry);
          }
          ctx.closePath();
          ctx.stroke();
        }

        // Ground pressure ring (shows exact huge Y-axis OTG zone!)
        ctx.strokeStyle = '#FF2A85';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.45 + progress * 0.55), 54, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Hilarious flying slanted manga scream text!
        const wordIdx = Math.floor(p.age / 8) % SCREECH_WORDS.length;
        ctx.save();
        ctx.translate(0, -145 - progress * 48);
        ctx.rotate(Math.sin(p.age * 0.9) * 0.14);
        ctx.font = '900 34px "Russo One", "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(SCREECH_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 4 < 2 ? '#E8FF00' : '#FF2A85';
        ctx.fillText(SCREECH_WORDS[wordIdx], 0, 0);
        ctx.restore();
        break;
      }

      case 'drill_burrow': {
        // 钻头 2技能：高速破土黄金螺旋钻柱 + 飞溅岩块与电光环!
        ctx.scale(p.facing, 1);
        const spin = p.age * 0.45;
        // Ground fracture ring showing huge Y-axis OTG zone
        ctx.strokeStyle = '#FF8800';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.9, 28, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Spinning golden-orange upward-angled drill cone erupting from earth
        ctx.save();
        ctx.rotate(0.28);
        const coneGrad = ctx.createLinearGradient(-48, -125, 48, 0);
        coneGrad.addColorStop(0, '#FFF3B0');
        coneGrad.addColorStop(0.45, '#FF9500');
        coneGrad.addColorStop(1, '#D9480F');
        ctx.fillStyle = coneGrad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -132);
        ctx.lineTo(44, -8);
        ctx.lineTo(-44, -8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Animated spiral threads along the drill cone
        ctx.strokeStyle = '#00E5FF';
        ctx.lineWidth = 4;
        for (let i = 0; i < 4; i++) {
          const t = ((i / 4 + (spin % 1)) % 1);
          const y = -12 - t * 105;
          const hw = 40 * (1 - t * 0.85);
          ctx.beginPath();
          ctx.moveTo(-hw, y + 6);
          ctx.lineTo(hw, y - 6);
          ctx.stroke();
        }
        ctx.restore();
        break;
      }

      case 'giga_drill_beam': {
        // 钻头 奥义：超银河巨钻正面螺旋贯通碾压!
        ctx.scale(p.facing, 1);
        const pulse = 1 + Math.sin(p.age * 0.95) * 0.08;
        const len = 320 * pulse;
        const baseR = 118 * pulse;

        // Outer electric-cyan vortex aura
        const aura = ctx.createRadialGradient(20, -90, 20, 20, -90, len * 0.72);
        aura.addColorStop(0, 'rgba(255, 220, 80, 0.55)');
        aura.addColorStop(0.55, 'rgba(0, 229, 255, 0.25)');
        aura.addColorStop(1, 'rgba(0, 229, 255, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(20, -90, len * 0.72, 0, Math.PI * 2);
        ctx.fill();

        // Giant horizontal golden Giga Drill cone!
        const drillGrad = ctx.createLinearGradient(-len * 0.45, -90 - baseR, len * 0.55, -90 + baseR);
        drillGrad.addColorStop(0, '#FF6B00');
        drillGrad.addColorStop(0.45, '#FFE600');
        drillGrad.addColorStop(0.75, '#FFFFFF');
        drillGrad.addColorStop(1, '#00E5FF');
        ctx.fillStyle = drillGrad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(len * 0.62, -90);
        ctx.lineTo(-len * 0.48, -90 - baseR);
        ctx.lineTo(-len * 0.48, -90 + baseR);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Fast-spinning spiral ridges across the Giga Drill
        ctx.strokeStyle = '#090A0F';
        ctx.lineWidth = 6;
        const shift = (p.age * 16) % 52;
        for (let rx = -len * 0.42 + shift; rx < len * 0.52; rx += 52) {
          const frac = 1 - (rx + len * 0.48) / (len * 1.1);
          const halfH = Math.max(8, baseR * frac);
          ctx.beginPath();
          ctx.moveTo(rx - 14, -90 - halfH);
          ctx.lineTo(rx + 14, -90 + halfH);
          ctx.stroke();
        }
        break;
      }

      case 'bouncing_balloon': {
        ctx.fillStyle = '#FF66B5';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, -52, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(-34, -96, 16, 10, -0.5, 0, Math.PI * 2);
        ctx.ellipse(34, -96, 16, 10, 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.beginPath();
        ctx.ellipse(-16, -70, 16, 9, -0.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'earth_tremor': {
        const expand = p.age / p.maxAge;
        ctx.strokeStyle = '#E8FF00';
        ctx.lineWidth = 8 * (1 - expand);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * expand, 42 * expand, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }

      case 'master_spark_beam': {
        const pulse = 1 + Math.sin(p.age * 0.9) * 0.14;
        const h = 135 * pulse;
        const grad = ctx.createLinearGradient(0, -60 - h * 0.5, 0, -60 + h * 0.5);
        grad.addColorStop(0, '#FF2A85');
        grad.addColorStop(0.25, '#FFE600');
        grad.addColorStop(0.5, '#FFFFFF');
        grad.addColorStop(0.75, '#00F0FF');
        grad.addColorStop(1, '#FF2A85');
        ctx.fillStyle = grad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.fillRect(-p.halfW, -65 - h * 0.5, p.halfW * 2, h);
        ctx.strokeRect(-p.halfW, -65 - h * 0.5, p.halfW * 2, h);
        break;
      }

      case 'pink_meteor': {
        const r = 155 + Math.sin(p.age * 0.8) * 18;
        const grad = ctx.createRadialGradient(0, -95, 18, 0, -95, r);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.45, '#FF66B5');
        grad.addColorStop(0.85, '#FF1E7A');
        grad.addColorStop(1, 'rgba(255, 30, 122, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, -95, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFE600';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, -95, r * 0.82, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }

      case 'silver_saucer': {
        // 凛凛 1技能：银盘回旋镖 (高速旋转金属银盘 + 焦糖紫金切风环 + 环绕刀叉光刃)
        const spin = p.age * 0.55 * p.facing;
        ctx.save();
        ctx.translate(0, -56);

        // Outer amber-violet boomerang energy trail
        ctx.strokeStyle = '#A855F7';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(0, 0, 56, 22, 0, spin, spin + Math.PI * 1.45);
        ctx.stroke();

        ctx.strokeStyle = '#FFB800';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, 48, 18, 0, spin + Math.PI, spin + Math.PI * 2.35);
        ctx.stroke();

        // Gleaming metallic silver saucer disc
        const discGrad = ctx.createLinearGradient(-40, -14, 40, 14);
        discGrad.addColorStop(0, '#F8FAFC');
        discGrad.addColorStop(0.45, '#94A3B8');
        discGrad.addColorStop(0.75, '#FFFFFF');
        discGrad.addColorStop(1, '#64748B');
        ctx.fillStyle = discGrad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, 40, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner dish rim + orbiting silverware glints
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 24, 8, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Orbiting silver blade needles
        for (let b = 0; b < 2; b++) {
          const ang = spin + b * Math.PI;
          const bx = Math.cos(ang) * 46;
          const by = Math.sin(ang) * 16;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(ang + Math.PI * 0.5);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(0, -16);
          ctx.lineTo(5, 8);
          ctx.lineTo(0, 14);
          ctx.lineTo(-5, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();
        break;
      }

      case 'canele_bomb': {
        // 凛凛 2技能：延时焦糖可露丽爆弹 (蓄力悬停 -> 巨幅焦糖奶油星爆!)
        const detAge = p.activeStartAge ?? 16;
        if (p.age < detAge) {
          const charge = p.age / detAge;
          const bob = Math.sin(p.age * 0.5) * 6;
          const pulseScale = 1 + charge * 0.25 + Math.sin(p.age * 1.4) * 0.08;

          // Ground danger preview ring showing exact wide-Y blast zone!
          ctx.strokeStyle = charge > 0.65 ? '#FFB800' : '#A855F7';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.35 + charge * 0.65), 44 * (0.35 + charge * 0.65), 0, 0, Math.PI * 2);
          ctx.stroke();

          // Floating spinning silver plate + Canelé pastry building golden heat
          ctx.save();
          ctx.translate(0, -48 + bob);
          ctx.scale(pulseScale, pulseScale);

          ctx.fillStyle = '#CBD5E1';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(0, 12, 32, 10, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = charge > 0.72 && p.age % 2 === 0 ? '#FFB800' : '#5C2C16';
          ctx.beginPath();
          ctx.moveTo(-16, 10);
          ctx.lineTo(-12, -22);
          ctx.quadraticCurveTo(0, -29, 12, -22);
          ctx.lineTo(16, 10);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#FFE047';
          ctx.beginPath();
          ctx.ellipse(0, -24, 8, 5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else {
          // DETONATED! Radiant caramelized gold + violet star burst!
          const blastProg = (p.age - detAge) / Math.max(1, p.maxAge - detAge);
          const fade = Math.max(0, 1 - blastProg * 0.92);
          ctx.globalAlpha = fade;

          const rad = 55 + blastProg * (p.halfW + 18);
          const grad = ctx.createRadialGradient(0, -68, 10, 0, -68, rad);
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.35, '#FFE047');
          grad.addColorStop(0.7, '#FFB800');
          grad.addColorStop(0.92, '#A855F7');
          grad.addColorStop(1, 'rgba(168, 85, 247, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, -68, rad, 0, Math.PI * 2);
          ctx.fill();

          // Sharp anime starburst polygon
          ctx.save();
          ctx.translate(0, -68);
          ctx.rotate(blastProg * 0.9);
          ctx.strokeStyle = '#000000';
          ctx.fillStyle = '#FFE047';
          ctx.lineWidth = 4;
          ctx.beginPath();
          const spikes = 16;
          for (let i = 0; i < spikes; i++) {
            const sr = i % 2 === 0 ? rad * 0.95 : rad * 0.42;
            const a = (i / spikes) * Math.PI * 2;
            const sx = Math.cos(a) * sr;
            const sy = Math.sin(a) * sr;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          // Ground OTG shockwave ellipse
          ctx.strokeStyle = '#FFB800';
          ctx.lineWidth = 7 * (1 - blastProg * 0.65);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.55 + blastProg * 0.45), 48, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }

      case 'canele_feast': {
        // 凛凛 奥义：午后茶会·千刃可露丽盛宴!
        const progress = p.age / p.maxAge;
        const fade = progress > 0.82 ? (1 - progress) / 0.18 : 1;
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Giant gleaming silver banquet platter ring on the ground
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.92, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#FFB800';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.74, 54, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 2. Molten caramel-gold & violet energy pillar
        const pulse = 1 + Math.sin(p.age * 0.7) * 0.1;
        const pillarGrad = ctx.createRadialGradient(0, -95, 16, 0, -95, 190 * pulse);
        pillarGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        pillarGrad.addColorStop(0.35, 'rgba(255, 184, 0, 0.78)');
        pillarGrad.addColorStop(0.7, 'rgba(168, 85, 247, 0.42)');
        pillarGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = pillarGrad;
        ctx.beginPath();
        ctx.arc(0, -95, 190 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // 3. Colossal iconic Canelé silhouette rising from center silver saucer
        ctx.save();
        ctx.translate(0, -18 + Math.sin(p.age * 0.45) * 6);
        ctx.fillStyle = '#CBD5E1';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, -4, 96, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#5C2C16';
        ctx.beginPath();
        ctx.moveTo(-52, -8);
        ctx.lineTo(-40, -112);
        ctx.quadraticCurveTo(0, -132, 40, -112);
        ctx.lineTo(52, -8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing golden cream crown
        ctx.fillStyle = '#FFE047';
        ctx.beginPath();
        ctx.ellipse(0, -118, 24, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // 4. Whirling storm of 8 gleaming silver forks & knives slashing across the banquet!
        for (let i = 0; i < 8; i++) {
          const ang = p.age * 0.34 + (i * Math.PI) / 4;
          const rx = Math.cos(ang) * (120 + (i % 2) * 62);
          const ry = -95 + Math.sin(ang) * 76;
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(ang + Math.PI * 0.5);

          // Slash trail behind each blade
          ctx.strokeStyle = i % 2 === 0 ? '#FFB800' : '#A855F7';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(0, 18);
          ctx.lineTo(0, 56);
          ctx.stroke();

          // Gleaming silver blade / fork silhouette
          ctx.fillStyle = '#F8FAFC';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(0, -28);
          ctx.lineTo(7, 10);
          ctx.lineTo(3, 22);
          ctx.lineTo(-3, 22);
          ctx.lineTo(-7, 10);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 5. Bold comic manga feast callout flash
        const wordIdx = Math.floor(p.age / 14) % FEAST_WORDS.length;
        ctx.save();
        ctx.translate(0, -182 - progress * 24);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.08);
        ctx.font = '900 34px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(FEAST_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#FFE047' : '#FFFFFF';
        ctx.fillText(FEAST_WORDS[wordIdx], 0, 0);
        ctx.restore();
        break;
      }

      case 'hexa_funnels': {
        // 七言六方 1技能：六方浮游炮阵 (3D六方机甲立方体悬停锁定 -> 收束光束突射!)
        const launchAge = p.activeStartAge ?? 8;
        ctx.save();
        ctx.translate(0, -58);

        if (p.age >= launchAge) {
          // Blazing crimson-blue beam propulsion tail when firing!
          ctx.save();
          ctx.scale(p.facing, 1);
          const tailGrad = ctx.createLinearGradient(-115, 0, 12, 0);
          tailGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          tailGrad.addColorStop(0.45, p.colorSecondary);
          tailGrad.addColorStop(0.8, p.colorPrimary);
          tailGrad.addColorStop(1, '#FFFFFF');
          ctx.fillStyle = tailGrad;
          ctx.beginPath();
          ctx.moveTo(14, -14);
          ctx.lineTo(-115, -3);
          ctx.lineTo(-115, 3);
          ctx.lineTo(14, 14);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else {
          // Sci-fi lock-on hexagonal reticle pulsing during charge!
          const charge = p.age / launchAge;
          ctx.strokeStyle = p.colorSecondary;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 38 - charge * 12, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Rotating armored 3D hexagonal mecha cube
        ctx.rotate(p.age * 0.24 * p.facing);
        const r = 24;
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const hx = Math.cos(a) * r;
          const hy = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = p.colorPrimary;
        ctx.lineWidth = 3;
        ctx.stroke();

        // Inner isometric cube edges + glowing core
        ctx.strokeStyle = p.colorSecondary;
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const a = (i * 2 * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          ctx.stroke();
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'visor_beam': {
        // 七言六方 2技能：高达墨镜激光冲 (炽红+电光蓝双轨激光束 + 水墨边缘冲击!)
        const progress = p.age / p.maxAge;
        const fade = Math.max(0, 1 - Math.pow(progress, 2));
        const h = (56 + Math.sin(p.age * 1.4) * 10) * (1 - progress * 0.35);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.scale(p.facing, 1);

        // Outer black ink-wash shock aura
        ctx.fillStyle = 'rgba(9, 10, 15, 0.72)';
        ctx.fillRect(-p.halfW, -82 - h * 0.65, p.halfW * 2, h * 1.3);

        // Core Gundam crimson-white-blue horizontal laser
        const grad = ctx.createLinearGradient(0, -82 - h * 0.5, 0, -82 + h * 0.5);
        grad.addColorStop(0, '#38BDF8');
        grad.addColorStop(0.22, '#FF3B30');
        grad.addColorStop(0.5, '#FFFFFF');
        grad.addColorStop(0.78, '#FF3B30');
        grad.addColorStop(1, '#38BDF8');
        ctx.fillStyle = grad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.fillRect(-p.halfW, -82 - h * 0.5, p.halfW * 2, h);
        ctx.strokeRect(-p.halfW, -82 - h * 0.5, p.halfW * 2, h);

        // Front muzzle starburst at beam origin
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-p.halfW + 10, -82, h * 0.62, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'qiyan_gundam_cannon': {
        // 七言六方 奥义：七言绝句·六方高达降临!
        const progress = p.age / p.maxAge;
        const fade = progress > 0.84 ? (1 - progress) / 0.16 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Giant 6-sided Mecha Hexagonal Gate ring on the ground
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + p.age * 0.04;
          const gx = Math.cos(a) * p.halfW * 0.88;
          const gy = Math.sin(a) * 62;
          if (i === 0) ctx.moveTo(gx, gy);
          else ctx.lineTo(gx, gy);
        }
        ctx.closePath();
        ctx.stroke();

        // 2. Colossal horizontal Gundam Crimson-Cyan-White Hyper Cannon wrapped in ink-wash black border
        const pulse = 1 + Math.sin(p.age * 0.85) * 0.12;
        const bh = 148 * pulse;
        ctx.fillStyle = 'rgba(9, 10, 15, 0.82)';
        ctx.fillRect(-p.halfW, -88 - bh * 0.62, p.halfW * 2, bh * 1.24);

        const beamGrad = ctx.createLinearGradient(0, -88 - bh * 0.5, 0, -88 + bh * 0.5);
        beamGrad.addColorStop(0, '#090A0F');
        beamGrad.addColorStop(0.14, '#38BDF8');
        beamGrad.addColorStop(0.32, '#FF3B30');
        beamGrad.addColorStop(0.5, '#FFFFFF');
        beamGrad.addColorStop(0.68, '#FF3B30');
        beamGrad.addColorStop(0.86, '#38BDF8');
        beamGrad.addColorStop(1, '#090A0F');
        ctx.fillStyle = beamGrad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.fillRect(-p.halfW, -88 - bh * 0.5, p.halfW * 2, bh);
        ctx.strokeRect(-p.halfW, -88 - bh * 0.5, p.halfW * 2, bh);

        // 3. SIX orbiting armored hexagonal mecha cubes channeling the cannon!
        for (let i = 0; i < 6; i++) {
          const ang = p.age * 0.28 + (i * Math.PI) / 3;
          const cx = -p.halfW * 0.45 + Math.cos(ang) * 145;
          const cy = -88 + Math.sin(ang) * 98;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ang);
          ctx.fillStyle = '#0F172A';
          ctx.strokeStyle = i % 2 === 0 ? '#FF3B30' : '#38BDF8';
          ctx.lineWidth = 4;
          ctx.beginPath();
          for (let v = 0; v < 6; v++) {
            const va = (v * Math.PI) / 3;
            const vx = Math.cos(va) * 24;
            const vy = Math.sin(va) * 24;
            if (v === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 4. Bold comic manga Gundam-ink callout flash!
        const wordIdx = Math.floor(p.age / 14) % GUNDAM_WORDS.length;
        ctx.save();
        ctx.translate(0, -186 - progress * 22);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.08);
        ctx.font = '900 36px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(GUNDAM_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#FF3B30' : '#38BDF8';
        ctx.fillText(GUNDAM_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'rolling_suitcase': {
        // 老不死 1技能：早高峰拉杆箱冲锋 (高速滚压黑金属硬壳箱 + 万向轮火花 + 速度线!)
        ctx.save();
        ctx.scale(p.facing, 1);
        const bounce = Math.abs(Math.sin(p.age * 0.55)) * 5;
        ctx.translate(0, -bounce);

        // Speed trail behind suitcase
        ctx.strokeStyle = '#2DD4BF';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(-90, -56);
        ctx.lineTo(-28, -56);
        ctx.stroke();
        ctx.strokeStyle = '#FB923C';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-78, -28);
        ctx.lineTo(-28, -28);
        ctx.stroke();

        // Tilted sleek black ribbed aluminum suitcase
        ctx.rotate(0.14);
        // Telescopic handle extended
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 5;
        ctx.strokeRect(-14, -108, 28, 30);

        // Main black hard-shell body
        ctx.fillStyle = '#18181B';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(-28, -80, 56, 70, 8);
        ctx.fill();
        ctx.stroke();

        // Metallic aluminum ribs & corner rivets
        ctx.strokeStyle = '#52525B';
        ctx.lineWidth = 2.5;
        for (let rx = -16; rx <= 16; rx += 8) {
          ctx.beginPath();
          ctx.moveTo(rx, -74);
          ctx.lineTo(rx, -16);
          ctx.stroke();
        }
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(-24, -76, 8, 8);
        ctx.fillRect(16, -76, 8, 8);

        // Spinning caster wheels
        ctx.fillStyle = '#FB923C';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-18, -6, 7, 0, Math.PI * 2);
        ctx.arc(18, -6, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'coffee_splash': {
        // 老不死 2技能：冰美式续命爆 (双环咖啡因震荡波 + 飞溅大冰块 + 早八清醒漫画特效!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.7 ? Math.max(0, (1 - progress) / 0.3) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Twin expanding ground wide-Y mint & coral shockwave rings
        ctx.strokeStyle = '#2DD4BF';
        ctx.lineWidth = 8 * (1 - progress * 0.45);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.35 + progress * 0.65), 58 * (0.35 + progress * 0.65), 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#FB923C';
        ctx.lineWidth = 5 * (1 - progress * 0.45);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.2 + progress * 0.52), 42 * (0.2 + progress * 0.52), 0, 0, Math.PI * 2);
        ctx.stroke();

        // Expanding dark-roast espresso + neon-mint shockwave halo
        const r = 56 + progress * (p.halfW * 0.9);
        const grad = ctx.createRadialGradient(0, -72, 12, 0, -72, r);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        grad.addColorStop(0.35, 'rgba(45, 212, 191, 0.82)');
        grad.addColorStop(0.7, 'rgba(120, 53, 15, 0.68)');
        grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, -72, r, 0, Math.PI * 2);
        ctx.fill();

        // 8 crisp rotating ice cubes exploding outward!
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + progress * 0.95;
          const dist = 42 + progress * 124;
          const ix = Math.cos(ang) * dist;
          const iy = -76 + Math.sin(ang) * dist * 0.68;
          ctx.save();
          ctx.translate(ix, iy);
          ctx.rotate(ang + p.age * 0.25);
          ctx.fillStyle = i % 2 === 0 ? '#E0F2FE' : '#2DD4BF';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3.5;
          ctx.fillRect(-12, -12, 24, 24);
          ctx.strokeRect(-12, -12, 24, 24);
          ctx.restore();
        }

        // Bold manga caffeine splash word
        ctx.save();
        ctx.translate(0, -148 - progress * 28);
        ctx.font = '900 28px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('早八清醒!!', 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#2DD4BF' : '#FB923C';
        ctx.fillText('早八清醒!!', 0, 0);
        ctx.restore();
        ctx.restore();
        break;
      }

      case 'metro_rush_train': {
        // 老不死 奥义：魔都早高峰·二号线终极打卡 (上海地铁二号线极速冲撞!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.84 ? (1 - progress) / 0.16 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);
        ctx.scale(p.facing, 1);

        // 1. Glowing Shanghai Metro Line 2 rail tracks on ground
        ctx.strokeStyle = '#2DD4BF';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(-p.halfW, -14);
        ctx.lineTo(p.halfW, -14);
        ctx.moveTo(-p.halfW, 14);
        ctx.lineTo(p.halfW, 14);
        ctx.stroke();

        // 2. High-speed bullet train roaring through the lane!
        const slideX = -160 + Math.min(1, progress * 2.4) * 195 + Math.sin(p.age * 0.8) * 6;
        const trainW = 640;
        const trainH = 128;

        // Speed energy slipstream aura
        const slipGrad = ctx.createLinearGradient(slideX - trainW * 0.5, -80, slideX + trainW * 0.55, -80);
        slipGrad.addColorStop(0, 'rgba(45, 212, 191, 0)');
        slipGrad.addColorStop(0.5, 'rgba(45, 212, 191, 0.38)');
        slipGrad.addColorStop(1, 'rgba(251, 146, 60, 0.72)');
        ctx.fillStyle = slipGrad;
        ctx.fillRect(slideX - trainW * 0.55, -162, trainW * 1.15, trainH + 28);

        // Sleek white-silver metro car body with angled aerodynamic nose
        ctx.fillStyle = '#F8FAFC';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(slideX - trainW * 0.5, -152);
        ctx.lineTo(slideX + trainW * 0.36, -152);
        ctx.quadraticCurveTo(slideX + trainW * 0.54, -142, slideX + trainW * 0.52, -40);
        ctx.lineTo(slideX - trainW * 0.5, -40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Iconic Shanghai Metro Line 2 bright emerald/mint stripe + coral accent!
        ctx.fillStyle = '#2DD4BF';
        ctx.fillRect(slideX - trainW * 0.49, -86, trainW * 0.96, 18);
        ctx.fillStyle = '#FB923C';
        ctx.fillRect(slideX - trainW * 0.49, -66, trainW * 0.96, 7);

        // Glowing train windows & cab windshield
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        for (let wx = slideX - trainW * 0.42; wx < slideX + trainW * 0.24; wx += 74) {
          ctx.fillRect(wx, -138, 52, 38);
          ctx.strokeRect(wx, -138, 52, 38);
        }
        // Aerodynamic driver windshield + blazing headlights
        ctx.fillStyle = '#22D3EE';
        ctx.beginPath();
        ctx.moveTo(slideX + trainW * 0.3, -142);
        ctx.lineTo(slideX + trainW * 0.47, -132);
        ctx.lineTo(slideX + trainW * 0.45, -96);
        ctx.lineTo(slideX + trainW * 0.3, -96);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFE600';
        ctx.beginPath();
        ctx.arc(slideX + trainW * 0.48, -56, 10, 0, Math.PI * 2);
        ctx.fill();

        // 3. Bold Shanghai commuter comic callout flash (unflipped so Chinese text reads cleanly!)
        ctx.scale(p.facing, 1);
        const wordIdx = Math.floor(p.age / 14) % METRO_WORDS.length;
        ctx.save();
        ctx.translate(0, -184 - progress * 20);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.08);
        ctx.font = '900 36px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(METRO_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#2DD4BF' : '#FB923C';
        ctx.fillText(METRO_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'tarot_cards': {
        // 冷锋 1技能：冷锋三连飞牌 (旋转紫金锐刃塔罗牌 + 寒锋拖尾!)
        ctx.save();
        ctx.translate(0, -56);

        // Frost-violet & star-gold slicing motion tail
        ctx.save();
        ctx.scale(p.facing, 1);
        const trail = ctx.createLinearGradient(-84, 0, 12, 0);
        trail.addColorStop(0, 'rgba(192, 132, 252, 0)');
        trail.addColorStop(0.55, p.colorPrimary);
        trail.addColorStop(1, '#FDE047');
        ctx.fillStyle = trail;
        ctx.beginPath();
        ctx.moveTo(16, -12);
        ctx.lineTo(-84, -3);
        ctx.lineTo(-84, 3);
        ctx.lineTo(16, 12);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Spinning ornate gilded indigo Tarot card
        ctx.rotate(p.age * 0.42 * p.facing);
        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(-16, -24, 32, 48, 4);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-12, -20, 24, 40);

        // Glowing 4-point star emblem in center
        ctx.fillStyle = p.colorPrimary;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const sr = i % 2 === 0 ? 11 : 4;
          const a = (i * Math.PI) / 4;
          const sx = Math.cos(a) * sr;
          const sy = Math.sin(a) * sr;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'tarot_tower': {
        // 冷锋 2技能·抽牌①「XVI·高塔」：星盘锁定 -> 天降紫金神雷柱!
        const strikeAge = p.activeStartAge ?? 6;
        const progress = p.age / p.maxAge;
        const fade = progress > 0.72 ? Math.max(0, (1 - progress) / 0.28) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Ground golden-violet Tarot magic circle
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.9, 44, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.62, 30, 0, 0, Math.PI * 2);
        ctx.stroke();

        if (p.age >= strikeAge) {
          // Blazing celestial sky-to-ground lightning pillar!
          const bw = 96 + Math.sin(p.age * 1.4) * 14;
          const beamGrad = ctx.createLinearGradient(-bw * 0.5, 0, bw * 0.5, 0);
          beamGrad.addColorStop(0, 'rgba(192, 132, 252, 0.2)');
          beamGrad.addColorStop(0.25, '#C084FC');
          beamGrad.addColorStop(0.5, '#FFFFFF');
          beamGrad.addColorStop(0.75, '#FDE047');
          beamGrad.addColorStop(1, 'rgba(192, 132, 252, 0.2)');
          ctx.fillStyle = beamGrad;
          ctx.fillRect(-bw * 0.5, -340, bw, 340);

          // Jagged lightning bolt down the core
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(0, -340);
          ctx.lineTo(-22, -250);
          ctx.lineTo(24, -170);
          ctx.lineTo(-18, -90);
          ctx.lineTo(14, -20);
          ctx.lineTo(0, 0);
          ctx.stroke();
        }

        // Giant hovering XVI · THE TOWER Tarot card at top!
        ctx.save();
        ctx.translate(0, -210 - Math.sin(p.age * 0.35) * 6);
        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(-26, -40, 52, 80, 6);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 3;
        ctx.strokeRect(-21, -35, 42, 70);
        ctx.font = '900 18px "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FDE047';
        ctx.fillText('XVI', 0, -14);
        ctx.font = '900 16px "PingFang SC", sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('高塔', 0, 14);
        ctx.restore();
        ctx.restore();
        break;
      }

      case 'tarot_moon': {
        // 冷锋 2技能·抽牌②「XVIII·月亮」：星月护体回血 + 巨型弦月冲击波!
        const progress = p.age / p.maxAge;
        const fade = progress > 0.72 ? Math.max(0, (1 - progress) / 0.28) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Expanding wide-Y moonlit mystic barrier rings
        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 8 * (1 - progress * 0.45);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.35 + progress * 0.65), 58 * (0.35 + progress * 0.65), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.22 + progress * 0.5), 42 * (0.22 + progress * 0.5), 0, 0, Math.PI * 2);
        ctx.stroke();

        // Luminous moon-violet aura halo
        const r = 64 + progress * 115;
        const grad = ctx.createRadialGradient(0, -82, 14, 0, -82, r);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        grad.addColorStop(0.38, 'rgba(192, 132, 252, 0.75)');
        grad.addColorStop(0.75, 'rgba(56, 189, 248, 0.35)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, -82, r, 0, Math.PI * 2);
        ctx.fill();

        // Radiant Golden Crescent Moon emblem hovering above!
        ctx.save();
        ctx.translate(0, -142 - progress * 24);
        ctx.fillStyle = '#FDE047';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0.4, Math.PI * 1.65);
        ctx.arc(14, -4, 26, Math.PI * 1.55, 0.48, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Comic label
        ctx.save();
        ctx.translate(0, -184 - progress * 20);
        ctx.font = '900 28px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('XVIII·月亮守护!!', 0, 0);
        ctx.fillStyle = '#FDE047';
        ctx.fillText('XVIII·月亮守护!!', 0, 0);
        ctx.restore();
        ctx.restore();
        break;
      }

      case 'tarot_wheel': {
        // 冷锋 2技能·抽牌③「X·命运之轮」：高速旋转星金八辐命运巨轮!
        ctx.save();
        ctx.translate(0, -76);
        ctx.rotate(p.age * 0.28 * p.facing);

        const r = 64;
        // Outer celestial gold & royal violet wheel ring
        ctx.fillStyle = 'rgba(30, 27, 75, 0.85)';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, r - 6, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
        ctx.stroke();

        // 8 golden astrological wheel spokes
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 4;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
          ctx.stroke();
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'tarot_judgment': {
        // 冷锋 奥义：大阿卡纳·命运审判终局 (巨型星盘法阵 + 七张大阿卡纳星辉光瀑!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.84 ? (1 - progress) / 0.16 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Giant rotating golden-violet astrological magic circle on ground
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.92, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.72, 52, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 2. Radiant celestial violet-gold judgment pillar aura
        const pulse = 1 + Math.sin(p.age * 0.75) * 0.1;
        const aura = ctx.createRadialGradient(0, -108, 20, 0, -108, 240 * pulse);
        aura.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        aura.addColorStop(0.32, 'rgba(253, 224, 71, 0.65)');
        aura.addColorStop(0.68, 'rgba(192, 132, 252, 0.45)');
        aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, -108, 240 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // 3. SEVEN colossal Major Arcana Tarot Cards fanned across the sky raining frost-gold beams!
        for (let i = 0; i < 7; i++) {
          const offset = i - 3;
          const cx = offset * 82;
          const cy = -148 - (3 - Math.abs(offset)) * 18 + Math.sin(p.age * 0.35 + i) * 7;
          const rot = offset * 0.12;

          // Starlight judgment beam dropping from each Tarot card to the ground
          ctx.fillStyle = i % 2 === 0 ? 'rgba(192, 132, 252, 0.34)' : 'rgba(253, 224, 71, 0.32)';
          ctx.fillRect(cx - 18, cy, 36, Math.abs(cy));

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rot);
          ctx.fillStyle = '#1E1B4B';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(-24, -38, 48, 76, 5);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(-19, -33, 38, 66);

          ctx.font = '900 17px "Arial Black", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FDE047';
          ctx.fillText(ARCANA_ROMANS[i], 0, 6);
          ctx.restore();
        }

        // 4. Bold comic Tarot judgment callout
        const wordIdx = Math.floor(p.age / 14) % TAROT_WORDS.length;
        ctx.save();
        ctx.translate(0, -238 - progress * 16);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.07);
        ctx.font = '900 36px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(TAROT_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#FDE047' : '#C084FC';
        ctx.fillText(TAROT_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'navel_orange_volley': {
        // 小梅 1技能：鲜榨脐橙连环弹 (高速旋转弹跳大脐橙 + 鲜榨橙汁金光!)
        ctx.save();
        ctx.translate(0, -34);

        // Citrus splash motion halo
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 38, p.age * 0.4, p.age * 0.4 + Math.PI * 1.25);
        ctx.stroke();

        // Spinning plump glossy Navel Orange
        ctx.rotate(p.age * 0.34 * p.facing);
        const og = ctx.createRadialGradient(-10, -10, 4, 0, 0, 32);
        og.addColorStop(0, '#FDE047');
        og.addColorStop(0.42, '#FF8C00');
        og.addColorStop(1, '#EA580C');
        ctx.fillStyle = og;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Characteristic navel dimple & top stem
        ctx.fillStyle = '#7C2D12';
        ctx.beginPath();
        ctx.arc(0, -24, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7C2D12';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 22, 6, 0, Math.PI);
        ctx.stroke();

        // Glossy specular shine
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.beginPath();
        ctx.ellipse(-11, -11, 9, 5, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'white_night_sun': {
        // 小梅 2技能：白夜行·幻日影步 (苍白冷日黑蚀领域 + 黑白剪纸暗影双斩!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.72 ? Math.max(0, (1 - progress) / 0.28) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Ground monochrome eclipse zone ring
        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.45 + progress * 0.55), 58 * (0.45 + progress * 0.55), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#9333EA';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * (0.3 + progress * 0.45), 42 * (0.3 + progress * 0.45), 0, 0, Math.PI * 2);
        ctx.stroke();

        // Haunting Pale White Midnight Sun Eclipse floating in center!
        const sunY = -102;
        const coronaR = 76 + Math.sin(p.age * 0.8) * 8;
        const corona = ctx.createRadialGradient(0, sunY, 36, 0, sunY, coronaR * 1.45);
        corona.addColorStop(0, 'rgba(248, 250, 252, 0.95)');
        corona.addColorStop(0.55, 'rgba(147, 51, 234, 0.42)');
        corona.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = corona;
        ctx.beginPath();
        ctx.arc(0, sunY, coronaR * 1.45, 0, Math.PI * 2);
        ctx.fill();

        // Spiky pale silver corona ring + pitch-black eclipse disc
        ctx.fillStyle = '#090A0F';
        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, sunY, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Dual sweeping silhouette paper-cut blades crossing the White Night!
        ctx.save();
        ctx.translate(0, sunY);
        ctx.rotate(progress * 2.4 * p.facing);
        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(0, 0, 108, -0.75, 0.75);
        ctx.stroke();
        ctx.strokeStyle = '#090A0F';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 108, Math.PI - 0.75, Math.PI + 0.75);
        ctx.stroke();
        ctx.restore();

        // Haunting comic title
        ctx.save();
        ctx.translate(0, -178 - progress * 22);
        ctx.font = '900 32px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('白夜行!!', 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#F8FAFC' : '#C084FC';
        ctx.fillText('白夜行!!', 0, 0);
        ctx.restore();
        ctx.restore();
        break;
      }

      case 'shawshank_redemption': {
        // 小梅 奥义：肖申克的救赎·飞天自由圣降 (倾盆暴雨 + 天降神雷 + 落地自由冲击坑!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        const landed = p.age >= 37;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Diagonal pouring Shawshank storm rain streaks across the arena!
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 24; i++) {
          const rx = ((i * 73 + p.age * 17) % 620) - 310;
          const ry = ((i * 59 + p.age * 34) % 340) - 320;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 14, ry + 34);
          ctx.stroke();
        }

        // 2. Jagged storm lightning bolts splitting the rainy sky!
        if (p.age % 7 < 4 || landed) {
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 5;
          const lx = Math.sin(p.age * 1.7) * 140;
          ctx.beginPath();
          ctx.moveTo(lx, -380);
          ctx.lineTo(lx - 26, -260);
          ctx.lineTo(lx + 22, -160);
          ctx.lineTo(lx - 18, -70);
          ctx.lineTo(lx + 10, 0);
          ctx.stroke();
        }

        // 3. Before landing: target rain zone; After landing (age >= 37): MASSIVE FREEDOM CRATER SHOCKWAVE!
        if (!landed) {
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * 0.78, 56, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const landProg = Math.min(1, (p.age - 37) / 28);
          const boomR = 95 + landProg * 235;
          const boomGrad = ctx.createRadialGradient(0, -40, 18, 0, -40, boomR);
          boomGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          boomGrad.addColorStop(0.32, 'rgba(253, 224, 71, 0.8)');
          boomGrad.addColorStop(0.68, 'rgba(56, 189, 248, 0.45)');
          boomGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = boomGrad;
          ctx.beginPath();
          ctx.arc(0, -40, boomR, 0, Math.PI * 2);
          ctx.fill();

          // Concentric crater earthquake rings
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 10 * (1 - landProg * 0.6);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.45 + landProg * 0.65), 74 * (0.45 + landProg * 0.65), 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 6 * (1 - landProg * 0.6);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.25 + landProg * 0.48), 50 * (0.25 + landProg * 0.48), 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // 4. Bold comic Shawshank callout flash
        const wordIdx = Math.floor(p.age / 16) % SHAWSHANK_WORDS.length;
        ctx.save();
        ctx.translate(0, -210 - progress * 20);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.07);
        ctx.font = '900 38px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(SHAWSHANK_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = landed ? '#FDE047' : '#38BDF8';
        ctx.fillText(SHAWSHANK_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'poetic_chord_wave': {
        // 耶耶 1技能：诗经重金属·音符浪潮 (正弦波动音浪拖尾 + 荧光音符与古诗词印章!)
        ctx.save();
        ctx.translate(0, -48);

        // Glowing undulating acoustic soundwave trail behind note
        ctx.strokeStyle = p.colorPrimary;
        ctx.lineWidth = 7;
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) {
          const tx = -p.facing * i * 13;
          const ty = Math.sin(p.age * 0.45 + i * 0.9 + (p.wavePhase ?? 0)) * 11;
          if (i === 0) ctx.moveTo(tx, ty);
          else ctx.lineTo(tx, ty);
        }
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Bold-outlined neon medallion carrying musical note + classical poetry character
        const tilt = Math.sin(p.age * 0.35 + (p.wavePhase ?? 0)) * 0.22;
        ctx.rotate(tilt);

        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 29, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = p.colorPrimary;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 23, 0, Math.PI * 2);
        ctx.stroke();

        // Neon note glyph & small crimson-gold poetry seal
        const sealIdx = Math.abs(Math.round((p.wavePhase ?? 0) * 1.5)) % NOTE_SEALS.length;
        ctx.font = '900 26px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.colorSecondary;
        ctx.fillText(sealIdx % 2 === 0 ? '♫' : '♪', -4, 1);

        // Mini classical seal stamp badge in top-right corner
        ctx.fillStyle = '#FEF3C7';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(10, -26, 22, 22, 4);
        ctx.fill();
        ctx.stroke();
        ctx.font = '900 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#B91C1C';
        ctx.fillText(NOTE_SEALS[sealIdx], 21, -14);

        ctx.restore();
        break;
      }

      case 'livehouse_encore': {
        // 耶耶 2技能：一辈子组乐队·Cos闪耀冲 (Livehouse 音箱爆音三连环 + 荧光应援棒震荡场!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.74 ? Math.max(0, (1 - progress) / 0.26) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // 3 pulsing Livehouse cobalt & hot-pink acoustic shockwave ellipses on ground
        for (let ring = 0; ring < 3; ring++) {
          const rp = ((p.age + ring * 7) % 18) / 18;
          ctx.strokeStyle = ring === 0 ? '#6366F1' : ring === 1 ? '#F472B6' : '#FACC15';
          ctx.lineWidth = 8 * (1 - rp * 0.55);
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            p.halfW * (0.28 + rp * 0.78),
            62 * (0.28 + rp * 0.78),
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        }

        // Bold-outlined vibrating Livehouse Guitar Amp Stack in center!
        const thump = 1 + Math.abs(Math.sin(p.age * 0.95)) * 0.12;
        ctx.save();
        ctx.translate(0, -68);
        ctx.scale(thump, thump);

        ctx.fillStyle = '#111827';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(-42, -46, 84, 90, 8);
        ctx.fill();
        ctx.stroke();

        // Cobalt & gold amp trim + pulsing speaker woofer cone
        ctx.strokeStyle = '#6366F1';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(-35, -39, 70, 76);

        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 8, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F472B6';
        ctx.beginPath();
        ctx.arc(0, 8, 9 + Math.sin(p.age * 1.4) * 3, 0, Math.PI * 2);
        ctx.fill();

        // Top control panel LEDs
        for (let i = -2; i <= 2; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#FACC15' : '#00F0FF';
          ctx.beginPath();
          ctx.arc(i * 12, -26, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 6 waving crowd neon glowsticks ringing the perimeter!
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + p.age * 0.08;
          const gx = Math.cos(ang) * (p.halfW * 0.72);
          const gy = Math.sin(ang) * 36 - 18;
          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate(Math.sin(p.age * 0.7 + i) * 0.45);
          ctx.fillStyle = i % 3 === 0 ? '#6366F1' : i % 3 === 1 ? '#F472B6' : '#FACC15';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect(-4, -26, 8, 28, 4);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Bold anime Livehouse callout!
        ctx.save();
        ctx.translate(0, -158 - progress * 22);
        ctx.rotate(Math.sin(p.age * 0.6) * 0.06);
        ctx.font = '900 32px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('一辈子组乐队!!', 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#F472B6' : '#FACC15';
        ctx.fillText('一辈子组乐队!!', 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'literary_live_finale': {
        // 耶耶 奥义：汉语言终极安可·破阵子Live! (全场双色舞台追光 + 金色五线谱 + 诗词音符星环!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Sweeping Livehouse Cobalt-Indigo & Hot-Pink Stadium Spotlights from overhead!
        const sweepA = Math.sin(p.age * 0.16) * 140;
        const sweepB = -Math.sin(p.age * 0.16) * 140;
        const beams = [
          { topX: -220, botX: sweepA - 80, color: 'rgba(99, 102, 241, 0.42)' },
          { topX: 220, botX: sweepB + 80, color: 'rgba(244, 114, 182, 0.40)' },
          { topX: 0, botX: sweepA * 0.4, color: 'rgba(250, 204, 21, 0.28)' },
        ];
        for (const b of beams) {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.moveTo(b.topX - 24, -400);
          ctx.lineTo(b.topX + 24, -400);
          ctx.lineTo(b.botX + 135, 24);
          ctx.lineTo(b.botX - 135, 24);
          ctx.closePath();
          ctx.fill();
        }

        // 2. Ground neon concert stage halo
        ctx.strokeStyle = '#6366F1';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.92, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#F472B6';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.7, 50, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 3. Giant undulating golden 5-line musical staff (五线谱) sweeping across the whole arena!
        for (let line = 0; line < 5; line++) {
          ctx.strokeStyle = line % 2 === 0 ? '#FACC15' : 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = line === 2 ? 4 : 2.5;
          ctx.beginPath();
          for (let sx = -320; sx <= 320; sx += 32) {
            const sy = -112 + (line - 2) * 14 + Math.sin(sx * 0.015 + p.age * 0.25) * 18;
            if (sx === -320) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }

        // 4. Six luminous Classical Poetry & Music Note medallions riding the staff!
        for (let i = 0; i < POET_GLYPHS.length; i++) {
          const t = i - 2.5;
          const gx = t * 102 + Math.sin(p.age * 0.22 + i) * 14;
          const gy = -112 + Math.sin(gx * 0.015 + p.age * 0.25) * 18 + Math.cos(p.age * 0.3 + i) * 12;

          ctx.save();
          ctx.translate(gx, gy);
          ctx.fillStyle = i % 2 === 0 ? '#1E1B4B' : '#FEF3C7';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, 26, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = i % 2 === 0 ? '#F472B6' : '#6366F1';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 20, 0, Math.PI * 2);
          ctx.stroke();

          ctx.font = '900 22px "Arial Black", "PingFang SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = i % 2 === 0 ? '#FACC15' : '#1E1B4B';
          ctx.fillText(POET_GLYPHS[i], 0, 1);
          ctx.restore();
        }

        // 5. Row of cheering Livehouse neon lightsticks along the bottom stage rim!
        for (let i = -5; i <= 5; i++) {
          const lx = i * 54;
          const sway = Math.sin(p.age * 0.55 + i * 0.7) * 0.42;
          ctx.save();
          ctx.translate(lx, 12);
          ctx.rotate(sway);
          ctx.fillStyle = i % 3 === 0 ? '#6366F1' : i % 3 === 1 ? '#F472B6' : '#FACC15';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.roundRect(-4, -30, 8, 30, 4);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 6. Bold Livehouse Encore comic callout!
        const wordIdx = Math.floor(p.age / 16) % BAND_WORDS.length;
        ctx.save();
        ctx.translate(0, -224 - progress * 16);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.06);
        ctx.font = '900 38px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(BAND_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#FACC15' : '#F472B6';
        ctx.fillText(BAND_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'berry_knuckle_blast': {
        // 草莓袜子 1技能：铁拳崩山·气功爆裂冲 (炽红金焰巨型重拳气功波 + 双重音爆环!)
        ctx.save();
        ctx.translate(0, -68);
        ctx.scale(p.facing, 1);

        // Trailing crimson-gold Mach shockwave rings behind the flying fist!
        for (let r = 0; r < 2; r++) {
          const rx = -34 - r * 36;
          ctx.strokeStyle = r === 0 ? '#FBBF24' : '#E11D48';
          ctx.lineWidth = 7 - r * 2;
          ctx.beginPath();
          ctx.ellipse(rx, 0, 16 + r * 6, 48 + r * 14, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Blazing crimson-gold outer energy aura around giant fist
        const aura = ctx.createRadialGradient(8, 0, 14, 8, 0, 82);
        aura.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        aura.addColorStop(0.4, 'rgba(251, 191, 36, 0.85)');
        aura.addColorStop(0.75, 'rgba(225, 29, 72, 0.65)');
        aura.addColorStop(1, 'rgba(225, 29, 72, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(8, 0, 82, 0, Math.PI * 2);
        ctx.fill();

        // Bold-outlined Comic Clenched Bandaged Iron Fist punching forward!
        ctx.fillStyle = '#E11D48';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.roundRect(-36, -34, 78, 68, 16);
        ctx.fill();
        ctx.stroke();

        // White Muay-Thai hand-wrap knuckle bands across the fist
        ctx.fillStyle = '#FFF1F2';
        ctx.fillRect(-16, -30, 16, 60);
        ctx.fillRect(10, -30, 14, 60);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(-16, -30, 16, 60);
        ctx.strokeRect(10, -30, 14, 60);

        // Knuckle ridges on front face + gold star flash
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        for (let k = -16; k <= 16; k += 16) {
          ctx.beginPath();
          ctx.moveTo(26, k);
          ctx.lineTo(42, k);
          ctx.stroke();
        }

        ctx.restore();
        break;
      }

      case 'berry_tornado_kick': {
        // 草莓袜子 2技能：草莓袜旋风·连环升龙踢 (炽红鎏金旋风龙卷腿气旋 + 飞旋草莓袜残影!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.74 ? Math.max(0, (1 - progress) / 0.26) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Stacked swirling martial-arts hurricane tornado rings climbing vertically!
        for (let tier = 0; tier < 5; tier++) {
          const ty = -14 - tier * 34;
          const rw = (p.halfW * 0.45 + tier * 20) * (0.85 + Math.sin(p.age * 0.8 + tier) * 0.12);
          const rh = 20 + tier * 6;
          ctx.strokeStyle = tier % 2 === 0 ? '#E11D48' : '#FBBF24';
          ctx.lineWidth = 9 - tier * 1.1;
          ctx.beginPath();
          const startA = p.age * 0.55 * p.facing + tier * 1.1;
          ctx.ellipse(0, ty, rw, rh, 0, startA, startA + Math.PI * 1.5);
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(0, ty, rw * 0.86, rh * 0.82, 0, startA + 0.3, startA + Math.PI * 1.1);
          ctx.stroke();
        }

        // Orbiting crimson-and-white strawberry kick emblems whipping around the cyclone!
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + p.age * 0.38 * p.facing;
          const bx = Math.cos(ang) * (p.halfW * 0.68);
          const by = -86 + Math.sin(ang) * 44;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(ang);
          ctx.fillStyle = '#E11D48';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(0, 14);
          ctx.quadraticCurveTo(14, 0, 10, -11);
          ctx.quadraticCurveTo(0, -15, -10, -11);
          ctx.quadraticCurveTo(-14, 0, 0, 14);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Golden berry crown + seeds (zero green!)
          ctx.fillStyle = '#FBBF24';
          ctx.beginPath();
          ctx.arc(-4, -3, 2, 0, Math.PI * 2);
          ctx.arc(4, -2, 2, 0, Math.PI * 2);
          ctx.arc(0, 4, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Bold martial-arts callout
        ctx.save();
        ctx.translate(0, -196 - progress * 22);
        ctx.rotate(Math.sin(p.age * 0.65) * 0.06);
        ctx.font = '900 32px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('莓袜升龙踢!!', 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#FBBF24' : '#FF3864';
        ctx.fillText('莓袜升龙踢!!', 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'berry_brawler_rush': {
        // 草莓袜子 奥义：武神终极奥义·百裂草莓无双乱舞! (百裂炽红铁拳狂轰 + 霸崩碎极武道印 + 终结流星崩山坑!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        const finisher = p.age >= 43;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Ground martial-arts crimson-gold battle ring
        ctx.strokeStyle = '#E11D48';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.9, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.68, 48, 0, 0, Math.PI * 2);
        ctx.stroke();

        if (!finisher) {
          // 2A. HUNDRED-FIST & KICK ORA-ORA BARRAGE (7 blazing crimson punches shooting across zone!)
          for (let i = 0; i < 7; i++) {
            const cycle = (p.age * 2 + i * 7) % 18;
            const thrust = cycle / 18;
            const fx = (-210 + thrust * 380) * p.facing + Math.sin(i * 2.3) * 45;
            const fy = -38 - (i % 4) * 46 + Math.cos(p.age * 0.5 + i) * 14;

            ctx.save();
            ctx.translate(fx, fy);
            ctx.scale(p.facing, 1);

            // Speed streak behind fist
            ctx.strokeStyle = i % 2 === 0 ? '#E11D48' : '#FBBF24';
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(-78, 0);
            ctx.lineTo(-10, 0);
            ctx.stroke();

            // Flaming knuckle fist
            ctx.fillStyle = i % 2 === 0 ? '#E11D48' : '#FBBF24';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(-20, -18, 44, 36, 10);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#FFF1F2';
            ctx.fillRect(-6, -15, 11, 30);
            ctx.restore();
          }

          // Floating Martial-Arts Kanji Impact Seals ('霸', '崩', '碎', '极', '爆', '武')
          for (let i = 0; i < 4; i++) {
            const ki = (Math.floor(p.age / 6) + i) % BRAWLER_KANJI.length;
            const kx = (i - 1.5) * 135;
            const ky = -148 - (i % 2) * 34 + Math.sin(p.age * 0.4 + i) * 10;
            ctx.save();
            ctx.translate(kx, ky);
            ctx.fillStyle = '#111827';
            ctx.strokeStyle = '#FBBF24';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(0, 0, 26, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = '900 26px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = i % 2 === 0 ? '#FBBF24' : '#FF3864';
            ctx.fillText(BRAWLER_KANJI[ki], 0, 1);
            ctx.restore();
          }
        } else {
          // 2B. COLOSSAL METEOR BERRY-FIST CRATER FINISHER (age >= 43)!
          const fProg = Math.min(1, (p.age - 43) / 18);
          const boomR = 115 + fProg * 235;
          const grad = ctx.createRadialGradient(0, -64, 22, 0, -64, boomR);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
          grad.addColorStop(0.32, 'rgba(251, 191, 36, 0.85)');
          grad.addColorStop(0.68, 'rgba(225, 29, 72, 0.65)');
          grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, -64, boomR, 0, Math.PI * 2);
          ctx.fill();

          // Giant radial martial-arts shockwave crater rings
          ctx.strokeStyle = '#FBBF24';
          ctx.lineWidth = 12 * (1 - fProg * 0.55);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.5 + fProg * 0.62), 78 * (0.5 + fProg * 0.62), 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 6 * (1 - fProg * 0.55);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.halfW * (0.3 + fProg * 0.46), 52 * (0.3 + fProg * 0.46), 0, 0, Math.PI * 2);
          ctx.stroke();

          // Giant descending flaming fist emblem smashing epicenter!
          ctx.save();
          ctx.translate(0, -82 + fProg * 28);
          ctx.fillStyle = '#E11D48';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.roundRect(-58, -54, 116, 108, 22);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FFF1F2';
          ctx.fillRect(-52, -16, 104, 24);
          ctx.strokeRect(-52, -16, 104, 24);
          ctx.restore();
        }

        // 3. Bold martial-arts callout banner
        const wordIdx = Math.floor(p.age / 15) % BRAWLER_WORDS.length;
        ctx.save();
        ctx.translate(0, -234 - progress * 16);
        ctx.rotate(Math.sin(p.age * 0.55) * 0.06);
        ctx.font = '900 40px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(BRAWLER_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = finisher ? '#FBBF24' : p.age % 6 < 3 ? '#FF3864' : '#FFFFFF';
        ctx.fillText(BRAWLER_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'sago_pearl_burst': {
        // 西米露 1技能：爆珠西米露·椰奶散射波 (晶莹剔透西米爆珠 + 鲜切金芒块 + 椰乳尾焰!)
        ctx.save();
        ctx.translate(0, -44);

        // Creamy mango-milk splash trail behind orb
        ctx.strokeStyle = p.colorPrimary;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(-p.facing * 42, 0);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Translucent crystal sago pearl bubble
        ctx.rotate(p.age * 0.24 * p.facing);
        const pg = ctx.createRadialGradient(-7, -7, 3, 0, 0, 26);
        pg.addColorStop(0, '#FFFFFF');
        pg.addColorStop(0.55, p.colorPrimary);
        pg.addColorStop(1, p.colorSecondary);
        ctx.fillStyle = pg;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner glistening mini sago pearls + glossy specular shine
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.beginPath();
        ctx.arc(-8, -8, 6, 0, Math.PI * 2);
        ctx.arc(6, 5, 4.5, 0, Math.PI * 2);
        ctx.fill();

        // Cute golden mango cube orbiting the pearl!
        ctx.fillStyle = '#F59E0B';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.fillRect(12, -18, 13, 13);
        ctx.strokeRect(12, -18, 13, 13);
        ctx.restore();
        break;
      }

      case 'shutter_flash_freeze': {
        // 西米露 2技能：白机身连拍·全幅闪光定格 (璀璨快门闪光锥 + 全幅单反取景框对焦HUD!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.76 ? Math.max(0, (1 - progress) / 0.24) : 1;
        const strobe = p.age <= 4 || (p.age >= 9 && p.age <= 13);
        ctx.save();
        ctx.globalAlpha = fade;

        // 1. Wide-angle camera flash light beam sweeping out over the target zone!
        const fw = p.halfW * 0.96;
        const flashGrad = ctx.createRadialGradient(0, -90, 18, 0, -90, fw * 1.15);
        flashGrad.addColorStop(0, strobe ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.45)');
        flashGrad.addColorStop(0.45, strobe ? 'rgba(56, 189, 248, 0.62)' : 'rgba(56, 189, 248, 0.28)');
        flashGrad.addColorStop(0.8, 'rgba(245, 158, 11, 0.22)');
        flashGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = flashGrad;
        ctx.beginPath();
        ctx.ellipse(0, -90, fw * 1.05, 115, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2. Crisp DSLR Viewfinder Frame Brackets (┌ ┐ └ ┘) + Center Autofocus Box!
        const bx = 148;
        const byTop = -176;
        const byBot = -4;
        const corner = 28;
        ctx.strokeStyle = strobe ? '#FFFFFF' : '#38BDF8';
        ctx.lineWidth = 5;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(-bx, byTop + corner);
        ctx.lineTo(-bx, byTop);
        ctx.lineTo(-bx + corner, byTop);
        // Top-right
        ctx.moveTo(bx - corner, byTop);
        ctx.lineTo(bx, byTop);
        ctx.lineTo(bx, byTop + corner);
        // Bottom-left
        ctx.moveTo(-bx, byBot - corner);
        ctx.lineTo(-bx, byBot);
        ctx.lineTo(-bx + corner, byBot);
        // Bottom-right
        ctx.moveTo(bx - corner, byBot);
        ctx.lineTo(bx, byBot);
        ctx.lineTo(bx, byBot - corner);
        ctx.stroke();

        // Center green-free Golden Autofocus Lock Square [ + ]
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 4;
        ctx.strokeRect(-26, -116, 52, 52);
        ctx.beginPath();
        ctx.moveTo(-10, -90);
        ctx.lineTo(10, -90);
        ctx.moveTo(0, -100);
        ctx.lineTo(0, -80);
        ctx.stroke();

        // Camera telemetry bar at bottom of viewfinder
        ctx.font = '900 13px "Arial Black", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        const hudText = '1/2000s   F1.8   ISO 100   [RAW]';
        ctx.strokeText(hudText, 0, -12);
        ctx.fillText(hudText, 0, -12);

        // Bold comic shutter snap callout
        ctx.save();
        ctx.translate(0, -196 - progress * 18);
        ctx.font = '900 32px "Arial Black", "PingFang SC", sans-serif';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('咔嚓·定格!!', 0, 0);
        ctx.fillStyle = strobe ? '#FFFFFF' : '#38BDF8';
        ctx.fillText('咔嚓·定格!!', 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'mango_sago_tsunami': {
        // 西米露 奥义：终极出片·杨枝甘露巨浪连拍! (金芒椰乳巨浪 + 漫天晶莹西米珍珠 + 拍立得相框连环闪光!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        const flashPulse = p.age % 11 < 3;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Giant swirling Golden Mango-Coconut Milk Wave surging across the ground!
        const waveGrad = ctx.createLinearGradient(-320, -135, 320, 15);
        waveGrad.addColorStop(0, 'rgba(245, 158, 11, 0.78)');
        waveGrad.addColorStop(0.45, 'rgba(255, 251, 235, 0.88)');
        waveGrad.addColorStop(0.75, 'rgba(251, 191, 36, 0.84)');
        waveGrad.addColorStop(1, 'rgba(56, 189, 248, 0.55)');
        ctx.fillStyle = waveGrad;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-330, 14);
        for (let sx = -330; sx <= 330; sx += 44) {
          const crestY = -88 - Math.sin(sx * 0.018 + p.age * 0.34) * 32;
          ctx.lineTo(sx, crestY);
        }
        ctx.lineTo(330, 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 2. Dozens of sparkling translucent Sago Pearls & Golden Mango Cubes riding the wave!
        for (let i = 0; i < 12; i++) {
          const ox = ((i * 67 + p.age * 9 * p.facing + 990) % 620) - 310;
          const oy = -28 - (i % 4) * 24 + Math.sin(p.age * 0.35 + i) * 12;
          if (i % 3 === 0) {
            ctx.fillStyle = '#F59E0B';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 3;
            ctx.fillRect(ox - 10, oy - 10, 20, 20);
            ctx.strokeRect(ox - 10, oy - 10, 20, 20);
          } else {
            ctx.fillStyle = '#FFFBEB';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(ox, oy, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(ox - 3, oy - 3, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 3. FIVE popping Polaroid Photo Frames snapping across the upper sky with strobe flashes!
        for (let i = 0; i < 5; i++) {
          const px = (i - 2) * 126;
          const py = -168 - (i % 2) * 26 + Math.sin(p.age * 0.3 + i) * 8;
          const rot = (i - 2) * 0.11;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(rot);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(-28, -34, 56, 68, 4);
          ctx.fill();
          ctx.stroke();

          // Glossy sunset-gold / sky-cyan captured frame inside Polaroid
          ctx.fillStyle = flashPulse && i === Math.floor(p.age / 11) % 5 ? '#FFFFFF' : i % 2 === 0 ? '#38BDF8' : '#F59E0B';
          ctx.fillRect(-22, -28, 44, 42);
          ctx.strokeRect(-22, -28, 44, 42);
          ctx.restore();
        }

        // 4. Strobe camera shutter flash overlay ring!
        if (flashPulse) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 9;
          ctx.beginPath();
          ctx.ellipse(0, -100, 260, 120, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // 5. Bold comic callout banner!
        const wordIdx = Math.floor(p.age / 15) % SAGO_WORDS.length;
        ctx.save();
        ctx.translate(0, -238 - progress * 14);
        ctx.rotate(Math.sin(p.age * 0.5) * 0.06);
        ctx.font = '900 38px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(SAGO_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = flashPulse ? '#FFFFFF' : p.age % 6 < 3 ? '#F59E0B' : '#38BDF8';
        ctx.fillText(SAGO_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'turbo_tire_launch': {
        // 书记 1技能：齐鲁涡轮增压·双缸活塞炮 (狂啸高速性能轮胎 + 蓝红排气回火尾焰!)
        ctx.save();
        ctx.translate(0, -34);

        // Twin blazing blue-red exhaust flame streaks behind spinning tire
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(-p.facing * 64, -8);
        ctx.lineTo(-p.facing * 12, -8);
        ctx.stroke();
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(-p.facing * 54, 8);
        ctx.lineTo(-p.facing * 10, 8);
        ctx.stroke();

        // Spinning performance alloy wheel & tire!
        ctx.rotate(p.age * 0.45 * p.facing);
        ctx.fillStyle = '#111827';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Performance-blue rim stripe + 5 silver alloy spokes + red brake caliper core
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 4;
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20);
          ctx.stroke();
        }
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'korean_drift_surge': {
        // 书记 2技能：韩企性能N系·极速甩尾冲 (蓝红性能车胎烟气旋 + 双道炽热轮胎漂移印 + 回火放炮!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.74 ? Math.max(0, (1 - progress) / 0.26) : 1;
        ctx.save();
        ctx.globalAlpha = fade;

        // Twin scorching curved drift skid marks on ground
        ctx.strokeStyle = '#090A0F';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.ellipse(0, 2, p.halfW * 0.85, 48, 0, 0.2, Math.PI * 1.45);
        ctx.stroke();

        // 3 spinning Performance-Blue & Racing-Red drift shockwave ellipses!
        for (let r = 0; r < 3; r++) {
          const rp = ((p.age + r * 6) % 18) / 18;
          ctx.strokeStyle = r === 0 ? '#0EA5E9' : r === 1 ? '#EF4444' : '#FACC15';
          ctx.lineWidth = 9 * (1 - rp * 0.5);
          ctx.beginPath();
          ctx.ellipse(
            0,
            -26 - r * 28,
            p.halfW * (0.35 + rp * 0.65),
            44 * (0.35 + rp * 0.65),
            0,
            p.age * 0.4 * p.facing,
            p.age * 0.4 * p.facing + Math.PI * 1.5
          );
          ctx.stroke();
        }

        // Floating Mini Tachometer Redline Badge in center-top
        ctx.save();
        ctx.translate(0, -118);
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 32, Math.PI * 0.8, Math.PI * 2.2);
        ctx.fill();
        ctx.stroke();
        // Redline arc + vibrating needle
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, 24, -0.4, 0.55);
        ctx.stroke();
        const needleA = 0.2 + Math.sin(p.age * 1.6) * 0.25;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(needleA) * 24, Math.sin(needleA) * 24);
        ctx.stroke();
        ctx.restore();

        // Bold callout
        ctx.save();
        ctx.translate(0, -172 - progress * 20);
        ctx.font = '900 32px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText('性能漂移!!', 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#0EA5E9' : '#EF4444';
        ctx.fillText('性能漂移!!', 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }

      case 'secretary_n_supercar': {
        // 书记 奥义：书记终极试驾·齐鲁泰山超跑零百轰鸣! (性能蓝韩企N系性能钢炮漂移冲刺 + 红线转速表 + 蓝红爆燃尾焰!)
        const progress = p.age / p.maxAge;
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, fade);

        // 1. Nighttime Track Racing Curb & Tire Drift Rings on Ground
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.92, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.halfW * 0.7, 50, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 2. SLEEK PERFORMANCE-BLUE & RACING-RED KOREAN N-STYLE TRACK SUPERCAR DRIFTING THROUGH!
        const sweepX = ((p.age * 24) % 580) - 290;
        ctx.save();
        ctx.translate(sweepX * p.facing, -46);
        ctx.scale(p.facing, 1);

        // Blazing blue-gold-red turbo exhaust backfire jet behind tailpipe!
        const flameLen = 115 + Math.sin(p.age * 1.9) * 30;
        const fGrad = ctx.createLinearGradient(-118, 0, -118 - flameLen, 0);
        fGrad.addColorStop(0, '#FFFFFF');
        fGrad.addColorStop(0.3, '#0EA5E9');
        fGrad.addColorStop(0.7, '#EF4444');
        fGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.moveTo(-110, 4);
        ctx.lineTo(-110 - flameLen, -14);
        ctx.lineTo(-110 - flameLen * 0.8, 12);
        ctx.lineTo(-110 - flameLen, 28);
        ctx.lineTo(-110, 24);
        ctx.closePath();
        ctx.fill();

        // Aggressive aerodynamic sports hatchback/coupe body in Performance Blue!
        ctx.fillStyle = '#0EA5E9';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-118, 22);
        ctx.lineTo(-114, -18);
        ctx.lineTo(-68, -54);
        ctx.lineTo(28, -54);
        ctx.lineTo(84, -18);
        ctx.lineTo(126, -4);
        ctx.lineTo(124, 24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Motorsport Racing-Red lower body trim line + rear GT wing!
        ctx.fillStyle = '#EF4444';
        ctx.fillRect(-114, 15, 236, 9);
        ctx.strokeRect(-114, 15, 236, 9);

        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.moveTo(-124, -44);
        ctx.lineTo(-86, -44);
        ctx.lineTo(-92, -26);
        ctx.lineTo(-114, -26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Dark tinted side cabin windows
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.moveTo(-62, -46);
        ctx.lineTo(22, -46);
        ctx.lineTo(64, -18);
        ctx.lineTo(-76, -18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing razor LED headlight beam shooting forward!
        const beamGrad = ctx.createLinearGradient(120, -4, 260, -4);
        beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        beamGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.45)');
        beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(120, -10);
        ctx.lineTo(255, -36);
        ctx.lineTo(255, 24);
        ctx.lineTo(120, 8);
        ctx.closePath();
        ctx.fill();

        // Spinning Front & Rear Performance Alloy Wheels with Red Brake Calipers!
        for (const wx of [-68, 70]) {
          ctx.save();
          ctx.translate(wx, 24);
          ctx.rotate(p.age * 0.6);
          ctx.fillStyle = '#111827';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, 0, 24, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 3;
          for (let s = 0; s < 5; s++) {
            const a = (s * Math.PI * 2) / 5;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
            ctx.stroke();
          }
          ctx.fillStyle = '#EF4444';
          ctx.beginPath();
          ctx.arc(0, 0, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        // 3. Giant Glowing Redline RPM Tachometer HUD overhead!
        ctx.save();
        ctx.translate(0, -165);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = '#0EA5E9';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 44, Math.PI * 0.78, Math.PI * 2.22);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(0, 0, 34, -0.35, 0.65);
        ctx.stroke();
        const revA = 0.28 + Math.sin(p.age * 1.8) * 0.25;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(revA) * 34, Math.sin(revA) * 34);
        ctx.stroke();
        ctx.font = '900 13px "Arial Black", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FACC15';
        ctx.fillText('8000 RPM', 0, 28);
        ctx.restore();

        // 4. Bold Shandong-Engineer Comic Callout!
        const wordIdx = Math.floor(p.age / 15) % TURBO_WORDS.length;
        ctx.save();
        ctx.translate(0, -238 - progress * 14);
        ctx.rotate(Math.sin(p.age * 0.55) * 0.06);
        ctx.font = '900 38px "Arial Black", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#000000';
        ctx.strokeText(TURBO_WORDS[wordIdx], 0, 0);
        ctx.fillStyle = p.age % 6 < 3 ? '#0EA5E9' : '#FACC15';
        ctx.fillText(TURBO_WORDS[wordIdx], 0, 0);
        ctx.restore();

        ctx.restore();
        break;
      }
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    for (const pt of this.particles) {
      const sp = project25D(pt, camX, camY);
      ctx.save();
      ctx.globalAlpha = 1 - pt.age / pt.maxAge;
      ctx.translate(sp.sx, sp.sy);

      if (pt.kind === 'dust') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size * (0.65 + (pt.age / pt.maxAge) * 0.7), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = pt.color;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.rotate(pt.age * 0.25);
        ctx.fillRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
        ctx.strokeRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
      }
      ctx.restore();
    }
  }

  private drawDamagePopups(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    ctx.save();
    ctx.font = '900 28px "Russo One", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#000000';

    for (const d of this.dmgPopups) {
      const sp = project25D(d, camX, camY);
      ctx.globalAlpha = Math.min(1, (1 - d.age / d.maxAge) * 1.5);
      ctx.strokeText(d.text, sp.sx, sp.sy);
      ctx.fillStyle = d.color;
      ctx.fillText(d.text, sp.sx, sp.sy);
    }
    ctx.restore();
  }

  private drawDebugOverlay(
    ctx: CanvasRenderingContext2D,
    sim: BattleSimulation,
    camX: number,
    camY: number
  ): void {
    const drawBox = (b: Box3D, stroke: string, fill: string) => {
      const p = project25D({ x: b.x, y: b.y, z: b.z }, camX, camY);
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.fillRect(p.sx - b.halfW, p.sy - b.height, b.halfW * 2, b.height);
      ctx.strokeRect(p.sx - b.halfW, p.sy - b.height, b.halfW * 2, b.height);
    };

    for (const f of sim.fighters) {
      drawBox(f.getHurtbox(), '#00FF66', 'rgba(0, 255, 102, 0.16)');
      if (f.state === 'action' && f.currentAction) {
        for (const hb of f.currentAction.hitboxes) {
          if (f.stateFrame >= hb.startFrame && f.stateFrame <= hb.endFrame) {
            drawBox(
              {
                x: f.pos.x + hb.offsetX * f.facing,
                y: f.pos.y,
                z: f.pos.z + hb.offsetZ,
                halfW: hb.halfW,
                halfY: hb.halfY,
                height: hb.height,
              },
              '#FF2442',
              'rgba(255, 36, 66, 0.28)'
            );
          }
        }
      }
    }

    for (const pr of sim.projectiles) {
      drawBox(getProjectileBox(pr), '#FFE600', 'rgba(255, 230, 0, 0.22)');
    }
  }
}
