import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { cryptoAssets, quoteFromPrice, type CryptoAssetId } from "@/lib/crypto";
import { priceUsd, type PriceSymbol } from "@/lib/finance/prices";
import { billingDb } from "@/lib/billing/db";
import {
  getPack,
  invoiceHours,
  lookupCost,
  manualInvoiceHours,
  walletLimitFor,
  welcomeCredits,
  welcomeDays,
} from "@/lib/billing/catalog";
import { verifyPayment } from "@/lib/billing/verify";
import { quoteTax } from "@/lib/compliance/tax";
import { cacheGetJson, cacheSetJson, invalidateAccountCache, redisKeys } from "@/lib/redis";

export type BillingAccount = {
  credits: number;
  usableCredits: number;
  expiresAt: string;
  expired: boolean;
  plan: string;
  planExpiresAt: string | null;
  planActive: boolean;
  walletLimit: number;
};

export type BillingInvoice = {
  id: string;
  publicId: string;
  kind: string;
  packId: string;
  method: string;
  usd: string;
  credits: number;
  asset: CryptoAssetId | "";
  symbol: string;
  network: string;
  address: string;
  amount: string;
  amountUnits: string;
  status: string;
  expiresAt: string;
  country: string;
  taxUsd: string;
  taxName: string;
  subtotalUsd: string;
};

type AccountRow = {
  credits: number;
  expires_at: Date;
  plan: string;
  plan_expires_at: Date | null;
};

type InvoiceRow = {
  id: string;
  public_id: string | null;
  uid: string;
  kind: string;
  pack_id: string;
  method: string | null;
  credits: number;
  days: number;
  asset: string;
  address: string;
  amount_units: string;
  amount_display: string;
  usd_cents: number;
  status: string;
  expires_at: Date;
  created_at: Date;
  sender_address: string | null;
  payment_reference: string | null;
  tx_hash: string | null;
  country: string | null;
  tax_cents: number | null;
  tax_name: string | null;
  subtotal_cents: number | null;
};

