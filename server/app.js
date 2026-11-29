import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError } from './errors.js';
import { availability, cancelBooking, createBooking, getBooking, getConfig } from './service.js';

const PUBLIC_DIR = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};
const MAX_BODY = 16 * 1024;

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new ApiError(413, 'payload_too_large', 'Слишком большой запрос'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolveBody({});
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError(400, 'invalid_json', 'Тело запроса должно быть корректным JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(res, pathname) {
  const rel = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  const file = join(PUBLIC_DIR, rel);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
}

/**
 * @param {{db: import('node:sqlite').DatabaseSync, clock: () => number}} deps
 *   clock() возвращает текущее время ресторана в минутах (см. time.js).
 */
export function createApp({ db, clock }) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    try {
      if (!pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'method_not_allowed', 'Метод не поддерживается');
        return await serveStatic(res, pathname);
      }
      const now = clock();
      const q = Object.fromEntries(url.searchParams);
      let m;

      if (pathname === '/api/config' && req.method === 'GET') {
        return send(res, 200, getConfig(now));
      }
      if (pathname === '/api/availability' && req.method === 'GET') {
        return send(res, 200, availability(db, q, now));
      }
      if (pathname === '/api/bookings' && req.method === 'POST') {
        return send(res, 201, createBooking(db, await readJson(req), now));
      }
      if ((m = pathname.match(/^\/api\/bookings\/([^/]+)$/)) && req.method === 'GET') {
        return send(res, 200, getBooking(db, decodeURIComponent(m[1]), now));
      }
      if ((m = pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/)) && req.method === 'POST') {
        return send(res, 200, cancelBooking(db, decodeURIComponent(m[1]), now));
      }
      throw new ApiError(404, 'not_found', 'Маршрут не найден');
    } catch (err) {
      if (err instanceof ApiError) {
        return send(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
      }
      console.error(err);
      return send(res, 500, { error: { code: 'internal_error', message: 'Внутренняя ошибка сервера' } });
    }
  });
}
