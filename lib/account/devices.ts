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

function cookieValue(request: Request) {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === DEVICE_COOKIE) return decodeURIComponent(rest.join("=")).trim();
  }
  return "";
}

export function deviceIdFrom(request: Request) {
  const value = cookieValue(request);
  return /^[a-f0-9]{32,64}$/i.test(value) ? value.toLowerCase() : "";
}

export function newDeviceId() {
  return randomBytes(16).toString("hex");
}

export async function ensureDeviceCookie(request: Request) {
  const existing = deviceIdFrom(request);
  if (existing) return existing;
  const created = newDeviceId();
  const store = await cookies();
  store.set(DEVICE_COOKIE, created, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });
  return created;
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
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}:…`;
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.x` : "network";
}

function ipHash(ip: string) {
  return hashCode(`ip:${ip}`);
}

export async function assessSignInRisk(request: Request, uid: string, deviceId = deviceIdFrom(request)) {
  const db = await securityDb();
  const ip = clientIp(request);
  const network = ipHash(ip);
  const [device, knownNetwork] = await Promise.all([
    deviceId
      ? db.query<{ trusted_at: Date | null }>(
          `SELECT trusted_at FROM account_devices
           WHERE uid = $1 AND device_id = $2 AND trusted_at > now() - make_interval(days => $3)`,
          [uid, deviceId, TRUST_DAYS],
        )
      : Promise.resolve({ rows: [] as Array<{ trusted_at: Date | null }> }),
    db.query(
      `SELECT 1 FROM account_networks
       WHERE uid = $1 AND ip_hash = $2 AND last_seen > now() - make_interval(days => $3)`,
      [uid, network, TRUST_DAYS],
    ),
  ]);
  const sameDevice = Boolean(device.rows[0]?.trusted_at);
  const sameNetwork = (knownNetwork.rowCount ?? 0) > 0;
  return {
    familiar: sameDevice || sameNetwork,
    sameDevice,
    sameNetwork,
    deviceId,
    ip,
  };
}

export async function rememberTrust(request: Request, uid: string) {
  const deviceId = (await ensureDeviceCookie(request)) || deviceIdFrom(request);
  if (!deviceId) return;
  const db = await securityDb();
  const ip = clientIp(request);
  const label = deviceLabel(request);
  await db.query(
    `INSERT INTO account_devices (uid, device_id, label, last_ip_hash, trusted_at, last_seen)
     VALUES ($1, $2, $3, $4, now(), now())
     ON CONFLICT (uid, device_id) DO UPDATE SET
       label = EXCLUDED.label,
       last_ip_hash = EXCLUDED.last_ip_hash,
       trusted_at = now(),
       last_seen = now()`,
    [uid, deviceId, label, ipHash(ip)],
  );
  await db.query(
    `INSERT INTO account_networks (uid, ip_hash, last_seen)
     VALUES ($1, $2, now())
     ON CONFLICT (uid, ip_hash) DO UPDATE SET last_seen = now()`,
    [uid, ipHash(ip)],
  );
}

export async function touchAccountSession(request: Request, uid: string, sessionId: string) {
  const db = await securityDb();
  const deviceId = deviceIdFrom(request) || "unknown";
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
  return rows.rows.map((row) => ({
    id: row.session_id,
    label: row.label,
    network: row.ip_hint,
    current: row.session_id === currentId,
    lastSeen: row.last_seen.toISOString(),
    createdAt: row.created_at.toISOString(),
  }));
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

export async function revokeOtherSessions(uid: string, currentId: string) {
  const db = await securityDb();
  const result = await db.query(
    `UPDATE account_sessions SET revoked_at = now()
     WHERE uid = $1 AND session_id <> $2 AND revoked_at IS NULL`,
    [uid, currentId],
  );
  return result.rowCount ?? 0;
}
