import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { confirmEmailVerification, confirmPasswordReset, startEmailVerification, startPasswordReset } from "@/lib/account/auth-mail";
import { clientIp } from "@/lib/account/challenge";
import { requireAccountSession } from "@/lib/account/session";

export const maxDuration = 60;

export async function POST(request: Request) {
  await connection();
  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  const email = typeof payload.email === "string" ? payload.email : "";
  const code = typeof payload.code === "string" ? payload.code : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  try {
    if (action === "reset-start") {
      const result = await startPasswordReset(email, clientIp(request));
      if (result === "limit") return Response.json({ error: "limit" }, { status: 429 });
      if (result === "admin") return Response.json({ error: "admin" }, { status: 503 });
      return Response.json({ ok: true });
    }
    if (action === "reset-confirm") {
      const result = await confirmPasswordReset(email, code, password);
      if (!result.ok) return Response.json({ error: result.reason }, { status: result.reason === "admin" ? 503 : 400 });
      return Response.json({ ok: true });
    }

    const auth = await requireAccountSession(request);
    if (!auth.ok) return auth.response;
    if (action === "verify-start") {
      const result = await startEmailVerification(auth.session.uid, auth.session.email);
      if (result === "limit") return Response.json({ error: "limit" }, { status: 429 });
      if (result !== "ok") return Response.json({ error: "send" }, { status: 502 });
      return Response.json({ ok: true });
    }
    if (action === "verify-confirm") {
      const ok = await confirmEmailVerification(auth.session.uid, auth.session.email, code);
      if (!ok) return Response.json({ error: "code" }, { status: 400 });
      return Response.json({ ok: true });
    }
    return Response.json({ error: "action" }, { status: 400 });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "mail" }, { status: 502 });
  }
}
