import assert from 'node:assert/strict';
import {
  BUTTON_BITS,
  decodePackedInput,
  NEUTRAL_PACKED_INPUT,
  packFrameInput,
  predictNextPackedInput,
  quantizeAxis,
  unpackFrameInput,
} from '../shared/inputCodec.ts';
import {
  CHECKSUM_INTERVAL_FRAMES,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '../shared/protocol.ts';
import {
  BattleSimulation,
  KOF_KO_PAUSE_FRAMES,
  KOF_ROUND_INTRO_FRAMES,
  KOF_VICTORY_HEAL_RATIO,
} from '../src/combat/BattleSimulation';
import { InputManager } from '../src/core/InputManager';
import { RollbackEngine, type IncomingInputBundle } from '../src/net/RollbackEngine';
import { startGameServer } from '../server/index.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateScriptedMatchInputs(totalFrames: number, seed: number): [number[], number[]] {
  const rng = mulberry32(seed);
  const p0: number[] = [];
  const p1: number[] = [];

  for (let f = 0; f < totalFrames; f++) {
    for (const [slot, arr] of [
      [0, p0],
      [1, p1],
    ] as const) {
      // Periodic aggressive movement toward each other + bursts of combos, skills, scrolls, sub
      const phase = Math.floor(f / 18);
      const moveDir = slot === 0 ? (phase % 3 === 2 ? -0.6 : 1) : phase % 3 === 2 ? 0.6 : -1;
      const dy = Math.sin((f + slot * 17) * 0.08) * 0.7;

      let heldMask = 0;
      let pulseMask = 0;

      if (f % 7 === 0 || (f % 19 >= 4 && f % 19 <= 8)) {
        heldMask |= BUTTON_BITS.attack;
      }
      if (f % 41 === (slot === 0 ? 10 : 23)) {
        heldMask |= BUTTON_BITS.skill1;
        pulseMask |= BUTTON_BITS.skill1;
      }
      if (f % 53 === (slot === 0 ? 15 : 31)) {
        heldMask |= BUTTON_BITS.skill2;
        pulseMask |= BUTTON_BITS.skill2;
      }
      if (f % 67 === (slot === 0 ? 20 : 40)) {
        pulseMask |= BUTTON_BITS.substitute;
      }
      if (f % 89 === (slot === 0 ? 35 : 55)) {
        pulseMask |= BUTTON_BITS.scroll;
      }
      if (f % 113 === (slot === 0 ? 60 : 80)) {
        pulseMask |= BUTTON_BITS.ultimate;
      }
      if (rng() < 0.08) {
        pulseMask |= BUTTON_BITS.attack;
      }

      arr.push(
        packFrameInput({
          qx: quantizeAxis(moveDir),
          qy: quantizeAxis(dy),
          heldMask,
          pulseMask,
        })
      );
    }
  }
  return [p0, p1];
}

function createOnlineTestSim(p1FighterId = 'tarot_mystic', p2FighterId = 'shawshank_citrus') {
  const input = new InputManager();
  const sim = new BattleSimulation(input, {
    mode: 'online',
    p1FighterId,
    p2FighterId,
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
    aiDifficulty: 'normal',
  });
  return { sim, input };
}

function testInputCodec(): void {
  const packed = packFrameInput({
    qx: quantizeAxis(-0.7071),
    qy: quantizeAxis(1),
    heldMask: BUTTON_BITS.attack | BUTTON_BITS.skill1,
    pulseMask: BUTTON_BITS.substitute | BUTTON_BITS.ultimate,
  });

  const unpacked = unpackFrameInput(packed);
  assert.equal(unpacked.qx, quantizeAxis(-0.7071));
  assert.equal(unpacked.qy, 127);
  assert.equal(unpacked.heldMask, BUTTON_BITS.attack | BUTTON_BITS.skill1);
  assert.equal(unpacked.pulseMask, BUTTON_BITS.substitute | BUTTON_BITS.ultimate);

  const decoded = decodePackedInput(packed);
  assert.equal(decoded.dy, 1);
  assert.equal(decoded.held.attack, true);
  assert.equal(decoded.held.skill1, true);
  assert.equal(decoded.held.skill2, false);
  assert.equal(decoded.pulse.substitute, true);
  assert.equal(decoded.pulse.ultimate, true);

  const predicted = predictNextPackedInput(packed);
  const predDecoded = decodePackedInput(predicted);
  assert.equal(predDecoded.dx, decoded.dx);
  assert.equal(predDecoded.dy, decoded.dy);
  assert.equal(predDecoded.held.attack, true);
  assert.equal(predDecoded.held.skill1, true);
  assert.equal(predDecoded.pulse.substitute, false, 'Prediction must strip pulse bits');
  assert.equal(predDecoded.pulse.ultimate, false, 'Prediction must strip pulse bits');

  assert.equal(decodePackedInput(NEUTRAL_PACKED_INPUT).dx, 0);
  assert.equal(decodePackedInput(NEUTRAL_PACKED_INPUT).dy, 0);
  console.log('[PASS] 1. Input codec quantization, bitmask & GGPO prediction');
}

