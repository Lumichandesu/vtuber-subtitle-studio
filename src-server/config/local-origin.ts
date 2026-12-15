/**
 * Which requests the local server answers.
 *
 * Listening on 127.0.0.1 keeps other computers out, but not web pages: any site open in the
 * streamer's browser can send requests to 127.0.0.1, and browsers apply no CORS to WebSockets.
 * Without these checks such a page could read the saved Gemini and OpenAI keys from
 * GET /api/config or the WebSocket's init_state, or change the overlay. Two checks close that:
 *
 * - Host must be a loopback name. A DNS-rebinding page reaches us under its own host name.
 * - Origin, when the client sends one, must be the studio itself: this server's own address,
 *   the Vite dev UI on port 5173, or the Tauri window. Browsers always send Origin on WebSocket
 *   and cross-origin requests; OBS and tools such as curl send none and keep working.
 */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const VITE_DEV_PORT = '5173';
const TAURI_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);

function splitHost(hostHeader: string): { name: string; port: string } {
  const value = hostHeader.trim().toLowerCase();
  const m = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(value);
  if (!m) return { name: '', port: '' };
  return { name: m[1], port: m[2] ?? '' };
}

export function isLoopbackHost(hostHeader: string | null, port: number): boolean {
  if (!hostHeader) return false;
  const { name, port: p } = splitHost(hostHeader);
  return LOOPBACK_HOSTS.has(name) && (p === '' ? port === 80 : p === String(port));
}

export function isStudioOrigin(origin: string | null, port: number): boolean {
  if (origin === null) return true;
  const value = origin.trim().toLowerCase();
  if (TAURI_ORIGINS.has(value)) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' || url.pathname !== '/' || url.username || url.password) return false;
  if (!LOOPBACK_HOSTS.has(url.hostname)) return false;
  return url.port === String(port) || url.port === VITE_DEV_PORT;
}

/** Returns a 403 response for a request the studio must not answer, otherwise undefined. */
export function rejectForeignRequest(request: Request, port: number): Response | undefined {
  if (!isLoopbackHost(request.headers.get('host'), port)) {
    return new Response('Forbidden: unknown host', { status: 403 });
  }
  if (!isStudioOrigin(request.headers.get('origin'), port)) {
    return new Response('Forbidden: unknown origin', { status: 403 });
  }
  return undefined;
}

export function allowedCorsOrigins(port: number): string[] {
  const origins: string[] = [];
  for (const host of ['127.0.0.1', 'localhost']) {
    origins.push(`http://${host}:${port}`, `http://${host}:${VITE_DEV_PORT}`);
  }
  return [...origins, ...TAURI_ORIGINS];
}
