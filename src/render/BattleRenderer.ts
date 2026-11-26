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
        color: ev.isUltimate ? '#FFE600' : ev.isCounter ? '#FF2442' : '#FFFFFF',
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
      drawList.push({
        sortY: interpPos.y,
        draw: () => this.drawFighter(ctx, f, interpPos, camX, camY),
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
    camY: number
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
      f.stateFrame >= 4 &&
      f.stateFrame <= 24
    ) {
      vibX = (Math.random() - 0.5) * 9;
      vibY = (Math.random() - 0.5) * 6;
    }

    // Smooth procedural motion (scaled by actual movement speed so zero twitching!)
    let hopOffsetY = 0;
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
    } else if (f.state === 'action') {
      if (f.stateFrame <= 2) {
        squashX = 0.94;
        squashY = 1.04;
      } else if (f.stateFrame <= 9) {
        squashX = 1.08;
        squashY = 0.95;
        tiltRad = 0.035;
      }
    } else if (f.state === 'launched') {
      tiltRad = Math.max(-0.45, Math.min(0.45, -f.vel.z * 0.035));
    }

    ctx.translate(proj.sx + vibX, proj.sy + vibY + hopOffsetY);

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

    if (f.state === 'action' && f.currentAction?.vfxTag && f.stateFrame >= 3 && f.stateFrame <= 13) {
      this.drawActionSlashVFX(ctx, f.currentAction.vfxTag, f.stateFrame);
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

    ctx.restore();
  }

  private drawActionSlashVFX(
    ctx: CanvasRenderingContext2D,
    tag: string,
    frame: number
  ): void {
    ctx.save();
    const alpha = Math.max(0, 1 - (frame - 3) / 11);
    ctx.globalAlpha = alpha * 0.88;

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
    } else if (tag === 'balloon_slam') {
      ctx.strokeStyle = '#FFE600';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(72, -65, 58 + frame * 3.5, 0, Math.PI * 2);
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
    kind: 'wood_log' | 'grey_plush' | 'canele_plate',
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

    if (p.kind !== 'ghost_screech' && p.kind !== 'canele_feast') {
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
