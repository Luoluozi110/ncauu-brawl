import { ActionButton, InputManager } from '../core/InputManager';
import { sound } from '../core/SoundSynth';
import { BattleConfig, BattleMode, BattleSimulation } from '../combat/BattleSimulation';
import { Fighter } from '../combat/Fighter';
import { SECRET_SCROLLS, SecretScrollId } from '../combat/types';
import { FIGHTER_LIST, FIGHTER_ROSTER } from '../fighters/roster';
import { BattleRenderer } from '../render/BattleRenderer';

export class GameUI {
  private showTouchWheel = true;
  private calloutTimers: [number, number] = [0, 0];
  private textCache = new WeakMap<HTMLElement, string>();
  private widthCache = new WeakMap<HTMLElement, string>();

  private setText(el: HTMLElement, val: string): void {
    if (this.textCache.get(el) !== val) {
      this.textCache.set(el, val);
      el.textContent = val;
    }
  }

  private setWidth(el: HTMLElement, val: string): void {
    if (this.widthCache.get(el) !== val) {
      this.widthCache.set(el, val);
      el.style.width = val;
    }
  }

  // Cached DOM references for ultra-fast 60fps HUD updates
  private p1HpFill!: HTMLElement;
  private p1HpTrail!: HTMLElement;
  private p1HpText!: HTMLElement;
  private p1Portrait!: HTMLElement;
  private p1PortraitImg!: HTMLImageElement;
  private p1StatusTag!: HTMLElement;
  private p1NameTag!: HTMLElement;
  private p1Dots: HTMLElement[] = [];
  private p1SubBadge!: HTMLElement;

  private p2HpFill!: HTMLElement;
  private p2HpTrail!: HTMLElement;
  private p2HpText!: HTMLElement;
  private p2Portrait!: HTMLElement;
  private p2PortraitImg!: HTMLImageElement;
  private p2StatusTag!: HTMLElement;
  private p2NameTag!: HTMLElement;
  private p2Dots: HTMLElement[] = [];
  private p2SubBadge!: HTMLElement;

  private timerBox!: HTMLElement;
  private comboWidgets!: [HTMLElement, HTMLElement];
  private comboNums!: [HTMLElement, HTMLElement];
  private comboLabels!: [HTMLElement, HTMLElement];
  private calloutBanners!: [HTMLElement, HTMLElement];

  private ultCutin!: HTMLElement;
  private ultCutinImg!: HTMLImageElement;
  private ultCutinTitle!: HTMLElement;
  private ultCutinQuote!: HTMLElement;

  private controlsLayer!: HTMLElement;
  private wheelBtns!: Record<ActionButton, HTMLElement>;
  private wheelCdLabels!: Record<ActionButton, HTMLElement>;
  private wheelTitles!: Record<ActionButton, HTMLElement>;

