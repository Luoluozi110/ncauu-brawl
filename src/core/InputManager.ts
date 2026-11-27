import {
  BUTTON_BITS,
  decodePackedInput,
  packFrameInput,
  quantizeAxis,
} from '../../shared/inputCodec.ts';

export type ActionButton =
  | 'attack'
  | 'skill1'
  | 'skill2'
  | 'ultimate'
  | 'substitute'
  | 'scroll';

export interface PlayerInputSnapshot {
  dx: number;
  dy: number;
  held: Record<ActionButton, boolean>;
}

export interface InputSimulationSnapshot {
  prevHeld: [Record<ActionButton, boolean>, Record<ActionButton, boolean>];
  bufferTimers: [Record<ActionButton, number>, Record<ActionButton, number>];
}

const BUTTON_BUFFER_FRAMES: Record<ActionButton, number> = {
  attack: 6,      // ~100ms crisp tap buffer so players don't accidentally spill extra swings
  skill1: 12,
  skill2: 12,
  ultimate: 12,
  substitute: 12,
  scroll: 12,
};

interface KeyMap {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  buttons: Record<ActionButton, string[]>;
}

const KEY_MAPS: [KeyMap, KeyMap] = [
  // Player 1: WASD + J / U / I / O / L(or Space) / K
  {
    up: ['KeyW'],
    down: ['KeyS'],
    left: ['KeyA'],
    right: ['KeyD'],
    buttons: {
      attack: ['KeyJ'],
      skill1: ['KeyU'],
      skill2: ['KeyI'],
      ultimate: ['KeyO'],
      substitute: ['KeyL', 'Space'],
      scroll: ['KeyK'],
    },
  },
  // Player 2: ArrowKeys + Numpad 1/4/5/6/2/3 (or M , . / ; ')
  {
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    buttons: {
      attack: ['Numpad1', 'KeyM'],
      skill1: ['Numpad4', 'Comma'],
      skill2: ['Numpad5', 'Period'],
      ultimate: ['Numpad6', 'Slash'],
      substitute: ['Numpad2', 'Semicolon'],
      scroll: ['Numpad3', 'Quote'],
    },
  },
];

const ALL_BUTTONS: ActionButton[] = [
  'attack',
  'skill1',
  'skill2',
  'ultimate',
  'substitute',
  'scroll',
];

const ALL_GAME_CODES = new Set<string>([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyJ',
  'KeyU',
  'KeyI',
  'KeyO',
  'KeyK',
  'KeyL',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'Numpad4',
  'Numpad5',
  'Numpad6',
  'KeyM',
  'Comma',
  'Period',
  'Slash',
  'Semicolon',
  'Quote',
]);

const CHAR_TO_CODE: Record<string, string> = {
  w: 'KeyW',
  a: 'KeyA',
  s: 'KeyS',
  d: 'KeyD',
  j: 'KeyJ',
  u: 'KeyU',
  i: 'KeyI',
  o: 'KeyO',
  k: 'KeyK',
  l: 'KeyL',
  m: 'KeyM',
  ' ': 'Space',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
};

export class InputManager {
  private keysDown = new Set<string>();
  private keyPulse = new Set<string>();
  private prevHeld: [Record<ActionButton, boolean>, Record<ActionButton, boolean>] = [
    this.emptyButtons(),
    this.emptyButtons(),
  ];
  private bufferTimers: [Record<ActionButton, number>, Record<ActionButton, number>] = [
    this.emptyTimers(),
    this.emptyTimers(),
  ];

  private virtualStick: [
    { active: boolean; dx: number; dy: number },
    { active: boolean; dx: number; dy: number },
  ] = [
    { active: false, dx: 0, dy: 0 },
    { active: false, dx: 0, dy: 0 },
  ];
  private virtualHeld: [Record<ActionButton, boolean>, Record<ActionButton, boolean>] = [
    this.emptyButtons(),
    this.emptyButtons(),
  ];
  private virtualPulse: [Set<ActionButton>, Set<ActionButton>] = [new Set(), new Set()];

  public onToggleDebug?: () => void;