function testDeterministicSnapshotRestore(): void {
  const [p0, p1] = generateScriptedMatchInputs(240, 20261127);
  const a = createOnlineTestSim('tarot_mystic', 'shawshank_citrus');
  const b = createOnlineTestSim('tarot_mystic', 'shawshank_citrus');

  // Ensure prior local state on `b` doesn't pollute restartMatch determinism
  for (let i = 0; i < 35; i++) {
    b.sim.tickWithInputs(p0[i], p1[i]);
  }
  b.sim.restartMatch({
    mode: 'online',
    p1FighterId: 'tarot_mystic',
    p2FighterId: 'shawshank_citrus',
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
  });

  assert.equal(
    a.sim.computeChecksum(),
    b.sim.computeChecksum(),
    'Initial checksum must match even after prior matches'
  );

  let snapAt90 = a.sim.saveState();
  let checksumAt180 = 0;

  for (let f = 0; f < 240; f++) {
    if (f === 90) {
      snapAt90 = a.sim.saveState();
    }
    a.sim.tickWithInputs(p0[f], p1[f]);
    b.sim.tickWithInputs(p0[f], p1[f]);
    assert.equal(
      a.sim.computeChecksum(),
      b.sim.computeChecksum(),
      `Dual simulation parity mismatch at frame ${f + 1}`
    );
    if (f + 1 === 180) {
      checksumAt180 = a.sim.computeChecksum();
    }
  }

  // Verify real combat actually happened (HP changed / actions executed)
  assert.ok(
    a.sim.fighters[0].hp < a.sim.fighters[0].def.maxHp ||
      a.sim.fighters[1].hp < a.sim.fighters[1].def.maxHp,
    'Scripted inputs must produce actual combat interactions'
  );

  // Roll back `a` to frame 90 and re-simulate frames 90..179
  a.sim.loadState(snapAt90);
  assert.equal(a.sim.simTick, 90);
  a.sim.suppressPresentation = true;
  for (let f = 90; f < 180; f++) {
    a.sim.tickWithInputs(p0[f], p1[f]);
  }
  a.sim.suppressPresentation = false;

  assert.equal(
    a.sim.computeChecksum(),
    checksumAt180,
    'Snapshot restore + re-simulation must be 100% bit-exact'
  );
  console.log(
    `[PASS] 2. Deterministic snapshot/restore parity (240 frames, HP: ${a.sim.fighters[0].hp} vs ${a.sim.fighters[1].hp})`
  );
}

