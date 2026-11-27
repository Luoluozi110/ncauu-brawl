import crypto from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Socket } from 'node:net';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;

export interface WsServerOptions {
  path?: string;
  maxPayloadBytes?: number;
}

/**
 * Lightweight, zero-dependency RFC 6455 WebSocket connection tuned for low-latency fighting games:
 * - TCP_NODELAY enabled immediately to avoid Nagle buffering on 60Hz input packets.
 * - Full masked frame parsing, fragmented message reassembly, Ping/Pong, and Close handling.
 */
export class WsConnection {
  public readonly id: string;
  public readonly remoteAddress: string;
  public isAlive = true;

  private readonly socket: Socket;
  private readonly maxPayloadBytes: number;
  private buffer: Buffer = Buffer.alloc(0);
  private closed = false;

  // Fragmentation reassembly state
  private fragOpcode: number | null = null;
  private fragChunks: Buffer[] = [];
  private fragTotalBytes = 0;

  public onMessage: ((text: string) => void) | null = null;
  public onClose: ((code: number, reason: string) => void) | null = null;
  public onError: ((err: Error) => void) | null = null;

  constructor(socket: Socket, maxPayloadBytes: number) {
    this.id = crypto.randomBytes(8).toString('hex');
    this.socket = socket;
    this.remoteAddress = socket.remoteAddress || 'unknown';
    this.maxPayloadBytes = maxPayloadBytes;

    // Disable Nagle's algorithm for minimal 60Hz input relay latency
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15_000);

    socket.on('data', (chunk: Buffer) => {
      this.handleData(chunk);
    });
    socket.on('error', (err: Error) => {
      this.onError?.(err);
      this.finalizeClose(1006, err.message);
    });
    socket.on('close', () => {
      this.finalizeClose(1006, 'Socket closed');
    });
  }

  public get isOpen(): boolean {
    return !this.closed && !this.socket.destroyed && this.socket.writable;
  }

  public sendText(text: string): void {
    if (!this.isOpen) return;
    const payload = Buffer.from(text, 'utf8');
    this.writeFrame(0x1, payload);
  }

  public ping(payload?: Buffer): void {
    if (!this.isOpen) return;
    this.writeFrame(0x9, payload ?? Buffer.alloc(0));
  }

  public close(code = 1000, reason = ''): void {
    if (this.closed) return;
    const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 120);
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    if (this.socket.writable) {
      this.writeFrame(0x8, payload);
      this.socket.end();
    }
    this.finalizeClose(code, reason);
  }

  public terminate(): void {
    this.socket.destroy();
    this.finalizeClose(1006, 'Terminated');
  }

  private finalizeClose(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.buffer = Buffer.alloc(0);
    this.fragChunks = [];
    this.fragOpcode = null;
    this.onClose?.(code, reason);
  }

  private writeFrame(opcode: number, payload: Buffer): void {
    const len = payload.length;
    let header: Buffer;

    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(len >>> 0, 6);
    }

    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this.finalizeClose(1006, 'Write failed');
    }
  }

  private handleData(chunk: Buffer): void {
    if (this.closed) return;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      // Reject unknown extensions or unmasked client frames per RFC 6455
      if (rsv !== 0 || !masked) {
        this.close(1002, 'Protocol error');
        return;
      }

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) return;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) return;
        const hi = this.buffer.readUInt32BE(offset);
        const lo = this.buffer.readUInt32BE(offset + 4);
        if (hi > 0) {
          this.close(1009, 'Message too large');
          return;
        }
        payloadLen = lo;
        offset += 8;
      }

      if (payloadLen > this.maxPayloadBytes) {
        this.close(1009, 'Payload exceeds limit');
        return;
      }

      const frameTotal = offset + 4 + payloadLen;
      if (this.buffer.length < frameTotal) return;

      const maskKey = this.buffer.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = this.buffer[offset + i] ^ maskKey[i & 3];
      }

      this.buffer = this.buffer.subarray(frameTotal);
      this.isAlive = true;

      if (!this.dispatchFrame(fin, opcode, payload)) {
        return;
      }
    }
  }

  private dispatchFrame(fin: boolean, opcode: number, payload: Buffer): boolean {
    // Control frames (0x8..0xF) must not be fragmented and <= 125 bytes
    if (opcode >= 0x8) {
      if (!fin || payload.length > 125) {
        this.close(1002, 'Invalid control frame');
        return false;
      }
      if (opcode === 0x8) {
        const closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        const closeReason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        this.close(closeCode, closeReason);
        return false;
      }
      if (opcode === 0x9) {
        // Ping -> reply with Pong carrying exact same payload
        this.writeFrame(0xa, payload);
        return true;
      }
      if (opcode === 0xa) {
        // Pong received
        this.isAlive = true;
        return true;
      }
      this.close(1002, 'Unsupported control opcode');
      return false;
    }

    // Data frames: 0x0 continuation, 0x1 text, 0x2 binary
    if (opcode === 0x1 || opcode === 0x2) {
      if (this.fragOpcode !== null) {
        this.close(1002, 'Unexpected new data frame');
        return false;
      }
      if (fin) {
        if (opcode === 0x1) {
          this.onMessage?.(payload.toString('utf8'));
        }
        return true;
      }
      this.fragOpcode = opcode;
      this.fragChunks = [payload];
      this.fragTotalBytes = payload.length;
      return true;
    }

    if (opcode === 0x0) {
      if (this.fragOpcode === null) {
        this.close(1002, 'Unexpected continuation frame');
        return false;
      }
      this.fragTotalBytes += payload.length;
      if (this.fragTotalBytes > this.maxPayloadBytes) {
        this.close(1009, 'Fragmented message too large');
        return false;
      }
      this.fragChunks.push(payload);
      if (fin) {
        const full = Buffer.concat(this.fragChunks, this.fragTotalBytes);
        const origOpcode = this.fragOpcode;
        this.fragOpcode = null;
        this.fragChunks = [];
        this.fragTotalBytes = 0;
        if (origOpcode === 0x1) {
          this.onMessage?.(full.toString('utf8'));
        }
      }
      return true;
    }

    this.close(1002, 'Unsupported opcode');
    return false;
  }
}

