import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openStore, StoreConflict } from './store.mjs';

const defaultDbPath = fileURLToPath(new URL('../.local/quiz.sqlite', import.meta.url));
const demoCode = 'GT2026';
const minute = 60 * 1000;
const userSession = { name: 'guren_visitor', path: '/api', ttl: 30 * 24 * 60 * minute };
const adminSession = { name: 'guren_admin', path: '/api/admin', ttl: 12 * 60 * minute };
const maximumBatch = 50;
const bodyLimit = 16_384;
const derive = promisify(scrypt);
const methodsWithoutOrigin = new Set(['GET', 'HEAD']);
const loopbackHostnames = new Set(['127.0.0.1', 'localhost', '[::1]']);
const proxyHeaders = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'via'];

class ApiError extends Error {
  constructor(status, message, headers) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function canUsePassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128 && Boolean(password.trim());
}

function originFromHost(host, protocol) {
  if (typeof host !== 'string' || !/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]+)?$/u.test(host)) return null;
  try {
    return new URL(`${protocol}//${host}`);
  } catch {
    return null;
  }
}

function configuredOrigin(value) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error('GUREN_ORIGIN must be an HTTP(S) origin without a path');
  }
  return parsed;
}

function requestContext(req, connection, externalOrigin, allowSetup) {
  const requestOrigin = connection.origin;
  if (!requestOrigin || !['http:', 'https:'].includes(requestOrigin.protocol)) throw new ApiError(400, '请求地址无效。');
  const origin = externalOrigin ?? requestOrigin;
  const fetchSite = req.headers.get('sec-fetch-site');
  const providedOrigin = req.headers.get('origin');
  const shouldVerify = !methodsWithoutOrigin.has(req.method) || providedOrigin !== null;
  if (fetchSite === 'cross-site' || (shouldVerify && origin.origin !== providedOrigin)) {
    throw new ApiError(403, '请从网站页面发起此操作。');
  }

  const localHost = loopbackHostnames.has(requestOrigin.hostname) && loopbackHostnames.has(origin.hostname);
  return {
    address: connection.address,
    secure: origin.protocol === 'https:' || connection.secure === true,
    setupAvailable: allowSetup && connection.directLoopback === true && localHost,
  };
}

function nodeConnection(req, trustLocalProxy) {
  const protocol = req.socket.encrypted === true ? 'https:' : 'http:';
  const peer = req.socket.remoteAddress ?? '';
  const localAddress = peer === '::1' || /^(?:::ffff:)?127(?:\.\d{1,3}){3}$/iu.test(peer);
  const directlyConnected = !proxyHeaders.some((name) => req.headers[name] !== undefined);
  const forwarded = req.headers['x-real-ip'];
  const address = trustLocalProxy && localAddress && typeof forwarded === 'string' && isIP(forwarded)
    ? forwarded
    : peer;

  return { origin: originFromHost(req.headers.host, protocol), address, directLoopback: localAddress && directlyConnected };
}

function readToken(req, { name }) {
  const cookies = req.headers.get('cookie')?.split(';') ?? [];
  const token = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/u.test(token) ? token : null;
}

function cookie(session, token, secure) {
  const lifetime = token ? Math.floor(session.ttl / 1000) : 0;
  const flags = `Path=${session.path}; Max-Age=${lifetime}; HttpOnly; SameSite=Strict`;
  return `${session.name}=${token ?? ''}; ${flags}${secure ? '; Secure' : ''}`;
}

function json(status, data, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

async function readJson(req) {
  const type = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new ApiError(415, '请提交 JSON 请求。');
  if (Number(req.headers.get('content-length')) > bodyLimit) throw new ApiError(413, '请求内容太长。');

  let bytes = 0;
  const chunks = [];
  if (req.body) {
    for await (const chunk of req.body) {
      bytes += chunk.byteLength;
      if (bytes > bodyLimit) throw new ApiError(413, '请求内容太长。');
      chunks.push(chunk);
    }
  }

  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, '请求内容格式有误。');
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new ApiError(400, '请求内容格式有误。');
  return data;
}

function makeRateLimiter(store, scope, windowSize, individualLimit, totalLimit) {
  if (typeof store.checkRate === 'function') {
    return (address, now) => store.checkRate(scope, address, now, windowSize, individualLimit, totalLimit);
  }
  let until = 0;
  let total = 0;
  const attempts = new Map();
  return (address, now) => {
    if (now >= until) {
      until = now + windowSize;
      total = 0;
      attempts.clear();
    }
    const count = attempts.get(address) ?? 0;
    if (count >= individualLimit || total >= totalLimit) return Math.ceil((until - now) / 1000);
    total += 1;
    attempts.set(address, count + 1);
    return 0;
  };
}

