export type ProtectionLevel = 'none' | 'yellow' | 'red';

export interface CombatEvents {
  hit: {
    attackerSlot: 0 | 1;
    defenderSlot: 0 | 1;
    damage: number;
    comboHits: number;
    isCounter: boolean;
    isOtg: boolean;
    isUltimate: boolean;
    x: number;
    y: number;
    z: number;
  };
  substitute: {
    slot: 0 | 1;
    oldX: number;
    oldY: number;
    newX: number;
    newY: number;
    remainingDots: number;
  };
  chakra_gain: {
    slot: 0 | 1;
    dots: number;
    reason: 'skill_hit' | 'scroll' | 'round_start';
  };
  ultimate_cast: {
    slot: 0 | 1;
    fighterId: string;
    fighterName: string;
    skillName: string;
    quote: string;
    cutinImage: string;
  };
  protection_change: {
    slot: 0 | 1;
    level: ProtectionLevel;
  };
  callout: {
    text: string;
    subtext?: string;
    accent: 'yellow' | 'cyan' | 'red' | 'pink' | 'amber';
    slot: 0 | 1;
  };
  heal: {
    slot: 0 | 1;
    amount: number;
    x: number;
    y: number;
    z: number;
    isRevive?: boolean;
  };
  knockdown: {
    slot: 0 | 1;
    x: number;
    y: number;
    kind: 'soft' | 'hard';
    isProtected: boolean;
  };
  quick_wakeup: {
    slot: 0 | 1;
    x: number;
    y: number;
    dirX: number;
    dirY: number;
    directional: boolean;
    fromProtected: boolean;
  };
  kof_bout_over: {
    roundNumber: number;
    winnerSlot: 0 | 1 | 'draw';
    loserSlot: 0 | 1 | null;
    byUltimate: boolean;
    byTimeOver: boolean;
  };
  ko: {
    winnerSlot: 0 | 1 | 'draw';
    loserSlot: 0 | 1 | null;
    byUltimate: boolean;
    winnerName: string;
    finishTitle: string;
    finishQuote: string;
    finishImage: string;
    isKofFinal?: boolean;
    remainingTeamCount?: number;
  };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private listeners = new Map<keyof CombatEvents, Set<Listener<any>>>();
  public muted = false;

  on<K extends keyof CombatEvents>(event: K, fn: Listener<CombatEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit<K extends keyof CombatEvents>(event: K, payload: CombatEvents[K]): void {
    if (this.muted) return;
    this.listeners.get(event)?.forEach((fn) => fn(payload));
  }

  clear(): void {
    this.listeners.clear();
  }
}