function testRollbackConvergenceUnderNetworkChaos(): void {
  const TOTAL_STEPS = 320;
  const INPUT_DELAY = 2;
  const [scriptP0, scriptP1] = generateScriptedMatchInputs(TOTAL_STEPS + 20, 998877);
  const rng = mulberry32(424242);

  // Ground-truth lockstep reference simulation (with exact same inputDelay pre-seed)
  const truth = createOnlineTestSim('qiyan_mecha', 'shanghai_salaryman');
  const peer0 = createOnlineTestSim('qiyan_mecha', 'shanghai_salaryman');
  const peer1 = createOnlineTestSim('qiyan_mecha', 'shanghai_salaryman');

  interface InFlightPacket {
    deliverAtStep: number;
    toSlot: 0 | 1;
    bundle: IncomingInputBundle;
  }
  const inFlight: InFlightPacket[] = [];
  let currentNetworkTick = 0;
  let desyncs = 0;
  let droppedPackets = 0;

  const schedulePacket = (
    fromSlot: 0 | 1,
    bundle: Omit<IncomingInputBundle, 'fromSlot'>
  ) => {
    // Simulate 15% random packet drop (redundant sliding window must seamlessly recover!)
    if (rng() < 0.15) {
      droppedPackets++;
      return;
    }
    // Simulate 2..5 ticks one-way latency (33ms..83ms one-way => 66ms..166ms RTT with jitter!)
    const latencyTicks = 2 + Math.floor(rng() * 4);
    inFlight.push({
      deliverAtStep: currentNetworkTick + latencyTicks,
      toSlot: fromSlot === 0 ? 1 : 0,
      bundle: { ...bundle, fromSlot },
    });
  };

  const rb0 = new RollbackEngine(peer0.sim, {
    onSendInput: (b) => schedulePacket(0, b),
    onDesync: () => {
      desyncs++;
    },
  });
  const rb1 = new RollbackEngine(peer1.sim, {
    onSendInput: (b) => schedulePacket(1, b),
    onDesync: () => {
      desyncs++;
    },
  });

  rb0.startMatch(1, 0, INPUT_DELAY);
  rb1.startMatch(1, 1, INPUT_DELAY);

  let p0Idx = 0;
  let p1Idx = 0;
  const actualP0Inputs: number[] = Array(INPUT_DELAY).fill(NEUTRAL_PACKED_INPUT);
  const actualP1Inputs: number[] = Array(INPUT_DELAY).fill(NEUTRAL_PACKED_INPUT);

  for (currentNetworkTick = 0; currentNetworkTick < TOTAL_STEPS; currentNetworkTick++) {
    // Deliver packets scheduled for this tick
    for (let i = inFlight.length - 1; i >= 0; i--) {
      if (inFlight[i].deliverAtStep <= currentNetworkTick) {
        const pkt = inFlight.splice(i, 1)[0];
        if (pkt.toSlot === 0) rb0.receivePeerInput(pkt.bundle);
        else rb1.receivePeerInput(pkt.bundle);
      }
    }

    const r0 = rb0.step(scriptP0[p0Idx]);
    if (r0.advanced) {
      actualP0Inputs.push(scriptP0[p0Idx]);
      p0Idx++;
    }

    const r1 = rb1.step(scriptP1[p1Idx]);
    if (r1.advanced) {
      actualP1Inputs.push(scriptP1[p1Idx]);
      p1Idx++;
    }
  }

  // Drain all remaining in-flight packets and flush rollbacks
  for (const pkt of inFlight) {
    if (pkt.toSlot === 0) rb0.receivePeerInput(pkt.bundle);
    else rb1.receivePeerInput(pkt.bundle);
  }
  rb0.flushRollback();
  rb1.flushRollback();

  const d0 = rb0.getDiagnostics();
  const d1 = rb1.getDiagnostics();

  assert.equal(desyncs, 0, 'Zero desyncs allowed under rollback + packet loss + jitter');
  assert.ok(
    d0.rollbackCount > 0 || d1.rollbackCount > 0,
    'Test must actually exercise rollback paths'
  );

  // Run ground-truth simulation on the exact committed input stream up to common confirmed frame
  const commonConfirmed = Math.min(d0.confirmedFrame, d1.confirmedFrame);
  assert.ok(commonConfirmed >= 150, `Expected >=150 confirmed frames, got ${commonConfirmed}`);

  for (let f = 0; f < commonConfirmed; f++) {
    truth.sim.tickWithInputs(actualP0Inputs[f], actualP1Inputs[f]);
    const simFrame = f + 1;
    if (simFrame % CHECKSUM_INTERVAL_FRAMES === 0) {
      const truthHash = truth.sim.computeChecksum();
      const h0 = rb0.getConfirmedChecksum(simFrame);
      const h1 = rb1.getConfirmedChecksum(simFrame);
      assert.equal(h0, truthHash, `P0 checksum mismatch vs ground truth at frame ${simFrame}`);
      assert.equal(h1, truthHash, `P1 checksum mismatch vs ground truth at frame ${simFrame}`);
    }
  }

  console.log(
    `[PASS] 3. Rollback convergence under 66-166ms jitter & 15% packet loss ` +
      `(confirmed=${commonConfirmed}f, dropped=${droppedPackets}, RB P1=${d0.rollbackCount}[max ${d0.maxRollbackDepth}f], P2=${d1.rollbackCount}[max ${d1.maxRollbackDepth}f])`
  );
}

class TestWsClient {
  public readonly ws: WebSocket;
  public readonly history: string[] = [];
  private readonly queue: ServerMessage[] = [];
  private readonly waiters: Array<(msg: ServerMessage) => void> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const parsed = JSON.parse(String(ev.data)) as ServerMessage;
      this.history.push(
        parsed.type === 'room_state'
          ? `room_state(${parsed.room.phase},p0r=${parsed.room.players[0]?.ready},p1r=${parsed.room.players[1]?.ready})`
          : parsed.type === 'error'
          ? `error(${parsed.code}:${parsed.message})`
          : parsed.type
      );
      const waiter = this.waiters.shift();
      if (waiter) waiter(parsed);
      else this.queue.push(parsed);
    });
  }

  public static async connect(url: string): Promise<TestWsClient> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', (e) => reject(e), { once: true });
    });
    return new TestWsClient(ws);
  }

  public send(msg: Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  public async waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs = 3000
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      // Always check already-buffered messages on every iteration!
      const idx = this.queue.findIndex(
        (m) =>
          m.type === type &&
          (!predicate || predicate(m as Extract<ServerMessage, { type: T }>))
      );
      if (idx !== -1) {
        return this.queue.splice(idx, 1)[0] as Extract<ServerMessage, { type: T }>;
      }

      const remaining = Math.max(10, deadline - Date.now());
      const msg = await new Promise<ServerMessage>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            reject(
              new Error(
                `Timeout waiting for message type "${type}"; history=[${this.history.join(', ')}]`
              )
            ),
          remaining
        );
        this.waiters.push((m) => {
          clearTimeout(timer);
          resolve(m);
        });
      });
      if (
        msg.type === type &&
        (!predicate || predicate(msg as Extract<ServerMessage, { type: T }>))
      ) {
        return msg as Extract<ServerMessage, { type: T }>;
      }
    }
    throw new Error(
      `Timeout waiting for message type "${type}"; history=[${this.history.join(', ')}]`
    );
  }

  public close(): void {
    this.ws.close();
  }
}

