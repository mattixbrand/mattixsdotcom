import "server-only";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { hashSecret } from "@/lib/account/crypto";
import { billingDb, migrateOnce } from "@/lib/billing/db";

export type MattixApp = {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  name: string;
  clientId: string;
  redirectUris: string[];
  createdAt: string;
};

type AppRow = {
  id: string;
  owner_uid: string;
  owner_email: string;
  name: string;
  client_id: string;
  secret_hash: string;
  redirect_uris: string[];
  created_at: Date;
};

const globalForApps = globalThis as { mattixAppsSchemaV1?: Promise<void> };

async function migrateApps() {
  await billingDb();
  await migrateOnce("apps", 1, (sql) => {
    sql(`
      CREATE TABLE IF NOT EXISTS mattix_apps (
        id UUID PRIMARY KEY,
        owner_uid TEXT NOT NULL,
        owner_email TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        client_id TEXT NOT NULL UNIQUE,
        secret_hash TEXT NOT NULL,
        redirect_uris TEXT[] NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`ALTER TABLE mattix_apps ADD COLUMN IF NOT EXISTS owner_email TEXT NOT NULL DEFAULT ''`);
    sql(`CREATE INDEX IF NOT EXISTS mattix_apps_owner_idx ON mattix_apps (owner_uid, created_at DESC)`);
    sql(`
      CREATE TABLE IF NOT EXISTS mattix_oauth_codes (
        code_hash TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        email TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        code_challenge TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS mattix_oauth_tokens (
        token_hash TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        email TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
  });
}

export async function appsDb() {
  if (!globalForApps.mattixAppsSchemaV1) globalForApps.mattixAppsSchemaV1 = migrateApps();
  try {
    await globalForApps.mattixAppsSchemaV1;
  } catch (error) {
    globalForApps.mattixAppsSchemaV1 = undefined;
    throw error;
  }
  return billingDb();
}

function asApp(row: AppRow): MattixApp {
  return {
    id: row.id,
    ownerUid: row.owner_uid,
    ownerEmail: row.owner_email,
    name: row.name,
    clientId: row.client_id,
    redirectUris: row.redirect_uris,
    createdAt: row.created_at.toISOString(),
  };
}

export function newClientId() {
  return `mxapp_${randomBytes(12).toString("hex")}`;
}

export function newClientSecret() {
  return `mxs_${randomBytes(24).toString("base64url")}`;
}

export function secretsMatch(hash: string, value: string) {
  const left = Buffer.from(hash);
  const right = Buffer.from(hashSecret(value));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validRedirectUri(value: string) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

export async function listApps(ownerUid: string) {
  const db = await appsDb();
  const result = await db.query<AppRow>(
    `SELECT id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris, created_at
     FROM mattix_apps WHERE owner_uid = $1 ORDER BY created_at DESC`,
    [ownerUid],
  );
  return result.rows.map(asApp);
}

export async function countApps(ownerUid: string) {
  const db = await appsDb();
  const result = await db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM mattix_apps WHERE owner_uid = $1`, [
    ownerUid,
  ]);
  return Number(result.rows[0]?.count ?? 0);
}

export async function createApp(ownerUid: string, ownerEmail: string, name: string, redirectUris: string[]) {
  const db = await appsDb();
  const id = randomUUID();
  const clientId = newClientId();
  const secret = newClientSecret();
  await db.query(
    `INSERT INTO mattix_apps (id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, ownerUid, ownerEmail, name, clientId, hashSecret(secret), redirectUris],
  );
  const created = await db.query<AppRow>(
    `SELECT id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris, created_at FROM mattix_apps WHERE id = $1`,
    [id],
  );
  return { app: asApp(created.rows[0]), secret };
}

export async function readAppByClientId(clientId: string) {
  const db = await appsDb();
  const result = await db.query<AppRow>(
    `SELECT id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris, created_at FROM mattix_apps WHERE client_id = $1`,
    [clientId],
  );
  return result.rows[0] ?? null;
}

export async function readOwnedApp(ownerUid: string, id: string) {
  const db = await appsDb();
  const result = await db.query<AppRow>(
    `SELECT id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris, created_at
     FROM mattix_apps WHERE id = $1 AND owner_uid = $2`,
    [id, ownerUid],
  );
  return result.rows[0] ? asApp(result.rows[0]) : null;
}

export async function rotateAppSecret(ownerUid: string, id: string) {
  const db = await appsDb();
  const secret = newClientSecret();
  const result = await db.query<AppRow>(
    `UPDATE mattix_apps SET secret_hash = $3, updated_at = now()
     WHERE id = $1 AND owner_uid = $2
     RETURNING id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris, created_at`,
    [id, ownerUid, hashSecret(secret)],
  );
  return result.rows[0] ? { app: asApp(result.rows[0]), secret } : null;
}

export async function deleteApp(ownerUid: string, id: string) {
  const db = await appsDb();
  const existing = await readOwnedApp(ownerUid, id);
  if (!existing) return false;
  await db.query(`DELETE FROM mattix_oauth_codes WHERE client_id = $1`, [existing.clientId]);
  await db.query(`DELETE FROM mattix_oauth_tokens WHERE client_id = $1`, [existing.clientId]);
  await db.query(`DELETE FROM mattix_apps WHERE id = $1 AND owner_uid = $2`, [id, ownerUid]);
  return true;
}

export async function saveAuthCode(input: {
  code: string;
  clientId: string;
  uid: string;
  email: string;
  redirectUri: string;
  codeChallenge: string;
}) {
  const db = await appsDb();
  await db.query(`DELETE FROM mattix_oauth_codes WHERE expires_at <= now()`);
  await db.query(
    `INSERT INTO mattix_oauth_codes (code_hash, client_id, uid, email, redirect_uri, code_challenge, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + interval '5 minutes')`,
    [hashSecret(input.code), input.clientId, input.uid, input.email, input.redirectUri, input.codeChallenge],
  );
}

export async function takeAuthCode(code: string) {
  const db = await appsDb();
  const result = await db.query<{
    client_id: string;
    uid: string;
    email: string;
    redirect_uri: string;
    code_challenge: string;
  }>(
    `DELETE FROM mattix_oauth_codes
     WHERE code_hash = $1 AND expires_at > now()
     RETURNING client_id, uid, email, redirect_uri, code_challenge`,
    [hashSecret(code)],
  );
  return result.rows[0] ?? null;
}

export async function saveAccessToken(input: { token: string; clientId: string; uid: string; email: string }) {
  const db = await appsDb();
  await db.query(`DELETE FROM mattix_oauth_tokens WHERE expires_at <= now()`);
  await db.query(
    `INSERT INTO mattix_oauth_tokens (token_hash, client_id, uid, email, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '1 hour')`,
    [hashSecret(input.token), input.clientId, input.uid, input.email],
  );
}

export async function readAccessToken(token: string) {
  const db = await appsDb();
  const result = await db.query<{ client_id: string; uid: string; email: string }>(
    `SELECT client_id, uid, email FROM mattix_oauth_tokens WHERE token_hash = $1 AND expires_at > now()`,
    [hashSecret(token)],
  );
  return result.rows[0] ?? null;
}
