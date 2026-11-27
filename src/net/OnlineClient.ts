import {
  DEFAULT_INPUT_DELAY,
  PROTOCOL_VERSION,
  sanitizeMatchFormat,
  sanitizeNickname,
  sanitizeRoomCode,
  type ClientMessage,
  type MatchStartMessage,
  type OnlineMatchFormat,
  type PlayerSlot,
  type RoomSnapshot,
  type ServerMessage,
} from '../../shared/protocol.ts';
import type { BattleSimulation } from '../combat/BattleSimulation';
import type { SecretScrollId } from '../combat/types';
import type { InputManager } from '../core/InputManager';
import {
  RollbackEngine,
  type RollbackDiagnostics,
} from './RollbackEngine';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface OnlineStatusSnapshot {
  connectionStatus: ConnectionStatus;
  serverUrl: string;
  playerId: string | null;
  nickname: string;
  onlineCount: number;
  roomCount: number;
  room: RoomSnapshot | null;
  localSlot: PlayerSlot | null;
  inQueue: boolean;
  queueSize: number;
  queueFormat: OnlineMatchFormat;
  rttMs: number;
  peerRttMs: number | null;
  countdownRemainingMs: number;
  isMatchActive: boolean;
  isCountdownActive: boolean;
  peerDisconnected: boolean;
  lastError: string | null;
  desyncAlert: { frame: number; p1Checksum: number; p2Checksum: number } | null;
  diagnostics: RollbackDiagnostics;
}

const STORAGE_NICKNAME_KEY = 'ncauu_online_nickname';
const STORAGE_PLAYER_ID_KEY = 'ncauu_online_player_id';
const STORAGE_SERVER_URL_KEY = 'ncauu_online_server_url';

export function resolveDefaultWsUrl(): string {
  if (typeof window === 'undefined') {
    return 'ws://127.0.0.1:8787/ws';
  }
  const params = new URLSearchParams(window.location.search);
  const queryUrl = params.get('server');
  if (queryUrl && /^wss?:\/\//i.test(queryUrl)) {
    return queryUrl;
  }

  // The page may be mounted under a sub-path (e.g. /ncauu/ behind a reverse
  // proxy). WebSocket then lives at <dir>/ws on the same origin.
  const pageDir = window.location.pathname.endsWith('/')
    ? window.location.pathname
    : window.location.pathname.replace(/[^/]*$/, '');
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const sameOriginUrl = `${proto}//${window.location.host}${pageDir}ws`;

  try {
    const saved = window.localStorage.getItem(STORAGE_SERVER_URL_KEY);
    if (saved && /^wss?:\/\//i.test(saved)) {
      // A local-dev loopback address cached in storage must not hijack a
      // deployed page; only honour it when we are actually served from loopback.
      const savedIsLoopback = /^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/)/i.test(saved);
      const pageIsLoopback = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(window.location.hostname);
      if (!savedIsLoopback || pageIsLoopback) {
        return saved;
      }
    }
  } catch {
    // Ignore restricted storage
  }

  return sameOriginUrl;
}

export function getInviteRoomFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = sanitizeRoomCode(params.get('room') ?? '');
  return code.length >= 4 ? code : null;
}

/**
 * Full WebSocket Online Multiplayer Session Controller.
 * Owns:
 * - WebSocket connection, ping/RTT & server clock offset synchronization
 * - Room creation/joining, quick matchmaking, live fighter/scroll loadout sync
 * - Synchronized match countdown and 60fps RollbackEngine integration
 */
export class OnlineClient {
  private readonly sim: BattleSimulation;
  private readonly input: InputManager;
  private readonly rollback: RollbackEngine;

  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;

  private connectionStatus: ConnectionStatus = 'disconnected';
  private serverUrl: string;
  private playerId: string | null = null;
  private nickname: string;
  private onlineCount = 0;
  private roomCount = 0;

  private room: RoomSnapshot | null = null;
  private localSlot: PlayerSlot | null = null;
  private inQueue = false;
  private queueSize = 0;
  private queueFormat: OnlineMatchFormat = 'single';

  private rttMs = 0;
  private bestRttMs = Infinity;
  private serverClockOffsetMs = 0;
  private peerRttMs: number | null = null;

  private activeMatchId: number | null = null;
  private pendingStart: MatchStartMessage | null = null;
  private matchRunning = false;
  private peerDisconnected = false;
  private lastError: string | null = null;
  private desyncAlert: { frame: number; p1Checksum: number; p2Checksum: number } | null = null;

  private readonly stateListeners = new Set<(snap: OnlineStatusSnapshot) => void>();
  private readonly matchLaunchListeners = new Set<(msg: MatchStartMessage, localSlot: PlayerSlot) => void>();

