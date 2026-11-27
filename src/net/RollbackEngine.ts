import {
  NEUTRAL_PACKED_INPUT,
  predictNextPackedInput,
} from '../../shared/inputCodec.ts';
import {
  CHECKSUM_INTERVAL_FRAMES,
  INPUT_REDUNDANCY_WINDOW,
  MAX_PREDICTION_FRAMES,
  MAX_ROLLBACK_FRAMES,
  type PlayerSlot,
} from '../../shared/protocol.ts';
import type {
  BattleSimulation,
  SimulationSnapshot,
} from '../combat/BattleSimulation';

export interface OutgoingInputBundle {
  matchId: number;
  startFrame: number;
  inputs: number[];
  ackFrame: number;
  checksumFrame?: number;
  checksum?: number;
}

export interface IncomingInputBundle {
  matchId: number;
  fromSlot: PlayerSlot;
  startFrame: number;
  inputs: number[];
  ackFrame: number;
  checksumFrame?: number;
  checksum?: number;
}

export interface RollbackDiagnostics {
  currentFrame: number;
  confirmedFrame: number;
  highestRemoteFrame: number;
  inputDelay: number;
  frameAdvantage: number;
  rollbackCount: number;
  lastRollbackDepth: number;
  maxRollbackDepth: number;
  stalled: boolean;
  desyncFrame: number | null;
}

export interface RollbackStepResult {
  advanced: boolean;
  stalled: boolean;
  rolledBackFrames: number;
  timeSyncSkipped: boolean;
}

export interface RollbackCallbacks {
  onSendInput: (bundle: OutgoingInputBundle) => void;
  onDesync?: (frame: number, localChecksum: number, remoteChecksum: number) => void;
  onConfirmedMatchOver?: (winnerSlot: 0 | 1 | 'draw', frame: number, checksum: number) => void;
}

/**
 * Transport-agnostic GGPO-style deterministic Rollback Netcode engine for 2-player fights.
 *
 * Frame invariant:
 * - `snapshots.get(f)` is the exact `BattleSimulation` state BEFORE frame `f` executes (`sim.simTick === f`).
 * - Frame `f` runs `sim.tickWithInputs(p0[f], p1[f])`, advancing `sim.simTick` from `f` to `f + 1`.
 * - `confirmedFrame` is the highest state tick `k` where frames `0..k-1` all have confirmed P1 & P2 inputs.
 */
export class RollbackEngine {
  private readonly sim: BattleSimulation;
  private readonly callbacks: RollbackCallbacks;

  private active = false;
  private matchId = 0;
  private localSlot: PlayerSlot = 0;
  private remoteSlot: PlayerSlot = 1;
  private inputDelay = 2;

  private currentFrame = 0;
  private confirmedFrame = 0;
  private highestRemoteFrame = -1;
  private remoteAckOfLocal = -1;

  private readonly snapshots = new Map<number, SimulationSnapshot>();
  private readonly localInputs = new Map<number, number>();
  private readonly remoteInputs = new Map<number, number>();
  private readonly usedRemoteInputs = new Map<number, number>();

  private readonly speculativeChecksums = new Map<number, number>();
  private readonly confirmedChecksums = new Map<number, number>();
  private readonly remoteChecksums = new Map<number, number>();
  private lastSentChecksumFrame = 0;

  private pendingRollbackFrame: number | null = null;
  private rollbackCount = 0;
  private lastRollbackDepth = 0;
  private maxRollbackDepth = 0;
  private stalled = false;
  private stallResendTicks = 0;
  private desyncFrame: number | null = null;
  private reportedMatchOver = false;

  // Smooth clock pacing (GGPO frame-advantage correction)
  private smoothedAdvantage = 0;
  private timeSyncSkipCooldown = 0;

  constructor(sim: BattleSimulation, callbacks: RollbackCallbacks) {
    this.sim = sim;
    this.callbacks = callbacks;
  }

  public isActive(): boolean {
    return this.active;
  }

  public startMatch(matchId: number, localSlot: PlayerSlot, inputDelay: number): void {
    this.reset();
    this.active = true;
    this.matchId = matchId;
    this.localSlot = localSlot;
    this.remoteSlot = localSlot === 0 ? 1 : 0;
    this.inputDelay = Math.max(0, Math.min(6, Math.round(inputDelay)));

    // Capture initial state at simTick === 0
    this.snapshots.set(0, this.sim.saveState());
    this.speculativeChecksums.set(0, this.sim.computeChecksum());

    // Pre-seed frames [0 .. inputDelay - 1] with neutral input so frame 0 can run immediately
    if (this.inputDelay > 0) {
      const seedInputs: number[] = [];
      for (let f = 0; f < this.inputDelay; f++) {
        this.localInputs.set(f, NEUTRAL_PACKED_INPUT);
        seedInputs.push(NEUTRAL_PACKED_INPUT);
      }
      this.callbacks.onSendInput({
        matchId: this.matchId,
        startFrame: 0,
        inputs: seedInputs,
        ackFrame: -1,
      });
    }
  }

