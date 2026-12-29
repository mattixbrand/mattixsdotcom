import "server-only";
import { createHash } from "node:crypto";
import { getChallenge, putChallenge } from "@/lib/account/challenge";
import { rememberTrust, touchAccountSession } from "@/lib/account/devices";
import { mfaRequired, readSecurity, type AccountSecurity } from "@/lib/account/store";
import { isBillingAdmin } from "@/lib/env";
import { bearerToken, verifySession, type FirebaseSession } from "@/lib/firebase/verify";

export type AccountSession = FirebaseSession & {
  sessionId: string;
  mfaOk: boolean;
  mfaRequired: boolean;
  security: AccountSecurity;
};

// Firebase rotates ID tokens hourly, but auth_time stays fixed for one sign-in.
function sessionId(uid: string, token: string) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
      auth_time?: number;
      sub?: string;
    };
    if (payload.sub === uid && typeof payload.auth_time === "number") return String(payload.auth_time);
  } catch {
    // Fall through to the token hash.
  }
  return createHash("sha256").update(token).digest("hex");
}

function mfaKey(uid: string, id: string) {
  return `mfa:${uid}:${id}`;
}

export async function markMfaOk(session: AccountSession, request?: Request) {
  await putChallenge(mfaKey(session.uid, session.sessionId), { ok: true }, 7 * 24 * 60 * 60);
  if (request) await rememberTrust(request, session.uid).catch(() => undefined);
}

export async function readAccountSession(request: Request): Promise<AccountSession | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const session = await verifySession(token);
  if (!session) return null;
  const id = sessionId(session.uid, token);
  const security = await readSecurity(session.uid);
  const emailVerified = session.emailVerified || security.emailVerified;
  const needed = mfaRequired({ ...security, emailVerified });
  const passed = needed ? await getChallenge<{ ok?: boolean }>(mfaKey(session.uid, id)) : { ok: true };
  const active = await touchAccountSession(request, session.uid, id);
  if (!active) return null;
  return {
    ...session,
    emailVerified,
    sessionId: id,
    mfaRequired: needed,
    mfaOk: !needed || Boolean(passed?.ok),
    security,
  };
}

export async function requireAccountSession(
  request: Request,
  options?: { allowPendingMfa?: boolean; allowUnverified?: boolean },
) {
  let session: AccountSession | null;
  try {
    session = await readAccountSession(request);
  } catch {
    return { ok: false as const, response: Response.json({ error: "security" }, { status: 503 }) };
  }
  if (!session) return { ok: false as const, response: Response.json({ error: "auth" }, { status: 401 }) };
  if (!options?.allowPendingMfa && session.mfaRequired && !session.mfaOk) {
    return { ok: false as const, response: Response.json({ error: "mfa" }, { status: 403 }) };
  }
  if (!options?.allowUnverified && !session.emailVerified) {
    return { ok: false as const, response: Response.json({ error: "verify" }, { status: 403 }) };
  }
  return { ok: true as const, session, token: bearerToken(request) };
}

export async function requireAdminSession(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth;
  if (!isBillingAdmin(auth.session.email)) {
    return { ok: false as const, response: Response.json({ error: "admin" }, { status: 403 }) };
  }
  if (!auth.session.emailVerified) {
    return { ok: false as const, response: Response.json({ error: "verify" }, { status: 403 }) };
  }
  return auth;
}
