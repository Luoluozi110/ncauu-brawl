import { STAGE_WIDTH, VIEWPORT_WIDTH } from '../core/Space25D';

export class Camera25D {
  public x = (STAGE_WIDTH - VIEWPORT_WIDTH) * 0.5;
  public prevX = (STAGE_WIDTH - VIEWPORT_WIDTH) * 0.5;
  public y = 0;
  private shakeTimer = 0;
  private shakeMax = 1;
  private shakeIntensity = 0;

  public triggerShake(frames: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, frames);
    this.shakeMax = Math.max(this.shakeTimer, 1);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  public step(p1X: number, p2X: number): void {
    this.prevX = this.x;
    const midX = (p1X + p2X) * 0.5;
    const targetX = Math.max(
      0,
      Math.min(STAGE_WIDTH - VIEWPORT_WIDTH, midX - VIEWPORT_WIDTH * 0.5)
    );
    this.x += (targetX - this.x) * 0.16;

    if (this.shakeTimer > 0) {
      this.shakeTimer--;
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }
  }

  public getRenderOffset(alpha: number): { camX: number; camY: number } {
    const interpX = this.prevX + (this.x - this.prevX) * alpha;
    let offsetX = 0;
    let offsetY = 0;
    if (this.shakeTimer > 0) {
      const mag = this.shakeIntensity * (this.shakeTimer / this.shakeMax);
      offsetX = (Math.random() * 2 - 1) * mag;
      offsetY = (Math.random() * 2 - 1) * mag;
    }
    return {
      camX: interpX + offsetX,
      camY: this.y + offsetY,
    };
  }
}
