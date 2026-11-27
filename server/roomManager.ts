import crypto from 'node:crypto';
import {
  clampInputDelay,
  DEFAULT_INPUT_DELAY,
  DEFAULT_KOF_FALLBACK_FIGHTERS,
  DISCONNECT_GRACE_MS,
  isRecord,
  KOF_TEAM_SIZE,
  PROTOCOL_VERSION,
  sanitizeMatchFormat,
  sanitizeNickname,
  sanitizeRoomCode,
  type ClientMessage,
  type InputBundleMessage,
  type OnlineMatchFormat,
  type PlayerSlot,
  type RoomPhase,
  type RoomPlayerState,
  type RoomSnapshot,
  type ServerMessage,
} from '../shared/protocol.ts';
import type { WsConnection } from './ws.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COUNTDOWN_MS = 2400;
const REMATCH_COUNTDOWN_MS = 1800;

interface ClientSession {
  ws: WsConnection;
  playerId: string;
  nickname: string;
  roomCode: string | null;
  slot: PlayerSlot | null;
  rttMs: number;
  inQueueSince: number | null;
  queuedMatchFormat: OnlineMatchFormat;
  queuedFighterId: string;
  queuedTeamFighterIds: string[];
  queuedScrollId: string;
}

interface RoomMember extends RoomPlayerState {
  session: ClientSession | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface RoomRecord {
  roomCode: string;
  phase: RoomPhase;
  matchFormat: OnlineMatchFormat;
  matchId: number;
  hostSlot: PlayerSlot;
  inputDelay: number;
  players: [RoomMember | null, RoomMember | null];
  createdAt: number;
  countdownTimer: ReturnType<typeof setTimeout> | null;
  checksums: Map<number, [number | null, number | null]>;
  desyncReportedMatches: Set<number>;
}

export interface ServerStats {
  onlineCount: number;
  roomCount: number;
  activeMatches: number;
  queueSize: number;
  totalInputsRelayed: number;
  uptimeSec: number;
}

export class RoomManager {
  private readonly sessionsByWs = new Map<WsConnection, ClientSession>();
  private readonly sessionsByPlayerId = new Map<string, ClientSession>();
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly queue: ClientSession[] = [];
  private readonly startedAt = Date.now();
  private totalInputsRelayed = 0;

  public handleConnection(ws: WsConnection): void {
    const tempPlayerId = this.generatePlayerId();
    const session: ClientSession = {
      ws,
      playerId: tempPlayerId,
      nickname: `忍客_${tempPlayerId.slice(0, 4).toUpperCase()}`,
      roomCode: null,
      slot: null,
      rttMs: 0,
      inQueueSince: null,
      queuedMatchFormat: 'single',
      queuedFighterId: 'shawshank_citrus',
      queuedTeamFighterIds: ['shawshank_citrus', 'tarot_mystic', 'canele_duelist'],
      queuedScrollId: 'earth_slam',
    };

    this.sessionsByWs.set(ws, session);
    this.sessionsByPlayerId.set(session.playerId, session);

    ws.onMessage = (raw: string) => {
      this.handleRawMessage(session, raw);
    };

    ws.onClose = () => {
      this.handleDisconnect(session);
    };
  }

