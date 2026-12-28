import "server-only";
import { billingDb } from "@/lib/billing/db";
import { cacheDel, cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

export type RegistrationStatus = "pending" | "unregistered" | "registered";

export type TaxJurisdiction = {
  code: string;
  name: string;
  registrationStatus: RegistrationStatus;
  taxName: string;
  taxId: string;
  rateBps: number;
  collectTax: boolean;
  notes: string;
};

export type TaxQuote = {
  country: string;
  jurisdiction: string;
  registrationStatus: RegistrationStatus;
  taxName: string;
  taxId: string;
  rateBps: number;
  collectTax: boolean;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  reason: "pending" | "unregistered" | "disabled" | "applied";
};

type JurisdictionRow = {
  code: string;
  name: string;
  registration_status: string;
  tax_name: string;
  tax_id: string;
  rate_bps: number;
  collect_tax: boolean;
  notes: string;
};

const globalForTax = globalThis as { mattixTaxSchema?: Promise<void> };

export const defaultJurisdictions: TaxJurisdiction[] = [
  {
    code: "KH",
    name: "Cambodia",
    registrationStatus: "pending",
    taxName: "VAT",
    taxId: "",
    rateBps: 0,
    collectTax: false,
    notes: "Company registration is in progress. Add VAT details after certification.",
  },
  {
    code: "HK",
    name: "Hong Kong",
    registrationStatus: "unregistered",
    taxName: "",
    taxId: "",
    rateBps: 0,
    collectTax: false,
    notes: "Not registered in Hong Kong.",
  },
  {
    code: "US",
    name: "United States",
    registrationStatus: "unregistered",
    taxName: "",
    taxId: "",
    rateBps: 0,
    collectTax: false,
    notes: "Not registered in the United States.",
  },
  {
    code: "OTHER",
    name: "Other countries",
    registrationStatus: "unregistered",
    taxName: "",
    taxId: "",
    rateBps: 0,
    collectTax: false,
    notes: "Not registered outside Cambodia, Hong Kong, and the United States.",
  },
];

function asJurisdiction(row: JurisdictionRow): TaxJurisdiction {
  const status = row.registration_status;
  return {
    code: row.code,
    name: row.name,
    registrationStatus: status === "pending" || status === "registered" ? status : "unregistered",
    taxName: row.tax_name,
    taxId: row.tax_id,
    rateBps: row.rate_bps,
    collectTax: row.collect_tax,
    notes: row.notes,
  };
}

async function migrateTaxTables() {
  const db = await billingDb();
  await db.query(`
    CREATE TABLE IF NOT EXISTS tax_jurisdictions (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      registration_status TEXT NOT NULL,
      tax_name TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      rate_bps INTEGER NOT NULL DEFAULT 0,
      collect_tax BOOLEAN NOT NULL DEFAULT false,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by TEXT NOT NULL DEFAULT ''
    )
  `);
  for (const item of defaultJurisdictions) {
    await db.query(
      `INSERT INTO tax_jurisdictions
        (code, name, registration_status, tax_name, tax_id, rate_bps, collect_tax, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (code) DO NOTHING`,
      [
        item.code,
        item.name,
        item.registrationStatus,
        item.taxName,
        item.taxId,
        item.rateBps,
        item.collectTax,
        item.notes,
      ],
    );
  }
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS country TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS jurisdiction TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_cents INTEGER NOT NULL DEFAULT 0`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_name TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS tax_id TEXT`);
  await db.query(`ALTER TABLE billing_invoices ADD COLUMN IF NOT EXISTS subtotal_cents INTEGER`);
}

export async function ensureTaxTables() {
  if (!globalForTax.mattixTaxSchema) globalForTax.mattixTaxSchema = migrateTaxTables();
  try {
    await globalForTax.mattixTaxSchema;
  } catch (error) {
    globalForTax.mattixTaxSchema = undefined;
    throw error;
  }
}

