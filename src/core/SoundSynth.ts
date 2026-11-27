class SoundSynth {
  private ctx: AudioContext | null = null;
  public muted = false;

  /** Unlock WebAudio immediately on first mobile touch/pointer gesture (iOS Safari / WeChat). */
  public unlock(): void {
    this.ensureCtx();
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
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

  /** Sci-fi Gundam funnel lock-on chime + triple plasma volley for 七言六方's 「六方浮游炮阵」 */
  public playMechaFunnels(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.06, 0.12].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const base = 660 + idx * 220;
      osc.frequency.setValueAtTime(base, now + offset);
      osc.frequency.exponentialRampToValueAtTime(base * 1.65, now + offset + 0.055);
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.095);
    });
  }

  /** Resonant Gundam V-fin visor beam laser roar for 七言六方's 「高达墨镜激光冲」 */
  public playMechaBeam(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.34);

    sub.type = 'triangle';
    sub.frequency.setValueAtTime(190, now);
    sub.frequency.exponentialRampToValueAtTime(58, now + 0.34);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(gain);
    sub.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.38);
    sub.stop(now + 0.38);
  }

  /** Rolling commuter suitcase rumble + clack for 老不死's 「早高峰拉杆箱冲锋」 */
  public playSuitcaseRoll(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.34);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  /** Refreshing ice-clink + espresso power-up chime for 老不死's 「冰美式续命爆」 */
  public playCoffeeBoost(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.15, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.15);
    });
  }

  /** Shanghai Metro Line 2 express train horn for 老不死's Ultimate! */
  public playMetroHorn(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [277.18, 349.23, 415.3].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 0.96, now + 0.55);
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.6);
    });
  }

  /** Iconic office punch-card "嘀——打卡复活!" chime for 老不死's once-per-round survive passive! */
  public playImmortalPunchCard(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [880, 1174.66, 1760].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Crisp icy Tarot card flick for 冷锋's 「冷锋三连飞牌」 */
  public playTarotFlip(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [1318.5, 1760, 2349.3].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.035;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.35, t + 0.06);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  /** Dramatic thunderbolt + mystic bell for 冷锋's 「塔罗·高塔」 */
  public playTarotTower(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bell = ctx.createOscillator();
    const bGain = ctx.createGain();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(1046.5, now);
    bell.frequency.exponentialRampToValueAtTime(523.25, now + 0.28);
    bGain.gain.setValueAtTime(0.18, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    bell.connect(bGain);
    bGain.connect(ctx.destination);
    bell.start(now);
    bell.stop(now + 0.32);

    const bolt = ctx.createOscillator();
    const tGain = ctx.createGain();
    bolt.type = 'sawtooth';
    bolt.frequency.setValueAtTime(320, now + 0.06);
    bolt.frequency.exponentialRampToValueAtTime(52, now + 0.32);
    tGain.gain.setValueAtTime(0.26, now + 0.06);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    bolt.connect(tGain);
    tGain.connect(ctx.destination);
    bolt.start(now + 0.06);
    bolt.stop(now + 0.36);
  }

  /** Ethereal shimmering crescent harp chord for 冷锋's 「塔罗·月亮」 */
  public playTarotMoon(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.04;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /** Celestial clockwork spin chime for 冷锋's 「塔罗·命运之轮」 */
  public playTarotWheel(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [440, 659.25, 880, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t + 0.14);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.19);
    });
  }

  /** Ground knockdown impact thud (+ crystalline shield chime when 倒地保护 triggers!) */
  public playKnockdown(heavy = false, isProtected = false): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(heavy ? 125 : 150, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.16 : 0.11));
    tGain.gain.setValueAtTime(heavy ? 0.28 : 0.19, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.17 : 0.12));
    thud.connect(tGain);
    tGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + (heavy ? 0.18 : 0.13));

    if (isProtected) {
      // Bright cyan protective shield shimmer
      [659.25, 987.77, 1318.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.03;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.13, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.19);
      });
    }
  }

  /** Agile spring/roll recovery swoosh for 快速起身 (Quick Wakeup)! */
  public playQuickWakeup(directional = false): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(directional ? 260 : 310, now);
    osc.frequency.exponentialRampToValueAtTime(directional ? 820 : 940, now + 0.095);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);

    const snap = ctx.createOscillator();
    const sGain = ctx.createGain();
    snap.type = 'sine';
    snap.frequency.setValueAtTime(directional ? 620 : 740, now + 0.04);
    snap.frequency.exponentialRampToValueAtTime(1180, now + 0.11);
    sGain.gain.setValueAtTime(0.1, now + 0.04);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    snap.connect(sGain);
    sGain.connect(ctx.destination);
    snap.start(now + 0.04);
    snap.stop(now + 0.14);
  }

  /** Juicy bouncy citrus pop for 小梅's 「鲜榨脐橙连环弹」 */
  public playOrangePop(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.08].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 310 : 390, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 780 : 940, now + offset + 0.07);
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    });
  }

  /** Eerie crystalline eclipse bell + shadow slice for 小梅's 「白夜行」 */
  public playWhiteNight(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [659.25, 783.99, 987.77].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.04;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, t + 0.28);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  /** Swelling heavenly ascension chord for 小梅's 「肖申克的救赎」 sky flight! */
  public playShawshankAscend(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [261.63, 329.63, 392.0, 523.25].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + 0.55);
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.64);
    });
  }

  /** Massive thunderous freedom crater impact when 小梅 lands from the sky! */
  public playShawshankLand(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    const sGain = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(220, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    sGain.gain.setValueAtTime(0.36, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    sub.connect(sGain);
    sGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.47);
  }

  /** Crunchy distorted electric guitar power-chord riff for 耶耶's 「诗经重金属」 */
  public playGuitarRiff(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [329.63, 440, 493.88, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.14);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  /** Punchy Livehouse bass-drop & sparkling encore chord for 耶耶's 「一辈子组乐队」 */
  public playBandEncore(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bass = ctx.createOscillator();
    const bGain = ctx.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(165, now);
    bass.frequency.exponentialRampToValueAtTime(55, now + 0.25);
    bGain.gain.setValueAtTime(0.28, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    bass.connect(bGain);
    bGain.connect(ctx.destination);
    bass.start(now);
    bass.stop(now + 0.29);

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + 0.04 + idx * 0.035;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.23);
    });
  }

  /** Stadium girls'-band power-chord climax for 耶耶's 「破阵子Live」 Ultimate! */
  public playLiveFinale(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [220, 329.63, 440, 554.37, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.03);
      gain.gain.setValueAtTime(0.12, now + idx * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.03);
      osc.stop(now + 0.64);
    });
  }

  /** Heavy sub-bass martial-arts sonic punch boom for 草莓袜子's 「铁拳崩山」 */
  public playBrawlerPunch(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    const sGain = ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(195, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    sGain.gain.setValueAtTime(0.38, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    sub.connect(sGain);
    sGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.28);

    const crack = ctx.createOscillator();
    const cGain = ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(620, now);
    crack.frequency.exponentialRampToValueAtTime(110, now + 0.12);
    cGain.gain.setValueAtTime(0.22, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    crack.connect(cGain);
    cGain.connect(ctx.destination);
    crack.start(now);
    crack.stop(now + 0.15);
  }

  /** Whipping triple Muay-Thai tornado kick burst for 草莓袜子's 「草莓袜旋风」 */
  public playTornadoKick(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.065, 0.13].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const startF = 240 + idx * 95;
      osc.frequency.setValueAtTime(startF, now + offset);
      osc.frequency.exponentialRampToValueAtTime(startF * 2.1, now + offset + 0.055);
      osc.frequency.exponentialRampToValueAtTime(90, now + offset + 0.12);
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.14);
    });
  }

  /** Rapid-fire 100-fist martial-arts barrage + earth-shattering slam for 草莓袜子's Ultimate! */
  public playBrawlerRush(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (let i = 0; i < 6; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const t = now + i * 0.075;
      osc.frequency.setValueAtTime(210 + (i % 3) * 65, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.07);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.09);
    }

    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(160, now + 0.48);
    boom.frequency.exponentialRampToValueAtTime(32, now + 0.88);
    bGain.gain.setValueAtTime(0.34, now + 0.48);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    boom.connect(bGain);
    bGain.connect(ctx.destination);
    boom.start(now + 0.48);
    boom.stop(now + 0.94);
  }

  /** Sparkling 4-bubble crystal sago pop cascade for 西米露's 「爆珠西米露」 */
  public playSagoPop(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [520, 680, 840, 1060].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.04;
      osc.frequency.setValueAtTime(freq * 0.72, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, t + 0.06);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.095);
    });
  }

  /** Crisp DSLR double-click mechanical shutter + bright strobe flash for 西米露's 「闪光定格」 */
  public playCameraShutter(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.08].forEach((offset) => {
      const click = ctx.createOscillator();
      const gain = ctx.createGain();
      click.type = 'square';
      click.frequency.setValueAtTime(1600, now + offset);
      click.frequency.exponentialRampToValueAtTime(220, now + offset + 0.035);
      gain.gain.setValueAtTime(0.22, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);
      click.connect(gain);
      gain.connect(ctx.destination);
      click.start(now + offset);
      click.stop(now + offset + 0.05);
    });

    const charge = ctx.createOscillator();
    const cGain = ctx.createGain();
    charge.type = 'triangle';
    charge.frequency.setValueAtTime(880, now + 0.1);
    charge.frequency.exponentialRampToValueAtTime(2200, now + 0.34);
    cGain.gain.setValueAtTime(0.08, now + 0.1);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    charge.connect(cGain);
    cGain.connect(ctx.destination);
    charge.start(now + 0.1);
    charge.stop(now + 0.37);
  }

  /** Rapid-fire DSLR burst shutter clicks over swirling mango-sago tsunami for 西米露's Ultimate! */
  public playSagoTsunami(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (let i = 0; i < 5; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(1450 + i * 110, t);
      osc.frequency.exponentialRampToValueAtTime(240, t + 0.04);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.055);
    }

    const wave = ctx.createOscillator();
    const wGain = ctx.createGain();
    wave.type = 'triangle';
    wave.frequency.setValueAtTime(260, now);
    wave.frequency.exponentialRampToValueAtTime(520, now + 0.32);
    wave.frequency.exponentialRampToValueAtTime(130, now + 0.72);
    wGain.gain.setValueAtTime(0.24, now);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    wave.connect(wGain);
    wGain.connect(ctx.destination);
    wave.start(now);
    wave.stop(now + 0.77);
  }

  /** High-pitched turbocharger spool whine + exhaust pop-and-bang for 书记's 「齐鲁涡轮增压」 */
  public playTurboSpool(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const spool = ctx.createOscillator();
    const sGain = ctx.createGain();
    spool.type = 'sawtooth';
    spool.frequency.setValueAtTime(240, now);
    spool.frequency.exponentialRampToValueAtTime(1180, now + 0.16);
    spool.frequency.exponentialRampToValueAtTime(420, now + 0.28);
    sGain.gain.setValueAtTime(0.16, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    spool.connect(sGain);
    sGain.connect(ctx.destination);
    spool.start(now);
    spool.stop(now + 0.31);

    // Exhaust backfire pop
    const pop = ctx.createOscillator();
    const pGain = ctx.createGain();
    pop.type = 'square';
    pop.frequency.setValueAtTime(150, now + 0.14);
    pop.frequency.exponentialRampToValueAtTime(42, now + 0.24);
    pGain.gain.setValueAtTime(0.28, now + 0.14);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    pop.connect(pGain);
    pGain.connect(ctx.destination);
    pop.start(now + 0.14);
    pop.stop(now + 0.27);
  }

  /** Racing tire screech + N-series exhaust pop-pop-bang for 书记's 「性能漂移」 */
  public playDriftScreech(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const screech = ctx.createOscillator();
    const scGain = ctx.createGain();
    screech.type = 'triangle';
    screech.frequency.setValueAtTime(920, now);
    screech.frequency.linearRampToValueAtTime(1320, now + 0.14);
    screech.frequency.linearRampToValueAtTime(760, now + 0.32);
    scGain.gain.setValueAtTime(0.14, now);
    scGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    screech.connect(scGain);
    scGain.connect(ctx.destination);
    screech.start(now);
    screech.stop(now + 0.35);

    [0.06, 0.15, 0.23].forEach((offset) => {
      const bang = ctx.createOscillator();
      const bGain = ctx.createGain();
      bang.type = 'sawtooth';
      bang.frequency.setValueAtTime(175, now + offset);
      bang.frequency.exponentialRampToValueAtTime(48, now + offset + 0.065);
      bGain.gain.setValueAtTime(0.22, now + offset);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);
      bang.connect(bGain);
      bGain.connect(ctx.destination);
      bang.start(now + offset);
      bang.stop(now + offset + 0.08);
    });
  }

  /** Roaring redline supercar acceleration + triple gear-shift roar for 书记's Ultimate! */
  public playSupercarRoar(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    [
      { t: 0, f0: 95, f1: 310, dur: 0.24 },
      { t: 0.24, f0: 155, f1: 420, dur: 0.26 },
      { t: 0.5, f0: 210, f1: 580, dur: 0.36 },
    ].forEach((gear) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(gear.f0, now + gear.t);
      osc.frequency.exponentialRampToValueAtTime(gear.f1, now + gear.t + gear.dur);
      gain.gain.setValueAtTime(0.2, now + gear.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + gear.t + gear.dur + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + gear.t);
      osc.stop(now + gear.t + gear.dur + 0.05);
    });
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