export class WsServer {
  private readonly path: string;
  private readonly maxPayloadBytes: number;
  private readonly connections = new Set<WsConnection>();
  private readonly onConnection: (conn: WsConnection, req: IncomingMessage) => void;

  constructor(
    httpServer: Server,
    onConnection: (conn: WsConnection, req: IncomingMessage) => void,
    options: WsServerOptions = {}
  ) {
    this.path = options.path ?? '/ws';
    this.maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    this.onConnection = onConnection;

    httpServer.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
      this.handleUpgrade(req, socket, head);
    });
  }

  public get clientCount(): number {
    return this.connections.size;
  }

  public heartbeatSweep(): void {
    for (const conn of this.connections) {
      if (!conn.isAlive) {
        conn.terminate();
        continue;
      }
      conn.isAlive = false;
      conn.ping();
    }
  }

  public closeAll(reason = 'Server shutdown'): void {
    for (const conn of this.connections) {
      conn.close(1001, reason);
    }
    this.connections.clear();
  }

  private handleUpgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath !== this.path) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    const version = req.headers['sec-websocket-version'];
    if (upgrade !== 'websocket' || typeof key !== 'string' || version !== '13') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n');

    socket.write(responseHeaders);

    const conn = new WsConnection(socket, this.maxPayloadBytes);
    this.connections.add(conn);

    const origOnClose = () => {
      this.connections.delete(conn);
    };
    socket.once('close', origOnClose);

    this.onConnection(conn, req);

    // Process any bytes that arrived along with the HTTP upgrade packet
    if (head && head.length > 0) {
      socket.emit('data', head);
    }
  }
}
