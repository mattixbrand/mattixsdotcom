import "server-only";
import { billingDb, migrateOnce } from "@/lib/billing/db";
import { decryptSecret, encryptSecret, hashSecret, randomRecoveryCodes } from "@/lib/account/crypto";

export type AccountSecurity = {
  uid: string;
  totpEnabled: boolean;
  totpPending: boolean;
  phone: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  recoveryLeft: number;
  passkeys: number;
};

type SecurityRow = {
  uid: string;
  totp_secret: string | null;
  totp_pending: string | null;
  totp_enabled: boolean;
  phone: string | null;
  phone_verified: boolean;
  email_verified: boolean;
  recovery_hashes: string[] | null;
};

type PasskeyRow = {
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string[] | null;
  kind: string;
  created_at: Date;
};

const globalForSecurity = globalThis as { mattixSecuritySchemaV3?: Promise<void> };

async function migrateSecurity() {
  await billingDb();
  await migrateOnce("security", 3, (sql) => {
    sql(`
      CREATE TABLE IF NOT EXISTS account_security (
        uid TEXT PRIMARY KEY,
        totp_secret TEXT,
        totp_pending TEXT,
        totp_enabled BOOLEAN NOT NULL DEFAULT false,
        phone TEXT,
        phone_verified BOOLEAN NOT NULL DEFAULT false,
        email_verified BOOLEAN NOT NULL DEFAULT false,
        recovery_hashes TEXT[] NOT NULL DEFAULT '{}',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS account_passkeys (
        credential_id TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        public_key TEXT NOT NULL,
        counter BIGINT NOT NULL DEFAULT 0,
        transports TEXT[],
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`ALTER TABLE account_security ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false`);
    sql(`CREATE INDEX IF NOT EXISTS account_passkeys_uid_idx ON account_passkeys (uid)`);
    sql(`ALTER TABLE account_passkeys ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'passkey'`);
    sql(`
      CREATE TABLE IF NOT EXISTS account_challenges (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
    sql(`CREATE INDEX IF NOT EXISTS account_challenges_expires_idx ON account_challenges (expires_at)`);
    sql(`
      CREATE TABLE IF NOT EXISTS account_devices (
        uid TEXT NOT NULL,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        last_ip_hash TEXT,
        trusted_at TIMESTAMPTZ,
        last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (uid, device_id)
      )
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS account_networks (
        uid TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (uid, ip_hash)
      )
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS account_sessions (
        uid TEXT NOT NULL,
        session_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        ip_hint TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
        revoked_at TIMESTAMPTZ,
        PRIMARY KEY (uid, session_id)
      )
    `);
    sql(`CREATE INDEX IF NOT EXISTS account_sessions_uid_idx ON account_sessions (uid, last_seen DESC)`);
    sql(`ALTER TABLE account_passkeys ADD COLUMN IF NOT EXISTS last_device_id TEXT`);
    sql(`ALTER TABLE account_passkeys ADD COLUMN IF NOT EXISTS last_ip_hash TEXT`);
    sql(`ALTER TABLE account_passkeys ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ`);
  });
}

export async function securityDb() {
  if (!globalForSecurity.mattixSecuritySchemaV3) globalForSecurity.mattixSecuritySchemaV3 = migrateSecurity();
  try {
    await globalForSecurity.mattixSecuritySchemaV3;
  } catch (error) {
    globalForSecurity.mattixSecuritySchemaV3 = undefined;
    throw error;
  }
  return billingDb();
}

async function ensureRow(uid: string) {
  const db = await securityDb();
  await db.query(`INSERT INTO account_security (uid) VALUES ($1) ON CONFLICT (uid) DO NOTHING`, [uid]);
  return db;
}

export async function readSecurity(uid: string): Promise<AccountSecurity> {
  const db = await securityDb();
  const row = await db.query<SecurityRow & { passkeys: string }>(
    `SELECT s.*, (SELECT count(*) FROM account_passkeys p WHERE p.uid = $1)::text AS passkeys
     FROM (SELECT $1::text AS uid) u LEFT JOIN account_security s ON s.uid = u.uid`,
    [uid],
  );
  const current = row.rows[0];
  return {
    uid,
    totpEnabled: Boolean(current?.totp_enabled),
    totpPending: Boolean(current?.totp_pending),
    phone: current?.phone ?? "",
    phoneVerified: Boolean(current?.phone_verified),
    emailVerified: Boolean(current?.email_verified),
    recoveryLeft: current?.recovery_hashes?.length ?? 0,
    passkeys: Number(current?.passkeys ?? 0),
  };
}

export function mfaRequired(security: AccountSecurity) {
  return security.totpEnabled || security.passkeys > 0 || security.phoneVerified || security.emailVerified;
}

export async function startTotp(uid: string, secret: string) {
  const db = await ensureRow(uid);
  await db.query(`UPDATE account_security SET totp_pending = $2, updated_at = now() WHERE uid = $1`, [
    uid,
    encryptSecret(secret),
  ]);
}

export async function pendingTotpSecret(uid: string) {
  const db = await ensureRow(uid);
  const row = await db.query<{ totp_pending: string | null }>(`SELECT totp_pending FROM account_security WHERE uid = $1`, [uid]);
  return row.rows[0]?.totp_pending ? decryptSecret(row.rows[0].totp_pending) : "";
}

export async function activeTotpSecret(uid: string) {
  const db = await ensureRow(uid);
  const row = await db.query<{ totp_secret: string | null; totp_enabled: boolean }>(
    `SELECT totp_secret, totp_enabled FROM account_security WHERE uid = $1`,
    [uid],
  );
  if (!row.rows[0]?.totp_enabled || !row.rows[0].totp_secret) return "";
  return decryptSecret(row.rows[0].totp_secret);
}

export async function confirmTotp(uid: string) {
  const db = await ensureRow(uid);
  await db.query(
    `UPDATE account_security
     SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled = true, updated_at = now()
     WHERE uid = $1 AND totp_pending IS NOT NULL`,
    [uid],
  );
  return ensureRecoveryCodes(uid);
}

export async function ensureRecoveryCodes(uid: string) {
  const security = await readSecurity(uid);
  if (security.recoveryLeft > 0) return [];
  return replaceRecoveryCodes(uid);
}

export async function disableTotp(uid: string) {
  const db = await ensureRow(uid);
  await db.query(
    `UPDATE account_security
     SET totp_secret = NULL, totp_pending = NULL, totp_enabled = false, updated_at = now()
     WHERE uid = $1`,
    [uid],
  );
}

export async function replaceRecoveryCodes(uid: string) {
  const db = await ensureRow(uid);
  const codes = randomRecoveryCodes();
  await db.query(`UPDATE account_security SET recovery_hashes = $2, updated_at = now() WHERE uid = $1`, [
    uid,
    codes.map(hashSecret),
  ]);
  return codes;
}

export async function consumeRecoveryCode(uid: string, code: string) {
  const db = await ensureRow(uid);
  const clean = code.replace(/[\s-]+/g, "").toLowerCase();
  if (!clean) return false;
  const result = await db.query(
    `UPDATE account_security
     SET recovery_hashes = array_remove(recovery_hashes, $2), updated_at = now()
     WHERE uid = $1 AND $2 = ANY(recovery_hashes)`,
    [uid, hashSecret(clean)],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function saveEmailVerified(uid: string) {
  const db = await ensureRow(uid);
  await db.query(`UPDATE account_security SET email_verified = true, updated_at = now() WHERE uid = $1`, [uid]);
}

export async function savePhone(uid: string, phone: string, verified: boolean) {
  const db = await ensureRow(uid);
  await db.query(
    `UPDATE account_security SET phone = $2, phone_verified = $3, updated_at = now() WHERE uid = $1`,
    [uid, phone, verified],
  );
}

export async function findPasskey(credentialId: string) {
  const db = await securityDb();
  const rows = await db.query<PasskeyRow & { uid: string }>(
    `SELECT credential_id, uid, public_key, counter, transports, kind, created_at FROM account_passkeys WHERE credential_id = $1`,
    [credentialId],
  );
  return rows.rows[0] ?? null;
}

export async function listPasskeys(uid: string) {
  const db = await securityDb();
  const rows = await db.query<PasskeyRow>(
    `SELECT credential_id, public_key, counter, transports, kind, created_at FROM account_passkeys WHERE uid = $1 ORDER BY created_at`,
    [uid],
  );
  return rows.rows;
}

export async function savePasskey(
  uid: string,
  credentialId: string,
  publicKey: string,
  counter: number,
  transports: string[],
  kind: string,
) {
  const db = await securityDb();
  const result = await db.query(
    `INSERT INTO account_passkeys (credential_id, uid, public_key, counter, transports, kind)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (credential_id) DO NOTHING`,
    [credentialId, uid, publicKey, counter, transports, kind],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deletePasskey(uid: string, credentialId: string) {
  const db = await securityDb();
  const result = await db.query(`DELETE FROM account_passkeys WHERE uid = $1 AND credential_id = $2`, [uid, credentialId]);
  return (result.rowCount ?? 0) > 0;
}

export async function updatePasskeyCounter(credentialId: string, counter: number) {
  const db = await securityDb();
  await db.query(`UPDATE account_passkeys SET counter = $2 WHERE credential_id = $1`, [credentialId, counter]);
}