async function testEndToEndWebSocketServer(): Promise<void> {
  const srv = await startGameServer({ port: 0, host: '127.0.0.1', distDir: null, quiet: true });

  try {
    // 1. Health check endpoint
    const healthRes = await fetch(`http://127.0.0.1:${srv.port}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; protocolVersion: number };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.protocolVersion, PROTOCOL_VERSION);

    // 2. Connect P1 & P2 and complete handshake
    const c1 = await TestWsClient.connect(srv.wsUrl);
    const c2 = await TestWsClient.connect(srv.wsUrl);

    c1.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '冷锋玩家' });
    c2.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '小梅玩家' });
    const w1 = await c1.waitFor('welcome');
    const w2 = await c2.waitFor('welcome');
    assert.ok(w1.playerId.length >= 8);
    assert.notEqual(w1.playerId, w2.playerId);

    // 3. Create Room -> Join Room -> Loadout Sync -> Ready -> Match Start
    c1.send({
      type: 'create_room',
      fighterId: 'tarot_mystic',
      scrollId: 'earth_slam',
      inputDelay: 2,
    });
    const r1 = await c1.waitFor('room_state');
    assert.equal(r1.yourSlot, 0);
    assert.equal(r1.room.phase, 'waiting');
    const roomCode = r1.room.roomCode;
    assert.equal(roomCode.length, 6);

    c2.send({
      type: 'join_room',
      roomCode,
      fighterId: 'shawshank_citrus',
      scrollId: 'super_armor',
    });
    const r2Joined = await c2.waitFor('room_state');
    const r1Joined = await c1.waitFor('room_state');
    assert.equal(r2Joined.yourSlot, 1);
    assert.equal(r2Joined.room.phase, 'select');
    assert.equal(r1Joined.room.players[1]?.nickname, '小梅玩家');

    // Both ready -> synchronized match_start
    c1.send({ type: 'set_ready', ready: true });
    c2.send({ type: 'set_ready', ready: true });
    const ms1 = await c1.waitFor('match_start');
    const ms2 = await c2.waitFor('match_start');
    assert.equal(ms1.matchId, 1);
    assert.equal(ms2.matchId, 1);
    assert.equal(ms1.p1FighterId, 'tarot_mystic');
    assert.equal(ms1.p2FighterId, 'shawshank_citrus');

    // 4. Input bundle relay + server-side desync detection check
    const sampleIn = packFrameInput({
      qx: 127,
      qy: 0,
      heldMask: BUTTON_BITS.attack,
      pulseMask: BUTTON_BITS.attack,
    });
    c1.send({
      type: 'input_bundle',
      matchId: 1,
      startFrame: 0,
      inputs: [sampleIn, sampleIn],
      ackFrame: -1,
      checksumFrame: 30,
      checksum: 0x11223344,
    });
    const peerIn = await c2.waitFor('peer_input');
    assert.equal(peerIn.fromSlot, 0);
    assert.deepEqual(peerIn.inputs, [sampleIn, sampleIn]);

    // Inject intentional mismatch from P2 -> server must detect and broadcast desync_detected
    c2.send({
      type: 'input_bundle',
      matchId: 1,
      startFrame: 0,
      inputs: [NEUTRAL_PACKED_INPUT],
      ackFrame: 1,
      checksumFrame: 30,
      checksum: 0xdeadbeef,
    });
    const desync1 = await c1.waitFor('desync_detected');
    const desync2 = await c2.waitFor('desync_detected');
    assert.equal(desync1.frame, 30);
    assert.equal(desync1.p1Checksum, 0x11223344);
    assert.equal(desync2.p2Checksum, 0xdeadbeef);

    // 5. Match over + mutual rematch -> matchId 2
    c1.send({ type: 'match_over', matchId: 1, winnerSlot: 0, frame: 180, checksum: 12345 });
    await c1.waitFor('room_state', (m) => m.room.phase === 'finished');
    await c2.waitFor('room_state', (m) => m.room.phase === 'finished');

    c1.send({ type: 'request_rematch', rematch: true });
    c2.send({ type: 'request_rematch', rematch: true });
    const rematchStart1 = await c1.waitFor('match_start', (m) => m.matchId === 2);
    const rematchStart2 = await c2.waitFor('match_start', (m) => m.matchId === 2);
    assert.equal(rematchStart1.matchId, 2);
    assert.equal(rematchStart2.matchId, 2);

    // 6. Disconnect grace window + seamless reconnect with same playerId
    c2.close();
    const discNotice = await c1.waitFor('peer_disconnected');
    assert.equal(discNotice.slot, 1);

    const c2Reconnect = await TestWsClient.connect(srv.wsUrl);
    c2Reconnect.send({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      nickname: '小梅重连',
      playerId: w2.playerId,
    });
    const reconNotice = await c1.waitFor('peer_reconnected');
    assert.equal(reconNotice.slot, 1);
    const reconRoom = await c2Reconnect.waitFor('room_state');
    assert.equal(reconRoom.room.roomCode, roomCode);
    assert.equal(reconRoom.yourSlot, 1);

    // 7. Quick Match pairing with two fresh clients
    const q1 = await TestWsClient.connect(srv.wsUrl);
    const q2 = await TestWsClient.connect(srv.wsUrl);
    q1.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '路人甲' });
    q2.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '路人乙' });
    await q1.waitFor('welcome');
    await q2.waitFor('welcome');

    q1.send({ type: 'quick_match', fighterId: 'drill_breaker', scrollId: 'chakra_charge' });
    const qs1 = await q1.waitFor('queue_status');
    assert.equal(qs1.inQueue, true);
    assert.equal(qs1.queueSize, 1);

    q2.send({ type: 'quick_match', fighterId: 'canele_duelist', scrollId: 'earth_slam' });
    const matched1 = await q1.waitFor('room_state');
    const matched2 = await q2.waitFor('room_state');
    assert.equal(matched1.room.roomCode, matched2.room.roomCode);
    assert.equal(matched1.room.phase, 'select');
    assert.equal(matched1.yourSlot, 0);
    assert.equal(matched2.yourSlot, 1);

    c1.close();
    c2Reconnect.close();
    q1.close();
    q2.close();

    console.log('[PASS] 4. End-to-end WebSocket server (room, relay, desync, rematch, reconnect, quick match)');
  } finally {
    await srv.close();
  }
}

function testKofGauntletSimulationAndRollback(): void {
  const input = new InputManager();
  // Cross-side duplicates allowed (both P1 & P2 pick shawshank_citrus & canele_duelist),
  // while each player's own 3-fighter team must be distinct!
  const p1Team = ['shawshank_citrus', 'drill_breaker', 'tarot_mystic'];
  const p2Team = ['shawshank_citrus', 'canele_duelist', 'tarot_mystic'];

  // Verify BattleSimulation also deduplicates if duplicate single-side IDs are passed directly
  const dedupeCheck = new BattleSimulation(new InputManager(), {
    mode: 'online',
    matchFormat: 'kof',
    p1FighterId: 'shawshank_citrus',
    p2FighterId: 'shawshank_citrus',
    p1Team: ['shawshank_citrus', 'shawshank_citrus', 'shawshank_citrus'],
    p2Team: ['tarot_mystic', 'tarot_mystic', 'canele_duelist'],
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
    aiDifficulty: 'normal',
  });
  assert.equal(
    new Set(dedupeCheck.teamRosters[0]).size,
    3,
    'Single-side KOF team must never contain duplicates'
  );
  assert.equal(
    new Set(dedupeCheck.teamRosters[1]).size,
    3,
    'Single-side KOF team must never contain duplicates'
  );

  const sim = new BattleSimulation(input, {
    mode: 'online',
    matchFormat: 'kof',
    p1FighterId: p1Team[0],
    p2FighterId: p2Team[0],
    p1Team,
    p2Team,
    p1Scroll: 'earth_slam',
    p2Scroll: 'super_armor',
    aiDifficulty: 'normal',
  });

  assert.equal(sim.matchFormat, 'kof');
  assert.deepEqual(sim.teamRosters[0], p1Team);
  assert.deepEqual(sim.teamRosters[1], p2Team);
  assert.deepEqual(sim.teamEliminated, [0, 0]);
  assert.equal(sim.kofRoundNumber, 1);
  assert.equal(sim.fighters[0].def.id, 'shawshank_citrus');
  assert.equal(sim.fighters[1].def.id, 'shawshank_citrus');

  // Position fighters face-to-face for deterministic melee KO of P2's 1st fighter
  sim.fighters[0].pos.x = 700;
  sim.fighters[0].pos.y = 500;
  sim.fighters[0].facing = 1;
  sim.fighters[0].hp = 600;
  sim.fighters[0].trailHp = 600;
  sim.fighters[0].chakraDots = 3;

  sim.fighters[1].pos.x = 765;
  sim.fighters[1].pos.y = 500;
  sim.fighters[1].facing = -1;
  sim.fighters[1].hp = 10;
  sim.fighters[1].trailHp = 10;

  const snapPreKo = sim.saveState();
  const recordedInputs: Array<[number, number]> = [];
  const atkPress = packFrameInput({
    qx: 0,
    qy: 0,
    heldMask: BUTTON_BITS.attack,
    pulseMask: BUTTON_BITS.attack,
  });

  // Trigger KO of P2's 1st fighter via real 1A attack
  for (let i = 0; i < 20; i++) {
    const p0In = i === 0 ? atkPress : NEUTRAL_PACKED_INPUT;
    recordedInputs.push([p0In, NEUTRAL_PACKED_INPUT]);
    sim.tickWithInputs(p0In, NEUTRAL_PACKED_INPUT);
    if (sim.kofPhase === 'ko_pause') break;
  }

  assert.equal(sim.kofPhase, 'ko_pause', 'First KO in KOF must enter ko_pause, not end match');
  assert.equal(sim.roundOver, false, 'Match must stay alive while P2 still has 2 fighters left');
  assert.deepEqual(sim.teamEliminated, [0, 1]);
  const expectedHeal = Math.round(sim.fighters[0].def.maxHp * KOF_VICTORY_HEAL_RATIO);
  assert.equal(sim.kofPendingNext?.winnerSlot, 0);
  assert.equal(sim.kofPendingNext?.healAmount, expectedHeal);

  // Advance across the entire ko_pause + round_intro transition into Round 2 fighting!
  const transitionTicks = KOF_KO_PAUSE_FRAMES + KOF_ROUND_INTRO_FRAMES + 4;
  for (let i = 0; i < transitionTicks; i++) {
    recordedInputs.push([NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT]);
    sim.tickWithInputs(NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
    if (sim.kofRoundNumber === 2 && sim.kofPhase === 'fighting') break;
  }

  assert.equal(sim.kofRoundNumber, 2);
  assert.equal(sim.kofPhase, 'fighting');
  assert.equal(sim.fighters[0].def.id, 'shawshank_citrus', 'P1 winner must stay on stage');
  assert.equal(sim.fighters[0].hp, 600 + expectedHeal, 'Winner keeps remaining HP + 15% KOF heal');
  assert.equal(sim.fighters[0].chakraDots, 3, 'Winner carries over chakra dots across rounds');
  assert.equal(sim.fighters[1].def.id, 'canele_duelist', 'P2 must advance to 2nd fighter');
  assert.equal(sim.fighters[1].hp, sim.fighters[1].def.maxHp, 'Challenger enters at full HP');
  assert.equal(sim.roundTimerFrames, 60 * 60, 'Round timer resets to 60s');

  const checksumRound2Fighting = sim.computeChecksum();

  // Rollback across the KO + fighter-swap boundary and verify bit-exact determinism!
  sim.loadState(snapPreKo);
  assert.equal(sim.kofRoundNumber, 1);
  assert.equal(sim.fighters[1].def.id, 'shawshank_citrus');
  sim.suppressPresentation = true;
  for (const [p0In, p1In] of recordedInputs) {
    sim.tickWithInputs(p0In, p1In);
  }
  sim.suppressPresentation = false;
  assert.equal(
    sim.computeChecksum(),
    checksumRound2Fighting,
    'Rollback across KOF KO + fighter swap must be 100% bit-exact'
  );

  // Round 2: P2 (canele_duelist) eliminates P1's 1st fighter -> P1 sends 2nd fighter (drill_breaker)!
  sim.fighters[0].pos.x = 700;
  sim.fighters[0].pos.y = 500;
  sim.fighters[0].hp = 10;
  sim.fighters[1].pos.x = 765;
  sim.fighters[1].pos.y = 500;
  sim.fighters[1].facing = -1;
  sim.fighters[1].hp = 720;

  for (let i = 0; i < 20; i++) {
    sim.tickWithInputs(NEUTRAL_PACKED_INPUT, i === 0 ? atkPress : NEUTRAL_PACKED_INPUT);
    if (sim.kofPhase === 'ko_pause') break;
  }
  assert.equal(sim.roundOver, false);
  assert.deepEqual(sim.teamEliminated, [1, 1]);

  for (let i = 0; i < transitionTicks; i++) {
    sim.tickWithInputs(NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
    if (sim.kofRoundNumber === 3 && sim.kofPhase === 'fighting') break;
  }
  assert.equal(sim.kofRoundNumber, 3);
  assert.equal(sim.fighters[0].def.id, 'drill_breaker', 'P1 2nd fighter enters');
  assert.equal(sim.fighters[0].hp, sim.fighters[0].def.maxHp, 'P1 2nd fighter enters fresh at full HP');
  assert.equal(sim.fighters[1].def.id, 'canele_duelist', 'P2 winner stays on stage');

  // Round 3: P1 eliminates P2's 2nd fighter -> P2 sends 3rd fighter (tarot_mystic)
  sim.fighters[0].pos.x = 700;
  sim.fighters[0].pos.y = 500;
  sim.fighters[0].facing = 1;
  sim.fighters[1].pos.x = 765;
  sim.fighters[1].pos.y = 500;
  sim.fighters[1].hp = 10;
  for (let i = 0; i < 20; i++) {
    sim.tickWithInputs(i === 0 ? atkPress : NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
    if (sim.kofPhase === 'ko_pause') break;
  }
  assert.deepEqual(sim.teamEliminated, [1, 2]);
  assert.equal(sim.roundOver, false);

  for (let i = 0; i < transitionTicks; i++) {
    sim.tickWithInputs(NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
    if (sim.kofRoundNumber === 4 && sim.kofPhase === 'fighting') break;
  }
  assert.equal(sim.kofRoundNumber, 4);
  assert.equal(sim.fighters[1].def.id, 'tarot_mystic');

  // Round 4: P1 eliminates P2's 3rd (last) fighter -> Match officially ends, P1 wins with 2/3 left!
  sim.fighters[0].pos.x = 700;
  sim.fighters[0].pos.y = 500;
  sim.fighters[0].facing = 1;
  sim.fighters[1].pos.x = 765;
  sim.fighters[1].pos.y = 500;
  sim.fighters[1].hp = 10;
  for (let i = 0; i < 20; i++) {
    sim.tickWithInputs(i === 0 ? atkPress : NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
    if (sim.roundOver) break;
  }
  assert.equal(sim.roundOver, true, 'Defeating 3rd fighter must end KOF match');
  assert.equal(sim.winnerSlot, 0);
  assert.deepEqual(sim.teamEliminated, [1, 3]);
  assert.equal(sim.lastKoEvent?.isKofFinal, true);
  assert.equal(sim.lastKoEvent?.remainingTeamCount, 2);

  // Verify KOF Time-Over Draw advances both teams and ends in draw on final fighter
  sim.restartMatch();
  assert.equal(sim.kofRoundNumber, 1);
  assert.deepEqual(sim.teamEliminated, [0, 0]);
  sim.roundTimerFrames = 1;
  sim.tickWithInputs(NEUTRAL_PACKED_INPUT, NEUTRAL_PACKED_INPUT);
  assert.equal(sim.roundOver, false);
  assert.deepEqual(sim.teamEliminated, [1, 1], 'Time-over draw eliminates both current fighters');
  assert.equal(sim.kofPhase, 'ko_pause');

  console.log('[PASS] 5. KOF 3v3 gauntlet simulation, unique-per-side rule, HP/chakra carryover & cross-round rollback parity');
}

async function testEndToEndKofServer(): Promise<void> {
  const srv = await startGameServer({ port: 0, host: '127.0.0.1', distDir: null, quiet: true });

  try {
    const c1 = await TestWsClient.connect(srv.wsUrl);
    const c2 = await TestWsClient.connect(srv.wsUrl);
    c1.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '拳皇一号' });
    c2.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: '拳皇二号' });
    await c1.waitFor('welcome');
    await c2.waitFor('welcome');

    // Identical 3-fighter teams across P1 & P2 (cross-side duplicates allowed),
    // but each player's own 3 picks must be unique!
    const p1Team = ['shawshank_citrus', 'drill_breaker', 'tarot_mystic'];
    const p2Team = ['shawshank_citrus', 'drill_breaker', 'tarot_mystic'];

    // Also verify server deduplicates if single-side duplicates are sent on create_room
    c1.send({
      type: 'create_room',
      matchFormat: 'kof',
      fighterId: 'shawshank_citrus',
      teamFighterIds: ['shawshank_citrus', 'shawshank_citrus', 'tarot_mystic'],
      scrollId: 'earth_slam',
      inputDelay: 2,
    });
    const r1 = await c1.waitFor('room_state');
    assert.equal(r1.room.matchFormat, 'kof');
    assert.equal(
      new Set(r1.room.players[0]?.teamFighterIds).size,
      3,
      'Server must guarantee 3 distinct fighters per side on create_room'
    );

    // Update P1 to valid 3 distinct fighters
    c1.send({
      type: 'update_loadout',
      fighterId: p1Team[0],
      teamFighterIds: p1Team,
      scrollId: 'earth_slam',
    });
    const r1Clean = await c1.waitFor(
      'room_state',
      (m) => m.room.players[0]?.teamFighterIds[1] === 'drill_breaker'
    );
    assert.deepEqual(r1Clean.room.players[0]?.teamFighterIds, p1Team);

    // Join P2 with the exact same 3 distinct fighters as P1 (cross-side mirror allowed!)
    c2.send({
      type: 'join_room',
      roomCode: r1.room.roomCode,
      fighterId: p2Team[0],
      teamFighterIds: p2Team,
      scrollId: 'super_armor',
    });
    const r2Joined = await c2.waitFor('room_state');
    await c1.waitFor('room_state');
    assert.equal(r2Joined.room.matchFormat, 'kof');
    assert.deepEqual(r2Joined.room.players[0]?.teamFighterIds, p1Team);
    assert.deepEqual(r2Joined.room.players[1]?.teamFighterIds, p2Team);

    // Server must reject single-side duplicate loadout updates in KOF mode!
    c2.send({
      type: 'update_loadout',
      fighterId: 'shawshank_citrus',
      teamFighterIds: ['shawshank_citrus', 'shawshank_citrus', 'tarot_mystic'],
      scrollId: 'super_armor',
    });
    const dupErr = await c2.waitFor('error', (m) => m.code === 'DUPLICATE_TEAM_FIGHTER');
    assert.equal(dupErr.code, 'DUPLICATE_TEAM_FIGHTER');

    // Host toggles format -> ready resets -> toggles back to KOF
    c2.send({ type: 'set_ready', ready: true });
    await c2.waitFor('room_state', (m) => m.room.players[1]?.ready === true);
    await c1.waitFor('room_state', (m) => m.room.players[1]?.ready === true);

    c1.send({
      type: 'update_loadout',
      fighterId: p1Team[0],
      teamFighterIds: p1Team,
      scrollId: 'earth_slam',
      matchFormat: 'single',
    });
    const switchedSingle = await c2.waitFor('room_state', (m) => m.room.matchFormat === 'single');
    await c1.waitFor('room_state', (m) => m.room.matchFormat === 'single');
    assert.equal(switchedSingle.room.players[1]?.ready, false, 'Switching room format must reset ready');

    const p1Reordered = ['tarot_mystic', 'shawshank_citrus', 'drill_breaker'];
    c1.send({
      type: 'update_loadout',
      fighterId: p1Reordered[0],
      teamFighterIds: p1Reordered,
      scrollId: 'earth_slam',
      matchFormat: 'kof',
    });
    await c1.waitFor('room_state', (m) => m.room.matchFormat === 'kof');
    await c2.waitFor('room_state', (m) => m.room.matchFormat === 'kof');

    c1.send({ type: 'set_ready', ready: true });
    c2.send({ type: 'set_ready', ready: true });
    const ms1 = await c1.waitFor('match_start');
    const ms2 = await c2.waitFor('match_start');
    assert.equal(ms1.matchFormat, 'kof');
    assert.equal(ms2.matchFormat, 'kof');
    assert.deepEqual(ms1.p1TeamFighterIds, p1Reordered);
    assert.deepEqual(ms1.p2TeamFighterIds, p2Team);
    assert.equal(ms1.p1FighterId, 'tarot_mystic');
    assert.equal(ms1.p2FighterId, 'shawshank_citrus');

    // Verify Quick Match segregates 1v1 queue and KOF queue (and enforces unique-per-side)
    const qSingle1 = await TestWsClient.connect(srv.wsUrl);
    const qKof1 = await TestWsClient.connect(srv.wsUrl);
    const qKof2 = await TestWsClient.connect(srv.wsUrl);
    for (const [idx, c] of [qSingle1, qKof1, qKof2].entries()) {
      c.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, nickname: `队列${idx}` });
      await c.waitFor('welcome');
    }

    qSingle1.send({
      type: 'quick_match',
      matchFormat: 'single',
      fighterId: 'drill_breaker',
      scrollId: 'earth_slam',
    });
    const qsSingle = await qSingle1.waitFor('queue_status');
    assert.equal(qsSingle.inQueue, true);
    assert.equal(qsSingle.matchFormat, 'single');

    qKof1.send({
      type: 'quick_match',
      matchFormat: 'kof',
      fighterId: 'canele_duelist',
      teamFighterIds: ['canele_duelist', 'qiyan_mecha', 'drill_breaker'],
      scrollId: 'chakra_charge',
    });
    const qsKof = await qKof1.waitFor('queue_status');
    assert.equal(qsKof.inQueue, true);
    assert.equal(qsKof.queueSize, 1);
    assert.equal(qsKof.matchFormat, 'kof');

    qKof2.send({
      type: 'quick_match',
      matchFormat: 'kof',
      fighterId: 'canele_duelist',
      teamFighterIds: ['canele_duelist', 'canele_duelist', 'qiyan_mecha'],
      scrollId: 'super_armor',
    });
    const km1 = await qKof1.waitFor('room_state');
    const km2 = await qKof2.waitFor('room_state');
    assert.equal(km1.room.roomCode, km2.room.roomCode);
    assert.equal(km1.room.matchFormat, 'kof');
    assert.deepEqual(km1.room.players[0]?.teamFighterIds, [
      'canele_duelist',
      'qiyan_mecha',
      'drill_breaker',
    ]);
    assert.equal(
      new Set(km1.room.players[1]?.teamFighterIds).size,
      3,
      'Quick Match KOF team must be deduplicated to 3 distinct fighters per side'
    );

    c1.close();
    c2.close();
    qSingle1.close();
    qKof1.close();
    qKof2.close();

    console.log('[PASS] 6. End-to-end KOF 3v3 WebSocket server (unique-per-side, cross-side mirror, host format switch, segregated queues)');
  } finally {
    await srv.close();
  }
}

async function main(): Promise<void> {
  testInputCodec();
  testDeterministicSnapshotRestore();
  testRollbackConvergenceUnderNetworkChaos();
  await testEndToEndWebSocketServer();
  testKofGauntletSimulationAndRollback();
  await testEndToEndKofServer();
  console.log('\nALL ONLINE ARCHITECTURE TESTS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
