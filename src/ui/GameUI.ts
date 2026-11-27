import { ActionButton, InputManager } from '../core/InputManager';
import { sound } from '../core/SoundSynth';
import { BattleConfig, BattleMode, BattleSimulation } from '../combat/BattleSimulation';
import { Fighter } from '../combat/Fighter';
import { SECRET_SCROLLS, SecretScrollId } from '../combat/types';
import { FIGHTER_LIST, FIGHTER_ROSTER } from '../fighters/roster';
import {
  getInviteRoomFromUrl,
  OnlineClient,
  type OnlineStatusSnapshot,
} from '../net/OnlineClient';
import { BattleRenderer } from '../render/BattleRenderer';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class GameUI {
  private showTouchWheel = true;
  private calloutTimers: [number, number] = [0, 0];
  private textCache = new WeakMap<HTMLElement, string>();
  private widthCache = new WeakMap<HTMLElement, string>();
  private cleanupFns: Array<() => void> = [];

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

  // Cached DOM references for zero-thrash 60fps HUD updates
  private p1HpFill!: HTMLElement;
  private p1HpTrail!: HTMLElement;
  private p1HpText!: HTMLElement;
  private p1Portrait!: HTMLElement;
  private p1PortraitImg!: HTMLImageElement;
  private p1StatusTag!: HTMLElement;
  private p1NameTag!: HTMLElement;
  private p1Dots: HTMLElement[] = [];
  private p1SubBadge!: HTMLElement;
  private p1WakeupBadge!: HTMLElement;

  private p2HpFill!: HTMLElement;
  private p2HpTrail!: HTMLElement;
  private p2HpText!: HTMLElement;
  private p2Portrait!: HTMLElement;
  private p2PortraitImg!: HTMLImageElement;
  private p2StatusTag!: HTMLElement;
  private p2NameTag!: HTMLElement;
  private p2Dots: HTMLElement[] = [];
  private p2SubBadge!: HTMLElement;
  private p2WakeupBadge!: HTMLElement;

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
  private finishRematchBtn!: HTMLButtonElement;
  private topRematchBtn!: HTMLButtonElement;

  private netHudPill!: HTMLElement;
  private onlineCountdownEl!: HTMLElement;

  private lobbyModeTab: BattleMode = 'pve';
  private onlineDraftFighterId = 'shawshank_citrus';
  private onlineDraftScrollId: SecretScrollId = 'earth_slam';
  private onlineJoinCodeInput = '';
  private onlineInputDelay = 2;
  private onlineInvitePendingAutoJoin: string | null = null;
  private copyInviteFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  private copiedInviteFlag = false;

  constructor(
    private readonly stageRoot: HTMLElement,
    private readonly controlsRoot: HTMLElement,
    private readonly portraitGuard: HTMLElement,
    private readonly sim: BattleSimulation,
    private readonly renderer: BattleRenderer,
    private readonly input: InputManager,
    private readonly online: OnlineClient
  ) {
    this.lobbyModeTab = sim.config.mode;
    this.onlineDraftFighterId = sim.config.p1FighterId;
    this.onlineDraftScrollId = sim.config.p1Scroll;

    const inviteRoom = getInviteRoomFromUrl();
    if (inviteRoom) {
      this.lobbyModeTab = 'online';
      this.onlineJoinCodeInput = inviteRoom;
      this.onlineInvitePendingAutoJoin = inviteRoom;
    }

    this.mountTemplate();
    this.bindControls();
    this.bindSimulationEvents();
    this.bindOnlineEvents();
    this.syncFighterStaticHUD();
    this.renderLobbyContents();
    this.syncModalControlVisibility();

    if (inviteRoom) {
      this.online.connect();
    }
  }

  public destroy(): void {
    if (this.copyInviteFeedbackTimer) clearTimeout(this.copyInviteFeedbackTimer);
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
  }

  private haptic(ms: number): void {
    try {
      navigator.vibrate?.(ms);
    } catch {
      // Ignore browsers without vibration support
    }
  }

  private async requestLandscapeFullscreen(): Promise<void> {
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        }
      }
      const ori = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (ori?.lock) {
        await ori.lock('landscape').catch(() => {});
      }
    } catch {
      // iOS Safari / WeChat do not allow programmatic orientation lock; user rotates physically
    }
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      this.requestLandscapeFullscreen();
    }
  }

  private syncModalControlVisibility(): void {
    const blocked =
      this.lobbyModal.classList.contains('open') ||
      this.finishOverlay.classList.contains('open');
    this.controlsLayer.classList.toggle('modal-suppressed', blocked);
  }

  private mountTemplate(): void {
    const canFullscreen =
      typeof document.documentElement.requestFullscreen === 'function' ||
      typeof (document.documentElement as HTMLElement & { webkitRequestFullscreen?: unknown })
        .webkitRequestFullscreen === 'function';

    this.stageRoot.innerHTML = `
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
              <div class="resource-badges">
                <div class="wakeup-tracker-badge" id="p1-wakeup-badge">起身 READY</div>
                <div class="sub-tracker-badge" id="p1-sub-badge">替身 READY</div>
              </div>
            </div>
          </div>
        </div>

        <div class="hud-center">
          <div class="timer-box" id="timer-box">60</div>
          <div class="top-mini-actions">
            <button class="mini-btn" id="btn-open-lobby">选人/模式</button>
            <button class="mini-btn" id="btn-rematch-top">重开</button>
            ${canFullscreen ? `<button class="mini-btn" id="btn-fullscreen">全屏</button>` : ''}
            <button class="mini-btn" id="btn-toggle-wheel">轮盘:开</button>
            <button class="mini-btn desktop-only-btn" id="btn-toggle-box">碰撞盒(F1)</button>
          </div>
          <div class="net-hud-pill" id="net-hud-pill"></div>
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
              <div class="resource-badges">
                <div class="wakeup-tracker-badge" id="p2-wakeup-badge">起身 READY</div>
                <div class="sub-tracker-badge" id="p2-sub-badge">替身 READY</div>
              </div>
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

      <!-- Synchronized Online Match Countdown Overlay -->
      <div class="online-countdown" id="online-countdown"></div>

      <!-- Character Select & Duel Setup Lobby -->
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
              <button class="start-duel-btn" id="btn-finish-rematch" style="font-size:22px;padding:11px 28px;">再来一战!</button>
              <button class="tab-btn" id="btn-finish-lobby" style="font-size:17px;padding:11px 22px;">返回选人</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // Screen-corner anchored multi-touch joystick & Naruto arc skill wheel
    const isTouch =
      navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;

    this.controlsRoot.innerHTML = `
      <div class="controls-layer" id="controls-layer">
        <div class="joystick-pad" id="joystick-pad">
          <div class="joystick-zone" id="joystick-zone">
            <div class="joystick-knob" id="joystick-knob">${isTouch ? '移动' : 'WASD'}</div>
          </div>
        </div>

        <div class="skill-wheel-anchor">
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
      </div>
    `;

    // Portrait orientation rotate guard for phones & vertical tablets
    this.portraitGuard.classList.add('blocking');
    this.portraitGuard.innerHTML = `
      <div class="rotate-phone-icon"></div>
      <div class="portrait-title">请横屏游玩 · ROTATE</div>
      <div class="portrait-desc">
        《NCAUU 大乱斗》是横屏 2.5D 格斗游戏。<br/>
        将手机或平板横过来，双手搓招体验拉满！
      </div>
      ${
        canFullscreen
          ? `<button class="portrait-btn-primary" id="btn-portrait-fullscreen">一键全屏横屏</button>`
          : ''
      }
      <button class="portrait-btn-ghost" id="btn-portrait-dismiss">先在当前竖屏继续</button>
    `;

    const qs = <T extends HTMLElement>(sel: string) => this.stageRoot.querySelector(sel) as T;
    const qc = <T extends HTMLElement>(sel: string) => this.controlsRoot.querySelector(sel) as T;

    this.p1HpFill = qs('#p1-hp-fill');
    this.p1HpTrail = qs('#p1-hp-trail');
    this.p1HpText = qs('#p1-hp-text');
    this.p1Portrait = qs('#p1-portrait');
    this.p1PortraitImg = qs('#p1-portrait-img');
    this.p1StatusTag = qs('#p1-status-tag');
    this.p1NameTag = qs('#p1-name');
    this.p1Dots = Array.from(this.stageRoot.querySelectorAll('#p1-dots .chakra-dot'));
    this.p1SubBadge = qs('#p1-sub-badge');
    this.p1WakeupBadge = qs('#p1-wakeup-badge');

    this.p2HpFill = qs('#p2-hp-fill');
    this.p2HpTrail = qs('#p2-hp-trail');
    this.p2HpText = qs('#p2-hp-text');
    this.p2Portrait = qs('#p2-portrait');
    this.p2PortraitImg = qs('#p2-portrait-img');
    this.p2StatusTag = qs('#p2-status-tag');
    this.p2NameTag = qs('#p2-name');
    this.p2Dots = Array.from(this.stageRoot.querySelectorAll('#p2-dots .chakra-dot'));
    this.p2SubBadge = qs('#p2-sub-badge');
    this.p2WakeupBadge = qs('#p2-wakeup-badge');

    this.timerBox = qs('#timer-box');
    this.comboWidgets = [qs('#combo-p1'), qs('#combo-p2')];
    this.comboNums = [qs('#combo-num-p1'), qs('#combo-num-p2')];
    this.comboLabels = [qs('#combo-lbl-p1'), qs('#combo-lbl-p2')];
    this.calloutBanners = [qs('#callout-0'), qs('#callout-1')];

    this.ultCutin = qs('#ult-cutin');
    this.ultCutinImg = qs('#ult-cutin-img');
    this.ultCutinTitle = qs('#ult-cutin-title');
    this.ultCutinQuote = qs('#ult-cutin-quote');

    this.lobbyModal = qs('#lobby-modal');
    this.finishOverlay = qs('#finish-overlay');
    this.finishImg = qs('#finish-img');
    this.finishStamp = qs('#finish-stamp');
    this.finishWinner = qs('#finish-winner');
    this.finishQuote = qs('#finish-quote');
    this.finishRematchBtn = qs('#btn-finish-rematch');
    this.topRematchBtn = qs('#btn-rematch-top');
    this.netHudPill = qs('#net-hud-pill');
    this.onlineCountdownEl = qs('#online-countdown');

    this.controlsLayer = qc('#controls-layer');
    this.wheelBtns = {} as Record<ActionButton, HTMLElement>;
    this.wheelCdLabels = {} as Record<ActionButton, HTMLElement>;
    this.wheelTitles = {} as Record<ActionButton, HTMLElement>;

    const actions: ActionButton[] = ['attack', 'skill1', 'skill2', 'ultimate', 'substitute', 'scroll'];
    for (const act of actions) {
      this.wheelBtns[act] = qc(`.wheel-btn[data-action="${act}"]`);
      this.wheelCdLabels[act] = qc(`[data-cd="${act}"]`);
      this.wheelTitles[act] = qc(`[data-title="${act}"]`);
    }
  }

  private bindControls(): void {
    // Portrait guard controls
    this.portraitGuard.querySelector('#btn-portrait-fullscreen')?.addEventListener('click', () => {
      this.requestLandscapeFullscreen();
    });
    this.portraitGuard.querySelector('#btn-portrait-dismiss')?.addEventListener('click', () => {
      this.portraitGuard.classList.remove('blocking');
    });

    // Top bar buttons
    this.stageRoot.querySelector('#btn-open-lobby')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      this.lobbyModeTab = this.sim.mode;
      this.renderLobbyContents();
      this.lobbyModal.classList.add('open');
      this.syncModalControlVisibility();
    });

    this.stageRoot.querySelector('#btn-rematch-top')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      if (this.sim.mode === 'online') {
        this.online.returnToSelect();
        this.finishOverlay.classList.remove('open');
        this.lobbyModeTab = 'online';
        this.renderLobbyContents();
        this.lobbyModal.classList.add('open');
        this.syncModalControlVisibility();
        return;
      }
      this.finishOverlay.classList.remove('open');
      this.sim.restartMatch();
      this.syncFighterStaticHUD();
      this.syncModalControlVisibility();
      window.focus();
    });

    this.stageRoot.querySelector('#btn-fullscreen')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.toggleFullscreen();
      window.focus();
    });

    const wheelBtn = this.stageRoot.querySelector('#btn-toggle-wheel') as HTMLElement;
    wheelBtn?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.showTouchWheel = !this.showTouchWheel;
      this.controlsLayer.classList.toggle('hidden', !this.showTouchWheel);
      wheelBtn.textContent = this.showTouchWheel ? '轮盘:开' : '轮盘:关';
      window.focus();
    });

    this.stageRoot.querySelector('#btn-toggle-box')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.renderer.showDebugBoxes = !this.renderer.showDebugBoxes;
      window.focus();
    });

    this.input.onToggleDebug = () => {
      this.renderer.showDebugBoxes = !this.renderer.showDebugBoxes;
    };

    // Finish screen buttons
    this.stageRoot.querySelector('#btn-finish-rematch')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      if (this.sim.mode === 'online') {
        this.online.requestRematch(true);
        this.syncOnlineFinishButtons(this.online.getSnapshot());
        return;
      }
      this.finishOverlay.classList.remove('open');
      this.sim.restartMatch();
      this.syncFighterStaticHUD();
      this.syncModalControlVisibility();
      window.focus();
    });
    this.stageRoot.querySelector('#btn-finish-lobby')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement)?.blur();
      this.finishOverlay.classList.remove('open');
      if (this.sim.mode === 'online') {
        this.online.returnToSelect();
        this.lobbyModeTab = 'online';
      }
      this.renderLobbyContents();
      this.lobbyModal.classList.add('open');
      this.syncModalControlVisibility();
    });

    // ================= TRUE MULTI-TOUCH FLOATING JOYSTICK =================
    const pad = this.controlsRoot.querySelector('#joystick-pad') as HTMLElement;
    const zone = this.controlsRoot.querySelector('#joystick-zone') as HTMLElement;
    const knob = this.controlsRoot.querySelector('#joystick-knob') as HTMLElement;
    let stickPointerId: number | null = null;
    let originX = 0;
    let originY = 0;

    const updateStickVector = (clientX: number, clientY: number) => {
      const rect = zone.getBoundingClientRect();
      const maxR = Math.max(36, rect.width * 0.42);
      let dx = clientX - originX;
      let dy = clientY - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      const normX = Math.abs(dx / maxR) > 0.14 ? dx / maxR : 0;
      const normY = Math.abs(dy / maxR) > 0.14 ? dy / maxR : 0;
      this.input.setVirtualJoystick(0, true, normX, normY);
    };

    const resetStick = () => {
      stickPointerId = null;
      zone.classList.remove('active');
      zone.style.left = '';
      zone.style.bottom = '';
      zone.style.top = '';
      knob.style.transform = 'translate3d(0px, 0px, 0)';
      this.input.setVirtualJoystick(0, false, 0, 0);
    };

    pad.addEventListener('pointerdown', (e) => {
      if (stickPointerId !== null) return; // Ignore second finger inside pad
      e.preventDefault();
      sound.unlock();
      stickPointerId = e.pointerId;
      pad.setPointerCapture(e.pointerId);

      // Dynamically anchor joystick center right under user's left thumb!
      const padRect = pad.getBoundingClientRect();
      const zoneW = zone.offsetWidth || 120;
      const zoneH = zone.offsetHeight || 120;
      const halfW = zoneW * 0.5;
      const halfH = zoneH * 0.5;

      const localX = Math.max(halfW, Math.min(padRect.width - halfW, e.clientX - padRect.left));
      const localY = Math.max(halfH, Math.min(padRect.height - halfH, e.clientY - padRect.top));

      zone.style.left = `${localX - halfW}px`;
      zone.style.top = `${localY - halfH}px`;
      zone.style.bottom = 'auto';
      zone.classList.add('active');

      originX = padRect.left + localX;
      originY = padRect.top + localY;
      updateStickVector(e.clientX, e.clientY);
    });

    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === stickPointerId) {
        updateStickVector(e.clientX, e.clientY);
      }
    });

    const onStickPointerEnd = (e: PointerEvent) => {
      if (e.pointerId === stickPointerId) {
        resetStick();
      }
    };

    pad.addEventListener('pointerup', onStickPointerEnd);
    pad.addEventListener('pointercancel', onStickPointerEnd);
    pad.addEventListener('lostpointercapture', onStickPointerEnd);

    // CRITICAL MULTI-TOUCH FIX: Only reset joystick if the SPECIFIC stickPointerId lifted!
    window.addEventListener('pointerup', onStickPointerEnd);
    window.addEventListener('pointercancel', onStickPointerEnd);
    window.addEventListener('blur', resetStick);
    this.cleanupFns.push(() => {
      window.removeEventListener('pointerup', onStickPointerEnd);
      window.removeEventListener('pointercancel', onStickPointerEnd);
      window.removeEventListener('blur', resetStick);
    });

    // ================= TRUE MULTI-TOUCH CAPTURED SKILL BUTTONS =================
    (Object.keys(this.wheelBtns) as ActionButton[]).forEach((act) => {
      const btn = this.wheelBtns[act];
      let activePtr: number | null = null;

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        sound.unlock();
        if (activePtr !== null) return;
        activePtr = e.pointerId;
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event has no pointer capture
        }
        btn.classList.add('pressed');
        this.input.setVirtualButton(0, act, true);
        this.haptic(act === 'ultimate' ? 28 : act === 'attack' ? 8 : 15);
      });

      const releaseBtn = (e: PointerEvent) => {
        if (activePtr !== null && e.pointerId !== activePtr) return;
        activePtr = null;
        btn.classList.remove('pressed');
        this.input.setVirtualButton(0, act, false);
      };

      const forceRelease = () => {
        activePtr = null;
        btn.classList.remove('pressed');
        this.input.setVirtualButton(0, act, false);
      };

      btn.addEventListener('pointerup', releaseBtn);
      btn.addEventListener('pointercancel', releaseBtn);
      btn.addEventListener('lostpointercapture', forceRelease);
      window.addEventListener('blur', forceRelease);
      this.cleanupFns.push(() => window.removeEventListener('blur', forceRelease));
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
        amber: '#FFB800',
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
      this.haptic(35);
    });

    this.sim.events.on('ko', (ev) => {
      this.haptic(50);
      setTimeout(() => {
        // Guard against a rolled-back false prediction KO in online rollback mode
        if (!this.sim.roundOver) return;
        this.finishImg.src = ev.finishImage;
        this.finishStamp.textContent = ev.byUltimate
          ? 'ULTIMATE FINISH · 奥义终结!'
          : 'K.O.! · 胜负已分!';
        this.finishStamp.style.background = ev.byUltimate ? '#FF1E42' : '#E8FF00';
        this.finishStamp.style.color = ev.byUltimate ? '#FFFFFF' : '#000000';
        this.finishWinner.textContent = `胜者：${ev.winnerName}（${ev.finishTitle}）`;
        this.finishQuote.textContent = ev.finishQuote;
        this.syncOnlineFinishButtons(this.online.getSnapshot());
        this.finishOverlay.classList.add('open');
        this.syncModalControlVisibility();
      }, 650);
    });
  }

  private bindOnlineEvents(): void {
    const offState = this.online.onStateChange((snap) => {
      // Auto-join invite link room once welcome handshake completes
      if (
        this.onlineInvitePendingAutoJoin &&
        snap.connectionStatus === 'connected' &&
        snap.playerId &&
        !snap.room
      ) {
        const targetRoom = this.onlineInvitePendingAutoJoin;
        this.onlineInvitePendingAutoJoin = null;
        this.online.joinRoom(targetRoom, this.onlineDraftFighterId, this.onlineDraftScrollId);
      }

      if (this.sim.mode === 'online') {
        this.syncOnlineFinishButtons(snap);
        if (
          this.finishOverlay.classList.contains('open') &&
          snap.room &&
          (snap.room.phase === 'select' || snap.room.phase === 'waiting')
        ) {
          this.finishOverlay.classList.remove('open');
          this.lobbyModeTab = 'online';
          this.lobbyModal.classList.add('open');
          this.syncModalControlVisibility();
        }
      }

      if (this.lobbyModal.classList.contains('open') && this.lobbyModeTab === 'online') {
        // Do not blow away focused text inputs when only background status refreshes
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' || snap.room !== null) {
          this.renderLobbyContents();
        }
      }
    });

    const offMatch = this.online.onMatchLaunch((_msg, _localSlot) => {
      sound.unlock();
      sound.playChakraGain();
      this.lobbyModal.classList.remove('open');
      this.finishOverlay.classList.remove('open');
      this.syncFighterStaticHUD();
      this.syncModalControlVisibility();
      window.focus();
    });

    this.cleanupFns.push(offState, offMatch);
  }

  private syncOnlineFinishButtons(snap: OnlineStatusSnapshot): void {
    if (this.sim.mode !== 'online' || !snap.room || snap.localSlot === null) {
      this.finishRematchBtn.textContent = '再来一战!';
      return;
    }
    const me = snap.room.players[snap.localSlot];
    const peer = snap.room.players[snap.localSlot === 0 ? 1 : 0];
    if (me?.rematchReady) {
      this.finishRematchBtn.textContent = '已请求再战 · 等待对手...';
    } else if (peer?.rematchReady) {
      this.finishRematchBtn.textContent = '对手请求再战! 点击开打';
    } else {
      this.finishRematchBtn.textContent = '再来一战!';
    }
  }

  public syncFighterStaticHUD(): void {
    const [f1, f2] = this.sim.fighters;
    const controlledSlot = this.sim.mode === 'online' ? this.online.getLocalSlot() : 0;
    const controlledFighter = this.sim.fighters[controlledSlot];

    if (this.sim.mode === 'online') {
      const snap = this.online.getSnapshot();
      const p1Player = snap.room?.players[0];
      const p2Player = snap.room?.players[1];
      const p1Prefix = controlledSlot === 0 ? '[你]' : '[对手]';
      const p2Prefix = controlledSlot === 1 ? '[你]' : '[对手]';
      const p1Nick = p1Player ? `${p1Player.nickname}·` : '';
      const p2Nick = p2Player ? `${p2Player.nickname}·` : '';
      this.p1NameTag.textContent = `${p1Prefix} ${p1Nick}${f1.def.codename} · ${SECRET_SCROLLS[f1.scrollId].shortLabel}`;
      this.p2NameTag.textContent = `${p2Prefix} ${p2Nick}${f2.def.codename} · ${SECRET_SCROLLS[f2.scrollId].shortLabel}`;
      this.topRematchBtn.textContent = '回房间';
    } else {
      this.p1NameTag.textContent = `${f1.def.codename} · ${SECRET_SCROLLS[f1.scrollId].shortLabel}`;
      const p2Tag = this.sim.mode === 'pve' ? 'AI' : this.sim.mode === 'training' ? '木桩' : 'P2';
      this.p2NameTag.textContent = `[${p2Tag}] ${f2.def.codename} · ${SECRET_SCROLLS[f2.scrollId].shortLabel}`;
      this.topRematchBtn.textContent = '重开';
    }

    this.p1PortraitImg.src = f1.def.assets.portraitUrl;
    this.p2PortraitImg.src = f2.def.assets.portraitUrl;

    this.wheelTitles.skill1.textContent = controlledFighter.def.skill1IconLabel;
    this.wheelTitles.skill2.textContent = controlledFighter.def.skill2IconLabel;
    this.wheelTitles.scroll.textContent = SECRET_SCROLLS[controlledFighter.scrollId].shortLabel;
  }

  public renderLobbyContents(): void {
    const cfg: BattleConfig = {
      ...this.sim.config,
      mode: this.lobbyModeTab,
    };
    const isTouch =
      navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;

    const drawLobby = () => {
      this.lobbyModeTab = cfg.mode;
      if (cfg.mode === 'online') {
        this.renderOnlineLobbyView(isTouch, (nextMode) => {
          cfg.mode = nextMode;
          drawLobby();
        });
        return;
      }

      const p1Def = FIGHTER_ROSTER[cfg.p1FighterId];
      const p2Def = FIGHTER_ROSTER[cfg.p2FighterId];

      this.lobbyModal.innerHTML = `
        <div class="lobby-header">
          <div class="brand-logo">NCAUU 大乱斗 · DUEL ARENA</div>
          <div class="mode-tabs">
            <button class="tab-btn ${cfg.mode === 'pve' ? 'selected' : ''}" data-mode="pve">决斗场 (P1 vs AI)</button>
            <button class="tab-btn ${cfg.mode === 'pvp' ? 'selected' : ''}" data-mode="pvp">双人同屏${isTouch ? '(键)' : ''}</button>
            <button class="tab-btn ${cfg.mode === 'training' ? 'selected' : ''}" data-mode="training">无限豆练习场</button>
            <button class="tab-btn online-tab" data-mode="online">线上联机</button>
          </div>
        </div>

        <div class="versus-grid">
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
                <b>一技能</b> ${p1Def.actions.skill1.name.replace(/^一技能·/, '')} ｜ <b>二技能</b> ${p1Def.actions.skill2.name.replace(/^二技能·/, '')}<br/>
                <b>奥义(4豆)</b> ${p1Def.ultimateName}
              </div>
            </div>
          </div>

          <div class="vs-emblem">VS</div>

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
                  : `<div class="moves-summary">P2键位：方向键走位 + <b>M / , / . / / / ;</b>（或小键盘 1/4/5/6/2/3）｜ 倒地按 <b>M / 1</b>(+方向) 快速起身</div>`
              }
            </div>
          </div>
        </div>

        <div class="lobby-footer">
          <div class="controls-cheatsheet">
            ${
              isTouch
                ? `左手摇杆走位 ｜ 长按「普攻」5A重击倒 ｜ 倒地点「起身」+摇杆翻滚受身 ｜ 受击点「替身」绕后反打`
                : `P1：<kbd>WASD</kbd> 走位 ｜ 长按 <kbd>J</kbd> 5A击倒 ｜ 倒地按 <kbd>J</kbd>(+方向) 快速起身/翻滚 ｜ <kbd>U</kbd><kbd>I</kbd> 技能 ｜ <kbd>L/空格</kbd> 替身 ｜ <kbd>K</kbd> 秘卷 ｜ <kbd>O</kbd> 奥义`
            }
          </div>
          <button class="start-duel-btn" id="btn-confirm-duel">开战! DUEL START</button>
        </div>
      `;

      this.lobbyModal.querySelectorAll('[data-mode]').forEach((el) =>
        el.addEventListener('click', () => {
          const nextMode = (el as HTMLElement).dataset.mode as BattleMode;
          cfg.mode = nextMode;
          if (nextMode === 'online' && this.online.getSnapshot().connectionStatus === 'disconnected') {
            this.online.connect();
          }
          drawLobby();
        })
      );
      this.lobbyModal.querySelectorAll('[data-p1-char]').forEach((el) =>
        el.addEventListener('click', () => {
          cfg.p1FighterId = (el as HTMLElement).dataset.p1Char!;
          this.onlineDraftFighterId = cfg.p1FighterId;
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
          this.onlineDraftScrollId = cfg.p1Scroll;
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
        sound.unlock();
        sound.playChakraGain();
        this.lobbyModal.classList.remove('open');
        this.sim.restartMatch(cfg);
        this.syncFighterStaticHUD();
        this.syncModalControlVisibility();
        window.focus();
      });
    };

    drawLobby();
  }

  private renderOnlineLobbyView(isTouch: boolean, switchMode: (m: BattleMode) => void): void {
    const snap = this.online.getSnapshot();
    const statusTextMap = {
      connected: `已连线 · ${snap.rttMs}ms · 在线 ${snap.onlineCount} 人 / ${snap.roomCount} 房`,
      connecting: '正在连接联机服务器...',
      disconnected: '未连接服务器',
      error: '服务器连接失败',
    };
    const statusClass =
      snap.connectionStatus === 'connected'
        ? 'ok'
        : snap.connectionStatus === 'connecting'
        ? 'warn'
        : 'err';

    const headerHtml = `
      <div class="lobby-header">
        <div class="brand-logo">NCAUU 大乱斗 · ONLINE</div>
        <div class="mode-tabs">
          <button class="tab-btn" data-mode="pve">决斗场 (P1 vs AI)</button>
          <button class="tab-btn" data-mode="pvp">双人同屏${isTouch ? '(键)' : ''}</button>
          <button class="tab-btn" data-mode="training">无限豆练习场</button>
          <button class="tab-btn online-tab selected" data-mode="online">线上联机</button>
        </div>
      </div>
    `;

    // ================= VIEW B: INSIDE AN ONLINE ROOM =================
    if (snap.room && snap.localSlot !== null) {
      const room = snap.room;
      const mySlot = snap.localSlot;
      const me = room.players[mySlot];
      const p1 = room.players[0];
      const p2 = room.players[1];
      const isHost = room.hostSlot === mySlot;
      const canReady = Boolean(p1 && p2 && p1.connected && p2.connected && room.phase === 'select');

      const renderRoomSlotCard = (slot: 0 | 1) => {
        const player = room.players[slot];
        const isMine = slot === mySlot;
        const sideClass = slot === 0 ? 'p1' : 'p2';
        if (!player) {
          return `
            <div class="select-card ${sideClass} empty-slot-card">
              <div class="empty-slot-body">
                <div class="empty-slot-badge">P${slot + 1} · 空位</div>
                <div class="empty-slot-title">等待对手加入房间...</div>
                <div class="empty-slot-sub">把房间码 <b>${escapeHtml(room.roomCode)}</b> 或邀请链接发给好友即可开打！</div>
              </div>
            </div>
          `;
        }

        const def = FIGHTER_ROSTER[player.fighterId] ?? FIGHTER_LIST[0];
        const scrollId = (
          player.scrollId in SECRET_SCROLLS ? player.scrollId : 'earth_slam'
        ) as SecretScrollId;
        const readyLabel = !player.connected
          ? '断线重连中'
          : player.ready
          ? '已准备 READY'
          : '选人中...';
        const readyCls = !player.connected ? 'offline' : player.ready ? 'ready' : 'idle';

        return `
          <div class="select-card ${sideClass} ${isMine ? 'mine-slot' : ''}">
            <div class="card-art"><img src="${def.assets.portraitUrl}" alt="${def.codename}" /></div>
            <div class="card-info">
              <div class="online-slot-head">
                <h3>P${slot + 1} · ${escapeHtml(player.nickname)}${isMine ? ' (你)' : ''}</h3>
                <span class="online-ready-pill ${readyCls}">${readyLabel}</span>
              </div>
              <div class="card-sub">${def.codename} · ${def.title} ｜ Ping ${player.rttMs}ms</div>
              ${
                isMine
                  ? `
                    <div class="roster-pills">
                      ${FIGHTER_LIST.map(
                        (f) =>
                          `<button class="choice-pill ${player.fighterId === f.id ? 'active' : ''}" data-online-room-char="${f.id}">${f.codename}</button>`
                      ).join('')}
                    </div>
                    <div class="scroll-pills">
                      ${(Object.keys(SECRET_SCROLLS) as SecretScrollId[])
                        .map(
                          (sid) =>
                            `<button class="choice-pill ${scrollId === sid ? 'active' : ''}" data-online-room-scroll="${sid}">秘卷:${SECRET_SCROLLS[sid].shortLabel}</button>`
                        )
                        .join('')}
                    </div>
                  `
                  : `
                    <div class="moves-summary" style="margin-bottom:8px;">
                      <b>对手角色</b> ${def.codename} ｜ <b>秘卷</b> ${SECRET_SCROLLS[scrollId].name}
                    </div>
                  `
              }
              <div class="moves-summary">
                <b>一技能</b> ${def.actions.skill1.name.replace(/^一技能·/, '')} ｜ <b>二技能</b> ${def.actions.skill2.name.replace(/^二技能·/, '')}<br/>
                <b>奥义(4豆)</b> ${def.ultimateName}
              </div>
            </div>
          </div>
        `;
      };

      this.lobbyModal.innerHTML = `
        ${headerHtml}
        <div class="online-room-bar">
          <div class="room-code-cluster">
            <span class="room-code-label">房间码</span>
            <span class="room-code-value">${escapeHtml(room.roomCode)}</span>
            <button class="choice-pill active" id="btn-copy-invite">${this.copiedInviteFlag ? '已复制链接!' : '复制邀请链接'}</button>
          </div>
          <div class="room-meta-cluster">
            <span class="online-status-dot ${statusClass}">${statusTextMap[snap.connectionStatus]}</span>
            <span class="delay-control">
              延迟帧:
              ${[0, 1, 2, 3, 4]
                .map(
                  (d) =>
                    `<button class="choice-pill ${room.inputDelay === d ? 'active' : ''}" data-room-delay="${d}" ${isHost ? '' : 'disabled'}>${d}f</button>`
                )
                .join('')}
            </span>
            <button class="choice-pill danger-pill" id="btn-leave-room">离开房间</button>
          </div>
        </div>
        ${snap.lastError ? `<div class="online-error-bar">${escapeHtml(snap.lastError)}</div>` : ''}
        <div class="versus-grid">
          ${renderRoomSlotCard(0)}
          <div class="vs-emblem">VS</div>
          ${renderRoomSlotCard(1)}
        </div>
        <div class="lobby-footer">
          <div class="controls-cheatsheet">
            联机回滚同步（GGPO Rollback）：双方都使用 <b>P1 键位</b>（<kbd>WASD</kbd> + <kbd>J/U/I/O/L/K</kbd>）或触屏轮盘控制自己角色！
          </div>
          <button class="start-duel-btn ${me?.ready ? 'ready-active' : ''}" id="btn-toggle-ready" ${canReady ? '' : 'disabled'}>
            ${
              !p1 || !p2
                ? '等待对手加入...'
                : room.phase === 'countdown'
                ? '即将开战...'
                : me?.ready
                ? '取消准备 (等待对手)'
                : '准备开战! READY'
            }
          </button>
        </div>
      `;

      this.bindOnlineModeTabs(switchMode);

      this.lobbyModal.querySelector('#btn-copy-invite')?.addEventListener('click', () => {
        const invite = this.online.buildInviteUrl();
        navigator.clipboard?.writeText(invite).catch(() => {});
        this.copiedInviteFlag = true;
        if (this.copyInviteFeedbackTimer) clearTimeout(this.copyInviteFeedbackTimer);
        this.copyInviteFeedbackTimer = setTimeout(() => {
          this.copiedInviteFlag = false;
          if (this.lobbyModal.classList.contains('open') && this.lobbyModeTab === 'online') {
            this.renderLobbyContents();
          }
        }, 1800);
        this.renderLobbyContents();
      });

      this.lobbyModal.querySelector('#btn-leave-room')?.addEventListener('click', () => {
        this.online.leaveRoom();
      });

      this.lobbyModal.querySelectorAll('[data-online-room-char]').forEach((el) =>
        el.addEventListener('click', () => {
          const fighterId = (el as HTMLElement).dataset.onlineRoomChar!;
          this.onlineDraftFighterId = fighterId;
          const scrollId = (me?.scrollId ?? this.onlineDraftScrollId) as SecretScrollId;
          this.online.updateLoadout(fighterId, scrollId);
        })
      );

      this.lobbyModal.querySelectorAll('[data-online-room-scroll]').forEach((el) =>
        el.addEventListener('click', () => {
          const scrollId = (el as HTMLElement).dataset.onlineRoomScroll as SecretScrollId;
          this.onlineDraftScrollId = scrollId;
          const fighterId = me?.fighterId ?? this.onlineDraftFighterId;
          this.online.updateLoadout(fighterId, scrollId);
        })
      );

      this.lobbyModal.querySelectorAll('[data-room-delay]').forEach((el) =>
        el.addEventListener('click', () => {
          if (!isHost || !me) return;
          const delay = Number((el as HTMLElement).dataset.roomDelay);
          this.onlineInputDelay = delay;
          this.online.updateLoadout(me.fighterId, me.scrollId as SecretScrollId, delay);
        })
      );

      this.lobbyModal.querySelector('#btn-toggle-ready')?.addEventListener('click', () => {
        if (!canReady || !me) return;
        sound.unlock();
        sound.playChakraGain();
        this.online.setReady(!me.ready);
      });

      return;
    }

    // ================= VIEW A: ONLINE HUB (CONNECT / MATCHMAKE / ROOM) =================
    const draftDef = FIGHTER_ROSTER[this.onlineDraftFighterId] ?? FIGHTER_LIST[0];
    const connected = snap.connectionStatus === 'connected';

    this.lobbyModal.innerHTML = `
      ${headerHtml}

      <div class="online-connect-bar">
        <div class="online-field">
          <label for="online-nick-input">昵称</label>
          <input id="online-nick-input" class="online-input nick" type="text" maxlength="14" value="${escapeHtml(snap.nickname)}" placeholder="输入昵称" />
        </div>
        <div class="online-field grow">
          <label for="online-url-input">服务器 WS</label>
          <input id="online-url-input" class="online-input url" type="text" value="${escapeHtml(snap.serverUrl)}" placeholder="ws://127.0.0.1:8787/ws" />
        </div>
        <button class="choice-pill active" id="btn-online-connect">${connected ? '重连' : '连接服务器'}</button>
        <span class="online-status-dot ${statusClass}">${statusTextMap[snap.connectionStatus]}</span>
      </div>

      ${
        snap.lastError
          ? `<div class="online-error-bar">${escapeHtml(snap.lastError)}</div>`
          : ''
      }

      <div class="versus-grid online-hub-grid">
        <div class="select-card p1 mine-slot">
          <div class="card-art"><img src="${draftDef.assets.portraitUrl}" alt="${draftDef.codename}" /></div>
          <div class="card-info">
            <h3>出战预设 · ${draftDef.codename}</h3>
            <div class="card-sub">${draftDef.title}</div>
            <div class="roster-pills">
              ${FIGHTER_LIST.map(
                (f) =>
                  `<button class="choice-pill ${this.onlineDraftFighterId === f.id ? 'active' : ''}" data-hub-char="${f.id}">${f.codename}</button>`
              ).join('')}
            </div>
            <div class="scroll-pills">
              ${(Object.keys(SECRET_SCROLLS) as SecretScrollId[])
                .map(
                  (sid) =>
                    `<button class="choice-pill ${this.onlineDraftScrollId === sid ? 'active' : ''}" data-hub-scroll="${sid}">秘卷:${SECRET_SCROLLS[sid].shortLabel}</button>`
                )
                .join('')}
            </div>
            <div class="moves-summary">
              <b>一技能</b> ${draftDef.actions.skill1.name.replace(/^一技能·/, '')} ｜ <b>二技能</b> ${draftDef.actions.skill2.name.replace(/^二技能·/, '')}<br/>
              <b>奥义(4豆)</b> ${draftDef.ultimateName}
            </div>
          </div>
        </div>

        <div class="vs-emblem">NET</div>

        <div class="online-actions-panel">
          <div class="online-action-box">
            <h4>快速匹配 · QUICK MATCH</h4>
            <p>自动与当前在线对手配对进入 1v1 回滚同步决斗场。</p>
            ${
              snap.inQueue
                ? `<button class="start-duel-btn queue-active" id="btn-cancel-match">匹配中 (${snap.queueSize}人排队) · 点击取消</button>`
                : `<button class="start-duel-btn" id="btn-quick-match" ${connected ? '' : 'disabled'}>一键快速匹配</button>`
            }
          </div>

          <div class="online-action-box">
            <h4>好友开黑 · PRIVATE ROOM</h4>
            <div class="online-room-actions">
              <button class="tab-btn selected" id="btn-create-room" ${connected ? '' : 'disabled'}>创建房间 (生成房间码)</button>
              <div class="join-row">
                <input id="online-room-code-input" class="online-input code" type="text" maxlength="6" value="${escapeHtml(this.onlineJoinCodeInput)}" placeholder="输入6位房间码" />
                <button class="tab-btn" id="btn-join-room" ${connected ? '' : 'disabled'}>加入房间</button>
              </div>
            </div>
            <div class="delay-control" style="margin-top:8px;">
              建房输入延迟（推荐 2f，局域网可设 0~1f）：
              ${[0, 1, 2, 3, 4]
                .map(
                  (d) =>
                    `<button class="choice-pill ${this.onlineInputDelay === d ? 'active' : ''}" data-hub-delay="${d}">${d}f</button>`
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <div class="lobby-footer">
        <div class="controls-cheatsheet">
          架构：<b>60fps 确定性回滚帧同步 (GGPO Rollback)</b> + <b>Node.js WebSocket 低延迟中转</b> ｜ 本地启动命令：<code>npm run server</code>
        </div>
      </div>
    `;

    this.bindOnlineModeTabs(switchMode);

    const nickInput = this.lobbyModal.querySelector('#online-nick-input') as HTMLInputElement | null;
    const urlInput = this.lobbyModal.querySelector('#online-url-input') as HTMLInputElement | null;
    const codeInput = this.lobbyModal.querySelector(
      '#online-room-code-input'
    ) as HTMLInputElement | null;

    nickInput?.addEventListener('change', () => {
      this.online.setNickname(nickInput.value);
    });

    codeInput?.addEventListener('input', () => {
      this.onlineJoinCodeInput = codeInput.value.toUpperCase();
    });

    this.lobbyModal.querySelector('#btn-online-connect')?.addEventListener('click', () => {
      if (nickInput) this.online.setNickname(nickInput.value);
      const nextUrl = urlInput?.value.trim() || snap.serverUrl;
      this.online.disconnect();
      this.online.connect(nextUrl);
    });

    this.lobbyModal.querySelectorAll('[data-hub-char]').forEach((el) =>
      el.addEventListener('click', () => {
        this.onlineDraftFighterId = (el as HTMLElement).dataset.hubChar!;
        this.renderLobbyContents();
      })
    );
    this.lobbyModal.querySelectorAll('[data-hub-scroll]').forEach((el) =>
      el.addEventListener('click', () => {
        this.onlineDraftScrollId = (el as HTMLElement).dataset.hubScroll as SecretScrollId;
        this.renderLobbyContents();
      })
    );
    this.lobbyModal.querySelectorAll('[data-hub-delay]').forEach((el) =>
      el.addEventListener('click', () => {
        this.onlineInputDelay = Number((el as HTMLElement).dataset.hubDelay);
        this.renderLobbyContents();
      })
    );

    this.lobbyModal.querySelector('#btn-quick-match')?.addEventListener('click', () => {
      if (nickInput) this.online.setNickname(nickInput.value);
      this.online.startQuickMatch(this.onlineDraftFighterId, this.onlineDraftScrollId);
    });

    this.lobbyModal.querySelector('#btn-cancel-match')?.addEventListener('click', () => {
      this.online.cancelQuickMatch();
    });

    this.lobbyModal.querySelector('#btn-create-room')?.addEventListener('click', () => {
      if (nickInput) this.online.setNickname(nickInput.value);
      this.online.createRoom(
        this.onlineDraftFighterId,
        this.onlineDraftScrollId,
        this.onlineInputDelay
      );
    });

    this.lobbyModal.querySelector('#btn-join-room')?.addEventListener('click', () => {
      if (nickInput) this.online.setNickname(nickInput.value);
      const code = (codeInput?.value ?? this.onlineJoinCodeInput).trim();
      this.onlineJoinCodeInput = code.toUpperCase();
      this.online.joinRoom(code, this.onlineDraftFighterId, this.onlineDraftScrollId);
    });
  }

  private bindOnlineModeTabs(switchMode: (m: BattleMode) => void): void {
    this.lobbyModal.querySelectorAll('[data-mode]').forEach((el) =>
      el.addEventListener('click', () => {
        const nextMode = (el as HTMLElement).dataset.mode as BattleMode;
        if (nextMode !== 'online' && this.online.getSnapshot().room) {
          this.online.leaveRoom();
        }
        switchMode(nextMode);
      })
    );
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
      this.p1SubBadge,
      this.p1WakeupBadge
    );
    this.updateFighterHudSide(
      f2,
      this.p2HpFill,
      this.p2HpTrail,
      this.p2HpText,
      this.p2Portrait,
      this.p2StatusTag,
      this.p2Dots,
      this.p2SubBadge,
      this.p2WakeupBadge
    );

    if (this.sim.mode === 'training') {
      this.setText(this.timerBox, '∞');
      this.timerBox.classList.remove('urgent');
    } else {
      const secs = Math.ceil(this.sim.roundTimerFrames / 60);
      this.setText(this.timerBox, String(secs).padStart(2, '0'));
      this.timerBox.classList.toggle('urgent', secs <= 10);
    }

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

    if (this.sim.ultimateFreezeFrames === 0) {
      this.ultCutin.classList.remove('active');
    }

    const controlledSlot = this.sim.mode === 'online' ? this.online.getLocalSlot() : 0;
    this.updateSkillWheel(this.sim.fighters[controlledSlot]);
    this.updateOnlineBattleOverlay();
  }

  private updateOnlineBattleOverlay(): void {
    if (this.sim.mode !== 'online') {
      this.netHudPill.classList.remove('visible', 'warn', 'danger');
      this.onlineCountdownEl.classList.remove('visible');
      return;
    }

    const snap = this.online.getSnapshot();
    const diag = snap.diagnostics;
    const roomTag = snap.room ? `房 ${snap.room.roomCode}` : 'ONLINE';

    this.netHudPill.classList.add('visible');
    this.netHudPill.classList.toggle('danger', Boolean(snap.desyncAlert));
    this.netHudPill.classList.toggle(
      'warn',
      !snap.desyncAlert && (diag.stalled || snap.peerDisconnected)
    );

    if (snap.desyncAlert) {
      this.setText(
        this.netHudPill,
        `DESYNC @F${snap.desyncAlert.frame} (请重开)`
      );
    } else if (snap.peerDisconnected) {
      this.setText(this.netHudPill, `${roomTag} · 对手断线等待重连...`);
    } else if (diag.stalled) {
      this.setText(this.netHudPill, `${roomTag} · 网络缓冲同步中 (${snap.rttMs}ms)`);
    } else {
      const peerStr = snap.peerRttMs !== null ? ` / 对手${snap.peerRttMs}ms` : '';
      this.setText(
        this.netHudPill,
        `${roomTag} · ${snap.rttMs}ms${peerStr} · D${diag.inputDelay}f · RB ${diag.rollbackCount}(max ${diag.maxRollbackDepth}f)`
      );
    }

    if (snap.isCountdownActive && snap.countdownRemainingMs > 0) {
      const sec = Math.ceil(snap.countdownRemainingMs / 1000);
      const sideLabel = snap.localSlot === 0 ? '你在左侧 · P1' : '你在右侧 · P2';
      this.setText(this.onlineCountdownEl, `${sec} · ${sideLabel}`);
      this.onlineCountdownEl.classList.add('visible');
    } else {
      this.onlineCountdownEl.classList.remove('visible');
    }
  }

  private updateFighterHudSide(
    f: Fighter,
    hpFill: HTMLElement,
    hpTrail: HTMLElement,
    hpText: HTMLElement,
    portrait: HTMLElement,
    statusTag: HTMLElement,
    dots: HTMLElement[],
    subBadge: HTMLElement,
    wakeupBadge: HTMLElement
  ): void {
    const hpPct = `${Math.max(0, (f.hp / f.def.maxHp) * 100).toFixed(2)}%`;
    const trailPct = `${Math.max(0, (f.trailHp / f.def.maxHp) * 100).toFixed(2)}%`;
    this.setWidth(hpFill, hpPct);
    this.setWidth(hpTrail, trailPct);
    this.setText(hpText, `${f.hp} / ${f.def.maxHp}`);

    const isInvuln = f.invulnFrames > 0 || f.knockdownProtected;
    portrait.classList.toggle('invuln-cyan', isInvuln);
    portrait.classList.toggle('armor-gold', !isInvuln && f.superArmorFrames > 0);
    portrait.classList.toggle(
      'prot-yellow',
      !isInvuln && f.superArmorFrames === 0 && f.protectionLevel === 'yellow'
    );
    portrait.classList.toggle(
      'prot-red',
      !isInvuln && f.superArmorFrames === 0 && f.protectionLevel === 'red'
    );

    if (f.state === 'knockdown' && f.knockdownProtected) {
      this.setText(statusTag, '倒地保护');
    } else if (f.state === 'wakeup' && f.wakeupKind === 'quick') {
      this.setText(statusTag, '快速起身');
    } else if (isInvuln) {
      this.setText(statusTag, '无敌保护');
    } else if (f.superArmorFrames > 0) {
      this.setText(statusTag, '霸体金身');
    } else if (f.protectionLevel === 'red') {
      this.setText(statusTag, '红保·落地护');
    } else if (f.protectionLevel === 'yellow') {
      this.setText(statusTag, '黄保触发');
    } else {
      this.setText(statusTag, '');
    }

    const maxReady = f.chakraDots >= 4;
    dots.forEach((dot, idx) => {
      const filled = idx < f.chakraDots;
      dot.classList.toggle('filled', filled);
      dot.classList.toggle('max-ready', filled && maxReady);
    });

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

    if (f.state === 'knockdown' && f.knockdownProtected) {
      this.setText(wakeupBadge, '倒地保护!');
      wakeupBadge.classList.remove('cooling');
      wakeupBadge.classList.add('ready-flash');
    } else if (f.canQuickWakeup()) {
      this.setText(wakeupBadge, '可快速起身');
      wakeupBadge.classList.remove('cooling');
      wakeupBadge.classList.add('ready-flash');
    } else if (f.quickWakeupCooldown > 0) {
      this.setText(wakeupBadge, `起身 ${(f.quickWakeupCooldown / 60).toFixed(1)}s`);
      wakeupBadge.classList.add('cooling');
      wakeupBadge.classList.remove('ready-flash');
    } else {
      this.setText(wakeupBadge, '起身 READY');
      wakeupBadge.classList.remove('cooling');
      wakeupBadge.classList.remove('ready-flash');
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

    // Dynamically highlight main Attack button as Quick Wakeup (起身) while knocked down!
    const quickReady = f.canQuickWakeup();
    this.wheelBtns.attack.classList.toggle('quick-wakeup-now', quickReady);
    if (quickReady) {
      this.setText(this.wheelTitles.attack, '起身');
      this.setText(this.wheelCdLabels.attack, f.knockdownProtected ? '无敌起' : '快起!');
    } else if (f.state === 'knockdown' && !f.knockdownProtected && f.quickWakeupCooldown > 0) {
      this.setText(this.wheelTitles.attack, '普攻');
      this.setText(this.wheelCdLabels.attack, `起${(f.quickWakeupCooldown / 60).toFixed(1)}s`);
    } else {
      this.setText(this.wheelTitles.attack, '普攻');
      this.setText(this.wheelCdLabels.attack, '');
    }

    const ultReady = f.chakraDots >= 4;
    this.wheelBtns.ultimate.classList.toggle('ult-ready', ultReady);
    this.wheelBtns.ultimate.classList.toggle('disabled', !ultReady);
    this.setText(this.wheelCdLabels.ultimate, ultReady ? 'MAX!' : `${f.chakraDots}/4豆`);
  }
}
