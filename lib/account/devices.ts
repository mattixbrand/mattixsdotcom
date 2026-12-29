import "server-only";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { clientIp } from "@/lib/account/challenge";
import { hashCode } from "@/lib/account/crypto";
import { securityDb } from "@/lib/account/store";

export const DEVICE_COOKIE = "mattix_device";
const TRUST_DAYS = 180;
const DEVICE_MAX_AGE = 400 * 24 * 60 * 60;

export type AccountDeviceSession = {
  id: string;
  label: string;
  network: string;
  current: boolean;
  lastSeen: string;
  createdAt: string;
};

type SessionRow = {
  session_id: string;
  device_id: string;
  label: string;
  ip_hint: string;
  last_seen: Date;
  created_at: Date;
  revoked_at: Date | null;
};

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: DEVICE_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  };
}

function validDeviceId(value: string) {
  return /^[a-f0-9]{32,64}$/i.test(value) ? value.toLowerCase() : "";
}

function cookieFromHeader(request: Request) {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === DEVICE_COOKIE) return validDeviceId(decodeURIComponent(rest.join("=")).trim());
  }
  return "";
}

export function deviceIdFrom(request: Request) {
  return cookieFromHeader(request);
}

export function newDeviceId() {
  return randomBytes(16).toString("hex");
}

export function normalizeIp(ip: string) {
  const clean = ip.trim().toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  if (!clean || clean === "local" || clean === "::1" || clean === "127.0.0.1") return "local";
  return clean.startsWith("::ffff:") ? clean.slice(7) : clean;
}

async function writeDeviceCookie(deviceId: string) {
  const store = await cookies();
  store.set(DEVICE_COOKIE, deviceId, cookieOptions());
}

async function readDeviceId(request: Request) {
  const store = await cookies();
  return validDeviceId(store.get(DEVICE_COOKIE)?.value ?? "") || cookieFromHeader(request);
}

export async function ensureDeviceCookie(request: Request, uid?: string) {
  return resolveDeviceId(request, uid);
}

export function deviceLabel(request: Request) {
  const ua = request.headers.get("user-agent") ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const system = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "device";
  return `${browser} on ${system}`;
}