  public getStats(): ServerStats {
    let activeMatches = 0;
    for (const room of this.rooms.values()) {
      if (room.phase === 'playing' || room.phase === 'countdown') {
        activeMatches++;
      }
    }
    return {
      onlineCount: this.sessionsByWs.size,
      roomCount: this.rooms.size,
      activeMatches,
      queueSize: this.queue.length,
      totalInputsRelayed: this.totalInputsRelayed,
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  public dispose(): void {
    for (const room of this.rooms.values()) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      for (const p of room.players) {
        if (p?.disconnectTimer) clearTimeout(p.disconnectTimer);
      }
    }
    this.rooms.clear();
    this.queue.length = 0;
    this.sessionsByWs.clear();
    this.sessionsByPlayerId.clear();
  }

  private send(ws: WsConnection | null | undefined, msg: ServerMessage): void {
    if (!ws || !ws.isOpen) return;
    ws.sendText(JSON.stringify(msg));
  }

  private sendError(session: ClientSession, code: string, message: string): void {
    this.send(session.ws, { type: 'error', code, message });
  }

  private handleRawMessage(session: ClientSession, raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.sendError(session, 'BAD_JSON', '无效的 JSON 消息');
      return;
    }

    if (!isRecord(parsed) || typeof parsed.type !== 'string') {
      this.sendError(session, 'BAD_MESSAGE', '缺少消息类型');
      return;
    }

    const msg = parsed as unknown as ClientMessage;

    switch (msg.type) {
      case 'hello':
        this.onHello(session, msg);
        break;
      case 'ping':
        this.onPing(session, msg);
        break;
      case 'create_room':
        this.onCreateRoom(session, msg);
        break;
      case 'join_room':
        this.onJoinRoom(session, msg);
        break;
      case 'quick_match':
        this.onQuickMatch(session, msg);
        break;
      case 'cancel_match':
        this.removeFromQueue(session, true);
        break;
      case 'leave_room':
        this.leaveCurrentRoom(session, '你已离开房间');
        break;
      case 'update_loadout':
        this.onUpdateLoadout(session, msg);
        break;
      case 'set_ready':
        this.onSetReady(session, msg.ready);
        break;
      case 'input_bundle':
        this.onInputBundle(session, msg);
        break;
      case 'match_over':
        this.onMatchOver(session, msg);
        break;
      case 'request_rematch':
        this.onRequestRematch(session, msg.rematch);
        break;
      case 'return_to_select':
        this.onReturnToSelect(session);
        break;
      case 'desync_report':
        this.onDesyncReport(session, msg);
        break;
      default:
        this.sendError(session, 'UNKNOWN_TYPE', '未知的协议消息类型');
        break;
    }
  }

  private onHello(
    session: ClientSession,
    msg: { protocolVersion: number; nickname: string; playerId?: string }
  ): void {
    if (msg.protocolVersion !== PROTOCOL_VERSION) {
      this.sendError(
        session,
        'VERSION_MISMATCH',
        `协议版本不匹配（客户端 v${msg.protocolVersion}，服务端 v${PROTOCOL_VERSION}）`
      );
      return;
    }

    session.nickname = sanitizeNickname(msg.nickname);

    // Attempt seamless reconnect if client supplies a previous playerId still reserved in a room
    const requestedId =
      typeof msg.playerId === 'string' && /^[a-zA-Z0-9_-]{8,32}$/.test(msg.playerId)
        ? msg.playerId
        : null;

    if (requestedId && requestedId !== session.playerId) {
      const existing = this.sessionsByPlayerId.get(requestedId);
      if (!existing || !existing.ws.isOpen) {
        this.sessionsByPlayerId.delete(session.playerId);
        session.playerId = requestedId;
        this.sessionsByPlayerId.set(session.playerId, session);
      }
    }

    const stats = this.getStats();
    this.send(session.ws, {
      type: 'welcome',
      playerId: session.playerId,
      protocolVersion: PROTOCOL_VERSION,
      serverTime: Date.now(),
      onlineCount: stats.onlineCount,
      roomCount: stats.roomCount,
    });

    // Re-attach if player has a grace-window slot waiting in an existing room
    for (const room of this.rooms.values()) {
      for (const slot of [0, 1] as const) {
        const member = room.players[slot];
        if (member && member.playerId === session.playerId && !member.connected) {
          if (member.disconnectTimer) {
            clearTimeout(member.disconnectTimer);
            member.disconnectTimer = null;
          }
          member.connected = true;
          member.session = session;
          member.nickname = session.nickname;
          session.roomCode = room.roomCode;
          session.slot = slot;

          const peer = room.players[slot === 0 ? 1 : 0];
          if (peer?.session) {
            this.send(peer.session.ws, { type: 'peer_reconnected', slot });
          }
          this.broadcastRoomState(room);
          return;
        }
      }
    }
  }

