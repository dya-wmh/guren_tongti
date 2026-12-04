import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createApi, createFetchApi } from './api.mjs';
import { openStore } from './store.mjs';

async function startApi(t, options = {}) {
  const api = createApi({ dbPath: ':memory:', adminPassword: '', ...options });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  return async (method, path, { data, session, headers } = {}) => {
    const requestHeaders = { ...headers };
    if (method !== 'GET' && !Object.hasOwn(requestHeaders, 'origin')) requestHeaders.origin = base;
    if (data) requestHeaders['content-type'] = 'application/json';
    if (session) requestHeaders.cookie = session;
    const response = await fetch(base + path, { method, headers: requestHeaders, body: data && JSON.stringify(data) });
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, body: await response.json(), setCookie, session: setCookie?.split(';')[0] };
  };
}

test('local setup, transactional issue, and revocation through reissue and disable', async (t) => {
  const request = await startApi(t);
  assert.deepEqual((await request('GET', '/api/admin/session')).body, { authenticated: false, setupRequired: true });

  const attackOrigin = { origin: 'https://foreign.invalid' };
  const data = { password: 'local-example-password' };
  assert.equal((await request('POST', '/api/admin/setup', { data, headers: attackOrigin })).status, 403);
  assert.equal((await request('POST', '/api/admin/setup', { data, headers: { forwarded: 'for=203.0.113.1' } })).status, 403);

  const setups = await Promise.all([
    request('POST', '/api/admin/setup', { data }),
    request('POST', '/api/admin/setup', { data }),
  ]);
  assert.deepEqual(setups.map(({ status }) => status).sort(), [200, 409]);
  const setup = setups.find(({ status }) => status === 200);
  assert.match(setup.setCookie, /HttpOnly; SameSite=Strict/);
  const admin = { session: setup.session };
  assert.equal((await request('GET', '/api/admin/codes')).status, 401);
  assert.equal((await request('POST', '/api/admin/codes', { ...admin, data: { count: 51 } })).status, 400);

  const issued = await request('POST', '/api/admin/codes', { ...admin, data: { orderIds: ['ORDER-001'] } });
  const [first] = issued.body.issued;
  assert.equal(issued.status, 200);
  assert.match(first.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/);
  assert.equal(first.orderId, 'ORDER-001');
  const conflicting = await request('POST', '/api/admin/codes', { ...admin, data: { orderIds: ['ORDER-002', 'ORDER-001'] } });
  assert.equal(conflicting.status, 409);

  const list = await request('GET', '/api/admin/codes', admin);
  assert.equal(list.body.codes.length, 1);
  assert.equal(list.body.codes[0].maskedCode, '••••••' + first.code.slice(-4));
  assert.equal(JSON.stringify(list.body).includes(first.code), false);

  const firstUser = await request('POST', '/api/session', { data: { code: '   ' + first.code.toLowerCase() + '  ' } });
  assert.equal(firstUser.status, 200);
  assert.match(firstUser.setCookie, /HttpOnly; SameSite=Strict/);
  assert.deepEqual((await request('GET', '/api/session', firstUser)).body, { authenticated: true });
  assert.ok((await request('GET', '/api/admin/codes', admin)).body.codes[0].lastUsedAt);

  const replacement = await request('POST', `/api/admin/codes/${first.id}/reissue`, admin);
  assert.equal(replacement.status, 200);
  const [second] = replacement.body.issued;
  assert.equal(second.orderId, first.orderId);
  assert.notEqual(second.code, first.code);
  assert.deepEqual((await request('GET', '/api/session', firstUser)).body, { authenticated: false });
  assert.equal((await request('POST', `/api/admin/codes/${first.id}/reissue`, admin)).status, 409);
  assert.equal((await request('POST', '/api/session', { data: { code: first.code } })).status, 401);

  const secondUser = await request('POST', '/api/session', { data: { code: second.code } });
  assert.equal(secondUser.status, 200);
  await request('POST', `/api/admin/codes/${second.id}/disable`, admin);
  assert.deepEqual((await request('GET', '/api/session', secondUser)).body, { authenticated: false });
  assert.equal((await request('POST', '/api/session', { data: { code: second.code } })).status, 401);

  assert.equal((await request('DELETE', '/api/admin/session', admin)).status, 200);
  assert.equal((await request('GET', '/api/admin/codes', admin)).status, 401);
  assert.equal((await request('POST', '/api/admin/session', { data })).status, 200);
});

