class SoundSynth {
  private ctx: AudioContext | null = null;
  public muted = false;

  /** Unlock WebAudio immediately on first mobile touch/pointer gesture (iOS Safari / WeChat). */
  public unlock(): void {
    this.ensureCtx();
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playHit(heavy = false): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy low impact oscillator
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = heavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 185 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 38 : 55, now + (heavy ? 0.16 : 0.09));

    gain.gain.setValueAtTime(heavy ? 0.36 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.18 : 0.1));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (heavy ? 0.19 : 0.11));

    // Crisp noise snap
    const bufSize = Math.floor(ctx.sampleRate * (heavy ? 0.09 : 0.045));
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
    }
    const noise = ctx.createBufferSource();
    const nGain = ctx.createGain();
    noise.buffer = buf;
    nGain.gain.setValueAtTime(heavy ? 0.28 : 0.15, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.09 : 0.045));
    noise.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  }

  public playWhoosh(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  /** Iconic Naruto-style Substitution wooden log clack + smoke poof! */
  public playSubstitute(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Hollow wooden log knock ("咔！")
    [0, 0.055].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 690 : 880, now + offset);
      osc.frequency.exponentialRampToValueAtTime(310, now + offset + 0.055);
      gain.gain.setValueAtTime(0.3, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.065);
    });
  }

  public playChakraGain(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.setValueAtTime(880, now + 0.05);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playUltimateActivate(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.25);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.65);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
  }

  /** Hilarious anime sonic screech SFX for 米老鼠's 「鬼叫」 skill! */
  public playGhostScreech(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Primary shrieking sawtooth with fast vibrato LFO & rising-falling pitch crack!
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.34);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.46);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.62);

    osc2.type = 'square';
    osc2.frequency.setValueAtTime(215, now);
    osc2.frequency.exponentialRampToValueAtTime(595, now + 0.16);
    osc2.frequency.exponentialRampToValueAtTime(640, now + 0.46);
    osc2.frequency.exponentialRampToValueAtTime(260, now + 0.62);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(28, now); // Crazy vocal wobble!
    lfoGain.gain.setValueAtTime(65, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    lfoGain.connect(osc2.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, now);
    filter.Q.setValueAtTime(2.6, now);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.04);
    gain.gain.setValueAtTime(0.22, now + 0.44);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.64);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc2.start(now);
    lfo.start(now);
    osc.stop(now + 0.66);
    osc2.stop(now + 0.66);
    lfo.stop(now + 0.66);
  }

  /** Crisp metallic blade-saucer chime + slicing whoosh for 凛凛's 「银盘回旋镖」 */
  public playSilverSlash(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [1180, 1760].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.07 + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.62, now + 0.22 + idx * 0.03);
      gain.gain.setValueAtTime(idx === 0 ? 0.16 : 0.11, now + idx * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24 + idx * 0.03);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.03);
      osc.stop(now + 0.25 + idx * 0.03);
    });
  }

  /** Stylish anime glasses-glint ping + flash-step dash swoosh for 凛凛's 「焦糖瞬步斩」 */
  public playFlashStep(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // High crystalline glasses-glint chime
    const ping = ctx.createOscillator();
    const pGain = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1568, now);
    ping.frequency.setValueAtTime(2093, now + 0.045);
    pGain.gain.setValueAtTime(0.15, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    ping.connect(pGain);
    pGain.connect(ctx.destination);
    ping.start(now);
    ping.stop(now + 0.23);

    // Sleek dash whoosh
    const dash = ctx.createOscillator();
    const dGain = ctx.createGain();
    dash.type = 'sawtooth';
    dash.frequency.setValueAtTime(520, now);
    dash.frequency.exponentialRampToValueAtTime(140, now + 0.15);
    dGain.gain.setValueAtTime(0.12, now);
    dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    dash.connect(dGain);
    dGain.connect(ctx.destination);
    dash.start(now);
    dash.stop(now + 0.17);
  }

  /** Punchy caramel-cream detonation pop for 凛凛's 「焦糖可露丽爆弹」 */
  public playCaramelPop(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'triangle';
    boom.frequency.setValueAtTime(280, now);
    boom.frequency.exponentialRampToValueAtTime(48, now + 0.2);
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    boom.connect(bGain);
    bGain.connect(ctx.destination);
    boom.start(now);
    boom.stop(now + 0.23);

    const sparkle = ctx.createOscillator();
    const sGain = ctx.createGain();
    sparkle.type = 'sine';
    sparkle.frequency.setValueAtTime(988, now + 0.02);
    sparkle.frequency.exponentialRampToValueAtTime(1976, now + 0.14);
    sGain.gain.setValueAtTime(0.12, now + 0.02);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    sparkle.connect(sGain);
    sGain.connect(ctx.destination);
    sparkle.start(now + 0.02);
    sparkle.stop(now + 0.17);
  }

  /** High-RPM revving spiral energy drill SFX for 「钻头」! */
  public playDrillRev(heavy = false): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = heavy ? 0.58 : 0.34;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(heavy ? 110 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 540 : 480, now + dur * 0.65);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 240 : 210, now + dur);

    lfo.type = 'triangle';
    lfo.frequency.setValueAtTime(heavy ? 36 : 44, now); // Mechanical drill spin pulse
    lfoGain.gain.setValueAtTime(55, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, now);
    filter.Q.setValueAtTime(1.8, now);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.28 : 0.2, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  public playKO(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [130.81, 196.0, 261.63].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + 0.75);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.82);
    });
  }
}

export const sound = new SoundSynth();