  constructor(sim: BattleSimulation, input: InputManager) {
    this.sim = sim;
    this.input = input;
    this.serverUrl = resolveDefaultWsUrl();
    this.nickname = this.loadSavedNickname();
    this.playerId = this.loadSavedPlayerId();

    this.rollback = new RollbackEngine(sim, {
      onSendInput: (bundle) => {
        this.send({
          type: 'input_bundle',
          matchId: bundle.matchId,
          startFrame: bundle.startFrame,
          inputs: bundle.inputs,
          ackFrame: bundle.ackFrame,
          checksumFrame: bundle.checksumFrame,
          checksum: bundle.checksum,
        });
      },
      onDesync: (frame, localChecksum, remoteChecksum) => {
        if (this.activeMatchId !== null) {
          this.send({
            type: 'desync_report',
            matchId: this.activeMatchId,
            frame,
            localChecksum,
            remoteChecksum,
          });
        }
        const p1Checksum = this.localSlot === 0 ? localChecksum : remoteChecksum;
        const p2Checksum = this.localSlot === 1 ? localChecksum : remoteChecksum;
        this.desyncAlert = { frame, p1Checksum, p2Checksum };
        this.notifyState();
      },
      onConfirmedMatchOver: (winnerSlot, frame, checksum) => {
        if (this.activeMatchId !== null) {
          this.send({
            type: 'match_over',
            matchId: this.activeMatchId,
            winnerSlot,
            frame,
            checksum,
          });
        }
      },
    });
  }

  public onStateChange(fn: (snap: OnlineStatusSnapshot) => void): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  public onMatchLaunch(
    fn: (msg: MatchStartMessage, localSlot: PlayerSlot) => void
  ): () => void {
    this.matchLaunchListeners.add(fn);
    return () => this.matchLaunchListeners.delete(fn);
  }

  public getSnapshot(): OnlineStatusSnapshot {
    const countdownRemainingMs = this.pendingStart
      ? Math.max(0, Math.round(this.pendingStart.startAtServerTime - this.getEstimatedServerTime()))
      : 0;

    return {
      connectionStatus: this.connectionStatus,
      serverUrl: this.serverUrl,
      playerId: this.playerId,
      nickname: this.nickname,
      onlineCount: this.onlineCount,
      roomCount: this.roomCount,
      room: this.room,
      localSlot: this.localSlot,
      inQueue: this.inQueue,
      queueSize: this.queueSize,
      queueFormat: this.queueFormat,
      rttMs: this.rttMs,
      peerRttMs: this.peerRttMs,
      countdownRemainingMs,
      isMatchActive: this.matchRunning && this.rollback.isActive(),
      isCountdownActive: this.pendingStart !== null,
      peerDisconnected: this.peerDisconnected,
      lastError: this.lastError,
      desyncAlert: this.desyncAlert,
      diagnostics: this.rollback.getDiagnostics(),
    };
  }

  public getLocalSlot(): PlayerSlot {
    return this.localSlot ?? 0;
  }

  public isOnlineSessionDrivingBattle(): boolean {
    return this.sim.mode === 'online' && (this.pendingStart !== null || this.matchRunning);
  }

  public setNickname(raw: string): void {
    this.nickname = sanitizeNickname(raw);
    try {
      window.localStorage.setItem(STORAGE_NICKNAME_KEY, this.nickname);
    } catch {
      // ignore
    }
    this.notifyState();
  }

  public setServerUrl(url: string): void {
    const trimmed = url.trim();
    if (!trimmed) return;
    this.serverUrl = trimmed;
    try {
      window.localStorage.setItem(STORAGE_SERVER_URL_KEY, trimmed);
    } catch {
      // ignore
    }
    this.notifyState();
  }