  private onPing(
    session: ClientSession,
    msg: { seq: number; clientTime: number; rttMs?: number }
  ): void {
    if (typeof msg.rttMs === 'number' && Number.isFinite(msg.rttMs) && msg.rttMs >= 0) {
      session.rttMs = Math.min(999, Math.round(msg.rttMs));
    }

    let peerRttMs: number | undefined;
    if (session.roomCode && session.slot !== null) {
      const room = this.rooms.get(session.roomCode);
      const selfMember = room?.players[session.slot];
      if (selfMember) selfMember.rttMs = session.rttMs;
      const peer = room?.players[session.slot === 0 ? 1 : 0];
      if (peer && peer.connected) {
        peerRttMs = peer.rttMs;
      }
    }

    this.send(session.ws, {
      type: 'pong',
      seq: typeof msg.seq === 'number' ? msg.seq : 0,
      clientTime: typeof msg.clientTime === 'number' ? msg.clientTime : Date.now(),
      serverTime: Date.now(),
      peerRttMs,
    });
  }

  private onCreateRoom(
    session: ClientSession,
    msg: {
      fighterId: string;
      teamFighterIds?: string[];
      scrollId: string;
      inputDelay?: number;
      matchFormat?: OnlineMatchFormat;
    }
  ): void {
    this.removeFromQueue(session, false);
    this.leaveCurrentRoom(session);

    const matchFormat = sanitizeMatchFormat(msg.matchFormat);
    const primaryFighterId = this.cleanId(msg.fighterId, 'shawshank_citrus');
    const teamFighterIds = this.cleanTeamIds(msg.teamFighterIds, primaryFighterId);
    const roomCode = this.generateUniqueRoomCode();
    const member: RoomMember = {
      playerId: session.playerId,
      slot: 0,
      nickname: session.nickname,
      fighterId: matchFormat === 'kof' ? teamFighterIds[0] : primaryFighterId,
      teamFighterIds,
      scrollId: this.cleanId(msg.scrollId, 'earth_slam'),
      ready: false,
      rematchReady: false,
      connected: true,
      rttMs: session.rttMs,
      session,
      disconnectTimer: null,
    };

    const room: RoomRecord = {
      roomCode,
      phase: 'waiting',
      matchFormat,
      matchId: 0,
      hostSlot: 0,
      inputDelay: clampInputDelay(msg.inputDelay ?? DEFAULT_INPUT_DELAY),
      players: [member, null],
      createdAt: Date.now(),
      countdownTimer: null,
      checksums: new Map(),
      desyncReportedMatches: new Set(),
    };

    this.rooms.set(roomCode, room);
    session.roomCode = roomCode;
    session.slot = 0;

    this.broadcastRoomState(room);
  }

  private onJoinRoom(
    session: ClientSession,
    msg: { roomCode: string; fighterId: string; teamFighterIds?: string[]; scrollId: string }
  ): void {
    const code = sanitizeRoomCode(msg.roomCode);
    if (code.length < 4) {
      this.sendError(session, 'INVALID_CODE', '请输入正确的 6 位房间码');
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(session, 'ROOM_NOT_FOUND', `未找到房间 ${code}，请确认房间码`);
      return;
    }

    // Already inside this room
    if (session.roomCode === code) {
      this.broadcastRoomState(room);
      return;
    }

    const openSlot: PlayerSlot | null =
      room.players[0] === null ? 0 : room.players[1] === null ? 1 : null;
    if (openSlot === null) {
      this.sendError(session, 'ROOM_FULL', `房间 ${code} 已满员（2/2）`);
      return;
    }

    this.removeFromQueue(session, false);
    this.leaveCurrentRoom(session);

    const primaryFighterId = this.cleanId(msg.fighterId, 'tarot_mystic');
    const teamFighterIds = this.cleanTeamIds(msg.teamFighterIds, primaryFighterId);
    const member: RoomMember = {
      playerId: session.playerId,
      slot: openSlot,
      nickname: session.nickname,
      fighterId: room.matchFormat === 'kof' ? teamFighterIds[0] : primaryFighterId,
      teamFighterIds,
      scrollId: this.cleanId(msg.scrollId, 'super_armor'),
      ready: false,
      rematchReady: false,
      connected: true,
      rttMs: session.rttMs,
      session,
      disconnectTimer: null,
    };

    room.players[openSlot] = member;
    room.phase = 'select';
    if (room.players[0]) room.players[0].ready = false;
    if (room.players[1]) room.players[1].ready = false;

    session.roomCode = code;
    session.slot = openSlot;

    this.broadcastRoomState(room);
  }