test('production disables demo and remote setup, and issues secure cookies at a configured HTTPS origin', async (t) => {
  const dev = await startApi(t, { allowDemo: true });
  const production = await startApi(t, { origin: 'https://quiz.example.invalid', adminPassword: 'production-example-password' });
  assert.equal((await dev('POST', '/api/session', { data: { code: 'GT2026' } })).status, 200);

  const headers = { origin: 'https://quiz.example.invalid' };
  assert.equal((await production('POST', '/api/session', { data: { code: 'GT2026' }, headers })).status, 401);
  assert.equal((await production('POST', '/api/admin/setup', { data: { password: 'another-password' }, headers })).status, 403);
  const admin = await production('POST', '/api/admin/session', { data: { password: 'production-example-password' }, headers });
  assert.equal(admin.status, 200);
  assert.match(admin.setCookie, /; Secure$/);
});

test('the opted-in local proxy gives visitors separate redemption limits', async (t) => {
  const origin = 'https://quiz.example.invalid';
  const throughProxy = await startApi(t, { origin, trustLocalProxy: true });
  const direct = await startApi(t, { origin });
  const redeem = (request, visitor) => request('POST', '/api/session', {
    data: { code: 'TESTCODE01' },
    headers: { origin, 'x-real-ip': visitor },
  });

  for (let attempt = 0; attempt < 40; attempt++) {
    assert.equal((await redeem(throughProxy, '192.0.2.10')).status, 401);
    assert.equal((await redeem(direct, '192.0.2.10')).status, 401);
  }
  assert.equal((await redeem(throughProxy, '192.0.2.10')).status, 429);
  assert.equal((await redeem(throughProxy, '192.0.2.11')).status, 401);
  assert.equal((await redeem(direct, '192.0.2.11')).status, 429);
});

test('Fetch API awaits async storage and applies HTTPS and origin rules', async () => {
  const origin = 'https://quiz.example.invalid';
  const password = 'sample-admin-password';
  const syncStore = openStore(':memory:');
  const store = Object.fromEntries(Object.entries(syncStore).map(([name, operation]) => [
    name, name === 'environmentPasswordSalt' ? operation : async (...args) => operation(...args),
  ]));
  const rates = [];
  store.checkRate = async (scope, address, now, window, perVisitor, total) => {
    rates.push({ scope, address, now, window, perVisitor, total });
    return address === '192.0.2.2' ? 18 : 0;
  };
  const api = createFetchApi({ store, origin, adminPassword: password, allowSetup: false });
  const request = (path, method = 'GET', { data, session, headers, address, rawBody } = {}) => {
    const requestHeaders = new Headers(headers);
    if (method !== 'GET' && !requestHeaders.has('origin')) requestHeaders.set('origin', origin);
    if (data || rawBody) requestHeaders.set('content-type', 'application/json');
    if (session) requestHeaders.set('cookie', session);
    return api(new Request(origin + path, {
      method, headers: requestHeaders, body: data ? JSON.stringify(data) : rawBody,
    }), { address: address ?? '192.0.2.1' });
  };
  const token = (response) => response.headers.get('set-cookie').split(';', 1)[0];
  assert.deepEqual(await (await request('/api/admin/session')).json(), { authenticated: false, setupRequired: false });
  assert.equal((await request('/api/admin/setup', 'POST', { data: { password } })).status, 403);
  assert.equal((await request('/api/admin/session', 'POST', { data: { password }, headers: { origin: 'https://foreign.invalid' } })).status, 403);
  assert.equal((await request('/api/session', 'POST', { rawBody: 'a'.repeat(16_385) })).status, 413);

  const login = await request('/api/admin/session', 'POST', { data: { password } });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Secure$/);
  const admin = { session: token(login) };
  const issued = await (await request('/api/admin/codes', 'POST', { ...admin, data: { count: 1 } })).json();
  const [first] = issued.issued;
  const list = await (await request('/api/admin/codes', 'GET', admin)).json();
  assert.equal(list.codes[0].id, first.id);
  assert.equal(JSON.stringify(list).includes(first.code), false);

  const blocked = await request('/api/session', 'POST', { data: { code: first.code }, address: '192.0.2.2' });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('retry-after'), '18');
  assert.ok(rates.find(({ scope, address, window, perVisitor, total }) => (
    scope === 'visitor' && address === '192.0.2.2' && window === 600_000 && perVisitor === 40 && total === 1000
  )));
  const visitor = await request('/api/session', 'POST', { data: { code: first.code } });
  assert.equal(visitor.status, 200);
  const session = { session: token(visitor) };
  assert.deepEqual(await (await request('/api/session', 'GET', session)).json(), { authenticated: true });
  assert.equal((await request(`/api/admin/codes/${first.id}/disable`, 'POST', admin)).status, 200);
  assert.deepEqual(await (await request('/api/session', 'GET', session)).json(), { authenticated: false });
});