  public stop(): void {
    this.active = false;
  }

  public reset(): void {
    this.active = false;
    this.currentFrame = 0;
    this.confirmedFrame = 0;
    this.highestRemoteFrame = -1;
    this.remoteAckOfLocal = -1;
    this.snapshots.clear();
    this.localInputs.clear();
    this.remoteInputs.clear();
    this.usedRemoteInputs.clear();
    this.speculativeChecksums.clear();
    this.confirmedChecksums.clear();
    this.remoteChecksums.clear();
    this.lastSentChecksumFrame = 0;
    this.pendingRollbackFrame = null;
    this.rollbackCount = 0;
    this.lastRollbackDepth = 0;
    this.maxRollbackDepth = 0;
    this.stalled = false;
    this.stallResendTicks = 0;
    this.desyncFrame = null;
    this.reportedMatchOver = false;
    this.smoothedAdvantage = 0;
    this.timeSyncSkipCooldown = 0;
  }

  public receivePeerInput(bundle: IncomingInputBundle): void {
    if (!this.active || bundle.matchId !== this.matchId) return;
    if (bundle.fromSlot !== this.remoteSlot) return;

    if (bundle.ackFrame > this.remoteAckOfLocal) {
      this.remoteAckOfLocal = bundle.ackFrame;
    }

    for (let i = 0; i < bundle.inputs.length; i++) {
      const f = bundle.startFrame + i;
      const packed = bundle.inputs[i] >>> 0;

      if (f > this.highestRemoteFrame) {
        this.highestRemoteFrame = f;
      }

      if (this.remoteInputs.has(f)) {
        continue;
      }

      this.remoteInputs.set(f, packed);

      if (f < this.currentFrame) {
        const used = this.usedRemoteInputs.get(f);
        if (used !== undefined && used !== packed) {
          if (this.pendingRollbackFrame === null || f < this.pendingRollbackFrame) {
            this.pendingRollbackFrame = f;
          }
        }
      }
    }

    if (
      typeof bundle.checksumFrame === 'number' &&
      typeof bundle.checksum === 'number'
    ) {
      const cf = Math.floor(bundle.checksumFrame);
      const ch = bundle.checksum >>> 0;
      this.remoteChecksums.set(cf, ch);
      this.verifyChecksumAt(cf);
    }
  }