  private onQuickMatch(
    session: ClientSession,
    msg: {
      fighterId: string;
      teamFighterIds?: string[];
      scrollId: string;
      matchFormat?: OnlineMatchFormat;
    }
  ): void {
    this.leaveCurrentRoom(session);
    const matchFormat = sanitizeMatchFormat(msg.matchFormat);
    const primaryFighterId = this.cleanId(msg.fighterId, 'shawshank_citrus');
    const teamFighterIds = this.cleanTeamIds(msg.teamFighterIds, primaryFighterId);
    session.queuedMatchFormat = matchFormat;
    session.queuedFighterId = matchFormat === 'kof' ? teamFighterIds[0] : primaryFighterId;
    session.queuedTeamFighterIds = teamFighterIds;
    session.queuedScrollId = this.cleanId(msg.scrollId, 'earth_slam');

    // Prune dead sessions from queue
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (!q.ws.isOpen || q.roomCode !== null || q === session) {
        this.queue.splice(i, 1);
      }
    }

    const matchIdx = this.queue.findIndex((q) => q.queuedMatchFormat === matchFormat);
    if (matchIdx !== -1) {
      const opponent = this.queue.splice(matchIdx, 1)[0];
      opponent.inQueueSince = null;
      session.inQueueSince = null;

      const remainingSameFormat = this.countQueuedByFormat(matchFormat);
      this.send(opponent.ws, {
        type: 'queue_status',
        inQueue: false,
        queueSize: remainingSameFormat,
        waitMs: 0,
        matchFormat,
      });
      this.send(session.ws, {
        type: 'queue_status',
        inQueue: false,
        queueSize: remainingSameFormat,
        waitMs: 0,
        matchFormat,
      });

      const roomCode = this.generateUniqueRoomCode();
      const m0: RoomMember = {
        playerId: opponent.playerId,
        slot: 0,
        nickname: opponent.nickname,
        fighterId: opponent.queuedFighterId,
        teamFighterIds: [...opponent.queuedTeamFighterIds],
        scrollId: opponent.queuedScrollId,
        ready: false,
        rematchReady: false,
        connected: true,
        rttMs: opponent.rttMs,
        session: opponent,
        disconnectTimer: null,
      };
      const m1: RoomMember = {
        playerId: session.playerId,
        slot: 1,
        nickname: session.nickname,
        fighterId: session.queuedFighterId,
        teamFighterIds: [...session.queuedTeamFighterIds],
        scrollId: session.queuedScrollId,
        ready: false,
        rematchReady: false,
        connected: true,
        rttMs: session.rttMs,
        session,
        disconnectTimer: null,
      };

      const avgRtt = Math.max(opponent.rttMs, session.rttMs);
      const recommendedDelay = avgRtt > 110 ? 3 : avgRtt > 55 ? 2 : DEFAULT_INPUT_DELAY;

      const room: RoomRecord = {
        roomCode,
        phase: 'select',
        matchFormat,
        matchId: 0,
        hostSlot: 0,
        inputDelay: recommendedDelay,
        players: [m0, m1],
        createdAt: Date.now(),
        countdownTimer: null,
        checksums: new Map(),
        desyncReportedMatches: new Set(),
      };

      this.rooms.set(roomCode, room);
      opponent.roomCode = roomCode;
      opponent.slot = 0;
      session.roomCode = roomCode;
      session.slot = 1;

      this.broadcastRoomState(room);
      this.broadcastQueueSizes();
      return;
    }

    session.inQueueSince = Date.now();
    this.queue.push(session);
    this.broadcastQueueSizes();
  }

