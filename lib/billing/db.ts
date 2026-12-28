import "server-only";
import { Pool } from "pg";
import { serverSecrets } from "@/lib/env";

const globalForPg = globalThis as { mattixPool?: Pool; mattixSchema?: Promise<void> };

function pool() {
  const url = serverSecrets().databaseUrl;
  if (!url) throw new Error("database");
  if (!globalForPg.mattixPool) {
    globalForPg.mattixPool = new Pool({
      connectionString: url,
      ssl: { rejectUnauthorized: false },
      max: process.env.VERCEL ? 1 : 4,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
    });
  }
  return globalForPg.mattixPool;
}

async function migrate() {
  const db = pool();
  await db.query(`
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
  await db.query(`ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS email TEXT`);
  await db.query(`ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ`);
  await db.query(`
    UPDATE billing_accounts
    SET plan_expires_at = expires_at
    WHERE plan = 'monthly' AND plan_expires_at IS NULL
  `);
  await db.query(`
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
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS public_id TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS method TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS sender_address TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS payment_reference TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS reviewer TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS review_note TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS country TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS jurisdiction TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_cents INTEGER NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_name TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_id TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS subtotal_cents INTEGER`);
  await db.query(`
    UPDATE billing_invoices
    SET public_id = 'MX-PAY-' || upper(substr(replace(id, '-', ''), 1, 10)),
        method = COALESCE(method, 'crypto')
    WHERE public_id IS NULL
  `);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS billing_invoices_public_id_key ON billing_invoices (public_id)`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS billing_ledger (
      id BIGSERIAL PRIMARY KEY,
      uid TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      invoice_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.query(`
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
}

export async function billingDb() {
  if (!globalForPg.mattixSchema) globalForPg.mattixSchema = migrate();
  try {
    await globalForPg.mattixSchema;
  } catch (error) {
    globalForPg.mattixSchema = undefined;
    throw error;
  }
  return pool();
}
