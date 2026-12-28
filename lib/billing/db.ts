import "server-only";
import { Pool } from "pg";
import { serverSecrets } from "@/lib/env";

const globalForPg = globalThis as { mattixPool?: Pool; mattixSchemaV2?: Promise<void> };

function pool() {
  const url = serverSecrets().databaseUrl;
  if (!url) throw new Error("database");
  if (!globalForPg.mattixPool) {
    globalForPg.mattixPool = new Pool({
      connectionString: url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, ""),
      ssl: { rejectUnauthorized: true },
      max: 4,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 10000,
      query_timeout: 20000,
    });
    globalForPg.mattixPool.on("error", () => {});
  }
  return globalForPg.mattixPool;
}

// Runs a schema migration in one round trip, and skips it once that version is recorded.
export async function migrateOnce(name: string, version: number, build: (sql: (statement: string) => void) => void) {
  const db = pool();
  const current = await db
    .query<{ version: number }>(`SELECT version FROM app_schema WHERE name = $1`, [name])
    .catch((error: { code?: string }) => {
      if (error.code === "42P01") return { rows: [] as Array<{ version: number }> };
      throw error;
    });
  if ((current.rows[0]?.version ?? 0) >= version) return;

  const statements: string[] = [
    `CREATE TABLE IF NOT EXISTS app_schema (name TEXT PRIMARY KEY, version INTEGER NOT NULL)`,
  ];
  build((statement) => statements.push(statement.trim().replace(/;$/, "")));
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('mattix-schema'))`);
    await client.query(statements.join(";\n"));
    await client.query(
      `INSERT INTO app_schema (name, version) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET version = GREATEST(app_schema.version, EXCLUDED.version)`,
      [name, version],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function migrate() {
  await migrateOnce("billing", 1, (sql) => {
    sql(`
      CREATE TABLE IF NOT EXISTS billing_accounts (
        uid TEXT PRIMARY KEY,
        email TEXT,
        credits INTEGER NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        plan TEXT NOT NULL,
        plan_expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS email TEXT`);
    sql(`ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ`);
    sql(`
      UPDATE billing_accounts
      SET plan_expires_at = expires_at
      WHERE plan = 'monthly' AND plan_expires_at IS NULL
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS billing_invoices (
        id TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        kind TEXT NOT NULL,
        pack_id TEXT NOT NULL,
        usd_cents INTEGER NOT NULL,
        credits INTEGER NOT NULL,
        days INTEGER NOT NULL,
        asset TEXT NOT NULL,
        address TEXT NOT NULL,
        amount_units TEXT NOT NULL,
        amount_display TEXT NOT NULL,
        status TEXT NOT NULL,
        tx_hash TEXT UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        paid_at TIMESTAMPTZ
      )
    `);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS public_id TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS method TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS sender_address TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS payment_reference TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS reviewer TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS review_note TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS country TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS jurisdiction TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_cents INTEGER NOT NULL DEFAULT 0`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_name TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_id TEXT`);
    sql(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS subtotal_cents INTEGER`);
    sql(`
      UPDATE billing_invoices
      SET public_id = 'MX-PAY-' || upper(substr(replace(id, '-', ''), 1, 10)),
          method = COALESCE(method, 'crypto')
      WHERE public_id IS NULL
    `);
    sql(`CREATE UNIQUE INDEX IF NOT EXISTS billing_invoices_public_id_key ON billing_invoices (public_id)`);
    sql(`
      CREATE TABLE IF NOT EXISTS billing_ledger (
        id BIGSERIAL PRIMARY KEY,
        uid TEXT NOT NULL,
        delta INTEGER NOT NULL,
        reason TEXT NOT NULL,
        invoice_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`
      CREATE TABLE IF NOT EXISTS billing_audit (
        id BIGSERIAL PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target_uid TEXT,
        invoice_id TEXT,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`CREATE INDEX IF NOT EXISTS billing_invoices_uid_idx ON billing_invoices (uid, created_at DESC)`);
  });
}

export async function billingDb() {
  if (!globalForPg.mattixSchemaV2) globalForPg.mattixSchemaV2 = migrate();
  try {
    await globalForPg.mattixSchemaV2;
  } catch (error) {
    globalForPg.mattixSchemaV2 = undefined;
    throw error;
  }
  return pool();
}
