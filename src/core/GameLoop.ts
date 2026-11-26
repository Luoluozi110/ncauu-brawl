export class GameLoop {
  private readonly stepMs = 1000 / 60;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private running = false;

  constructor(
    private readonly onTick: () => void,
    private readonly onRender: (alpha: number) => void
  ) {}

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  public stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    let delta = now - this.lastTime;
    this.lastTime = now;
    // Clamp spiral of death when tab was backgrounded
    if (delta > 120) delta = 120;

    this.accumulator += delta;
    while (this.accumulator >= this.stepMs) {
      this.onTick();
      this.accumulator -= this.stepMs;
    }

    const alpha = this.accumulator / this.stepMs;
    this.onRender(alpha);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