  constructor() {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown, { passive: false });
      window.addEventListener('keyup', this.handleKeyUp);
      window.addEventListener('blur', this.handleResetAll);
      window.addEventListener('contextmenu', this.handleResetAll);
      window.addEventListener('compositionstart', this.handleResetAll);
      window.addEventListener('compositionend', this.handleResetAll);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  public destroy(): void {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('blur', this.handleResetAll);
      window.removeEventListener('contextmenu', this.handleResetAll);
      window.removeEventListener('compositionstart', this.handleResetAll);
      window.removeEventListener('compositionend', this.handleResetAll);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private emptyButtons(): Record<ActionButton, boolean> {
    return {
      attack: false,
      skill1: false,
      skill2: false,
      ultimate: false,
      substitute: false,
      scroll: false,
    };
  }

  private emptyTimers(): Record<ActionButton, number> {
    return {
      attack: 0,
      skill1: 0,
      skill2: 0,
      ultimate: 0,
      substitute: 0,
      scroll: 0,
    };
  }

  private resolveCode(e: KeyboardEvent): string {
    if (e.code && e.code !== 'Unidentified') return e.code;
    const k = e.key?.toLowerCase();
    if (k && CHAR_TO_CODE[k]) return CHAR_TO_CODE[k];
    return e.code || '';
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Ignore keys if user somehow focuses a text input
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const code = this.resolveCode(e);
    if (code === 'F1') {
      e.preventDefault();
      this.onToggleDebug?.();
      return;
    }

    if (ALL_GAME_CODES.has(code)) {
      // Prevent browser default & suppress Windows Chinese IME hijacking keyup!
      e.preventDefault();
      if (!e.repeat) {
        this.keyPulse.add(code);
      }
      this.keysDown.add(code);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = this.resolveCode(e);
    if (code) this.keysDown.delete(code);
    if (e.code) this.keysDown.delete(e.code);
    const k = e.key?.toLowerCase();
    if (k && CHAR_TO_CODE[k]) {
      this.keysDown.delete(CHAR_TO_CODE[k]);
    }
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.handleResetAll();
    }
  };

  private handleResetAll = (): void => {
    this.keysDown.clear();
    this.keyPulse.clear();
    this.virtualStick[0] = { active: false, dx: 0, dy: 0 };
    this.virtualStick[1] = { active: false, dx: 0, dy: 0 };
    this.virtualHeld[0] = this.emptyButtons();
    this.virtualHeld[1] = this.emptyButtons();
  };

  public setVirtualJoystick(slot: 0 | 1, active: boolean, dx: number, dy: number): void {
    this.virtualStick[slot] = { active, dx, dy };
  }

  public setVirtualButton(slot: 0 | 1, btn: ActionButton, pressed: boolean): void {
    this.virtualHeld[slot][btn] = pressed;
    if (pressed) {
      this.virtualPulse[slot].add(btn);
    }
  }

  public tickSlot(slot: 0 | 1, aiOverride?: { dx: number; dy: number; press?: ActionButton[] }): {
    dx: number;
    dy: number;
    held: Record<ActionButton, boolean>;
  } {
    if (aiOverride) {
      for (const b of ALL_BUTTONS) {
        if (this.bufferTimers[slot][b] > 0) this.bufferTimers[slot][b]--;
      }
      const held = this.emptyButtons();
      if (aiOverride.press) {
        for (const b of aiOverride.press) {
          held[b] = true;
          this.bufferTimers[slot][b] = BUTTON_BUFFER_FRAMES[b];
        }
      }
      return { dx: aiOverride.dx, dy: aiOverride.dy, held };
    }

    const map = KEY_MAPS[slot];
    let dx = 0;
    let dy = 0;
    if (map.left.some((k) => this.keysDown.has(k))) dx -= 1;
    if (map.right.some((k) => this.keysDown.has(k))) dx += 1;
    if (map.up.some((k) => this.keysDown.has(k))) dy -= 1;
    if (map.down.some((k) => this.keysDown.has(k))) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    if (this.virtualStick[slot].active) {
      dx = this.virtualStick[slot].dx;
      dy = this.virtualStick[slot].dy;
    }

    const held = this.emptyButtons();
    for (const b of ALL_BUTTONS) {
      if (this.bufferTimers[slot][b] > 0) {
        this.bufferTimers[slot][b]--;
      }
      const kbDown = map.buttons[b].some((k) => this.keysDown.has(k));
      const kbPulsed = map.buttons[b].some((k) => this.keyPulse.has(k));
      for (const k of map.buttons[b]) {
        this.keyPulse.delete(k);
      }
      const vDown = this.virtualHeld[slot][b] || this.virtualPulse[slot].has(b);
      const isDown = kbDown || kbPulsed || vDown;
      held[b] = isDown;

      const justPressed =
        kbPulsed || (isDown && !this.prevHeld[slot][b]) || this.virtualPulse[slot].has(b);
      if (justPressed) {
        this.bufferTimers[slot][b] = BUTTON_BUFFER_FRAMES[b];
      }
      this.prevHeld[slot][b] = kbDown || this.virtualHeld[slot][b];
    }
    this.virtualPulse[slot].clear();

    return { dx, dy, held };
  }

  public consumeBuffered(slot: 0 | 1, btn: ActionButton): boolean {
    if (this.bufferTimers[slot][btn] > 0) {
      this.bufferTimers[slot][btn] = 0;
      return true;
    }
    return false;
  }

  public clearBuffer(slot: 0 | 1): void {
    this.bufferTimers[slot] = this.emptyTimers();
    this.prevHeld[slot] = this.emptyButtons();
  }

  public clearHardwarePulses(): void {
    this.keyPulse.clear();
    this.virtualPulse[0].clear();
    this.virtualPulse[1].clear();
  }

  /**
   * Samples local keyboard + virtual controls for a single simulation tick and
   * packs them into a deterministic 32-bit network input integer.
   * Consumes transient sub-frame tap pulses so fast taps are never dropped.
   */
  public sampleLocalPackedInput(sourceSlot: 0 | 1 = 0): number {
    const map = KEY_MAPS[sourceSlot];
    let dx = 0;
    let dy = 0;
    if (map.left.some((k) => this.keysDown.has(k))) dx -= 1;
    if (map.right.some((k) => this.keysDown.has(k))) dx += 1;
    if (map.up.some((k) => this.keysDown.has(k))) dy -= 1;
    if (map.down.some((k) => this.keysDown.has(k))) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    if (this.virtualStick[sourceSlot].active) {
      dx = this.virtualStick[sourceSlot].dx;
      dy = this.virtualStick[sourceSlot].dy;
    }

    let heldMask = 0;
    let pulseMask = 0;
    for (const b of ALL_BUTTONS) {
      const kbDown = map.buttons[b].some((k) => this.keysDown.has(k));
      const kbPulsed = map.buttons[b].some((k) => this.keyPulse.has(k));
      for (const k of map.buttons[b]) {
        this.keyPulse.delete(k);
      }
      const vDown = this.virtualHeld[sourceSlot][b];
      const vPulsed = this.virtualPulse[sourceSlot].has(b);

      if (kbDown || vDown) {
        heldMask |= BUTTON_BITS[b];
      }
      if (kbPulsed || vPulsed) {
        pulseMask |= BUTTON_BITS[b];
      }
    }
    this.virtualPulse[sourceSlot].clear();

    return packFrameInput({
      qx: quantizeAxis(dx),
      qy: quantizeAxis(dy),
      heldMask,
      pulseMask,
    });
  }

  /**
   * Advances deterministic input buffer state for `slot` using a packed 32-bit network input.
   * Safe for rollback and deterministic re-simulation.
   */
  public tickSlotFromPacked(slot: 0 | 1, packed: number): PlayerInputSnapshot {
    const decoded = decodePackedInput(packed);
    const held = this.emptyButtons();

    for (const b of ALL_BUTTONS) {
      if (this.bufferTimers[slot][b] > 0) {
        this.bufferTimers[slot][b]--;
      }
      const isHeld = decoded.held[b];
      const isPulsed = decoded.pulse[b];
      const isDown = isHeld || isPulsed;
      held[b] = isDown;

      const justPressed = isPulsed || (isDown && !this.prevHeld[slot][b]);
      if (justPressed) {
        this.bufferTimers[slot][b] = BUTTON_BUFFER_FRAMES[b];
      }
      this.prevHeld[slot][b] = isHeld;
    }

    return {
      dx: decoded.dx,
      dy: decoded.dy,
      held,
    };
  }

  public getBufferTimers(slot: 0 | 1): Readonly<Record<ActionButton, number>> {
    return this.bufferTimers[slot];
  }

  public saveSimulationState(): InputSimulationSnapshot {
    return {
      prevHeld: [{ ...this.prevHeld[0] }, { ...this.prevHeld[1] }],
      bufferTimers: [{ ...this.bufferTimers[0] }, { ...this.bufferTimers[1] }],
    };
  }

  public loadSimulationState(snap: InputSimulationSnapshot): void {
    this.prevHeld = [{ ...snap.prevHeld[0] }, { ...snap.prevHeld[1] }];
    this.bufferTimers = [{ ...snap.bufferTimers[0] }, { ...snap.bufferTimers[1] }];
  }
}
