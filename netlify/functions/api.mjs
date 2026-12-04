import { getConnectionString } from '@netlify/database';
import { isIP } from 'node:net';
import postgres from 'postgres';
import { createFetchApi } from '../../server/api.mjs';
import { openPostgresStore } from '../../server/postgres-store.mjs';

export const config = { path: '/api/*' };

let api;

function problem(status, error) {
  return Response.json({ error }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function configuredOrigin() {
  let url;
  try {
    url = new URL(process.env.GUREN_ORIGIN);
  } catch {
    throw new Error('GUREN_ORIGIN is missing or invalid');
  }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('GUREN_ORIGIN must be an HTTPS origin');
  }
  return url.origin;
}

function createApi(origin) {
  const { GUREN_ADMIN_PASSWORD: adminPassword, GUREN_STORE_SECRET: storeSecret } = process.env;
  if (!adminPassword?.trim() || adminPassword.length < 8 || adminPassword.length > 128) {
    throw new Error('GUREN_ADMIN_PASSWORD must contain between 8 and 128 characters');
  }
  if (!storeSecret?.trim() || Buffer.byteLength(storeSecret, 'utf8') < 32) {
    throw new Error('GUREN_STORE_SECRET must contain at least 32 bytes');
  }

  const sql = postgres(getConnectionString(), {
    ssl: 'verify-full',
    max: 4,
    idle_timeout: 20,
    connect_timeout: 8,
    prepare: false,
  });
  const store = openPostgresStore(sql, storeSecret);
  return { origin, handle: createFetchApi({ store, origin, adminPassword, allowSetup: false, allowDemo: false }) };
}

export default async function handleRequest(request, context) {
  if (context.deploy?.context !== 'production') {
    return problem(503, '此预览未启用访问码服务，请使用正式网站。');
  }

  let origin;
  try {
    origin = configuredOrigin();
  } catch {
    console.error('Netlify API needs a valid HTTPS GUREN_ORIGIN.');
    return problem(503, '访问码服务尚未配置，请联系网站管理员。');
  }
  if (new URL(request.url).origin !== origin) {
    return problem(403, '请从网站的正式 HTTPS 地址发起此操作。');
  }
  if (!isIP(context.ip)) {
    return problem(503, '暂时无法验证访问请求，请稍后重试。');
  }

  try {
    api ??= createApi(origin);
    if (api.origin !== origin) throw new Error('GUREN_ORIGIN changed during the function lifetime');
    return await api.handle(request, { address: context.ip, secure: true });
  } catch {
    console.error('Netlify API unavailable. Verify GUREN_ADMIN_PASSWORD, GUREN_STORE_SECRET and Netlify Database.');
    return problem(503, '访问码服务暂时不可用，请稍后重试。');
  }
}
