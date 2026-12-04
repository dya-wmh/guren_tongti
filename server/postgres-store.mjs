import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { StoreConflict } from './store.mjs';

const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const codeLength = 10;

function isoDate(timestamp) {
  return timestamp === null ? null : new Date(Number(timestamp)).toISOString();
}

function safeRow(row) {
  return {
    id: row.id,
    maskedCode: row.masked_code,
    orderId: row.order_id,
    createdAt: isoDate(row.created_at),
    lastUsedAt: isoDate(row.last_used_at),
    disabledAt: isoDate(row.disabled_at),
    status: row.disabled_at === null ? 'active' : 'disabled',
    replacedBy: row.replaced_by,
  };
}

export function openPostgresStore(sql, secret) {
  if (typeof secret !== 'string' || !secret.trim()) {
    throw new Error('GUREN_STORE_SECRET is required');
  }
  // A SQLite store secret is serialized as a 64-character hex string.
  const key = Buffer.from(secret, /^[a-f\d]{64}$/iu.test(secret) ? 'hex' : 'utf8');
  if (key.length < 32) throw new Error('GUREN_STORE_SECRET must contain at least 32 bytes');
  const digest = (kind, value) => createHmac('sha256', key).update(kind).update('\0').update(value).digest('hex');

  function writeAccess(write) {
    return sql.begin('isolation level read committed', async (transaction) => {
      // Match SQLite's serial access-code writes across independent function instances.
      await transaction`SELECT pg_advisory_xact_lock(hashtext('guren-tongti'), hashtext('access-store'))`;
      return write(transaction);
    });
  }

  async function issueCode(transaction, orderId, now) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = Array.from({ length: codeLength }, () => alphabet[randomInt(alphabet.length)]).join('');
      const id = randomUUID();
      const maskedCode = '•'.repeat(codeLength - 4) + code.slice(-4);
      const [inserted] = await transaction`
        INSERT INTO access_codes (id, digest, masked_code, order_id, created_at)
          VALUES (${id}, ${digest('code', code)}, ${maskedCode}, ${orderId}, ${now})
        ON CONFLICT DO NOTHING
        RETURNING id
      `;
      if (inserted) return { id, code, orderId };

      if (orderId !== null) {
        const [active] = await transaction`
          SELECT id FROM access_codes WHERE order_id = ${orderId} AND disabled_at IS NULL
        `;
        if (active) throw new StoreConflict(`订单 ${orderId} 已有可用访问码。`);
      }
    }
    throw new Error('Unable to allocate an access code');
  }

  async function disableAndRevoke(transaction, id, now) {
    const [row] = await transaction`
      UPDATE access_codes SET disabled_at = COALESCE(disabled_at, ${now})
        WHERE id = ${id} RETURNING *
    `;
    if (!row) return null;
    await transaction`DELETE FROM user_sessions WHERE code_id = ${id}`;
    return row;
  }

  return {
    async getAdminPassword() {
      const [setting] = await sql`SELECT value FROM settings WHERE key = 'admin_password'`;
      return setting?.value;
    },

    async setAdminPassword(encoded) {
      const [inserted] = await sql`
        INSERT INTO settings (key, value) VALUES ('admin_password', ${encoded})
          ON CONFLICT (key) DO NOTHING RETURNING key
      `;
      return Boolean(inserted);
    },

    environmentPasswordSalt: () => Buffer.from(digest('credential', 'environment'), 'hex'),

    checkRate(scope, address, now, windowSize, individualLimit, totalLimit) {
      const addressDigest = digest('rate', `${scope}\0${address ?? ''}`);
      return sql.begin('isolation level read committed', async (transaction) => {
        await transaction`SELECT pg_advisory_xact_lock(hashtext('guren-tongti-rate'), hashtext(${scope}))`;

        const [counts] = await transaction`
          SELECT limits.expires_at, limits.attempts AS total, COALESCE(address.attempts, 0) AS individual
          FROM rate_windows AS limits LEFT JOIN rate_addresses AS address
            ON address.scope = limits.scope AND address.address_digest = ${addressDigest}
          WHERE limits.scope = ${scope}
        `;

        const expiresAt = counts && Number(counts.expires_at);
        if (!counts || expiresAt <= now) {
          await transaction`DELETE FROM rate_windows WHERE scope = ${scope}`;
          await transaction`INSERT INTO rate_windows (scope, expires_at) VALUES (${scope}, ${now + windowSize})`;
        } else if (counts.individual >= individualLimit || counts.total >= totalLimit) {
          return Math.ceil((expiresAt - now) / 1000);
        }

        await transaction`
          WITH counted AS (
            UPDATE rate_windows SET attempts = attempts + 1 WHERE scope = ${scope} RETURNING scope
          )
          INSERT INTO rate_addresses (scope, address_digest, attempts)
            SELECT scope, ${addressDigest}, 1 FROM counted
          ON CONFLICT (scope, address_digest) DO UPDATE SET attempts = rate_addresses.attempts + 1
        `;
        return 0;
      });
    },

    async authenticateUser(token, allowDemo, now) {
      if (!token) return false;
      const [session] = await sql`
        SELECT 1 FROM user_sessions AS session
          LEFT JOIN access_codes AS code ON code.id = session.code_id
        WHERE session.digest = ${digest('visitor', token)} AND session.expires_at > ${now}
          AND ((session.code_id IS NULL AND ${Boolean(allowDemo)})
            OR (code.id IS NOT NULL AND code.disabled_at IS NULL))
      `;
      return Boolean(session);
    },

    redeemCode(code, demo, oldToken, now, ttl) {
      return writeAccess(async (transaction) => {
        let codeId = null;
        if (!demo) {
          const [row] = await transaction`
            UPDATE access_codes SET last_used_at = ${now}
              WHERE digest = ${digest('code', code)} AND disabled_at IS NULL RETURNING id
          `;
          if (!row) return null;
          codeId = row.id;
        }

        const token = randomBytes(32).toString('base64url');
        await transaction`DELETE FROM user_sessions WHERE expires_at <= ${now}`;
        if (oldToken) await transaction`DELETE FROM user_sessions WHERE digest = ${digest('visitor', oldToken)}`;
        await transaction`
          INSERT INTO user_sessions (digest, code_id, expires_at)
            VALUES (${digest('visitor', token)}, ${codeId}, ${now + ttl})
        `;
        return token;
      });
    },

    async authenticateAdmin(token, credential, now) {
      if (!token || !credential) return false;
      const [session] = await sql`
        SELECT 1 FROM admin_sessions WHERE digest = ${digest('admin', token)}
          AND credential_id = ${digest('credential', credential)} AND expires_at > ${now}
      `;
      return Boolean(session);
    },

    startAdminSession(credential, oldToken, now, ttl) {
      return sql.begin(async (transaction) => {
        const token = randomBytes(32).toString('base64url');
        await transaction`DELETE FROM admin_sessions WHERE expires_at <= ${now}`;
        if (oldToken) await transaction`DELETE FROM admin_sessions WHERE digest = ${digest('admin', oldToken)}`;
        await transaction`
          INSERT INTO admin_sessions (digest, credential_id, expires_at)
            VALUES (${digest('admin', token)}, ${digest('credential', credential)}, ${now + ttl})
        `;
        return token;
      });
    },

    async closeAdminSession(token) {
      if (token) await sql`DELETE FROM admin_sessions WHERE digest = ${digest('admin', token)}`;
    },

    async listCodes() {
      const rows = await sql`SELECT * FROM access_codes ORDER BY created_at DESC, sequence_no DESC`;
      return rows.map(safeRow);
    },

    issueCodes(orderIds, now) {
      return writeAccess(async (transaction) => {
        const issued = [];
        for (const orderId of orderIds) issued.push(await issueCode(transaction, orderId, now));
        return issued;
      });
    },

    disableCode(id, now) {
      return writeAccess(async (transaction) => {
        const row = await disableAndRevoke(transaction, id, now);
        return row ? safeRow(row) : null;
      });
    },

    reissueCode(id, now) {
      return writeAccess(async (transaction) => {
        const [oldCode] = await transaction`SELECT order_id, replaced_by FROM access_codes WHERE id = ${id}`;
        if (!oldCode) return null;
        if (oldCode.replaced_by) throw new StoreConflict('这条访问码已经补发过。');

        await disableAndRevoke(transaction, id, now);
        const newCode = await issueCode(transaction, oldCode.order_id, now);
        await transaction`UPDATE access_codes SET replaced_by = ${newCode.id} WHERE id = ${id}`;
        return newCode;
      });
    },
  };
}
