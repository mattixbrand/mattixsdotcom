import "server-only";
import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { billingDb, migrateOnce } from "@/lib/billing/db";
import { listAccountEmails } from "@/lib/firebase/admin";
import { isLocale } from "@/lib/i18n/config";
import { sendMail } from "@/lib/mail";

export type MailSubscriber = {
  email: string;
  name: string;
  uid: string;
  source: string;
  locale: string;
  status: string;
};

const globalForMail = globalThis as { mattixMailSchema?: Promise<void> };

async function migrateMail() {
  await billingDb();
  await migrateOnce("mail", 1, (sql) => {
    sql(`
      CREATE TABLE IF NOT EXISTS mail_subscribers (
        email TEXT PRIMARY KEY,
        name TEXT,
        uid TEXT,
        source TEXT NOT NULL,
        locale TEXT,
        status TEXT NOT NULL DEFAULT 'subscribed',
        token TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    sql(`CREATE INDEX IF NOT EXISTS mail_subscribers_uid_idx ON mail_subscribers (uid)`);
    sql(`CREATE INDEX IF NOT EXISTS mail_subscribers_status_idx ON mail_subscribers (status)`);
    sql(`CREATE INDEX IF NOT EXISTS mail_subscribers_token_idx ON mail_subscribers (token)`);
  });
}

export async function mailDb() {
  if (!globalForMail.mattixMailSchema) globalForMail.mattixMailSchema = migrateMail();
  try {
    await globalForMail.mattixMailSchema;
  } catch (error) {
    globalForMail.mattixMailSchema = undefined;
    throw error;
  }
  return billingDb();
}

function cleanEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function upsertSubscriber(input: {
  email: string;
  name?: string;
  uid?: string;
  source: string;
  locale?: string;
}) {
  const email = cleanEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return null;
  const db = await mailDb();
  const token = randomBytes(18).toString("hex");
  const locale = input.locale && isLocale(input.locale) ? input.locale : null;
  const result = await db.query<{ email: string; token: string; status: string; locale: string; created: boolean }>(
    `INSERT INTO mail_subscribers (email, name, uid, source, locale, status, token)
     VALUES ($1, $2, $3, $4, $5, 'subscribed', $6)
     ON CONFLICT (email) DO UPDATE SET
       name = CASE
         WHEN EXCLUDED.source = 'contact' AND mail_subscribers.source = 'account' THEN COALESCE(mail_subscribers.name, EXCLUDED.name)
         ELSE COALESCE(NULLIF(EXCLUDED.name, ''), mail_subscribers.name)
       END,
       uid = COALESCE(NULLIF(EXCLUDED.uid, ''), mail_subscribers.uid),
       locale = COALESCE(NULLIF(EXCLUDED.locale, ''), mail_subscribers.locale),
       source = CASE
         WHEN mail_subscribers.source = 'account' THEN mail_subscribers.source
         ELSE EXCLUDED.source
       END,
       updated_at = now()
     RETURNING email, token, status, COALESCE(locale, '') AS locale, (xmax = 0) AS created`,
    [email, input.name?.trim().slice(0, 80) || null, input.uid || null, input.source, locale, token],
  );
  return result.rows[0] ?? null;
}

export function unsubscribeUrl(subscriber: { token: string; locale?: string }) {
  const locale = subscriber.locale && isLocale(subscriber.locale) ? subscriber.locale : "en";
  return `https://www.mattixs.com/${locale}/unsubscribe?token=${subscriber.token}`;
}

export async function registerAccountSubscriber(input: { uid: string; email: string; name?: string; locale?: string }) {
  const email = cleanEmail(input.email);
  if (!email) return null;
  const db = await mailDb();
  const existing = await db.query<{ status: string; uid: string | null; source: string }>(
    `SELECT status, uid, source FROM mail_subscribers WHERE email = $1`,
    [email],
  );
  const current = existing.rows[0];
  if (current?.uid === input.uid && current.source === "account") return current.status;
  const subscriber = await upsertSubscriber({ ...input, email, source: "account" });
  if (subscriber?.created) {
    after(() => sendMail({
      to: subscriber.email,
      subject: "Welcome to Mattix",
      text: `Your Mattix Account is ready.\n\nManage your account and security at https://www.mattixs.com/en/account\n\nWe may send account reminders and notices to this address.\nUnsubscribe: ${unsubscribeUrl(subscriber)}`,
    }).catch(() => null));
  }
  return subscriber?.status ?? null;
}

export async function setSubscriberStatus(email: string, subscribed: boolean) {
  const db = await mailDb();
  const result = await db.query<{ status: string }>(
    `UPDATE mail_subscribers SET status = $2, updated_at = now() WHERE email = $1 RETURNING status`,
    [cleanEmail(email), subscribed ? "subscribed" : "unsubscribed"],
  );
  return result.rows[0]?.status ?? null;
}

export async function unsubscribeByToken(token: string) {
  if (!token || token.length > 80) return false;
  const db = await mailDb();
  const result = await db.query(
    `UPDATE mail_subscribers SET status = 'unsubscribed', updated_at = now() WHERE token = $1 RETURNING email`,
    [token],
  );
  return Boolean(result.rows[0]);
}

export async function backfillAccountSubscribers() {
  const db = await mailDb();
  const accounts = await db.query<{ uid: string; email: string }>(
    `SELECT uid, email FROM billing_accounts WHERE email IS NOT NULL AND email <> ''`,
  );
  const firebase = await listAccountEmails().catch(() => []);
  const known = await db.query<{ email: string }>(`SELECT email FROM mail_subscribers WHERE source = 'account'`);
  const seen = new Set(known.rows.map((row) => row.email));
  for (const row of [...firebase, ...accounts.rows.map((item) => ({ ...item, name: "" }))]) {
    const email = cleanEmail(row.email);
    if (seen.has(email)) continue;
    seen.add(email);
    await upsertSubscriber({ email, uid: row.uid, name: row.name, source: "account" });
  }
}

export type MailAudience = "all" | "account" | "contact";

export async function listSubscribers(audience: MailAudience = "all", only = "") {
  const db = await mailDb();
  const result = await db.query<MailSubscriber & { token: string }>(
    `SELECT email, COALESCE(name, '') AS name, COALESCE(uid, '') AS uid, source, COALESCE(locale, '') AS locale, status, token
     FROM mail_subscribers
     WHERE status = 'subscribed'
       AND ($1 = 'all' OR source = $1)
       AND ($2 = '' OR email = $2)
     ORDER BY email`,
    [audience, cleanEmail(only)],
  );
  return result.rows;
}

export async function subscriberCounts() {
  await backfillAccountSubscribers().catch(() => undefined);
  const db = await mailDb();
  const result = await db.query<{ source: string; status: string; n: number }>(
    `SELECT source, status, count(*)::int AS n FROM mail_subscribers GROUP BY source, status`,
  );
  const counts = { account: 0, contact: 0, unsubscribed: 0 };
  for (const row of result.rows) {
    if (row.status !== "subscribed") counts.unsubscribed += row.n;
    else if (row.source === "account") counts.account += row.n;
    else counts.contact += row.n;
  }
  return counts;
}
