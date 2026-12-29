import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { dropChallenge } from "@/lib/account/challenge";
import { listAccountSessions, revokeAccountSession, revokeDeviceSessions, revokeOtherSessions } from "@/lib/account/devices";
import { requireAccountSession } from "@/lib/account/session";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    return Response.json({
      sessions: await listAccountSessions(auth.session.uid, auth.session.sessionId),
    });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "sessions" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  await connection();
  const auth = await requireAccountSession(request, { allowPendingMfa: true, allowUnverified: true });
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  try {
    if (action === "sign-out") {
      await revokeAccountSession(auth.session.uid, auth.session.sessionId);
      await dropChallenge(`mfa:${auth.session.uid}:${auth.session.sessionId}`);
      return Response.json({ ok: true });
    }
    if (!auth.session.mfaOk) return Response.json({ error: "mfa" }, { status: 403 });
    if (action === "revoke-others") {
      const revoked = await revokeOtherSessions(auth.session.uid, auth.session.sessionId);
      return Response.json({ ok: true, revoked });
    }
    if (action === "revoke") {
      const deviceId = typeof payload.id === "string" ? payload.id : "";
      if (!deviceId) return Response.json({ error: "session" }, { status: 400 });
      const revoked = await revokeDeviceSessions(auth.session.uid, deviceId);
      if (!revoked.length) return Response.json({ error: "session" }, { status: 404 });
      for (const sessionId of revoked) await dropChallenge(`mfa:${auth.session.uid}:${sessionId}`);
      const current = revoked.includes(auth.session.sessionId);
      if (current) await dropChallenge(`mfa:${auth.session.uid}:${auth.session.sessionId}`);
      return Response.json({ ok: true, current });
    }
    return Response.json({ error: "action" }, { status: 400 });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "sessions" }, { status: 502 });
  }
}
