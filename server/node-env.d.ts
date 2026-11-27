interface ImportMeta {
  url: string;
}

declare const console: {
  log(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

declare function setTimeout(callback: (...args: unknown[]) => void, ms?: number): number;
declare function clearTimeout(id: number): void;
declare function setInterval(callback: (...args: unknown[]) => void, ms?: number): number;
declare function clearInterval(id: number): void;

declare const process: {
  env: Record<string, string | undefined>;
  argv: string[];
  exit(code?: number): never;
};

declare class Buffer extends Uint8Array {
  static alloc(size: number): Buffer;
  static allocUnsafe(size: number): Buffer;
  static from(str: string, encoding?: string): Buffer;
  static from(arr: Uint8Array | number[]): Buffer;
  static concat(list: readonly Uint8Array[], totalLength?: number): Buffer;
  subarray(begin?: number, end?: number): Buffer;
  readUInt16BE(offset?: number): number;
  readUInt32BE(offset?: number): number;
  writeUInt16BE(value: number, offset?: number): number;
  writeUInt32BE(value: number, offset?: number): number;
  copy(target: Buffer, targetStart?: number, sourceStart?: number, sourceEnd?: number): number;
  toString(encoding?: string): string;
}

declare module 'node:crypto' {
  export interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: 'base64' | 'hex'): string;
  }
  export function createHash(algorithm: string): Hash;
  export function randomBytes(size: number): Buffer;
  const cryptoDefault: {
    createHash: typeof createHash;
    randomBytes: typeof randomBytes;
  };
  export default cryptoDefault;
}

declare module 'node:net' {
  export interface AddressInfo {
    address: string;
    family: string;
    port: number;
  }
  export class Socket {
    remoteAddress?: string;
    destroyed: boolean;
    writable: boolean;
    setNoDelay(noDelay?: boolean): this;
    setKeepAlive(enable?: boolean, initialDelay?: number): this;
    write(chunk: string | Uint8Array): boolean;
    end(): this;
    destroy(): this;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
    on(event: 'close', listener: () => void): this;
    once(event: string, listener: (...args: unknown[]) => void): this;
    emit(event: string, ...args: unknown[]): boolean;
  }
}

declare module 'node:http' {
  import type { AddressInfo, Socket } from 'node:net';
  export interface IncomingMessage {
    url?: string;
    method?: string;
    headers: Record<string, string | string[] | undefined>;
  }
  export interface ServerResponse {
    writeHead(statusCode: number, headers?: Record<string, string>): this;
    end(chunk?: string | Uint8Array): this;
  }
  export class Server {
    listen(port: number, host: string, callback?: () => void): this;
    address(): AddressInfo | string | null;
    close(callback?: () => void): this;
    on(
      event: 'upgrade',
      listener: (req: IncomingMessage, socket: Socket, head: Buffer) => void
    ): this;
    once(event: string, listener: (...args: unknown[]) => void): this;
    removeListener(event: string, listener: (...args: unknown[]) => void): this;
  }
  export function createServer(
    listener: (req: IncomingMessage, res: ServerResponse) => void
  ): Server;
  const httpDefault: {
    createServer: typeof createServer;
  };
  export default httpDefault;
}

declare module 'node:fs' {
  export interface Stats {
    isDirectory(): boolean;
  }
  export interface ReadStream {
    pipe(dest: unknown): void;
  }
  export function existsSync(p: string): boolean;
  export function statSync(p: string): Stats;
  export function createReadStream(p: string): ReadStream;
  const fsDefault: {
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    createReadStream: typeof createReadStream;
  };
  export default fsDefault;
}

declare module 'node:path' {
  export function basename(p: string): string;
  export function dirname(p: string): string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function extname(p: string): string;
  const pathDefault: {
    basename: typeof basename;
    dirname: typeof dirname;
    resolve: typeof resolve;
    join: typeof join;
    extname: typeof extname;
  };
  export default pathDefault;
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string;
}
