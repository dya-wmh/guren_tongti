import { createReadStream, realpathSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.mjs';

const host = process.env.GUREN_HOST || '127.0.0.1';
const port = Number(process.env.GUREN_PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('Invalid GUREN_PORT');

const builtDirectory = fileURLToPath(new URL('../dist/', import.meta.url));
let staticRoot;
try {
  staticRoot = realpathSync(builtDirectory);
  realpathSync(resolve(staticRoot, 'index.html'));
} catch {
  throw new Error('Run npm run build before starting the production server');
}

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

function insideRoot(target) {
  const path = relative(staticRoot, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function sendText(res, status, message) {
  res.writeHead(status, { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
  return res.end(message);
}

async function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, '请求方法不受支持。');

  let path;
  try {
    path = decodeURIComponent((req.url ?? '').split('?', 1)[0]);
  } catch {
    return sendText(res, 400, '请求地址无效。');
  }
  if (!path.startsWith('/') || /[\\\u0000]/u.test(path) || path.split('/').some((part) => part.startsWith('.'))) {
    return sendText(res, 404, '找不到此页面。');
  }

  if (path === '/' || path === '/admin' || path === '/admin/') path = '/index.html';
  const target = resolve(staticRoot, `.${path}`);
  if (!insideRoot(target)) return sendText(res, 404, '找不到此页面。');

  let file;
  let info;
  try {
    file = await realpath(target);
    if (!insideRoot(file)) return sendText(res, 404, '找不到此页面。');
    info = await stat(file);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return sendText(res, 404, '找不到此页面。');
    throw error;
  }
  if (!info.isFile()) return sendText(res, 404, '找不到此页面。');

  res.writeHead(200, {
    ...securityHeaders,
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Content-Length': info.size,
    'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file);
  stream.on('error', (error) => res.destroy(error));
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const origin = process.env.GUREN_ORIGIN;
const localHost = ['127.0.0.1', 'localhost', '::1'].includes(host);
const trustLocalProxy = process.env.GUREN_TRUST_LOCAL_PROXY === '1';
if (trustLocalProxy && (!localHost || !origin || new URL(origin).protocol !== 'https:')) {
  throw new Error('GUREN_TRUST_LOCAL_PROXY requires a loopback listener and a configured HTTPS origin');
}
const api = createApi({ allowDemo: false, allowSetup: localHost && !origin, trustLocalProxy });
const server = createServer({ headersTimeout: 15_000, requestTimeout: 30_000 }, (req, res) => {
  api(req, res, () => {
    serveStatic(req, res).catch((error) => {
      console.error('Quiz static request failed:', error.code ?? error.name);
      if (res.headersSent) res.destroy();
      else sendText(res, 500, '页面暂时不可用，请稍后再试。');
    });
  });
});

server.listen(port, host, () => {
  const endpoint = host.includes(':') ? `[${host}]` : host;
  console.log(`古人同题 http://${endpoint}:${server.address().port}`);
});