  private lobbyModal!: HTMLElement;
  private finishOverlay!: HTMLElement;
  private finishImg!: HTMLImageElement;
  private finishStamp!: HTMLElement;
  private finishWinner!: HTMLElement;
  private finishQuote!: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly sim: BattleSimulation,
    private readonly renderer: BattleRenderer,
    private readonly input: InputManager
  ) {
    this.mountTemplate();
    this.bindControls();
    this.bindSimulationEvents();
    this.syncFighterStaticHUD();
    this.renderLobbyContents();
  }

  private mountTemplate(): void {
    this.root.innerHTML = `
      <!-- Top Neo-Brutalist Battle HUD -->
      <div class="hud-top">
        <div class="fighter-hud p1">
          <div class="portrait-frame" id="p1-portrait">
            <img id="p1-portrait-img" alt="P1" />
            <div class="status-pill-tag" id="p1-status-tag"></div>
          </div>
          <div class="bars-col">
            <div class="name-row">
              <span class="fighter-name-tag" id="p1-name">P1</span>
              <span class="hp-numbers" id="p1-hp-text">1000 / 1000</span>
            </div>
            <div class="hp-track">
              <div class="hp-trail" id="p1-hp-trail" style="width:100%"></div>
              <div class="hp-fill" id="p1-hp-fill" style="width:100%"></div>
            </div>
            <div class="resource-row">
              <div class="chakra-dots" id="p1-dots">
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
              </div>
              <div class="sub-tracker-badge" id="p1-sub-badge">替身 READY</div>
            </div>
          </div>
        </div>

        <div class="hud-center">
          <div class="timer-box" id="timer-box">60</div>
          <div class="top-mini-actions">
            <button class="mini-btn" id="btn-open-lobby">选人/模式</button>
            <button class="mini-btn" id="btn-rematch-top">重开</button>
            <button class="mini-btn" id="btn-toggle-wheel">轮盘:开</button>
            <button class="mini-btn" id="btn-toggle-box">碰撞盒(F1)</button>
          </div>
        </div>

        <div class="fighter-hud p2">
          <div class="portrait-frame" id="p2-portrait">
            <img id="p2-portrait-img" alt="P2" />
            <div class="status-pill-tag" id="p2-status-tag"></div>
          </div>
          <div class="bars-col">
            <div class="name-row">
              <span class="fighter-name-tag" id="p2-name">P2</span>
              <span class="hp-numbers" id="p2-hp-text">1000 / 1000</span>
            </div>
            <div class="hp-track">
              <div class="hp-trail" id="p2-hp-trail" style="width:100%"></div>
              <div class="hp-fill" id="p2-hp-fill" style="width:100%"></div>
            </div>
            <div class="resource-row">
              <div class="chakra-dots" id="p2-dots">
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
                <div class="chakra-dot"></div>
              </div>
              <div class="sub-tracker-badge" id="p2-sub-badge">替身 READY</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Pop-Art Combo Counters & Callout Banners -->
      <div class="combo-widget p1" id="combo-p1">
        <div class="combo-num" id="combo-num-p1">2</div>
        <div class="combo-label" id="combo-lbl-p1">HITS!</div>
      </div>
      <div class="combo-widget p2" id="combo-p2">
        <div class="combo-num" id="combo-num-p2">2</div>
        <div class="combo-label" id="combo-lbl-p2">HITS!</div>
      </div>

      <div class="callout-banner left" id="callout-0"></div>
      <div class="callout-banner right" id="callout-1"></div>

      <!-- Dramatic Ultimate Cut-in Strip -->
      <div class="ult-cutin" id="ult-cutin">
        <img id="ult-cutin-img" alt="Cutin" />
        <div class="ult-cutin-text">
          <div class="ult-cutin-title" id="ult-cutin-title"></div>
          <div class="ult-cutin-quote" id="ult-cutin-quote"></div>
        </div>
      </div>

      <!-- Left Virtual Joystick + Right Naruto Arc Skill Wheel -->
      <div class="controls-layer" id="controls-layer">
        <div class="joystick-zone" id="joystick-zone">
          <div class="joystick-knob" id="joystick-knob">WASD</div>
        </div>

        <div class="skill-wheel">
          <button class="wheel-btn attack-main" data-action="attack">
            <span class="key-hint">J</span>
            <span class="btn-title" data-title="attack">普攻</span>
            <span class="cd-readout" data-cd="attack"></span>
          </button>
          <button class="wheel-btn btn-skill1" data-action="skill1">
            <span class="key-hint">U</span>
            <span class="btn-title" data-title="skill1">一技能</span>
            <span class="cd-readout" data-cd="skill1"></span>
          </button>
          <button class="wheel-btn btn-skill2" data-action="skill2">
            <span class="key-hint">I</span>
            <span class="btn-title" data-title="skill2">二技能</span>
            <span class="cd-readout" data-cd="skill2"></span>
          </button>
          <button class="wheel-btn btn-ult" data-action="ultimate">
            <span class="key-hint">O</span>
            <span class="btn-title" data-title="ultimate">奥义</span>
            <span class="cd-readout" data-cd="ultimate">4豆</span>
          </button>
          <button class="wheel-btn btn-sub" data-action="substitute">
            <span class="key-hint">L</span>
            <span class="btn-title" data-title="substitute">替身</span>
            <span class="cd-readout" data-cd="substitute"></span>
          </button>
          <button class="wheel-btn btn-scroll" data-action="scroll">
            <span class="key-hint">K</span>
            <span class="btn-title" data-title="scroll">秘卷</span>
            <span class="cd-readout" data-cd="scroll"></span>
          </button>
        </div>
      </div>

      <!-- Character Select & Duel Setup Lobby (Open at launch!) -->
      <div class="overlay-modal open" id="lobby-modal"></div>

      <!-- Naruto-Style Full-Screen Ultimate Finish / Match Result Overlay -->
      <div class="finish-overlay" id="finish-overlay">
        <img class="finish-splash-img" id="finish-img" alt="Ultimate Finish" />
        <div class="finish-vignette">
          <div class="finish-stamp" id="finish-stamp">ULTIMATE FINISH · 奥义终结!</div>
          <div class="finish-bottom-bar">
            <div class="finish-quote-box">
              <div class="finish-winner-name" id="finish-winner"></div>
              <div class="finish-quote-line" id="finish-quote"></div>
            </div>
            <div class="finish-actions">
              <button class="start-duel-btn" id="btn-finish-rematch" style="font-size:20px;padding:10px 26px;">再来一战!</button>
              <button class="tab-btn" id="btn-finish-lobby" style="font-size:16px;padding:10px 20px;">返回选人</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T;
    this.p1HpFill = q('#p1-hp-fill');
    this.p1HpTrail = q('#p1-hp-trail');
    this.p1HpText = q('#p1-hp-text');
    this.p1Portrait = q('#p1-portrait');
    this.p1PortraitImg = q('#p1-portrait-img');
    this.p1StatusTag = q('#p1-status-tag');
    this.p1NameTag = q('#p1-name');
    this.p1Dots = Array.from(this.root.querySelectorAll('#p1-dots .chakra-dot'));
    this.p1SubBadge = q('#p1-sub-badge');

    this.p2HpFill = q('#p2-hp-fill');
    this.p2HpTrail = q('#p2-hp-trail');
    this.p2HpText = q('#p2-hp-text');
    this.p2Portrait = q('#p2-portrait');
    this.p2PortraitImg = q('#p2-portrait-img');
    this.p2StatusTag = q('#p2-status-tag');
    this.p2NameTag = q('#p2-name');
    this.p2Dots = Array.from(this.root.querySelectorAll('#p2-dots .chakra-dot'));
    this.p2SubBadge = q('#p2-sub-badge');

    this.timerBox = q('#timer-box');
    this.comboWidgets = [q('#combo-p1'), q('#combo-p2')];
    this.comboNums = [q('#combo-num-p1'), q('#combo-num-p2')];
    this.comboLabels = [q('#combo-lbl-p1'), q('#combo-lbl-p2')];
    this.calloutBanners = [q('#callout-0'), q('#callout-1')];

    this.ultCutin = q('#ult-cutin');
    this.ultCutinImg = q('#ult-cutin-img');
    this.ultCutinTitle = q('#ult-cutin-title');
    this.ultCutinQuote = q('#ult-cutin-quote');

    this.controlsLayer = q('#controls-layer');
    this.lobbyModal = q('#lobby-modal');
    this.finishOverlay = q('#finish-overlay');
    this.finishImg = q('#finish-img');
    this.finishStamp = q('#finish-stamp');
    this.finishWinner = q('#finish-winner');
    this.finishQuote = q('#finish-quote');

    this.wheelBtns = {} as Record<ActionButton, HTMLElement>;
    this.wheelCdLabels = {} as Record<ActionButton, HTMLElement>;
    this.wheelTitles = {} as Record<ActionButton, HTMLElement>;

    const actions: ActionButton[] = ['attack', 'skill1', 'skill2', 'ultimate', 'substitute', 'scroll'];
    for (const act of actions) {
      this.wheelBtns[act] = q(`.wheel-btn[data-action="${act}"]`);
      this.wheelCdLabels[act] = q(`[data-cd="${act}"]`);
      this.wheelTitles[act] = q(`[data-title="${act}"]`);
    }
  }

  private bindControls(): void {
    // Top bar buttons (blur immediately so Space/Enter never re-clicks toolbar!)
    this.root.querySelector('#btn-open-lobby')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      this.renderLobbyContents();
      this.lobbyModal.classList.add('open');
    });

    this.root.querySelector('#btn-rematch-top')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      this.sim.restartMatch();
      this.syncFighterStaticHUD();
      window.focus();
    });

    const wheelBtn = this.root.querySelector('#btn-toggle-wheel') as HTMLElement;
    wheelBtn?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.showTouchWheel = !this.showTouchWheel;
      this.controlsLayer.classList.toggle('hidden', !this.showTouchWheel);
      wheelBtn.textContent = this.showTouchWheel ? '轮盘:开' : '轮盘:关';
      window.focus();
    });

    this.root.querySelector('#btn-toggle-box')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.renderer.showDebugBoxes = !this.renderer.showDebugBoxes;
      window.focus();
    });

    this.input.onToggleDebug = () => {
      this.renderer.showDebugBoxes = !this.renderer.showDebugBoxes;
    };

    // Finish screen buttons
    this.root.querySelector('#btn-finish-rematch')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      this.sim.restartMatch();
      this.syncFighterStaticHUD();
      window.focus();
    });
    this.root.querySelector('#btn-finish-lobby')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      this.renderLobbyContents();
      this.lobbyModal.classList.add('open');
    });

    // Virtual Joystick Pointer Tracking
    const zone = this.root.querySelector('#joystick-zone') as HTMLElement;
    const knob = this.root.querySelector('#joystick-knob') as HTMLElement;
    let stickPointerId: number | null = null;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const normX = Math.abs(dx / maxR) > 0.16 ? dx / maxR : 0;
      const normY = Math.abs(dy / maxR) > 0.16 ? dy / maxR : 0;
      this.input.setVirtualJoystick(0, true, normX, normY);
    };

    const resetStick = () => {
      stickPointerId = null;
      knob.style.transform = 'translate(0px, 0px)';
      this.input.setVirtualJoystick(0, false, 0, 0);
    };

    zone.addEventListener('pointerdown', (e) => {
      stickPointerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === stickPointerId) updateStick(e.clientX, e.clientY);
    });
    zone.addEventListener('pointerup', (e) => {
      if (e.pointerId === stickPointerId) resetStick();
    });
    zone.addEventListener('pointercancel', resetStick);
    zone.addEventListener('lostpointercapture', resetStick);
    window.addEventListener('pointerup', resetStick);
    window.addEventListener('blur', resetStick);

    // Virtual Skill Wheel Buttons
    (Object.keys(this.wheelBtns) as ActionButton[]).forEach((act) => {
      const btn = this.wheelBtns[act];
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.classList.add('pressed');
        this.input.setVirtualButton(0, act, true);
      });
      const release = () => {
        btn.classList.remove('pressed');
        this.input.setVirtualButton(0, act, false);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('pointercancel', release);
    });
  }

  private bindSimulationEvents(): void {
    this.sim.events.on('callout', (ev) => {
      const el = this.calloutBanners[ev.slot];
      const bgMap = {
        yellow: '#E8FF00',
        cyan: '#00F0FF',
        red: '#FF1E42',
        pink: '#FF2A85',
      };
      el.style.background = bgMap[ev.accent];
      el.style.color = ev.accent === 'red' || ev.accent === 'pink' ? '#FFFFFF' : '#000000';
      el.innerHTML = `${ev.text}${ev.subtext ? `<span class="callout-sub">${ev.subtext}</span>` : ''}`;
      el.classList.add('active');
      this.calloutTimers[ev.slot] = 52;
    });

    this.sim.events.on('ultimate_cast', (ev) => {
      this.ultCutinImg.src = ev.cutinImage;
      this.ultCutinTitle.textContent = `${ev.fighterName} · ${ev.skillName}`;
      this.ultCutinQuote.textContent = `“${ev.quote}”`;
      this.ultCutin.classList.add('active');
    });

    this.sim.events.on('ko', (ev) => {
      setTimeout(() => {
        this.finishImg.src = ev.finishImage;
        this.finishStamp.textContent = ev.byUltimate
          ? 'ULTIMATE FINISH · 奥义终结!'
          : 'K.O.! · 胜负已分!';
        this.finishStamp.style.background = ev.byUltimate ? '#FF1E42' : '#E8FF00';
        this.finishStamp.style.color = ev.byUltimate ? '#FFFFFF' : '#000000';
        this.finishWinner.textContent = `胜者：${ev.winnerName}（${ev.finishTitle}）`;
        this.finishQuote.textContent = ev.finishQuote;
        this.finishOverlay.classList.add('open');
      }, 650);
    });
  }

  public syncFighterStaticHUD(): void {
    const [f1, f2] = this.sim.fighters;
    this.p1NameTag.textContent = `${f1.def.codename} · ${SECRET_SCROLLS[f1.scrollId].shortLabel}`;
    this.p1PortraitImg.src = f1.def.assets.portraitUrl;

    const p2Tag = this.sim.mode === 'pve' ? 'AI' : this.sim.mode === 'training' ? '木桩' : 'P2';
    this.p2NameTag.textContent = `[${p2Tag}] ${f2.def.codename} · ${SECRET_SCROLLS[f2.scrollId].shortLabel}`;
    this.p2PortraitImg.src = f2.def.assets.portraitUrl;

    this.wheelTitles.skill1.textContent = f1.def.skill1IconLabel;
    this.wheelTitles.skill2.textContent = f1.def.skill2IconLabel;
    this.wheelTitles.scroll.textContent = SECRET_SCROLLS[f1.scrollId].shortLabel;
  }

  public renderLobbyContents(): void {
    const cfg: BattleConfig = { ...this.sim.config };

    const drawLobby = () => {
      const p1Def = FIGHTER_ROSTER[cfg.p1FighterId];
      const p2Def = FIGHTER_ROSTER[cfg.p2FighterId];

      this.lobbyModal.innerHTML = `
        <div class="lobby-header">
          <div class="brand-logo">NCAUU 大乱斗 · DUEL ARENA</div>
          <div class="mode-tabs">
            <button class="tab-btn ${cfg.mode === 'pve' ? 'selected' : ''}" data-mode="pve">决斗场 (P1 vs AI)</button>
            <button class="tab-btn ${cfg.mode === 'pvp' ? 'selected' : ''}" data-mode="pvp">双人同屏 (P1 vs P2)</button>
            <button class="tab-btn ${cfg.mode === 'training' ? 'selected' : ''}" data-mode="training">无限豆练习场</button>
          </div>
        </div>

        <div class="versus-grid">
          <!-- P1 Card -->
          <div class="select-card p1">
            <div class="card-art"><img src="${p1Def.assets.portraitUrl}" alt="${p1Def.codename}" /></div>
            <div class="card-info">
              <h3>P1 · ${p1Def.codename}</h3>
              <div class="card-sub">${p1Def.title}</div>
              <div class="roster-pills">
                ${FIGHTER_LIST.map(
                  (f) =>
                    `<button class="choice-pill ${cfg.p1FighterId === f.id ? 'active' : ''}" data-p1-char="${f.id}">${f.codename}</button>`
                ).join('')}
              </div>
              <div class="scroll-pills">
                ${(Object.keys(SECRET_SCROLLS) as SecretScrollId[])
                  .map(
                    (sid) =>
                      `<button class="choice-pill ${cfg.p1Scroll === sid ? 'active' : ''}" data-p1-scroll="${sid}">秘卷:${SECRET_SCROLLS[sid].shortLabel}</button>`
                  )
                  .join('')}
              </div>
              <div class="moves-summary">
                <b>U</b> ${p1Def.actions.skill1.name} ｜ <b>I</b> ${p1Def.actions.skill2.name}<br/>
                <b>O (4豆)</b> ${p1Def.ultimateName}
              </div>
            </div>
          </div>

          <div class="vs-emblem">VS</div>

          <!-- P2 / AI Card -->
          <div class="select-card p2">
            <div class="card-art"><img src="${p2Def.assets.portraitUrl}" alt="${p2Def.codename}" /></div>
            <div class="card-info">
              <h3>${cfg.mode === 'pvp' ? 'P2' : '对手'} · ${p2Def.codename}</h3>
              <div class="card-sub">${p2Def.title}</div>
              <div class="roster-pills">
                ${FIGHTER_LIST.map(
                  (f) =>
                    `<button class="choice-pill ${cfg.p2FighterId === f.id ? 'active' : ''}" data-p2-char="${f.id}">${f.codename}</button>`
                ).join('')}
              </div>
              <div class="scroll-pills">
                ${(Object.keys(SECRET_SCROLLS) as SecretScrollId[])
                  .map(
                    (sid) =>
                      `<button class="choice-pill ${cfg.p2Scroll === sid ? 'active' : ''}" data-p2-scroll="${sid}">秘卷:${SECRET_SCROLLS[sid].shortLabel}</button>`
                  )
                  .join('')}
              </div>
              ${
                cfg.mode === 'pve'
                  ? `<div class="scroll-pills">
                      <button class="choice-pill ${cfg.aiDifficulty === 'easy' ? 'active' : ''}" data-ai="easy">AI:下忍</button>
                      <button class="choice-pill ${cfg.aiDifficulty === 'normal' ? 'active' : ''}" data-ai="normal">AI:暗部</button>
                      <button class="choice-pill ${cfg.aiDifficulty === 'master' ? 'active' : ''}" data-ai="master">AI:影级</button>
                     </div>`
                  : `<div class="moves-summary">P2键位：方向键走位 + <b>M / , / . / / / ;</b>（或小键盘 1/4/5/6/2/3）</div>`
              }
            </div>
          </div>
        </div>

        <div class="lobby-footer">
          <div class="controls-cheatsheet">
            P1 操控：<kbd>WASD</kbd> X/Y轴走位 ｜ <kbd>J</kbd> 5A连招 ｜ <kbd>U</kbd><kbd>I</kbd> 技能攒豆 ｜ <kbd>L / 空格</kbd> 15s替身术 ｜ <kbd>K</kbd> 秘卷 ｜ <kbd>O</kbd> 满4豆奥义终结
          </div>
          <button class="start-duel-btn" id="btn-confirm-duel">开战! DUEL START</button>
        </div>
      `;

      this.lobbyModal.querySelectorAll('[data-mode]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.mode = (el as HTMLElement).dataset.mode as BattleMode;
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-p1-char]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.p1FighterId = (el as HTMLElement).dataset.p1Char!;
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-p2-char]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.p2FighterId = (el as HTMLElement).dataset.p2Char!;
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-p1-scroll]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.p1Scroll = (el as HTMLElement).dataset.p1Scroll as SecretScrollId;
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-p2-scroll]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.p2Scroll = (el as HTMLElement).dataset.p2Scroll as SecretScrollId;
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-ai]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.aiDifficulty = (el as HTMLElement).dataset.ai as 'easy' | 'normal' | 'master';
          drawLobby();
        })
      );

      this.lobbyModal.querySelector('#btn-confirm-duel')?.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement)?.blur();
        sound.playChakraGain();
        this.lobbyModal.classList.remove('open');
        this.sim.restartMatch(cfg);
        this.syncFighterStaticHUD();
        window.focus();
      });
    };

    drawLobby();
  }

  public update(): void {
    const [f1, f2] = this.sim.fighters;

    this.updateFighterHudSide(
      f1,
      this.p1HpFill,
      this.p1HpTrail,
      this.p1HpText,
      this.p1Portrait,
      this.p1StatusTag,
      this.p1Dots,
      this.p1SubBadge
    );
    this.updateFighterHudSide(
      f2,
      this.p2HpFill,
      this.p2HpTrail,
      this.p2HpText,
      this.p2Portrait,
      this.p2StatusTag,
      this.p2Dots,
      this.p2SubBadge
    );

    // Timer
    if (this.sim.mode === 'training') {
      this.setText(this.timerBox, '∞');
      this.timerBox.classList.remove('urgent');
    } else {
      const secs = Math.ceil(this.sim.roundTimerFrames / 60);
      this.setText(this.timerBox, String(secs).padStart(2, '0'));
      this.timerBox.classList.toggle('urgent', secs <= 10);
    }

    // Combo Counters
    ([0, 1] as const).forEach((slot) => {
      const f = this.sim.fighters[slot];
      const w = this.comboWidgets[slot];
      if (f.activeComboCount >= 2 && f.comboDisplayTimer > 0) {
        this.setText(this.comboNums[slot], String(f.activeComboCount));
        this.setText(this.comboLabels[slot], `HITS · ${f.activeComboDamage} DMG`);
        w.classList.add('visible');
      } else {
        w.classList.remove('visible');
      }

      if (this.calloutTimers[slot] > 0) {
        this.calloutTimers[slot]--;
        if (this.calloutTimers[slot] === 0) {
          this.calloutBanners[slot].classList.remove('active');
        }
      }
    });

    // Hide Ultimate Cut-in once freeze ends
    if (this.sim.ultimateFreezeFrames === 0) {
      this.ultCutin.classList.remove('active');
    }

    // Update P1 Arc Skill Wheel Cooldowns & Availability
    this.updateSkillWheel(f1);
  }

  private updateFighterHudSide(
    f: Fighter,
    hpFill: HTMLElement,
    hpTrail: HTMLElement,
    hpText: HTMLElement,
    portrait: HTMLElement,
    statusTag: HTMLElement,
    dots: HTMLElement[],
    subBadge: HTMLElement
  ): void {
    const hpPct = `${Math.max(0, (f.hp / f.def.maxHp) * 100).toFixed(2)}%`;
    const trailPct = `${Math.max(0, (f.trailHp / f.def.maxHp) * 100).toFixed(2)}%`;
    this.setWidth(hpFill, hpPct);
    this.setWidth(hpTrail, trailPct);
    this.setText(hpText, `${f.hp} / ${f.def.maxHp}`);

    // Protection & Super Armor Portrait Highlights
    portrait.classList.toggle('armor-gold', f.superArmorFrames > 0);
    portrait.classList.toggle(
      'prot-yellow',
      f.superArmorFrames === 0 && f.protectionLevel === 'yellow'
    );
    portrait.classList.toggle(
      'prot-red',
      f.superArmorFrames === 0 && f.protectionLevel === 'red'
    );

    if (f.superArmorFrames > 0) {
      this.setText(statusTag, '霸体金身');
    } else if (f.protectionLevel === 'red') {
      this.setText(statusTag, '红保加速');
    } else if (f.protectionLevel === 'yellow') {
      this.setText(statusTag, '黄保触发');
    } else {
      this.setText(statusTag, '');
    }

    // 4 Chakra Dots
    const maxReady = f.chakraDots >= 4;
    dots.forEach((dot, idx) => {
      const filled = idx < f.chakraDots;
      dot.classList.toggle('filled', filled);
      dot.classList.toggle('max-ready', filled && maxReady);
    });

    // 15.0s Substitution Tracker (核心记替身UI!)
    if (f.subCooldown > 0) {
      this.setText(subBadge, `替身 ${(f.subCooldown / 60).toFixed(1)}s`);
      subBadge.classList.add('cooling');
    } else if (f.chakraDots < 1) {
      this.setText(subBadge, '替身 无豆');
      subBadge.classList.add('cooling');
    } else {
      this.setText(subBadge, '替身 READY');
      subBadge.classList.remove('cooling');
    }
  }

  private updateSkillWheel(f: Fighter): void {
    const setCd = (btn: ActionButton, cdFrames: number, extraDisabled = false, fallback = '') => {
      const el = this.wheelBtns[btn];
      const lbl = this.wheelCdLabels[btn];
      if (cdFrames > 0) {
        this.setText(lbl, `${(cdFrames / 60).toFixed(1)}s`);
        el.classList.add('disabled');
      } else {
        this.setText(lbl, fallback);
        el.classList.toggle('disabled', extraDisabled);
      }
    };

    setCd('skill1', f.skill1Cooldown);
    setCd('skill2', f.skill2Cooldown);
    setCd('scroll', f.scrollCooldown);
    setCd('substitute', f.subCooldown, f.chakraDots < 1, f.chakraDots < 1 ? '需1豆' : '');

    this.wheelBtns.substitute.classList.toggle('sub-escape-now', f.canSubstitute());

    const ultReady = f.chakraDots >= 4;
    this.wheelBtns.ultimate.classList.toggle('ult-ready', ultReady);
    this.wheelBtns.ultimate.classList.toggle('disabled', !ultReady);
    this.setText(this.wheelCdLabels.ultimate, ultReady ? 'MAX!' : `${f.chakraDots}/4豆`);
  }
}
