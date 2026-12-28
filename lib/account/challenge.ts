import "server-only";
import { securityDb } from "@/lib/account/store";

export async function putChallenge(key: string, value: unknown, ttlSeconds: number) {
  const db = await securityDb();
  await db.query(`DELETE FROM account_challenges WHERE expires_at < now()`);
  await db.query(
    `INSERT INTO account_challenges (key, value, expires_at)
     VALUES ($1, $2::jsonb, now() + make_interval(secs => $3))
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at`,
    [key, JSON.stringify(value), ttlSeconds],
  );
}

export async function getChallenge<T>(key: string): Promise<T | null> {
  const db = await securityDb();
  const result = await db.query<{ value: T }>(
    `SELECT value FROM account_challenges WHERE key = $1 AND expires_at > now()`,
    [key],
  );
  return result.rows[0]?.value ?? null;
}

export async function takeChallenge<T>(key: string): Promise<T | null> {
  const db = await securityDb();
  const result = await db.query<{ value: T }>(
    `DELETE FROM account_challenges WHERE key = $1 AND expires_at > now() RETURNING value`,
    [key],
  );
  return result.rows[0]?.value ?? null;
}

export async function dropChallenge(key: string) {
  const db = await securityDb();
  await db.query(`DELETE FROM account_challenges WHERE key = $1`, [key]);
}

export async function overLimit(key: string, max: number, windowSeconds: number) {
  const db = await securityDb();
  const result = await db.query<{ n: number }>(
    `INSERT INTO account_challenges AS c (key, value, expires_at)
     VALUES ($1, '{"n":1}'::jsonb, now() + make_interval(secs => $2))
     ON CONFLICT (key) DO UPDATE SET
       value = CASE WHEN c.expires_at <= now() THEN '{"n":1}'::jsonb
                    ELSE jsonb_build_object('n', (c.value->>'n')::int + 1) END,
       expires_at = CASE WHEN c.expires_at <= now() THEN EXCLUDED.expires_at ELSE c.expires_at END
     RETURNING (value->>'n')::int AS n`,
    [`limit:${key}`, windowSeconds],
  );
  return (result.rows[0]?.n ?? 0) > max;
}

export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return request.headers.get("cf-connecting-ip")?.trim() || forwarded || "local";
}