export async function listJurisdictions() {
  const cached = await cacheGetJson<TaxJurisdiction[]>(redisKeys.tax);
  if (cached?.length) return cached;

  await ensureTaxTables();
  const db = await billingDb();
  const rows = await db.query<JurisdictionRow>(
    `SELECT code, name, registration_status, tax_name, tax_id, rate_bps, collect_tax, notes
     FROM tax_jurisdictions
     ORDER BY CASE code WHEN 'KH' THEN 1 WHEN 'HK' THEN 2 WHEN 'US' THEN 3 ELSE 4 END`,
  );
  const jurisdictions = rows.rows.map(asJurisdiction);
  await cacheSetJson(redisKeys.tax, jurisdictions, 60);
  return jurisdictions;
}

export function jurisdictionCodeFor(country: string) {
  if (country === "KH" || country === "HK" || country === "US") return country;
  return "OTHER";
}

export function quoteTaxFrom(
  jurisdictions: TaxJurisdiction[],
  country: string,
  subtotalCents: number,
): TaxQuote {
  const code = jurisdictionCodeFor(country);
  const row = jurisdictions.find((item) => item.code === code) ?? defaultJurisdictions[3];
  const canCollect =
    row.registrationStatus === "registered" && row.collectTax && row.rateBps > 0 && Boolean(row.taxId.trim());
  const taxCents = canCollect ? Math.round((subtotalCents * row.rateBps) / 10000) : 0;
  const reason: TaxQuote["reason"] = canCollect
    ? "applied"
    : row.registrationStatus === "pending"
      ? "pending"
      : row.registrationStatus === "unregistered"
        ? "unregistered"
        : "disabled";
  return {
    country,
    jurisdiction: row.code,
    registrationStatus: row.registrationStatus,
    taxName: row.taxName,
    taxId: canCollect ? row.taxId : "",
    rateBps: canCollect ? row.rateBps : 0,
    collectTax: canCollect,
    subtotalCents,
    taxCents,
    totalCents: subtotalCents + taxCents,
    reason,
  };
}

export async function quoteTax(country: string, subtotalCents: number): Promise<TaxQuote> {
  return quoteTaxFrom(await listJurisdictions(), country, subtotalCents);
}

export async function updateJurisdiction(
  actor: string,
  input: {
    code: string;
    registrationStatus: string;
    taxName: string;
    taxId: string;
    rateBps: number;
    collectTax: boolean;
    notes: string;
  },
) {
  const code = input.code.trim().toUpperCase();
  if (!["KH", "HK", "US", "OTHER"].includes(code)) return { ok: false as const, error: "code" };
  const status = input.registrationStatus;
  if (status !== "pending" && status !== "unregistered" && status !== "registered") {
    return { ok: false as const, error: "status" };
  }
  const rateBps = Math.round(input.rateBps);
  if (!Number.isFinite(rateBps) || rateBps < 0 || rateBps > 3000) return { ok: false as const, error: "rate" };
  const taxId = input.taxId.trim().slice(0, 80);
  const taxName = input.taxName.trim().slice(0, 40);
  const notes = input.notes.trim().slice(0, 400);
  const collectTax = Boolean(input.collectTax) && status === "registered" && Boolean(taxId) && rateBps > 0;
  await ensureTaxTables();
  const db = await billingDb();
  await db.query(
    `UPDATE tax_jurisdictions
     SET registration_status = $2, tax_name = $3, tax_id = $4, rate_bps = $5, collect_tax = $6, notes = $7,
         updated_at = now(), updated_by = $8
     WHERE code = $1`,
    [code, status, taxName, taxId, rateBps, collectTax, notes, actor],
  );
  await db.query(
    `INSERT INTO billing_audit (actor, action, target_uid, invoice_id, detail)
     VALUES ($1, 'tax-update', NULL, NULL, $2)`,
    [actor, `${code} ${status} collect=${collectTax} rate=${rateBps}`],
  );
  await cacheDel(redisKeys.tax);
  return { ok: true as const, jurisdictions: await listJurisdictions() };
}
