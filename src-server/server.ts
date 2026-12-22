import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import path from 'path';
import fs from 'fs';
import { getAvailablePort, ENV } from './config/env';
import { allowedCorsOrigins, rejectForeignRequest } from './config/local-origin';
import { isSafePath } from './config/safe-path';
import { CONFIG_FILE_PATH, stateStore } from './services/state-store';
import { aiTranslator } from './services/ai-translator';
import { keyStore } from './services/keys';
import { configRoute } from './routes/config.route';
import { websocketRoute } from './routes/websocket.route';
import { PROVIDER_IDS } from './services/engines';

function findDir(candidates: string[]): string | null {
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html': return 'text/html; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.js': return 'application/javascript; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.svg': return 'image/svg+xml';
    case '.ico': return 'image/x-icon';
    case '.woff2': return 'font/woff2';
    case '.woff': return 'font/woff';
    case '.ttf': return 'font/ttf';
    default: return 'application/octet-stream';
  }
}

// Vite names every built asset after its content hash, so a browser may keep it until the next build.
const IMMUTABLE = 'public, max-age=31536000, immutable';

// Bun streams the file from disk instead of copying it into memory first.
function fileResponse(filePath: string, contentType: string, cacheControl = 'no-cache'): Response {
  return new Response(Bun.file(filePath), {
    headers: { 'Content-Type': contentType, 'Cache-Control': cacheControl },
  });
}

/** The first of these files that exists. */
function firstFile(contentType: string, ...files: string[]): Response {
  const found = files.find((p) => fs.existsSync(p));
  return found ? fileResponse(found, contentType) : new Response('Not found', { status: 404 });
}

/** Reads the saved API keys, and moves any that an older version kept in the settings file. */
async function loadKeys() {
  const legacy = stateStore.getLegacyKeys();
  try {
    await keyStore.load(legacy);
    // Saving the settings now leaves the old keys out of the file.
    if (legacy.gemini || legacy.openai) stateStore.saveNow();
  } catch (err) {
    console.warn('[Keys] Could not read the saved API keys:', (err as Error).message);
  }
}

/** Ends the server when the launcher that started it is gone, so it never runs on unseen. */
function stopWithParent() {
  const parent = Number(process.env.VSS_PARENT_PID);
  if (!parent) return;
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      process.exit(0);
    }
  }, 3000).unref();
}

