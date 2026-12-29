import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { dropChallenge } from "@/lib/account/challenge";
import { listAccountSessions, revokeAccountSession, revokeOtherSessions } from "@/lib/account/devices";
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
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  try {
    if (action === "revoke-others") {
      const revoked = await revokeOtherSessions(auth.session.uid, auth.session.sessionId);
      return Response.json({ ok: true, revoked });
    }
    if (action === "revoke") {
      const sessionId = typeof payload.id === "string" ? payload.id : "";
      if (!sessionId) return Response.json({ error: "session" }, { status: 400 });
      const revoked = await revokeAccountSession(auth.session.uid, sessionId);
      if (!revoked) return Response.json({ error: "session" }, { status: 404 });
      await dropChallenge(`mfa:${auth.session.uid}:${sessionId}`);
      return Response.json({ ok: true, current: sessionId === auth.session.sessionId });
    }
    return Response.json({ error: "action" }, { status: 400 });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "sessions" }, { status: 502 });
  }
}