  /**
   * Advances the networked simulation by at most 1 tick.
   * Performs rollback & re-simulation first if any mispredicted remote input arrived.
   */
  public step(sampledLocalInput: number): RollbackStepResult {
    if (!this.active) {
      return { advanced: false, stalled: false, rolledBackFrames: 0, timeSyncSkipped: false };
    }

    // 1. Apply any pending rollback before advancing
    const rolledBackFrames = this.processPendingRollback();
    this.advanceConfirmedFrontier();

    // 2. Compute current frame advantage vs opponent
    const rawAdvantage = this.currentFrame - (this.highestRemoteFrame + 1);
    this.smoothedAdvantage = this.smoothedAdvantage * 0.85 + rawAdvantage * 0.15;

    // 3. Hard stall protection when remote peer lags beyond MAX_PREDICTION_FRAMES
    const unconfirmedGap = this.currentFrame - this.confirmedFrame;
    if (unconfirmedGap >= MAX_PREDICTION_FRAMES) {
      this.stalled = true;
      this.stallResendTicks++;
      // Periodically re-broadcast recent local inputs while waiting so packet drops recover immediately
      if (this.stallResendTicks % 4 === 1) {
        this.sendRedundantBundle(this.currentFrame + this.inputDelay - 1);
      }
      return { advanced: false, stalled: true, rolledBackFrames, timeSyncSkipped: false };
    }
    this.stalled = false;
    this.stallResendTicks = 0;

    // 4. Gentle GGPO time-sync pacing when local clock runs ahead of opponent
    if (this.timeSyncSkipCooldown > 0) {
      this.timeSyncSkipCooldown--;
    } else if (this.currentFrame > 20 && this.smoothedAdvantage > 1.75) {
      this.timeSyncSkipCooldown = 7;
      return { advanced: false, stalled: false, rolledBackFrames, timeSyncSkipped: true };
    }

    // 5. Record sampled local input for `targetInputFrame = currentFrame + inputDelay`
    const targetInputFrame = this.currentFrame + this.inputDelay;
    this.localInputs.set(targetInputFrame, sampledLocalInput >>> 0);
    this.sendRedundantBundle(targetInputFrame);

    // 6. Save snapshot right before executing `currentFrame`
    const frame = this.currentFrame;
    this.snapshots.set(frame, this.sim.saveState());

    // 7. Resolve inputs for `frame` (using prediction if remote input hasn't arrived yet)
    const localIn = this.localInputs.get(frame) ?? NEUTRAL_PACKED_INPUT;
    const remoteIn = this.resolveRemoteInputForFrame(frame);
    this.usedRemoteInputs.set(frame, remoteIn);

    const p0 = this.localSlot === 0 ? localIn : remoteIn;
    const p1 = this.localSlot === 0 ? remoteIn : localIn;

    this.sim.suppressPresentation = false;
    this.sim.tickWithInputs(p0, p1);
    this.currentFrame++;

    if (this.sim.simTick % CHECKSUM_INTERVAL_FRAMES === 0) {
      this.speculativeChecksums.set(this.sim.simTick, this.sim.computeChecksum());
    }

    // 8. Advance confirmed frontier & prune old rollback history
    this.advanceConfirmedFrontier();
    this.pruneHistory();

    // 9. Notify match over once roundOver is confirmed past rollback horizon
    if (
      !this.reportedMatchOver &&
      this.sim.roundOver &&
      this.sim.winnerSlot !== null &&
      this.confirmedFrame >= this.currentFrame - 1
    ) {
      this.reportedMatchOver = true;
      this.callbacks.onConfirmedMatchOver?.(
        this.sim.winnerSlot,
        this.currentFrame,
        this.sim.computeChecksum()
      );
    }

    return {
      advanced: true,
      stalled: false,
      rolledBackFrames,
      timeSyncSkipped: false,
    };
  }

  /**
   * Forces any queued rollback immediately (useful for headless testing or catch-up).
   */
  public flushRollback(): number {
    if (!this.active) return 0;
    const depth = this.processPendingRollback();
    this.advanceConfirmedFrontier();
    this.pruneHistory();
    return depth;
  }

  public getDiagnostics(): RollbackDiagnostics {
    return {
      currentFrame: this.currentFrame,
      confirmedFrame: this.confirmedFrame,
      highestRemoteFrame: this.highestRemoteFrame,
      inputDelay: this.inputDelay,
      frameAdvantage: Math.round(this.smoothedAdvantage * 10) / 10,
      rollbackCount: this.rollbackCount,
      lastRollbackDepth: this.lastRollbackDepth,
      maxRollbackDepth: this.maxRollbackDepth,
      stalled: this.stalled,
      desyncFrame: this.desyncFrame,
    };
  }

  public getConfirmedChecksum(frame: number): number | undefined {
    return this.confirmedChecksums.get(frame);
  }

  private resolveRemoteInputForFrame(frame: number): number {
    const exact = this.remoteInputs.get(frame);
    if (exact !== undefined) return exact;

    // Predict from most recent confirmed remote input prior to `frame`
    for (let f = Math.min(frame - 1, this.highestRemoteFrame); f >= 0; f--) {
      const prev = this.remoteInputs.get(f);
      if (prev !== undefined) {
        return predictNextPackedInput(prev);
      }
    }
    return NEUTRAL_PACKED_INPUT;
  }

