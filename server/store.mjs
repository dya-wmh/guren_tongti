import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const codeLength = 10;

export class StoreConflict extends Error {}

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA busy_timeout = 4000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS access_codes (
      id TEXT PRIMARY KEY,
      digest TEXT NOT NULL UNIQUE,
      masked_code TEXT NOT NULL,
      order_id TEXT,
      created_at INTEGER NOT NULL,
      disabled_at INTEGER,
      last_used_at INTEGER,
      replaced_by TEXT REFERENCES access_codes(id)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS active_code_by_order
      ON access_codes(order_id) WHERE order_id IS NOT NULL AND disabled_at IS NULL;
    CREATE TABLE IF NOT EXISTS user_sessions (
      digest TEXT PRIMARY KEY,
      code_id TEXT REFERENCES access_codes(id),
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS user_expiry ON user_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS user_code ON user_sessions(code_id);
    CREATE TABLE IF NOT EXISTS admin_sessions (
      digest TEXT PRIMARY KEY,
      credential_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS admin_expiry ON admin_sessions(expires_at);
  `);

  const setting = database.prepare('SELECT value FROM settings WHERE key = ?');
  const setSetting = database.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING');
  if (!setting.get('secret')) setSetting.run('secret', randomBytes(32).toString('hex'));
  const secret = Buffer.from(setting.get('secret').value, 'hex');
  const digest = (kind, value) => createHmac('sha256', secret).update(kind).update('\0').update(value).digest('hex');

  const insertCode = database.prepare(`
    INSERT INTO access_codes (id, digest, masked_code, order_id, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(digest) DO NOTHING
  `);
  const activeByOrder = database.prepare('SELECT id FROM access_codes WHERE order_id = ? AND disabled_at IS NULL');
  const activeByHash = database.prepare('SELECT id FROM access_codes WHERE digest = ? AND disabled_at IS NULL');
  const updateLastUse = database.prepare('UPDATE access_codes SET last_used_at = ? WHERE id = ?');
  const listCodes = database.prepare('SELECT * FROM access_codes ORDER BY created_at DESC, rowid DESC');
  const getCode = database.prepare('SELECT * FROM access_codes WHERE id = ?');
  const disableCode = database.prepare('UPDATE access_codes SET disabled_at = COALESCE(disabled_at, ?) WHERE id = ?');
  const markReplacement = database.prepare('UPDATE access_codes SET replaced_by = ? WHERE id = ?');

  const insertUserSession = database.prepare('INSERT INTO user_sessions VALUES (?, ?, ?)');
  const deleteUserSession = database.prepare('DELETE FROM user_sessions WHERE digest = ?');
  const deleteSessionsForCode = database.prepare('DELETE FROM user_sessions WHERE code_id = ?');
  const deleteExpiredUser = database.prepare('DELETE FROM user_sessions WHERE expires_at <= ?');
  const readUserSession = database.prepare(`
    SELECT 1 FROM user_sessions AS session
      LEFT JOIN access_codes AS code ON code.id = session.code_id
    WHERE session.digest = ? AND session.expires_at > ?
      AND ((session.code_id IS NULL AND ? = 1) OR (code.id IS NOT NULL AND code.disabled_at IS NULL))
  `);

  const insertAdminSession = database.prepare('INSERT INTO admin_sessions VALUES (?, ?, ?)');
  const deleteAdminSession = database.prepare('DELETE FROM admin_sessions WHERE digest = ?');
  const deleteExpiredAdmin = database.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?');
  const readAdminSession = database.prepare(`
    SELECT 1 FROM admin_sessions WHERE digest = ? AND credential_id = ? AND expires_at > ?
  `);

  function transaction(write) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  function safeRow(row) {
    return {
      id: row.id,
      maskedCode: row.masked_code,
      orderId: row.order_id,
      createdAt: new Date(row.created_at).toISOString(),
      lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at).toISOString(),
      disabledAt: row.disabled_at === null ? null : new Date(row.disabled_at).toISOString(),
      status: row.disabled_at === null ? 'active' : 'disabled',
      replacedBy: row.replaced_by,
    };
  }

  function issueCode(orderId, now) {
    if (orderId && activeByOrder.get(orderId)) throw new StoreConflict(`订单 ${orderId} 已有可用访问码。`);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = Array.from({ length: codeLength }, () => alphabet[randomInt(alphabet.length)]).join('');
      const id = randomUUID();
      const maskedCode = '•'.repeat(codeLength - 4) + code.slice(-4);
      if (insertCode.run(id, digest('code', code), maskedCode, orderId, now).changes) return { id, code, orderId };
    }
    throw new Error('Unable to allocate an access code');
  }

  return {
    getAdminPassword: () => setting.get('admin_password')?.value,
    setAdminPassword: (encoded) => Boolean(setSetting.run('admin_password', encoded).changes),
    environmentPasswordSalt: () => Buffer.from(digest('credential', 'environment'), 'hex'),

    authenticateUser(token, allowDemo, now) {
      return Boolean(token && readUserSession.get(digest('visitor', token), now, Number(allowDemo)));
    },

    redeemCode(code, demo, oldToken, now, ttl) {
      return transaction(() => {
        const stored = demo ? null : activeByHash.get(digest('code', code));
        if (!demo && !stored) return null;

        if (stored) updateLastUse.run(now, stored.id);
        const token = randomBytes(32).toString('base64url');
        deleteExpiredUser.run(now);
        if (oldToken) deleteUserSession.run(digest('visitor', oldToken));
        insertUserSession.run(digest('visitor', token), stored?.id ?? null, now + ttl);
        return token;
      });
    },

    authenticateAdmin(token, credential, now) {
      return Boolean(token && credential && readAdminSession.get(digest('admin', token), digest('credential', credential), now));
    },

    startAdminSession(credential, oldToken, now, ttl) {
      return transaction(() => {
        const token = randomBytes(32).toString('base64url');
        deleteExpiredAdmin.run(now);
        if (oldToken) deleteAdminSession.run(digest('admin', oldToken));
        insertAdminSession.run(digest('admin', token), digest('credential', credential), now + ttl);
        return token;
      });
    },

    closeAdminSession(token) {
      if (token) deleteAdminSession.run(digest('admin', token));
    },

    listCodes: () => listCodes.all().map(safeRow),

    issueCodes: (orderIds, now) => transaction(() => orderIds.map((orderId) => issueCode(orderId, now))),

    disableCode(id, now) {
      return transaction(() => {
        if (!disableCode.run(now, id).changes) return null;
        deleteSessionsForCode.run(id);
        return safeRow(getCode.get(id));
      });
    },

    reissueCode(id, now) {
      return transaction(() => {
        const oldCode = getCode.get(id);
        if (!oldCode) return null;
        if (oldCode.replaced_by) throw new StoreConflict('这条访问码已经补发过。');

        disableCode.run(now, id);
        const newCode = issueCode(oldCode.order_id, now);
        markReplacement.run(newCode.id, id);
        deleteSessionsForCode.run(id);
        return newCode;
      });
    },
  };
}
