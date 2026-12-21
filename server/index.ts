import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { handleMarketRequest, startNightlyUpdateScheduler } from './marketApi';

const SERVE_DIST = process.argv.includes('--serve-dist');
const PORT = Number(process.env.MARKET_API_PORT ?? (SERVE_DIST ? 4200 : 3001));
const DIST_DIR = path.resolve(process.cwd(), 'dist', 'geniusstocks', 'browser');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relPath);

  // Prevent directory traversal outside DIST_DIR
  if (!resolved.startsWith(DIST_DIR)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
  } catch {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  try {
    const body = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const handled = await handleMarketRequest(req, res);
  if (handled) return;

  if (SERVE_DIST) {
    await serveStatic(req, res);
    return;
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[geniusstocks-api] listening on http://127.0.0.1:${PORT}${SERVE_DIST ? ' (serving dist + API)' : ''}`
  );
  startNightlyUpdateScheduler();
});