  private processPendingRollback(): number {
    if (this.pendingRollbackFrame === null) return 0;

    const targetStart = this.pendingRollbackFrame;
    this.pendingRollbackFrame = null;

    if (targetStart >= this.currentFrame) return 0;

    // Find snapshot at targetStart (bounded by MAX_ROLLBACK_FRAMES)
    const snap = this.snapshots.get(targetStart);
    if (!snap) {
      return 0;
    }

    const wasRoundOver = this.sim.roundOver;
    const depth = this.currentFrame - targetStart;

    this.sim.loadState(snap);
    this.sim.suppressPresentation = true;

    try {
      for (let f = targetStart; f < this.currentFrame; f++) {
        // Refresh saved snapshot for every re-simulated frame > targetStart
        if (f > targetStart) {
          this.snapshots.set(f, this.sim.saveState());
        }

        const localIn = this.localInputs.get(f) ?? NEUTRAL_PACKED_INPUT;
        const remoteIn = this.resolveRemoteInputForFrame(f);
        this.usedRemoteInputs.set(f, remoteIn);

        const p0 = this.localSlot === 0 ? localIn : remoteIn;
        const p1 = this.localSlot === 0 ? remoteIn : localIn;

        this.sim.tickWithInputs(p0, p1);

        if (this.sim.simTick % CHECKSUM_INTERVAL_FRAMES === 0) {
          this.speculativeChecksums.set(this.sim.simTick, this.sim.computeChecksum());
        }
      }
    } finally {
      this.sim.suppressPresentation = false;
    }

    this.rollbackCount++;
    this.lastRollbackDepth = depth;
    if (depth > this.maxRollbackDepth) {
      this.maxRollbackDepth = depth;
    }

    // If a true KO was revealed during rollback re-simulation, emit the KO event now
    if (!wasRoundOver && this.sim.roundOver && this.sim.lastKoEvent) {
      this.sim.events.emit('ko', this.sim.lastKoEvent);
    }

    return depth;
  }

  private advanceConfirmedFrontier(): void {
    while (
      this.confirmedFrame < this.currentFrame &&
      this.localInputs.has(this.confirmedFrame) &&
      this.remoteInputs.has(this.confirmedFrame)
    ) {
      this.confirmedFrame++;
      if (this.confirmedFrame % CHECKSUM_INTERVAL_FRAMES === 0) {
        const hash = this.speculativeChecksums.get(this.confirmedFrame);
        if (hash !== undefined) {
          this.confirmedChecksums.set(this.confirmedFrame, hash);
          this.verifyChecksumAt(this.confirmedFrame);
        }
      }
    }
  }

  private verifyChecksumAt(frame: number): void {
    if (this.desyncFrame !== null) return;
    const localHash = this.confirmedChecksums.get(frame);
    const remoteHash = this.remoteChecksums.get(frame);
    if (localHash !== undefined && remoteHash !== undefined && localHash !== remoteHash) {
      this.desyncFrame = frame;
      this.callbacks.onDesync?.(frame, localHash, remoteHash);
    }
  }

  private sendRedundantBundle(latestLocalFrame: number): void {
    if (latestLocalFrame < 0) return;

    const minStartByWindow = Math.max(0, latestLocalFrame - INPUT_REDUNDANCY_WINDOW + 1);
    const minStartByAck = Math.max(0, this.remoteAckOfLocal + 1);
    // Always include at least 2 frames of overlap even when acked for jitter resilience
    const startFrame = Math.min(
      Math.max(0, latestLocalFrame - 1),
      Math.max(minStartByWindow, minStartByAck)
    );

    const inputs: number[] = [];
    for (let f = startFrame; f <= latestLocalFrame; f++) {
      inputs.push(this.localInputs.get(f) ?? NEUTRAL_PACKED_INPUT);
    }

    // Attach latest newly-confirmed periodic checksum if available
    let checksumFrame: number | undefined;
    let checksum: number | undefined;
    const latestMilestone =
      Math.floor(this.confirmedFrame / CHECKSUM_INTERVAL_FRAMES) * CHECKSUM_INTERVAL_FRAMES;
    if (latestMilestone > this.lastSentChecksumFrame) {
      const h = this.confirmedChecksums.get(latestMilestone);
      if (h !== undefined) {
        checksumFrame = latestMilestone;
        checksum = h;
        this.lastSentChecksumFrame = latestMilestone;
      }
    }

    this.callbacks.onSendInput({
      matchId: this.matchId,
      startFrame,
      inputs,
      ackFrame: this.confirmedFrame - 1,
      checksumFrame,
      checksum,
    });
  }

  private pruneHistory(): void {
    const keepFrom = Math.max(0, this.confirmedFrame - MAX_ROLLBACK_FRAMES - 2);
    for (const key of this.snapshots.keys()) {
      if (key < keepFrom) this.snapshots.delete(key);
    }
    for (const key of this.localInputs.keys()) {
      if (key < keepFrom) this.localInputs.delete(key);
    }
    for (const key of this.remoteInputs.keys()) {
      if (key < keepFrom) this.remoteInputs.delete(key);
    }
    for (const key of this.usedRemoteInputs.keys()) {
      if (key < keepFrom) this.usedRemoteInputs.delete(key);
    }
    for (const key of this.speculativeChecksums.keys()) {
      if (key < keepFrom) this.speculativeChecksums.delete(key);
    }
  }
}
