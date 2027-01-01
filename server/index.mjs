import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RemoteBoardStore } from '../core/remote-store.mjs';
import { loadAppConfig, saveAppConfig, sanitizeConfigForClient } from '../core/config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 3721);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

let config = await loadAppConfig();
const store = new RemoteBoardStore(config.remote);

const sseClients = new Set();

function broadcast(event, payload = {}) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function serveStatic(res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const target = path.resolve(DIST_DIR, `.${safePath}`);
  if (!target.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const stat = await fs.stat(target);
    const filePath = stat.isDirectory() ? path.join(target, 'index.html') : target;
    const ext = path.extname(filePath).toLowerCase();
    const content = await fs.readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  } catch {
    try {
      const indexHtml = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found. Run `npm run build` first.');
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const { pathname } = url;
  const method = req.method || 'GET';

  try {
    if (pathname === '/api/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write('event: connected\ndata: {}\n\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (pathname === '/api/board' && method === 'GET') {
      const force = url.searchParams.get('refresh') === '1';
      const board = await store.listBoard({ forceRefresh: force });
      return sendJson(res, 200, board);
    }

    if (pathname === '/api/columns' && method === 'POST') {
      const body = await readBody(req);
      const meta = await store.addColumn(body);
      broadcast('board-changed', { action: 'column-added' });
      return sendJson(res, 201, meta);
    }

    if (pathname === '/api/cards' && method === 'POST') {
      const body = await readBody(req);
      const card = await store.createCard(body);
      broadcast('board-changed', { action: 'card-created', id: card.id });
      return sendJson(res, 201, card);
    }

    const cardRawMatch = pathname.match(/^\/api\/cards\/([^/]+)\/raw$/);
    if (cardRawMatch && method === 'GET') {
      const raw = await store.getRawMarkdown(decodeURIComponent(cardRawMatch[1]));
      return sendJson(res, 200, raw);
    }

    const cardMoveMatch = pathname.match(/^\/api\/cards\/([^/]+)\/move$/);
    if (cardMoveMatch && method === 'POST') {
      const body = await readBody(req);
      const board = await store.moveCard(decodeURIComponent(cardMoveMatch[1]), body.column);
      broadcast('board-changed', { action: 'card-moved' });
      return sendJson(res, 200, board);
    }

    const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
    if (cardMatch && method === 'PATCH') {
      const body = await readBody(req);
      const card = await store.updateCard(decodeURIComponent(cardMatch[1]), body);
      broadcast('board-changed', { action: 'card-updated', id: card.id });
      return sendJson(res, 200, card);
    }

    if (cardMatch && method === 'DELETE') {
      const result = await store.deleteCard(decodeURIComponent(cardMatch[1]));
      broadcast('board-changed', { action: 'card-deleted', id: result.id });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/assets' && method === 'POST') {
      const body = await readBody(req);
      const saved = await store.saveAsset(body);
      return sendJson(res, 201, saved);
    }

    const assetMatch = pathname.match(/^\/api\/assets\/([^/]+)$/);
    if (assetMatch && method === 'GET') {
      const asset = await store.readAsset(decodeURIComponent(assetMatch[1]));
      res.writeHead(200, {
        'Content-Type': asset.mimeType,
        'Cache-Control': 'no-store',
      });
      res.end(asset.buffer);
      return;
    }

    if (pathname === '/api/config' && method === 'GET') {
      return sendJson(res, 200, sanitizeConfigForClient(config));
    }

    if (pathname === '/api/config' && method === 'PUT') {
      const body = await readBody(req);
      config = await saveAppConfig(body);
      store.configure(config.remote);
      broadcast('board-changed', { action: 'config-changed' });
      return sendJson(res, 200, sanitizeConfigForClient(config));
    }

    if (pathname === '/api/remote/test' && method === 'POST') {
      const body = await readBody(req);
      const result = await store.testConnection(body);
      return sendJson(res, 200, result);
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'API route not found' });
    }

    return serveStatic(res, pathname);
  } catch (err) {
    return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => {
  console.log(`MdPin remote server running at http://localhost:${PORT}`);
  console.log(`Mode: Pure Remote (zero local data files)`);
});
