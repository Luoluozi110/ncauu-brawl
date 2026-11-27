export const PROTOCOL_VERSION = 1;
export const SIM_FPS = 60;
export const DEFAULT_INPUT_DELAY = 2;
export const MIN_INPUT_DELAY = 0;
export const MAX_INPUT_DELAY = 6;
export const MAX_ROLLBACK_FRAMES = 12;
export const MAX_PREDICTION_FRAMES = 8;
export const INPUT_REDUNDANCY_WINDOW = 8;
export const CHECKSUM_INTERVAL_FRAMES = 30;
export const DISCONNECT_GRACE_MS = 15_000;
export const KOF_TEAM_SIZE = 3;
export const DEFAULT_KOF_FALLBACK_FIGHTERS = [
  'shawshank_citrus',
  'tarot_mystic',
  'canele_duelist',
  'scholar_puppeteer',
  'balloon_brawler',
  'drill_breaker',
  'qiyan_mecha',
  'shanghai_salaryman',
] as const;

export type PlayerSlot = 0 | 1;
export type RoomPhase = 'waiting' | 'select' | 'countdown' | 'playing' | 'finished';
export type OnlineMatchFormat = 'single' | 'kof';

export interface RoomPlayerState {
  playerId: string;
  slot: PlayerSlot;
  nickname: string;
  fighterId: string;
  teamFighterIds: string[];
  scrollId: string;
  ready: boolean;
  rematchReady: boolean;
  connected: boolean;
  rttMs: number;
}

export interface RoomSnapshot {
  roomCode: string;
  phase: RoomPhase;
  matchFormat: OnlineMatchFormat;
  matchId: number;
  hostSlot: PlayerSlot;
  inputDelay: number;
  players: [RoomPlayerState | null, RoomPlayerState | null];
  createdAt: number;
}

// ================= CLIENT -> SERVER =================

export interface HelloMessage {
  type: 'hello';
  protocolVersion: number;
  nickname: string;
  playerId?: string;
}

export interface CreateRoomMessage {
  type: 'create_room';
  fighterId: string;
  teamFighterIds?: string[];
  scrollId: string;
  inputDelay?: number;
  matchFormat?: OnlineMatchFormat;
}

export interface JoinRoomMessage {
  type: 'join_room';
  roomCode: string;
  fighterId: string;
  teamFighterIds?: string[];
  scrollId: string;
}

export interface QuickMatchMessage {
  type: 'quick_match';
  fighterId: string;
  teamFighterIds?: string[];
  scrollId: string;
  matchFormat?: OnlineMatchFormat;
}

export interface CancelMatchMessage {
  type: 'cancel_match';
}

export interface LeaveRoomMessage {
  type: 'leave_room';
}

export interface UpdateLoadoutMessage {
  type: 'update_loadout';
  fighterId: string;
  teamFighterIds?: string[];
  scrollId: string;
  inputDelay?: number;
  matchFormat?: OnlineMatchFormat;
}

export interface SetReadyMessage {
  type: 'set_ready';
  ready: boolean;
}

export interface InputBundleMessage {
  type: 'input_bundle';
  matchId: number;
  startFrame: number;
  inputs: number[];
  ackFrame: number;
  checksumFrame?: number;
  checksum?: number;
}

export interface MatchOverMessage {
  type: 'match_over';
  matchId: number;
  winnerSlot: 0 | 1 | 'draw';
  frame: number;
  checksum: number;
}

export interface RequestRematchMessage {
  type: 'request_rematch';
  rematch: boolean;
}

export interface ReturnToSelectMessage {
  type: 'return_to_select';
}

export interface PingMessage {
  type: 'ping';
  seq: number;
  clientTime: number;
  rttMs?: number;
}

export interface DesyncReportMessage {
  type: 'desync_report';
  matchId: number;
  frame: number;
  localChecksum: number;
  remoteChecksum: number;
}

export type ClientMessage =
  | HelloMessage
  | CreateRoomMessage
  | JoinRoomMessage
  | QuickMatchMessage
  | CancelMatchMessage
  | LeaveRoomMessage
  | UpdateLoadoutMessage
  | SetReadyMessage
  | InputBundleMessage
  | MatchOverMessage
  | RequestRematchMessage
  | ReturnToSelectMessage
  | PingMessage
  | DesyncReportMessage;

// ================= SERVER -> CLIENT =================

export interface WelcomeMessage {
  type: 'welcome';
  playerId: string;
  protocolVersion: number;
  serverTime: number;
  onlineCount: number;
  roomCount: number;
}

export interface RoomStateMessage {
  type: 'room_state';
  room: RoomSnapshot;
  yourSlot: PlayerSlot;
}

export interface QueueStatusMessage {
  type: 'queue_status';
  inQueue: boolean;
  queueSize: number;
  waitMs: number;
  matchFormat?: OnlineMatchFormat;
}

export interface MatchStartMessage {
  type: 'match_start';
  roomCode: string;
  matchId: number;
  matchFormat: OnlineMatchFormat;
  startAtServerTime: number;
  countdownMs: number;
  inputDelay: number;
  p1FighterId: string;
  p2FighterId: string;
  p1TeamFighterIds: string[];
  p2TeamFighterIds: string[];
  p1Scroll: string;
  p2Scroll: string;
}

export interface PeerInputMessage {
  type: 'peer_input';
  matchId: number;
  fromSlot: PlayerSlot;
  startFrame: number;
  inputs: number[];
  ackFrame: number;
  checksumFrame?: number;
  checksum?: number;
}

export interface PeerDisconnectedMessage {
  type: 'peer_disconnected';
  slot: PlayerSlot;
  graceMs: number;
}

export interface PeerReconnectedMessage {
  type: 'peer_reconnected';
  slot: PlayerSlot;
}

export interface RoomClosedMessage {
  type: 'room_closed';
  reason: string;
}

export interface DesyncDetectedMessage {
  type: 'desync_detected';
  matchId: number;
  frame: number;
  p1Checksum: number;
  p2Checksum: number;
}

export interface PongMessage {
  type: 'pong';
  seq: number;
  clientTime: number;
  serverTime: number;
  peerRttMs?: number;
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export type ServerMessage =
  | WelcomeMessage
  | RoomStateMessage
  | QueueStatusMessage
  | MatchStartMessage
  | PeerInputMessage
  | PeerDisconnectedMessage
  | PeerReconnectedMessage
  | RoomClosedMessage
  | DesyncDetectedMessage
  | PongMessage
  | ErrorMessage;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '忍界匿名客';
  const cleaned = raw.trim().replace(/[\r\n\t<>]/g, '').slice(0, 14);
  return cleaned.length > 0 ? cleaned : '忍界匿名客';
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function clampInputDelay(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_INPUT_DELAY;
  return Math.max(MIN_INPUT_DELAY, Math.min(MAX_INPUT_DELAY, Math.round(raw)));
}

export function sanitizeMatchFormat(raw: unknown): OnlineMatchFormat {
  return raw === 'kof' ? 'kof' : 'single';
}