function addDays(days: number, from = new Date()) {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

function formatUnits(units: bigint, decimals: number) {
  const scale = BigInt(10) ** BigInt(decimals);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole.toString()}.${fraction}` : whole.toString();
}

function uniqueUnits(base: bigint, decimals: number, invoiceId: string) {
  const show = Math.min(decimals, 8);
  const unit = BigInt(10) ** BigInt(decimals - show);
  const bump = (Number.parseInt(invoiceId.replace(/-/g, "").slice(0, 8), 16) % 90) + 10;
  return base + BigInt(bump) * unit;
}

function publicOrderId() {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return `MX-PAY-${stamp}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function asAccount(row: AccountRow): BillingAccount {
  const expired = row.expires_at.getTime() <= Date.now();
  const planActive = row.plan === "monthly" && Boolean(row.plan_expires_at && row.plan_expires_at.getTime() > Date.now());
  return {
    credits: row.credits,
    usableCredits: expired ? 0 : row.credits,
    expiresAt: row.expires_at.toISOString(),
    expired,
    plan: planActive ? "monthly" : "free",
    planExpiresAt: row.plan_expires_at ? row.plan_expires_at.toISOString() : null,
    planActive,
    walletLimit: walletLimitFor(row.plan, row.plan_expires_at),
  };
}

function asInvoice(row: InvoiceRow): BillingInvoice {
  const asset = cryptoAssets.find((item) => item.id === row.asset);
  return {
    id: row.id,
    publicId: row.public_id ?? row.id,
    kind: row.kind,
    packId: row.pack_id,
    method: row.method ?? "crypto",
    usd: (row.usd_cents / 100).toFixed(2),
    credits: row.credits,
    asset: asset?.id ?? "",
    symbol: asset?.symbol ?? "",
    network: asset?.network ?? "",
    address: row.address,
    amount: row.amount_display,
    amountUnits: row.amount_units,
    status: row.status,
    expiresAt: row.expires_at.toISOString(),
    country: row.country ?? "",
    taxUsd: ((row.tax_cents ?? 0) / 100).toFixed(2),
    taxName: row.tax_name ?? "",
    subtotalUsd: ((row.subtotal_cents ?? row.usd_cents) / 100).toFixed(2),
  };
}

async function audit(actor: string, action: string, targetUid: string, invoiceId: string | null, detail: string) {
  const db = await billingDb();
  await db.query(
    `INSERT INTO billing_audit (actor, action, target_uid, invoice_id, detail) VALUES ($1, $2, $3, $4, $5)`,
    [actor, action, targetUid, invoiceId, detail],
  );
}

export async function ensureAccount(uid: string, email = "") {
  const cached = await cacheGetJson<BillingAccount>(redisKeys.account(uid));
  if (cached) return cached;

  const db = await billingDb();
  const existing = await db.query<AccountRow & { email: string | null }>(
    "SELECT email, credits, expires_at, plan, plan_expires_at FROM billing_accounts WHERE uid = $1",
    [uid],
  );
  if (existing.rows[0]) {
    if (email && existing.rows[0].email !== email) {
      await db.query(`UPDATE billing_accounts SET email = $2, updated_at = now() WHERE uid = $1`, [uid, email]);
    }
    const account = asAccount(existing.rows[0]);
    await cacheSetJson(redisKeys.account(uid), account, 15);
    return account;
  }

  const expires = addDays(welcomeDays);
  const inserted = await db.query<{ uid: string }>(
    `INSERT INTO billing_accounts (uid, email, credits, expires_at, plan)
     VALUES ($1, $2, $3, $4, 'free')
     ON CONFLICT (uid) DO NOTHING
     RETURNING uid`,
    [uid, email || null, welcomeCredits, expires.toISOString()],
  );
  if (inserted.rows[0]) {
    await db.query(`INSERT INTO billing_ledger (uid, delta, reason) VALUES ($1, $2, 'welcome')`, [uid, welcomeCredits]);
    await audit(uid, "welcome", uid, null, `${welcomeCredits} credits`);
  }
  const created = await db.query<AccountRow>(
    "SELECT credits, expires_at, plan, plan_expires_at FROM billing_accounts WHERE uid = $1",
    [uid],
  );
  const account = asAccount(created.rows[0]);
  await cacheSetJson(redisKeys.account(uid), account, 15);
  return account;
}

export async function spendLookupCredit(uid: string) {
  await ensureAccount(uid);
  const db = await billingDb();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const spent = await client.query<AccountRow>(
      `UPDATE billing_accounts
       SET credits = credits - $2, updated_at = now()
       WHERE uid = $1 AND credits >= $2 AND expires_at > now()
       RETURNING credits, expires_at, plan, plan_expires_at`,
      [uid, lookupCost],
    );
    if (!spent.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query(`INSERT INTO billing_ledger (uid, delta, reason) VALUES ($1, $2, 'lookup')`, [uid, -lookupCost]);
    await client.query("COMMIT");
    const account = asAccount(spent.rows[0]);
    await cacheSetJson(redisKeys.account(uid), account, 15);
    return account;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function refundLookupCredit(uid: string) {
  const db = await billingDb();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE billing_accounts SET credits = credits + $2, updated_at = now() WHERE uid = $1 AND expires_at > now()`,
      [uid, lookupCost],
    );
    await client.query(`INSERT INTO billing_ledger (uid, delta, reason) VALUES ($1, $2, 'lookup-refund')`, [uid, lookupCost]);
    await client.query("COMMIT");
    await invalidateAccountCache(uid);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function expireOpenOrders(uid: string) {
  const db = await billingDb();
  await db.query(
    `UPDATE billing_invoices
     SET status = 'expired', updated_at = now()
     WHERE uid = $1 AND status IN ('pending', 'verifying') AND expires_at <= now()`,
    [uid],
  );
}

export async function listInvoices(uid: string) {
  const cached = await cacheGetJson<BillingInvoice[]>(redisKeys.invoices(uid));
  if (cached) return cached;

  await expireOpenOrders(uid);
  const db = await billingDb();
  const rows = await db.query<InvoiceRow>(
    `SELECT * FROM billing_invoices WHERE uid = $1 ORDER BY created_at DESC LIMIT 12`,
    [uid],
  );
  const invoices = rows.rows.map(asInvoice);
  await cacheSetJson(redisKeys.invoices(uid), invoices, 10);
  return invoices;
}

export async function createInvoice(uid: string, packId: string, assetId: string, method: string, country = "XX") {
  const pack = getPack(packId);
  if (!pack) return null;
  if (method !== "crypto" && method !== "manual" && method !== "deposit") return null;
  const [, , tax] = await Promise.all([ensureAccount(uid), expireOpenOrders(uid), quoteTax(country, Math.round(pack.usd * 100))]);
  const totalUsd = tax.totalCents / 100;

  const db = await billingDb();
  const open = await db.query<{ id: string }>(
    `SELECT id FROM billing_invoices WHERE uid = $1 AND status IN ('pending', 'verifying', 'needs_review') LIMIT 1`,
    [uid],
  );
  if (open.rows[0]) return { error: "open" as const };

  const id = randomUUID();
  const publicId = publicOrderId();
  const hours = method === "manual" || method === "deposit" ? manualInvoiceHours : invoiceHours;
  const expires = new Date(Date.now() + hours * 60 * 60 * 1000);

  if (method === "manual" || method === "deposit") {
    await db.query(
      `INSERT INTO billing_invoices
        (id, public_id, uid, kind, pack_id, method, usd_cents, credits, days, asset, address, amount_units, amount_display, status, expires_at, country, jurisdiction, tax_cents, tax_name, tax_id, subtotal_cents)
       VALUES ($1,$2,$3,$4,$5,$18,$6,$7,$8,'','',$9,$10,'pending',$11,$12,$13,$14,$15,$16,$17)`,
      [
        id,
        publicId,
        uid,
        pack.kind,
        pack.id,
        tax.totalCents,
        pack.credits,
        pack.days,
        "0",
        totalUsd.toFixed(2),
        expires.toISOString(),
        tax.country,
        tax.jurisdiction,
        tax.taxCents,
        tax.taxName,
        tax.taxId,
        tax.subtotalCents,
        method,
      ],
    );
    await audit(uid, "order-created", uid, id, `${publicId} ${method} ${pack.id}`);
    await invalidateAccountCache(uid);
    return {
      invoice: {
        id,
        publicId,
        kind: pack.kind,
        packId: pack.id,
        method,
        usd: totalUsd.toFixed(2),
        credits: pack.credits,
        asset: "",
        symbol: "",
        network: "",
        address: "",
        amount: totalUsd.toFixed(2),
        amountUnits: "0",
        status: "pending",
        expiresAt: expires.toISOString(),
        country: tax.country,
        taxUsd: (tax.taxCents / 100).toFixed(2),
        taxName: tax.taxName,
        subtotalUsd: (tax.subtotalCents / 100).toFixed(2),
      } satisfies BillingInvoice,
    };
  }

  const asset = cryptoAssets.find((item) => item.id === assetId);
  if (!asset) return null;
  const price = await priceUsd(asset.symbol as PriceSymbol);
  if (!price) return { error: "price" as const };
  const quote = quoteFromPrice(totalUsd, price, asset.decimals);
  if (!quote) return null;
  const units = uniqueUnits(BigInt(quote.units), asset.decimals, id);

  await db.query(
    `INSERT INTO billing_invoices
      (id, public_id, uid, kind, pack_id, method, usd_cents, credits, days, asset, address, amount_units, amount_display, status, expires_at, country, jurisdiction, tax_cents, tax_name, tax_id, subtotal_cents)
     VALUES ($1,$2,$3,$4,$5,'crypto',$6,$7,$8,$9,$10,$11,$12,'pending',$13,$14,$15,$16,$17,$18,$19)`,
    [
      id,
      publicId,
      uid,
      pack.kind,
      pack.id,
      tax.totalCents,
      pack.credits,
      pack.days,
      asset.id,
      asset.address,
      units.toString(),
      formatUnits(units, asset.decimals),
      expires.toISOString(),
      tax.country,
      tax.jurisdiction,
      tax.taxCents,
      tax.taxName,
      tax.taxId,
      tax.subtotalCents,
    ],
  );
  await audit(uid, "order-created", uid, id, `${publicId} crypto ${pack.id} ${asset.id}`);
  await invalidateAccountCache(uid);

  return {
    invoice: {
      id,
      publicId,
      kind: pack.kind,
      packId: pack.id,
      method: "crypto",
      usd: totalUsd.toFixed(2),
      credits: pack.credits,
      asset: asset.id,
      symbol: asset.symbol,
      network: asset.network,
      address: asset.address,
      amount: formatUnits(units, asset.decimals),
      amountUnits: units.toString(),
      status: "pending",
      expiresAt: expires.toISOString(),
      country: tax.country,
      taxUsd: (tax.taxCents / 100).toFixed(2),
      taxName: tax.taxName,
      subtotalUsd: (tax.subtotalCents / 100).toFixed(2),
    } satisfies BillingInvoice,
  };
}

export async function cancelInvoice(uid: string, invoiceId: string) {
  const db = await billingDb();
  const result = await db.query(
    `UPDATE billing_invoices SET status = 'cancelled', updated_at = now()
     WHERE id = $1 AND uid = $2 AND status = 'pending'`,
    [invoiceId, uid],
  );
  if (!result.rowCount) return false;
  await audit(uid, "order-cancelled", uid, invoiceId, "cancelled by account");
  await invalidateAccountCache(uid);
  return true;
}

async function fulfillInvoice(invoice: InvoiceRow, actor: string, hash: string | null, note: string) {
  await ensureAccount(invoice.uid);
  const db = await billingDb();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query<{ status: string }>(
      "SELECT status FROM billing_invoices WHERE id = $1 FOR UPDATE",
      [invoice.id],
    );
    if (locked.rows[0]?.status === "paid") {
      await client.query("COMMIT");
      return { ok: true as const, account: await ensureAccount(invoice.uid) };
    }
    if (!locked.rows[0] || !["pending", "verifying", "needs_review"].includes(locked.rows[0].status)) {
      await client.query("ROLLBACK");
      return { ok: false as const, error: "expired" };
    }
    await client.query(
      `UPDATE billing_invoices
       SET status = 'paid', tx_hash = COALESCE($2, tx_hash),
           reviewer = $3, review_note = $4, paid_at = now(), updated_at = now()
       WHERE id = $1`,
      [invoice.id, hash, actor, note],
    );
    const current = await client.query<AccountRow>(
      "SELECT credits, expires_at, plan, plan_expires_at FROM billing_accounts WHERE uid = $1 FOR UPDATE",
      [invoice.uid],
    );
    const row = current.rows[0];
    const creditsActive = row && row.expires_at.getTime() > Date.now();
    const nextCredits = (creditsActive ? row.credits : 0) + invoice.credits;
    const creditBase = creditsActive ? row.expires_at : new Date();
    const nextCreditExpiry = addDays(invoice.days, creditBase > new Date() ? creditBase : new Date());
    let nextPlan = row?.plan ?? "free";
    let nextPlanExpiry = row?.plan_expires_at ?? null;
    if (invoice.kind === "subscription") {
      const planBase = nextPlanExpiry && nextPlanExpiry.getTime() > Date.now() ? nextPlanExpiry : new Date();
      nextPlan = "monthly";
      nextPlanExpiry = addDays(invoice.days, planBase);
    }
    await client.query(
      `UPDATE billing_accounts
       SET credits = $2, expires_at = $3, plan = $4, plan_expires_at = $5, updated_at = now()
       WHERE uid = $1`,
      [invoice.uid, nextCredits, nextCreditExpiry.toISOString(), nextPlan, nextPlanExpiry ? nextPlanExpiry.toISOString() : null],
    );
    await client.query(`INSERT INTO billing_ledger (uid, delta, reason, invoice_id) VALUES ($1, $2, $3, $4)`, [
      invoice.uid,
      invoice.credits,
      invoice.kind,
      invoice.id,
    ]);
    await client.query(
      `INSERT INTO billing_audit (actor, action, target_uid, invoice_id, detail) VALUES ($1, $2, $3, $4, $5)`,
      [actor, "order-paid", invoice.uid, invoice.id, note],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    const message = error instanceof Error ? error.message : "";
    if (message.includes("billing_invoices_tx_hash_key")) return { ok: false as const, error: "used" };
    throw error;
  } finally {
    client.release();
  }
  await invalidateAccountCache(invoice.uid);
  return { ok: true as const, account: await ensureAccount(invoice.uid) };
}

export async function confirmInvoice(uid: string, invoiceId: string, txHash: string, senderAddress = "") {
  const db = await billingDb();
  const found = await db.query<InvoiceRow>("SELECT * FROM billing_invoices WHERE id = $1 AND uid = $2", [invoiceId, uid]);
  const invoice = found.rows[0];
  if (!invoice) return { ok: false as const, error: "invoice" };
  if (invoice.status === "paid") return { ok: true as const, account: await ensureAccount(uid) };
  if (!["pending", "verifying", "needs_review"].includes(invoice.status) || invoice.expires_at.getTime() <= Date.now()) {
    return { ok: false as const, error: "expired" };
  }

  if ((invoice.method ?? "crypto") === "manual" || invoice.method === "deposit") {
    const reference = txHash.trim();
    if (reference.length < 4) return { ok: false as const, error: "confirm" };
    await db.query(
      `UPDATE billing_invoices
       SET status = 'needs_review', payment_reference = $2, sender_address = $3, updated_at = now()
       WHERE id = $1`,
      [invoice.id, reference, senderAddress.trim() || null],
    );
    await audit(uid, invoice.method === "deposit" ? "deposit-submitted" : "manual-submitted", uid, invoice.id, reference);
    await invalidateAccountCache(uid);
    return { ok: true as const, review: true as const, account: await ensureAccount(uid) };
  }

  const paid = await verifyPayment({
    asset: invoice.asset as CryptoAssetId,
    address: invoice.address,
    amountUnits: invoice.amount_units,
    txHash: txHash.trim(),
    notBefore: invoice.created_at,
    senderAddress: senderAddress.trim() || undefined,
  });
  if (!paid.ok && paid.error === "hash") return paid;
  await db.query(
    `UPDATE billing_invoices SET sender_address = COALESCE($2, sender_address), updated_at = now() WHERE id = $1`,
    [invoice.id, senderAddress.trim() || null],
  );
  if (!paid.ok) {
    const nextStatus = paid.error === "pending" ? "verifying" : "needs_review";
    await db.query(`UPDATE billing_invoices SET status = $2, payment_reference = $3, updated_at = now() WHERE id = $1 AND status <> 'paid'`, [
      invoice.id,
      nextStatus,
      txHash.trim(),
    ]);
    await audit(uid, "verify-failed", uid, invoice.id, paid.error);
    await invalidateAccountCache(uid);
    return paid;
  }

  return fulfillInvoice(invoice, uid, paid.hash, "chain-verified");
}

export async function listReviewQueue() {
  const db = await billingDb();
  await db.query(
    `UPDATE billing_invoices SET status = 'expired', updated_at = now()
     WHERE status IN ('pending', 'verifying') AND expires_at <= now()`,
  );
  const rows = await db.query<InvoiceRow & { email: string | null }>(
    `SELECT i.*, a.email
     FROM billing_invoices i
     LEFT JOIN billing_accounts a ON a.uid = i.uid
     WHERE i.status IN ('needs_review', 'verifying', 'pending')
     ORDER BY i.created_at ASC
     LIMIT 50`,
  );
  return rows.rows.map((row) => ({
    ...asInvoice(row),
    uid: row.uid,
    email: row.email ?? "",
    paymentReference: row.payment_reference ?? row.tx_hash ?? "",
  }));
}

export async function reviewInvoice(actor: string, invoiceId: string, decision: "approve" | "reject", note: string) {
  if (note.trim().length < 4) return { ok: false as const, error: "note" };
  const db = await billingDb();
  const found = await db.query<InvoiceRow>("SELECT * FROM billing_invoices WHERE id = $1", [invoiceId]);
  const invoice = found.rows[0];
  if (!invoice) return { ok: false as const, error: "invoice" };
  if (invoice.status === "paid") return { ok: true as const, account: await ensureAccount(invoice.uid) };
  if (decision === "reject") {
    await db.query(
      `UPDATE billing_invoices SET status = 'rejected', reviewer = $2, review_note = $3, updated_at = now() WHERE id = $1`,
      [invoice.id, actor, note.trim()],
    );
    await audit(actor, "order-rejected", invoice.uid, invoice.id, note.trim());
    await invalidateAccountCache(invoice.uid);
    return { ok: true as const };
  }
  const chainHash =
    (invoice.method ?? "crypto") === "crypto" ? invoice.tx_hash ?? invoice.payment_reference ?? null : null;
  return fulfillInvoice(invoice, actor, chainHash, note.trim());
}

export async function grantAccount(
  actor: string,
  uid: string,
  input: { credits?: number; days?: number; plan?: string; note: string },
) {
  if (input.note.trim().length < 4) return { ok: false as const, error: "note" };
  await ensureAccount(uid);
  const db = await billingDb();
  const current = await db.query<AccountRow>(
    "SELECT credits, expires_at, plan, plan_expires_at FROM billing_accounts WHERE uid = $1",
    [uid],
  );
  const row = current.rows[0];
  const credits = Math.max(0, Math.floor(input.credits ?? 0));
  const days = Math.max(0, Math.floor(input.days ?? 0));
  const nextCredits = row.credits + credits;
  const nextExpiry = days > 0 ? addDays(days, row.expires_at.getTime() > Date.now() ? row.expires_at : new Date()) : row.expires_at;
  const nextPlan = input.plan === "monthly" ? "monthly" : row.plan;
  const nextPlanExpiry =
    input.plan === "monthly"
      ? addDays(days || 30, row.plan_expires_at && row.plan_expires_at.getTime() > Date.now() ? row.plan_expires_at : new Date())
      : row.plan_expires_at;
  await db.query(
    `UPDATE billing_accounts
     SET credits = $2, expires_at = $3, plan = $4, plan_expires_at = $5, updated_at = now()
     WHERE uid = $1`,
    [uid, nextCredits, nextExpiry.toISOString(), nextPlan, nextPlanExpiry ? nextPlanExpiry.toISOString() : null],
  );
  if (credits > 0) {
    await db.query(`INSERT INTO billing_ledger (uid, delta, reason) VALUES ($1, $2, 'admin-grant')`, [uid, credits]);
  }
  await audit(actor, "admin-grant", uid, null, input.note.trim());
  await invalidateAccountCache(uid);
  return { ok: true as const, account: await ensureAccount(uid) };
}