async function encodePassword(password) {
  const salt = randomBytes(32);
  const hash = await derive(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function matchesPassword(password, encoded) {
  if (!canUsePassword(password)) return false;
  const [salt, expected] = encoded.split(':').map((item) => Buffer.from(item, 'hex'));
  const hash = await derive(password, salt, expected.length);
  return timingSafeEqual(hash, expected);
}

function parseBatch(data) {
  const hasOrders = Object.hasOwn(data, 'orderIds');
  const hasCount = Object.hasOwn(data, 'count');
  if (hasOrders === hasCount) throw new ApiError(400, '请输入生成数量或一组订单号。');

  if (hasCount) {
    const { count } = data;
    if (!Number.isInteger(count) || count < 1 || count > maximumBatch) throw new ApiError(400, '每批可生成 1–50 个访问码。');
    return Array(count).fill(null);
  }

  const { orderIds } = data;
  if (!Array.isArray(orderIds) || orderIds.length < 1 || orderIds.length > maximumBatch) {
    throw new ApiError(400, '每批可提交 1–50 个订单号。');
  }

  const cleaned = orderIds.map((value) => {
    if (typeof value !== 'string') throw new ApiError(400, '订单号必须是文本。');
    const orderId = value.trim();
    if (orderId.length < 1 || orderId.length > 80 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(orderId)) {
      throw new ApiError(400, '每个订单号须在一行内，长度为 1–80 个字符。');
    }
    return orderId;
  });
  if (new Set(cleaned).size !== cleaned.length) throw new ApiError(409, '这批订单号中有重复项。');
  return cleaned;
}

function createHandler(options) {
  const store = options.store ?? openStore(options.dbPath ?? process.env.GUREN_DB_PATH ?? defaultDbPath);
  const externalOrigin = configuredOrigin(options.origin ?? process.env.GUREN_ORIGIN);
  const allowDemo = options.allowDemo === true;
  const allowSetup = options.allowSetup ?? (!externalOrigin || loopbackHostnames.has(externalOrigin.hostname));
  const adminPassword = options.adminPassword ?? process.env.GUREN_ADMIN_PASSWORD;

  let environmentCredential;
  if (adminPassword) {
    if (!canUsePassword(adminPassword)) throw new Error('GUREN_ADMIN_PASSWORD must be 8–128 characters');
    const salt = store.environmentPasswordSalt();
    environmentCredential = `${salt.toString('hex')}:${scryptSync(adminPassword, salt, 64).toString('hex')}`;
  }

  const checkUserRate = makeRateLimiter(store, 'visitor', 10 * minute, 40, 1000);
  const checkAdminRate = makeRateLimiter(store, 'admin', 15 * minute, 12, 100);
  async function dispatch(req, path, connection) {
    const context = requestContext(req, connection, externalOrigin, allowSetup);
    const method = req.method;
    const now = Date.now();
    const enforceRate = async (check) => {
      const delay = await check(context.address, now);
      if (!delay) return;
      throw new ApiError(429, '尝试次数过多，请稍后再试。', { 'Retry-After': String(delay) });
    };

    if (path === '/api/session' && method === 'GET') {
      const token = readToken(req, userSession);
      return json(200, { authenticated: await store.authenticateUser(token, allowDemo, now) });
    }

    if (path === '/api/session' && method === 'POST') {
      await enforceRate(checkUserRate);
      const data = await readJson(req);
      const code = typeof data.code === 'string' ? data.code.trim().toUpperCase() : '';
      if (!code) throw new ApiError(400, '请输入访问码。');
      if (!/^[A-Z0-9]{6,10}$/u.test(code)) throw new ApiError(401, '访问码无效或已停用，请核对后重试。');
      const token = await store.redeemCode(code, allowDemo && code === demoCode, readToken(req, userSession), now, userSession.ttl);
      if (!token) throw new ApiError(401, '访问码无效或已停用，请核对后重试。');
      return json(200, { authenticated: true }, { 'Set-Cookie': cookie(userSession, token, context.secure) });
    }

    if (!path.startsWith('/api/admin/')) throw new ApiError(404, '找不到这个接口。');
    const adminToken = readToken(req, adminSession);
    const configuredCredential = environmentCredential ?? await store.getAdminPassword();
    if (path === '/api/admin/session' && method === 'GET') {
      return json(200, {
        authenticated: await store.authenticateAdmin(adminToken, configuredCredential, now),
        setupRequired: !configuredCredential && context.setupAvailable,
      });
    }

    if (path === '/api/admin/session' && method === 'DELETE') {
      await store.closeAdminSession(adminToken);
      return json(200, {
        authenticated: false, setupRequired: !configuredCredential && context.setupAvailable,
      }, { 'Set-Cookie': cookie(adminSession, null, context.secure) });
    }

    if (path === '/api/admin/setup' && method === 'POST') {
      if (!context.setupAvailable) throw new ApiError(403, '初次设置只可在运行网站的电脑上完成。');
      if (configuredCredential) throw new ApiError(409, '管理密码已经设置，请直接登录。');
      await enforceRate(checkAdminRate);
      const { password } = await readJson(req);
      if (!canUsePassword(password)) throw new ApiError(400, '管理密码须为 8–128 个字符。');
      const nextCredential = await encodePassword(password);
      if (!(await store.setAdminPassword(nextCredential))) throw new ApiError(409, '管理密码已经设置，请直接登录。');
      const token = await store.startAdminSession(nextCredential, adminToken, now, adminSession.ttl);
      return json(200, { authenticated: true, setupRequired: false }, { 'Set-Cookie': cookie(adminSession, token, context.secure) });
    }

    if (path === '/api/admin/session' && method === 'POST') {
      if (!configuredCredential) {
        throw new ApiError(503, context.setupAvailable ? '请先设置管理密码。' : '后台密码尚未配置，请联系站点管理员。');
      }
      await enforceRate(checkAdminRate);
      const { password } = await readJson(req);
      if (!(await matchesPassword(password, configuredCredential))) throw new ApiError(401, '管理密码有误。');
      const token = await store.startAdminSession(configuredCredential, adminToken, now, adminSession.ttl);
      return json(200, { authenticated: true, setupRequired: false }, { 'Set-Cookie': cookie(adminSession, token, context.secure) });
    }

    if (!(await store.authenticateAdmin(adminToken, configuredCredential, now))) {
      throw new ApiError(401, '请先登录发码后台。');
    }
    if (path === '/api/admin/codes' && method === 'GET') {
      return json(200, { codes: await store.listCodes() });
    }
    if (path === '/api/admin/codes' && method === 'POST') {
      return json(200, { issued: await store.issueCodes(parseBatch(await readJson(req)), now) });
    }

    const action = path.match(/^\/api\/admin\/codes\/([a-f0-9-]{36})\/(disable|reissue)$/u);
    if (action && method === 'POST') {
      const [, id, operation] = action;
      if (operation === 'disable') {
        const code = await store.disableCode(id, now);
        if (!code) throw new ApiError(404, '找不到这个访问码。');
        return json(200, { code });
      }
      const code = await store.reissueCode(id, now);
      if (!code) throw new ApiError(404, '找不到这个访问码。');
      return json(200, { issued: [code] });
    }
    throw new ApiError(404, '找不到这个接口。');
  }

  const handle = async (request, path, connection) => {
    try {
      return await dispatch(request, path, connection);
    } catch (error) {
      if (error instanceof StoreConflict) return json(409, { error: error.message });
      if (error instanceof ApiError) return json(error.status, { error: error.message }, error.headers);
      console.error('Quiz API request failed:', error?.code ?? error?.name);
      return json(500, { error: '服务暂时不可用，请稍后再试。' });
    }
  };
  handle.close = () => store.close?.();
  return handle;
}

export function createFetchApi(options = {}) {
  const handle = createHandler(options);
  const api = (request, connection = {}) => {
    const origin = new URL(request.url);
    const address = typeof connection.address === 'string' && isIP(connection.address) ? connection.address : '';
    return handle(request, origin.pathname, { origin, address, secure: connection.secure });
  };
  api.close = handle.close;
  return api;
}

export function createApi(options = {}) {
  const handle = createHandler(options);
  const trustLocalProxy = options.trustLocalProxy === true;
  const api = (req, res, next) => {
    const path = (req.url ?? '').split('?', 1)[0];
    if (path !== '/api' && !path.startsWith('/api/')) return next();

    const request = { method: req.method, headers: new Headers(req.headers), body: req.iterator({ destroyOnReturn: false }) };
    return handle(request, path, nodeConnection(req, trustLocalProxy)).then(async (response) => {
      const body = await response.text();
      if (res.destroyed || res.headersSent) return;
      req.resume();
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
    });
  };
  api.close = handle.close;
  return api;
}
