import fs from 'node:fs';
import http, { type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION } from '../shared/protocol.ts';
import { RoomManager } from './roomManager.ts';
import { WsServer } from './ws.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export interface GameServerOptions {
  port?: number;
  host?: string;
  distDir?: string | null;
  heartbeatMs?: number;
  quiet?: boolean;
}

export interface RunningGameServer {
  httpServer: Server;
  wsServer: WsServer;
  rooms: RoomManager;
  port: number;
  host: string;
  wsUrl: string;
  close: () => Promise<void>;
}

function serveStaticFile(
  reqUrl: string,
  distDir: string,
  res: ServerResponse
): boolean {
  const cleanUrl = reqUrl.split('?')[0];
  let relPath = cleanUrl === '/' ? '/index.html' : cleanUrl;
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    return false;
  }

  const resolvedDist = path.resolve(distDir);
  const candidate = path.resolve(resolvedDist, '.' + relPath);
  if (!candidate.startsWith(resolvedDist)) {
    return false;
  }

  let filePath = candidate;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const indexFallback = path.join(resolvedDist, 'index.html');
    if (cleanUrl.includes('.') || !fs.existsSync(indexFallback)) {
      return false;
    }
    filePath = indexFallback;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

export async function startGameServer(
  options: GameServerOptions = {}
): Promise<RunningGameServer> {
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const port = options.port ?? Number(process.env.PORT ?? 8787);
  const heartbeatMs = options.heartbeatMs ?? 15_000;

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const defaultDist = path.resolve(__dirname, '../dist');
  const distDir =
    options.distDir === undefined
      ? fs.existsSync(path.join(defaultDist, 'index.html'))
        ? defaultDist
        : null
      : options.distDir;

  const rooms = new RoomManager();

  const httpServer = http.createServer((req, res) => {
    const url = req.url || '/';
    const pathname = url.split('?')[0];

    if (pathname === '/health' || pathname === '/api/stats') {
      const payload = JSON.stringify({
        ok: true,
        service: 'ncauu-brawl-online',
        protocolVersion: PROTOCOL_VERSION,
        ...rooms.getStats(),
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(payload);
      return;
    }

    if (distDir && req.method === 'GET') {
      if (serveStaticFile(url, distDir, res)) {
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('NCAUU Brawl Online Relay Server is running. Connect via WebSocket at /ws\n');
  });

  const wsServer = new WsServer(
    httpServer,
    (conn) => {
      rooms.handleConnection(conn);
    },
    { path: '/ws', maxPayloadBytes: 64 * 1024 }
  );

  const heartbeatTimer = setInterval(() => {
    wsServer.heartbeatSweep();
  }, heartbeatMs);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const connectHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const wsUrl = `ws://${connectHost}:${actualPort}/ws`;

  if (!options.quiet) {
    console.log(`[NCAUU Online] Relay server listening on http://${host}:${actualPort}`);
    console.log(`[NCAUU Online] WebSocket endpoint: ${wsUrl}`);
    if (distDir) {
      console.log(`[NCAUU Online] Serving production client from: ${distDir}`);
    }
  }

  return {
    httpServer,
    wsServer,
    rooms,
    port: actualPort,
    host,
    wsUrl,
    close: async () => {
      clearInterval(heartbeatTimer);
      wsServer.closeAll('Server shutting down');
      rooms.dispose();
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    },
  };
}

// Direct CLI execution guard (safe when imported or bundled into tests)
const isMainModule =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'index.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  startGameServer().catch((err) => {
    console.error('[NCAUU Online] Failed to start server:', err);
    process.exit(1);
  });
}