  public connect(customUrl?: string): void {
    if (customUrl) {
      this.setServerUrl(customUrl);
    }
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.lastError = null;
    this.connectionStatus = 'connecting';
    this.notifyState();

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.serverUrl);
    } catch {
      this.connectionStatus = 'error';
      this.lastError = `无法连接服务器地址：${this.serverUrl}`;
      this.notifyState();
      return;
    }

    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      this.connectionStatus = 'connected';
      this.lastError = null;
      this.bestRttMs = Infinity;

      this.send({
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        nickname: this.nickname,
        playerId: this.playerId ?? undefined,
      });

      this.sendPing();
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.sendPing(), 2000);
      this.notifyState();
    });

    socket.addEventListener('message', (ev) => {
      if (this.ws !== socket) return;
      if (typeof ev.data !== 'string') return;
      this.handleServerMessage(ev.data);
    });

    socket.addEventListener('error', () => {
      if (this.ws !== socket) return;
      this.connectionStatus = 'error';
      this.lastError = `连接联机服务器失败（请确认已运行 npm run server 且地址正确）`;
      this.notifyState();
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.ws = null;
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.connectionStatus !== 'error') {
        this.connectionStatus = 'disconnected';
      }
      this.inQueue = false;
      this.pendingStart = null;
      this.matchRunning = false;
      this.rollback.stop();
      this.notifyState();
    });
  }

  public disconnect(): void {
    this.pendingStart = null;
    this.matchRunning = false;
    this.rollback.reset();
    this.room = null;
    this.localSlot = null;
    this.inQueue = false;
    this.peerDisconnected = false;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.close(1000, 'Client disconnected');
    }
    this.connectionStatus = 'disconnected';
    this.notifyState();
  }

  public createRoom(
    fighterId: string,
    scrollId: SecretScrollId,
    inputDelay = DEFAULT_INPUT_DELAY,
    matchFormat: OnlineMatchFormat = 'single',
    teamFighterIds?: string[]
  ): void {
    this.lastError = null;
    this.send({
      type: 'create_room',
      fighterId,
      teamFighterIds,
      scrollId,
      inputDelay,
      matchFormat,
    });
  }

  public joinRoom(
    roomCode: string,
    fighterId: string,
    scrollId: SecretScrollId,
    teamFighterIds?: string[]
  ): void {
    this.lastError = null;
    this.send({
      type: 'join_room',
      roomCode: sanitizeRoomCode(roomCode),
      fighterId,
      teamFighterIds,
      scrollId,
    });
  }

  public startQuickMatch(
    fighterId: string,
    scrollId: SecretScrollId,
    matchFormat: OnlineMatchFormat = 'single',
    teamFighterIds?: string[]
  ): void {
    this.lastError = null;
    this.queueFormat = matchFormat;
    this.send({
      type: 'quick_match',
      fighterId,
      teamFighterIds,
      scrollId,
      matchFormat,
    });
  }

  public cancelQuickMatch(): void {
    this.send({ type: 'cancel_match' });
  }

  public leaveRoom(): void {
    this.pendingStart = null;
    this.matchRunning = false;
    this.rollback.reset();
    this.room = null;
    this.localSlot = null;
    this.peerDisconnected = false;
    this.desyncAlert = null;
    this.send({ type: 'leave_room' });
    this.notifyState();
  }

  public updateLoadout(
    fighterId: string,
    scrollId: SecretScrollId,
    inputDelay?: number,
    options?: { teamFighterIds?: string[]; matchFormat?: OnlineMatchFormat }
  ): void {
    this.send({
      type: 'update_loadout',
      fighterId,
      teamFighterIds: options?.teamFighterIds,
      scrollId,
      inputDelay,
      matchFormat: options?.matchFormat,
    });
  }

  public setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  public requestRematch(rematch = true): void {
    this.send({ type: 'request_rematch', rematch });
  }

  public returnToSelect(): void {
    this.pendingStart = null;
    this.matchRunning = false;
    this.rollback.stop();
    this.send({ type: 'return_to_select' });
    this.notifyState();
  }

  public buildInviteUrl(): string {
    if (typeof window === 'undefined' || !this.room) return '';
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.room.roomCode);
    return url.toString();
  }

  /**
   * Called at 60Hz from main.ts GameLoop while in online mode.
   * Returns true if `BattleSimulation` advanced by 1 frame (so renderer effects should step).
   */
  public tickBattleFrame(): boolean {
    if (this.pendingStart) {
      const remaining = this.pendingStart.startAtServerTime - this.getEstimatedServerTime();
      if (remaining > 0) {
        // Clear hardware pulses during countdown so pre-match button mashing doesn't leak into frame 0
        this.input.clearHardwarePulses();
        return false;
      }

      const startMsg = this.pendingStart;
      this.pendingStart = null;
      this.matchRunning = true;
      this.rollback.startMatch(startMsg.matchId, this.localSlot ?? 0, startMsg.inputDelay);
      this.notifyState();
    }

    if (!this.matchRunning || !this.rollback.isActive()) {
      return false;
    }

    // Both online players comfortably use P1 keyboard bindings (WASD+JUIOLK) + touch controls!
    const sampled = this.input.sampleLocalPackedInput(0);
    const res = this.rollback.step(sampled);
    return res.advanced;
  }

  public destroy(): void {
    this.disconnect();
    this.stateListeners.clear();
    this.matchLaunchListeners.clear();
  }

  private handleServerMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.onlineCount = msg.onlineCount;
        this.roomCount = msg.roomCount;
        this.savePlayerId(msg.playerId);
        this.serverClockOffsetMs = msg.serverTime - Date.now();
        this.notifyState();
        break;

      case 'pong': {
        const now = Date.now();
        const sampleRtt = Math.max(0, now - msg.clientTime);
        this.rttMs =
          this.rttMs === 0 ? sampleRtt : Math.round(this.rttMs * 0.7 + sampleRtt * 0.3);
        // Prefer lower-RTT samples for accurate server clock offset estimation
        if (sampleRtt <= this.bestRttMs + 15) {
          this.bestRttMs = Math.min(this.bestRttMs, sampleRtt);
          const estimatedOffset = msg.serverTime - (msg.clientTime + sampleRtt * 0.5);
          this.serverClockOffsetMs =
            this.serverClockOffsetMs === 0
              ? estimatedOffset
              : this.serverClockOffsetMs * 0.65 + estimatedOffset * 0.35;
        }
        if (typeof msg.peerRttMs === 'number') {
          this.peerRttMs = msg.peerRttMs;
        }
        break;
      }

      case 'queue_status':
        this.inQueue = msg.inQueue;
        this.queueSize = msg.queueSize;
        if (msg.matchFormat) {
          this.queueFormat = sanitizeMatchFormat(msg.matchFormat);
        }
        this.notifyState();
        break;

      case 'room_state':
        this.room = msg.room;
        this.localSlot = msg.yourSlot;
        this.inQueue = false;
        const peer = msg.room.players[msg.yourSlot === 0 ? 1 : 0];
        this.peerDisconnected = Boolean(peer && !peer.connected);
        if (peer) this.peerRttMs = peer.rttMs;
        if (msg.room.phase === 'waiting' || msg.room.phase === 'select') {
          this.pendingStart = null;
          this.matchRunning = false;
          this.rollback.stop();
        }
        this.notifyState();
        break;

      case 'match_start': {
        this.activeMatchId = msg.matchId;
        this.desyncAlert = null;
        this.peerDisconnected = false;
        this.matchRunning = false;
        this.pendingStart = msg;
        this.rollback.reset();

        const matchFormat = sanitizeMatchFormat(msg.matchFormat);
        const p1Team =
          Array.isArray(msg.p1TeamFighterIds) && msg.p1TeamFighterIds.length > 0
            ? msg.p1TeamFighterIds
            : [msg.p1FighterId];
        const p2Team =
          Array.isArray(msg.p2TeamFighterIds) && msg.p2TeamFighterIds.length > 0
            ? msg.p2TeamFighterIds
            : [msg.p2FighterId];

        this.sim.restartMatch({
          mode: 'online',
          matchFormat,
          p1FighterId: p1Team[0] ?? msg.p1FighterId,
          p2FighterId: p2Team[0] ?? msg.p2FighterId,
          p1Team,
          p2Team,
          p1Scroll: msg.p1Scroll as SecretScrollId,
          p2Scroll: msg.p2Scroll as SecretScrollId,
        });

        for (const fn of this.matchLaunchListeners) {
          fn(msg, this.localSlot ?? 0);
        }
        this.notifyState();
        break;
      }

      case 'peer_input':
        this.rollback.receivePeerInput(msg);
        break;

      case 'peer_disconnected':
        this.peerDisconnected = true;
        this.lastError = `对手断线，等待重连（${Math.round(msg.graceMs / 1000)}s）...`;
        this.notifyState();
        break;

      case 'peer_reconnected':
        this.peerDisconnected = false;
        this.lastError = null;
        this.notifyState();
        break;

      case 'room_closed':
        this.room = null;
        this.localSlot = null;
        this.pendingStart = null;
        this.matchRunning = false;
        this.rollback.reset();
        this.notifyState();
        break;

      case 'desync_detected':
        this.desyncAlert = {
          frame: msg.frame,
          p1Checksum: msg.p1Checksum,
          p2Checksum: msg.p2Checksum,
        };
        this.notifyState();
        break;

      case 'error':
        this.lastError = msg.message;
        this.notifyState();
        break;
    }
  }

  private send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private sendPing(): void {
    this.pingSeq++;
    this.send({
      type: 'ping',
      seq: this.pingSeq,
      clientTime: Date.now(),
      rttMs: this.rttMs,
    });
  }

  private getEstimatedServerTime(): number {
    return Date.now() + this.serverClockOffsetMs;
  }

  private notifyState(): void {
    const snap = this.getSnapshot();
    for (const fn of this.stateListeners) {
      fn(snap);
    }
  }

  private loadSavedNickname(): string {
    try {
      const saved = window.localStorage.getItem(STORAGE_NICKNAME_KEY);
      if (saved) return sanitizeNickname(saved);
    } catch {
      // ignore
    }
    const suffix = Math.floor(1000 + Math.random() * 9000);
    return `忍客${suffix}`;
  }

  private loadSavedPlayerId(): string | null {
    try {
      return window.localStorage.getItem(STORAGE_PLAYER_ID_KEY);
    } catch {
      return null;
    }
  }

  private savePlayerId(id: string): void {
    try {
      window.localStorage.setItem(STORAGE_PLAYER_ID_KEY, id);
    } catch {
      // ignore
    }
  }
}