  private removeFromQueue(session: ClientSession, notify: boolean): void {
    const idx = this.queue.indexOf(session);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    const wasInQueue = session.inQueueSince !== null;
    session.inQueueSince = null;
    if (notify && wasInQueue) {
      this.send(session.ws, {
        type: 'queue_status',
        inQueue: false,
        queueSize: this.countQueuedByFormat(session.queuedMatchFormat),
        waitMs: 0,
        matchFormat: session.queuedMatchFormat,
      });
    }
    if (idx !== -1) {
      this.broadcastQueueSizes();
    }
  }

  private countQueuedByFormat(format: OnlineMatchFormat): number {
    let count = 0;
    for (const s of this.queue) {
      if (s.queuedMatchFormat === format) count++;
    }
    return count;
  }

  private broadcastQueueSizes(): void {
    const now = Date.now();
    for (const s of this.queue) {
      this.send(s.ws, {
        type: 'queue_status',
        inQueue: true,
        queueSize: this.countQueuedByFormat(s.queuedMatchFormat),
        waitMs: s.inQueueSince ? now - s.inQueueSince : 0,
        matchFormat: s.queuedMatchFormat,
      });
    }
  }

  private onUpdateLoadout(
    session: ClientSession,
    msg: {
      fighterId: string;
      teamFighterIds?: string[];
      scrollId: string;
      inputDelay?: number;
      matchFormat?: OnlineMatchFormat;
    }
  ): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room, member } = ctx;

    if (room.phase === 'playing' || room.phase === 'countdown') {
      return;
    }

    if (msg.matchFormat !== undefined && room.hostSlot === member.slot) {
      const nextFormat = sanitizeMatchFormat(msg.matchFormat);
      if (nextFormat !== room.matchFormat) {
        room.matchFormat = nextFormat;
        if (room.players[0]) room.players[0].ready = false;
        if (room.players[1]) room.players[1].ready = false;
      }
    }

    const nextPrimary = this.cleanId(msg.fighterId, member.fighterId);
    if (Array.isArray(msg.teamFighterIds) && msg.teamFighterIds.length > 0) {
      if (room.matchFormat === 'kof' && this.hasDuplicateTeamIds(msg.teamFighterIds)) {
        this.sendError(session, 'DUPLICATE_TEAM_FIGHTER', 'KOF 模式单方阵容不可重复选择同一角色');
        return;
      }
      member.teamFighterIds = this.cleanTeamIds(
        msg.teamFighterIds,
        nextPrimary,
        member.teamFighterIds
      );
      member.fighterId = room.matchFormat === 'kof' ? member.teamFighterIds[0] : nextPrimary;
    } else {
      member.fighterId = nextPrimary;
      member.teamFighterIds = this.cleanTeamIds(
        [nextPrimary, ...member.teamFighterIds],
        nextPrimary,
        member.teamFighterIds
      );
    }
    member.scrollId = this.cleanId(msg.scrollId, member.scrollId);
    member.ready = false;

    if (typeof msg.inputDelay === 'number' && room.hostSlot === member.slot) {
      room.inputDelay = clampInputDelay(msg.inputDelay);
    }

    this.broadcastRoomState(room);
  }

  private onSetReady(session: ClientSession, ready: boolean): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room, member } = ctx;

    if (room.phase !== 'select') return;
    member.ready = Boolean(ready);

    const p0 = room.players[0];
    const p1 = room.players[1];
    if (p0 && p1 && p0.connected && p1.connected && p0.ready && p1.ready) {
      this.startCountdownMatch(room, COUNTDOWN_MS);
    } else {
      this.broadcastRoomState(room);
    }
  }

  private startCountdownMatch(room: RoomRecord, countdownMs: number): void {
    const p0 = room.players[0];
    const p1 = room.players[1];
    if (!p0 || !p1) return;

    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }

    room.matchId += 1;
    room.phase = 'countdown';
    room.checksums.clear();
    p0.rematchReady = false;
    p1.rematchReady = false;

    const startAtServerTime = Date.now() + countdownMs;

    this.broadcastRoomState(room);

    const p1TeamFighterIds =
      room.matchFormat === 'kof' ? [...p0.teamFighterIds] : [p0.fighterId];
    const p2TeamFighterIds =
      room.matchFormat === 'kof' ? [...p1.teamFighterIds] : [p1.fighterId];

    const startMsg: ServerMessage = {
      type: 'match_start',
      roomCode: room.roomCode,
      matchId: room.matchId,
      matchFormat: room.matchFormat,
      startAtServerTime,
      countdownMs,
      inputDelay: room.inputDelay,
      p1FighterId: p1TeamFighterIds[0],
      p2FighterId: p2TeamFighterIds[0],
      p1TeamFighterIds,
      p2TeamFighterIds,
      p1Scroll: p0.scrollId,
      p2Scroll: p1.scrollId,
    };
    this.send(p0.session?.ws, startMsg);
    this.send(p1.session?.ws, startMsg);

    const expectedMatchId = room.matchId;
    room.countdownTimer = setTimeout(() => {
      room.countdownTimer = null;
      if (room.matchId === expectedMatchId && room.phase === 'countdown') {
        room.phase = 'playing';
        this.broadcastRoomState(room);
      }
    }, countdownMs);
  }

  private onInputBundle(session: ClientSession, msg: InputBundleMessage): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room, member } = ctx;

    if (msg.matchId !== room.matchId) return;
    if (room.phase !== 'playing' && room.phase !== 'countdown' && room.phase !== 'finished') {
      return;
    }

    if (!Array.isArray(msg.inputs) || msg.inputs.length === 0 || msg.inputs.length > 32) {
      return;
    }

    const sanitizedInputs: number[] = [];
    for (let i = 0; i < msg.inputs.length; i++) {
      const v = msg.inputs[i];
      sanitizedInputs.push(typeof v === 'number' ? v >>> 0 : 0);
    }

    const startFrame = Math.max(0, Math.floor(Number(msg.startFrame) || 0));
    const ackFrame = Math.floor(Number(msg.ackFrame) ?? -1);
    const peerSlot: PlayerSlot = member.slot === 0 ? 1 : 0;
    const peer = room.players[peerSlot];

    this.totalInputsRelayed += sanitizedInputs.length;

    if (peer?.session) {
      this.send(peer.session.ws, {
        type: 'peer_input',
        matchId: msg.matchId,
        fromSlot: member.slot,
        startFrame,
        inputs: sanitizedInputs,
        ackFrame,
        checksumFrame: msg.checksumFrame,
        checksum: msg.checksum,
      });
    }

    // Server-side cross-check of periodic state checksums for authoritative desync detection
    if (
      typeof msg.checksumFrame === 'number' &&
      typeof msg.checksum === 'number' &&
      !room.desyncReportedMatches.has(room.matchId)
    ) {
      const f = Math.floor(msg.checksumFrame);
      let entry = room.checksums.get(f);
      if (!entry) {
        entry = [null, null];
        room.checksums.set(f, entry);
        // Bound map memory
        if (room.checksums.size > 240) {
          const firstKey = room.checksums.keys().next().value;
          if (firstKey !== undefined) room.checksums.delete(firstKey);
        }
      }
      entry[member.slot] = msg.checksum >>> 0;

      if (entry[0] !== null && entry[1] !== null && entry[0] !== entry[1]) {
        room.desyncReportedMatches.add(room.matchId);
        const alert: ServerMessage = {
          type: 'desync_detected',
          matchId: room.matchId,
          frame: f,
          p1Checksum: entry[0],
          p2Checksum: entry[1],
        };
        this.send(room.players[0]?.session?.ws, alert);
        this.send(room.players[1]?.session?.ws, alert);
      }
    }
  }

  private onMatchOver(
    session: ClientSession,
    msg: { matchId: number; winnerSlot: 0 | 1 | 'draw'; frame: number; checksum: number }
  ): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room } = ctx;

    if (msg.matchId !== room.matchId) return;
    if (room.phase === 'finished') return;

    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }

    room.phase = 'finished';
    if (room.players[0]) room.players[0].rematchReady = false;
    if (room.players[1]) room.players[1].rematchReady = false;
    this.broadcastRoomState(room);
  }

  private onRequestRematch(session: ClientSession, rematch: boolean): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room, member } = ctx;

    if (room.phase !== 'finished' && room.phase !== 'playing') return;
    room.phase = 'finished';
    member.rematchReady = Boolean(rematch);

    const p0 = room.players[0];
    const p1 = room.players[1];
    if (p0 && p1 && p0.connected && p1.connected && p0.rematchReady && p1.rematchReady) {
      this.startCountdownMatch(room, REMATCH_COUNTDOWN_MS);
    } else {
      this.broadcastRoomState(room);
    }
  }

  private onReturnToSelect(session: ClientSession): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room } = ctx;

    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }

    const bothPresent = Boolean(room.players[0] && room.players[1]);
    room.phase = bothPresent ? 'select' : 'waiting';
    for (const p of room.players) {
      if (p) {
        p.ready = false;
        p.rematchReady = false;
      }
    }
    this.broadcastRoomState(room);
  }

  private onDesyncReport(
    session: ClientSession,
    msg: { matchId: number; frame: number; localChecksum: number; remoteChecksum: number }
  ): void {
    const ctx = this.requireRoomMember(session);
    if (!ctx) return;
    const { room, member } = ctx;
    if (msg.matchId !== room.matchId || room.desyncReportedMatches.has(room.matchId)) return;

    room.desyncReportedMatches.add(room.matchId);
    const p1Checksum = member.slot === 0 ? msg.localChecksum >>> 0 : msg.remoteChecksum >>> 0;
    const p2Checksum = member.slot === 1 ? msg.localChecksum >>> 0 : msg.remoteChecksum >>> 0;
    const alert: ServerMessage = {
      type: 'desync_detected',
      matchId: room.matchId,
      frame: msg.frame,
      p1Checksum,
      p2Checksum,
    };
    this.send(room.players[0]?.session?.ws, alert);
    this.send(room.players[1]?.session?.ws, alert);
  }

  private handleDisconnect(session: ClientSession): void {
    this.removeFromQueue(session, false);
    this.sessionsByWs.delete(session.ws);

    const active = this.sessionsByPlayerId.get(session.playerId);
    if (active === session) {
      this.sessionsByPlayerId.delete(session.playerId);
    }

    if (!session.roomCode || session.slot === null) return;
    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    const member = room.players[session.slot];
    if (!member || member.session !== session) return;

    member.connected = false;
    member.session = null;
    member.ready = false;
    member.rematchReady = false;

    const peerSlot: PlayerSlot = session.slot === 0 ? 1 : 0;
    const peer = room.players[peerSlot];

    // If nobody else is connected, remove room immediately
    if (!peer || !peer.connected) {
      this.destroyRoom(room);
      return;
    }

    if (peer.session) {
      this.send(peer.session.ws, {
        type: 'peer_disconnected',
        slot: session.slot,
        graceMs: DISCONNECT_GRACE_MS,
      });
    }
    this.broadcastRoomState(room);

    const leavingSlot = session.slot;
    member.disconnectTimer = setTimeout(() => {
      member.disconnectTimer = null;
      const currentRoom = this.rooms.get(room.roomCode);
      if (!currentRoom) return;
      const curMember = currentRoom.players[leavingSlot];
      if (!curMember || curMember.connected) return;
      this.evictSlotFromRoom(currentRoom, leavingSlot, '对手断线超时，已回到等待状态');
    }, DISCONNECT_GRACE_MS);
  }

  private leaveCurrentRoom(session: ClientSession, reason?: string): void {
    if (!session.roomCode || session.slot === null) return;
    const room = this.rooms.get(session.roomCode);
    const oldSlot = session.slot;
    session.roomCode = null;
    session.slot = null;

    if (!room) return;
    if (reason) {
      this.send(session.ws, { type: 'room_closed', reason });
    }
    this.evictSlotFromRoom(room, oldSlot, '对手已离开房间');
  }

  private evictSlotFromRoom(room: RoomRecord, slot: PlayerSlot, peerNotice: string): void {
    const member = room.players[slot];
    if (member?.disconnectTimer) {
      clearTimeout(member.disconnectTimer);
      member.disconnectTimer = null;
    }
    room.players[slot] = null;

    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }

    const otherSlot: PlayerSlot = slot === 0 ? 1 : 0;
    const remaining = room.players[otherSlot];
    if (!remaining || !remaining.connected) {
      this.destroyRoom(room);
      return;
    }

    // Move remaining player to slot 0 if needed? Keep slot stable to avoid confusing UI, just promote host!
    room.hostSlot = remaining.slot;
    room.phase = 'waiting';
    remaining.ready = false;
    remaining.rematchReady = false;

    if (remaining.session) {
      this.send(remaining.session.ws, {
        type: 'error',
        code: 'PEER_LEFT',
        message: peerNotice,
      });
    }
    this.broadcastRoomState(room);
  }

  private destroyRoom(room: RoomRecord): void {
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
    for (const p of room.players) {
      if (p?.disconnectTimer) clearTimeout(p.disconnectTimer);
      if (p?.session) {
        p.session.roomCode = null;
        p.session.slot = null;
      }
    }
    this.rooms.delete(room.roomCode);
  }

  private requireRoomMember(
    session: ClientSession
  ): { room: RoomRecord; member: RoomMember } | null {
    if (!session.roomCode || session.slot === null) return null;
    const room = this.rooms.get(session.roomCode);
    if (!room) return null;
    const member = room.players[session.slot];
    if (!member) return null;
    return { room, member };
  }

  private serializeRoom(room: RoomRecord): RoomSnapshot {
    const toPublic = (m: RoomMember | null): RoomPlayerState | null => {
      if (!m) return null;
      return {
        playerId: m.playerId,
        slot: m.slot,
        nickname: m.nickname,
        fighterId: m.fighterId,
        teamFighterIds: [...m.teamFighterIds],
        scrollId: m.scrollId,
        ready: m.ready,
        rematchReady: m.rematchReady,
        connected: m.connected,
        rttMs: m.rttMs,
      };
    };

    return {
      roomCode: room.roomCode,
      phase: room.phase,
      matchFormat: room.matchFormat,
      matchId: room.matchId,
      hostSlot: room.hostSlot,
      inputDelay: room.inputDelay,
      players: [toPublic(room.players[0]), toPublic(room.players[1])],
      createdAt: room.createdAt,
    };
  }

  private broadcastRoomState(room: RoomRecord): void {
    const snapshot = this.serializeRoom(room);
    for (const slot of [0, 1] as const) {
      const m = room.players[slot];
      if (m?.session && m.connected) {
        this.send(m.session.ws, {
          type: 'room_state',
          room: snapshot,
          yourSlot: slot,
        });
      }
    }
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 64; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  private generatePlayerId(): string {
    return crypto.randomBytes(8).toString('hex');
  }

  private cleanId(raw: unknown, fallback: string): string {
    if (typeof raw !== 'string') return fallback;
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    return cleaned.length > 0 ? cleaned : fallback;
  }

  /**
   * Sanitizes a 3-fighter KOF team lineup. Single-side duplicates are disallowed
   * (all 3 slots on a player's team are guaranteed distinct); cross-side duplicates
   * between P1 and P2 remain allowed.
   */
  private cleanTeamIds(
    rawTeam: unknown,
    primaryFallback: string,
    existingTeam?: string[]
  ): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (raw: unknown) => {
      if (out.length >= KOF_TEAM_SIZE) return;
      const cleaned = this.cleanId(raw, '');
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    };

    if (Array.isArray(rawTeam)) {
      for (const item of rawTeam) {
        pushUnique(item);
      }
    }
    pushUnique(primaryFallback);
    if (existingTeam) {
      for (const item of existingTeam) {
        pushUnique(item);
      }
    }
    for (const fallback of DEFAULT_KOF_FALLBACK_FIGHTERS) {
      pushUnique(fallback);
    }
    return out;
  }

  private hasDuplicateTeamIds(rawTeam: unknown[]): boolean {
    const seen = new Set<string>();
    const limit = Math.min(rawTeam.length, KOF_TEAM_SIZE);
    for (let i = 0; i < limit; i++) {
      const cleaned = this.cleanId(rawTeam[i], '');
      if (!cleaned) continue;
      if (seen.has(cleaned)) return true;
      seen.add(cleaned);
    }
    return false;
  }
}
