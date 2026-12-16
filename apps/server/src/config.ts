export interface ServerConfig {
  port: number;
  host: string;
  /** Public base URL used in QR codes, e.g. https://swing.example.com. Falls back to the request origin. */
  publicUrl: string | null;
  webDist: string | null;
  databaseUrl: string | null;
  httpsKey: string | null;
  httpsCert: string | null;
  roomIdleMs: number;
  maxRooms: number;
  logLevel: string;
  /** Per-IP limits as [tokens per second, burst]. Defaults protect a public server; tests raise them. */
  limits?: { join: [number, number]; tv: [number, number] };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    publicUrl: env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/$/, '') : null,
    webDist: env.WEB_DIST ?? null,
    databaseUrl: env.DATABASE_URL || null,
    httpsKey: env.HTTPS_KEY_FILE ?? null,
    httpsCert: env.HTTPS_CERT_FILE ?? null,
    roomIdleMs: Number(env.ROOM_IDLE_MINUTES ?? 15) * 60_000,
    maxRooms: Number(env.MAX_ROOMS ?? 500),
    logLevel: env.LOG_LEVEL ?? 'info',
  };
}