async function bootstrap() {
  // The uninstaller runs this when the user asks to remove their data too.
  if (process.argv.includes('--forget-keys')) {
    for (const id of PROVIDER_IDS) await keyStore.remove(id).catch(() => {});
    process.exit(0);
  }
  const [activePort] = await Promise.all([getAvailablePort(ENV.PORT, 50, stateStore.getLastPort()), loadKeys()]);
  stateStore.setActivePort(activePort);

  const cwd = process.cwd();
  const exeDir = path.dirname(process.execPath);

  // The launcher reads the port from here. An installed program keeps it with its settings.
  const portFolders = process.env.VSS_CONFIG_PATH ? [path.dirname(CONFIG_FILE_PATH)] : [cwd, exeDir];
  for (const folder of portFolders) {
    try {
      fs.writeFileSync(path.join(folder, 'active_port.txt'), String(activePort));
    } catch {}
  }

  const uiCandidates = [
    path.resolve(cwd, 'ui'),
    path.resolve(cwd, 'dist/ui'),
    path.resolve(exeDir, 'ui'),
    path.resolve(exeDir, 'dist/ui'),
    path.resolve(__dirname, 'ui'),
    path.resolve(__dirname, '../dist/ui'),
  ];
  const publicCandidates = [
    path.resolve(cwd, 'public'),
    path.resolve(cwd, 'dist/public'),
    path.resolve(cwd, 'src-server/public'),
    path.resolve(exeDir, 'public'),
    path.resolve(exeDir, 'dist/public'),
    path.resolve(__dirname, 'public'),
    path.resolve(__dirname, '../src-server/public'),
  ];

  const resolvedUiDir = findDir(uiCandidates) || path.resolve(cwd, 'dist/ui');
  const resolvedPublicDir = findDir(publicCandidates) || path.resolve(cwd, 'dist/public');

  const app = new Elysia()
    // Only the studio, its overlay and local tools may talk to this server (see local-origin.ts).
    .onRequest(({ request }) => rejectForeignRequest(request, activePort))
    .use(cors({
      origin: allowedCorsOrigins(activePort),
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }))

    // Health ping endpoint for launcher socket probe
    .get('/ping', () => ({ status: 'ok', port: activePort, time: Date.now() }))

    // The launcher closes the program with this, so settings changed a moment ago are still saved.
    .post('/api/shutdown', () => {
      setTimeout(() => process.exit(0), 50);
      return { success: true };
    })

    // Static OBS overlay endpoint
    .get('/overlay', () => {
      const overlayCandidates = [
        path.join(resolvedPublicDir, 'overlay.html'),
        path.resolve(cwd, 'public/overlay.html'),
        path.resolve(cwd, 'dist/public/overlay.html'),
        path.resolve(cwd, 'src-server/public/overlay.html'),
        path.resolve(exeDir, 'public/overlay.html'),
      ];
      for (const p of overlayCandidates) {
        if (fs.existsSync(p)) {
          return fileResponse(p, 'text/html; charset=utf-8');
        }
      }
      return new Response('Overlay template not found', { status: 404 });
    })

    // Securely Serve UI assets (/assets/*) with Path Traversal Check
    .get('/assets/*', ({ params }) => {
      const assetSubPath = (params as any)['*'];
      const assetPath = path.join(resolvedUiDir, 'assets', assetSubPath);

      if (!isSafePath(path.join(resolvedUiDir, 'assets'), assetPath)) {
        return new Response('Forbidden', { status: 403 });
      }

      if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
        return fileResponse(assetPath, getContentType(assetPath), IMMUTABLE);
      }
      return new Response('Asset not found', { status: 404 });
    })

    .get('/favicon.ico', () => firstFile('image/x-icon', path.join(resolvedUiDir, 'favicon.ico'), path.resolve(cwd, 'public/favicon.ico')))
    .get('/app-icon.svg', () => firstFile('image/svg+xml', path.join(resolvedUiDir, 'app-icon.svg'), path.resolve(cwd, 'public/app-icon.svg')))

    // The studio shows both under "About". Run from source, there are no notices until a build has made them.
    .get('/api/license', () => firstFile('text/plain; charset=utf-8', path.join(exeDir, 'LICENSE.txt'), path.resolve(cwd, 'LICENSE')))
    .get('/api/notices', () => firstFile('text/plain; charset=utf-8', path.join(exeDir, 'THIRD-PARTY-NOTICES.txt'), path.resolve(cwd, 'dist/windows-free/THIRD-PARTY-NOTICES.txt')))

    // Mount REST & WebSocket Routes
    .use(configRoute)
    .use(websocketRoute)

    // Secure SPA Fallback routing
    .get('*', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api') || url.pathname.startsWith('/ws')) {
        return;
      }

      const directFilePath = path.join(resolvedUiDir, url.pathname);
      if (isSafePath(resolvedUiDir, directFilePath) && fs.existsSync(directFilePath) && !fs.statSync(directFilePath).isDirectory()) {
        return fileResponse(directFilePath, getContentType(directFilePath));
      }

      const uiIndexPath = path.join(resolvedUiDir, 'index.html');
      if (fs.existsSync(uiIndexPath)) {
        return fileResponse(uiIndexPath, 'text/html; charset=utf-8');
      }

      return new Response('VTuber AI Subtitle Server Active', { status: 200 });
    });

  // Strict Local Loopback Binding (Secured against remote LAN exploitation)
  app.listen({
    port: activePort,
    hostname: '127.0.0.1',
  });
  // Network warm-up waits until the app answers, so it never slows the start.
  setTimeout(() => aiTranslator.warmUp(), 0);
  process.on('exit', () => stateStore.saveIfPending());
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));
  stopWithParent();

  console.log(`
  VTuber Subtitle Studio
  Studio:      http://127.0.0.1:${activePort}
  OBS overlay: http://127.0.0.1:${activePort}/overlay
  `);

  return app;
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