export function networkHint(ip: string) {
  const normalized = normalizeIp(ip);
  if (normalized === "local") return "local";
  if (normalized.includes(":")) return `${normalized.split(":").slice(0, 3).join(":")}:…`;
  const parts = normalized.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.x` : "network";
}

function ipHash(ip: string) {
  return hashCode(`ip:${normalizeIp(ip)}`);
}

async function trustedDevice(uid: string, deviceId: string) {
  if (!deviceId) return false;
  const db = await securityDb();
  const row = await db.query(
    `SELECT 1 FROM account_devices
     WHERE uid = $1 AND device_id = $2 AND trusted_at > now() - make_interval(days => $3)`,
    [uid, deviceId, TRUST_DAYS],
  );
  return (row.rowCount ?? 0) > 0;
}

async function recoverTrustedDevice(uid: string, request: Request) {
  const db = await securityDb();
  const row = await db.query<{ device_id: string }>(
    `SELECT device_id FROM account_devices
     WHERE uid = $1 AND label = $2 AND last_ip_hash = ANY($3::text[])
       AND trusted_at > now() - make_interval(days => $4)
     ORDER BY last_seen DESC
     LIMIT 1`,
    [uid, deviceLabel(request), [ipHash(clientIp(request)), hashCode(`ip:${clientIp(request)}`)], TRUST_DAYS],
  );
  return row.rows[0]?.device_id ?? "";
}

export async function resolveDeviceId(request: Request, uid?: string) {
  const cookieId = await readDeviceId(request);
  if (cookieId && (!uid || (await trustedDevice(uid, cookieId)))) {
    await writeDeviceCookie(cookieId);
    return cookieId;
  }
  if (uid) {
    const recovered = await recoverTrustedDevice(uid, request);
    if (recovered) {
      await writeDeviceCookie(recovered);
      return recovered;
    }
  }
  const deviceId = cookieId || newDeviceId();
  await writeDeviceCookie(deviceId);
  return deviceId;
}

export async function assessSignInRisk(
  request: Request,
  uid: string,
  deviceId = "",
  credentialId = "",
) {
  const db = await securityDb();
  const ip = clientIp(request);
  const network = ipHash(ip);
  const legacyNetwork = hashCode(`ip:${ip}`);
  const resolved = deviceId || (await resolveDeviceId(request, uid));
  const [device, knownNetwork, knownPasskey] = await Promise.all([
    resolved
      ? db.query<{ trusted_at: Date | null }>(
          `SELECT trusted_at FROM account_devices
           WHERE uid = $1 AND device_id = $2 AND trusted_at > now() - make_interval(days => $3)`,
          [uid, resolved, TRUST_DAYS],
        )
      : Promise.resolve({ rows: [] as Array<{ trusted_at: Date | null }> }),
    db.query(
      `SELECT 1 FROM account_networks
       WHERE uid = $1 AND ip_hash = ANY($2::text[]) AND last_seen > now() - make_interval(days => $3)`,
      [uid, [network, legacyNetwork], TRUST_DAYS],
    ),
    credentialId
      ? db.query<{ last_device_id: string | null; last_ip_hash: string | null }>(
          `SELECT last_device_id, last_ip_hash FROM account_passkeys WHERE uid = $1 AND credential_id = $2`,
          [uid, credentialId],
        )
      : Promise.resolve({ rows: [] as Array<{ last_device_id: string | null; last_ip_hash: string | null }> }),
  ]);
  const sameDevice = Boolean(device.rows[0]?.trusted_at);
  const sameNetwork = (knownNetwork.rowCount ?? 0) > 0;
  const passkey = knownPasskey.rows[0];
  const samePasskeyDevice = Boolean(passkey?.last_device_id && passkey.last_device_id === resolved);
  const samePasskeyNetwork = Boolean(passkey?.last_ip_hash && passkey.last_ip_hash === network);
  return {
    familiar: sameDevice || sameNetwork || samePasskeyDevice || samePasskeyNetwork,
    sameDevice,
    sameNetwork,
    deviceId: resolved,
    ip,
  };
}

export async function rememberTrust(request: Request, uid: string, credentialId = "") {
  const deviceId = await resolveDeviceId(request, uid);
  if (!deviceId) return;
  const db = await securityDb();
  const ip = clientIp(request);
  const label = deviceLabel(request);
  const network = ipHash(ip);
  await db.query(
    `INSERT INTO account_devices (uid, device_id, label, last_ip_hash, trusted_at, last_seen)
     VALUES ($1, $2, $3, $4, now(), now())
     ON CONFLICT (uid, device_id) DO UPDATE SET
       label = EXCLUDED.label,
       last_ip_hash = EXCLUDED.last_ip_hash,
       trusted_at = now(),
       last_seen = now()`,
    [uid, deviceId, label, network],
  );
  await db.query(
    `INSERT INTO account_networks (uid, ip_hash, last_seen)
     VALUES ($1, $2, now())
     ON CONFLICT (uid, ip_hash) DO UPDATE SET last_seen = now()`,
    [uid, network],
  );
  if (credentialId) await bindPasskeyDevice(uid, credentialId, deviceId, network);
}

export async function bindPasskeyDevice(uid: string, credentialId: string, deviceId: string, network: string) {
  const db = await securityDb();
  await db.query(
    `UPDATE account_passkeys
     SET last_device_id = $3, last_ip_hash = $4, last_used_at = now()
     WHERE uid = $1 AND credential_id = $2`,
    [uid, credentialId, deviceId, network],
  );
}

export async function touchAccountSession(request: Request, uid: string, sessionId: string) {
  const db = await securityDb();
  const deviceId = await resolveDeviceId(request, uid);
  const existing = await db.query<SessionRow>(
    `SELECT session_id, device_id, label, ip_hint, last_seen, created_at, revoked_at
     FROM account_sessions WHERE uid = $1 AND session_id = $2`,
    [uid, sessionId],
  );
  if (existing.rows[0]?.revoked_at) return false;
  await db.query(
    `INSERT INTO account_sessions (uid, session_id, device_id, label, ip_hint, last_seen)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (uid, session_id) DO UPDATE SET
       device_id = EXCLUDED.device_id,
       label = EXCLUDED.label,
       ip_hint = EXCLUDED.ip_hint,
       last_seen = now()
     WHERE account_sessions.revoked_at IS NULL`,
    [uid, sessionId, deviceId, deviceLabel(request), networkHint(clientIp(request))],
  );
  return true;
}

export async function listAccountSessions(uid: string, currentId: string): Promise<AccountDeviceSession[]> {
  const db = await securityDb();
  const rows = await db.query<SessionRow>(
    `SELECT session_id, device_id, label, ip_hint, last_seen, created_at, revoked_at
     FROM account_sessions
     WHERE uid = $1 AND revoked_at IS NULL AND last_seen > now() - interval '90 days'
     ORDER BY last_seen DESC`,
    [uid],
  );
  const current = rows.rows.find((row) => row.session_id === currentId);
  const grouped = new Map<string, AccountDeviceSession>();
  for (const row of rows.rows) {
    const id = row.device_id === "unknown" && current ? current.device_id : row.device_id;
    const existing = grouped.get(id);
    const currentDevice = row.session_id === currentId || id === current?.device_id;
    if (!existing) {
      grouped.set(id, {
        id,
        label: row.label,
        network: row.ip_hint,
        current: currentDevice,
        lastSeen: row.last_seen.toISOString(),
        createdAt: row.created_at.toISOString(),
      });
      continue;
    }
    existing.current = existing.current || currentDevice;
    if (row.created_at.toISOString() < existing.createdAt) existing.createdAt = row.created_at.toISOString();
  }
  return [...grouped.values()];
}

export async function revokeAccountSession(uid: string, sessionId: string) {
  const db = await securityDb();
  const result = await db.query(
    `UPDATE account_sessions SET revoked_at = now()
     WHERE uid = $1 AND session_id = $2 AND revoked_at IS NULL`,
    [uid, sessionId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function revokeDeviceSessions(uid: string, deviceId: string) {
  const db = await securityDb();
  const result = await db.query(
    `UPDATE account_sessions SET revoked_at = now()
     WHERE uid = $1 AND device_id = $2 AND revoked_at IS NULL
     RETURNING session_id`,
    [uid, deviceId],
  );
  return result.rows.map((row) => row.session_id as string);
}

export async function revokeOtherSessions(uid: string, currentId: string) {
  const db = await securityDb();
  const current = await db.query<{ device_id: string }>(
    `SELECT device_id FROM account_sessions WHERE uid = $1 AND session_id = $2`,
    [uid, currentId],
  );
  const deviceId = current.rows[0]?.device_id ?? "";
  const result = await db.query(
    `UPDATE account_sessions SET revoked_at = now()
     WHERE uid = $1 AND session_id <> $2 AND revoked_at IS NULL
       AND ($3 = '' OR device_id <> $3)`,
    [uid, currentId, deviceId],
  );
  return result.rowCount ?? 0;
}
