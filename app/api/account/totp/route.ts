import QRCode from "qrcode";
import { securityNotice } from "@/lib/account/auth-mail";
import { overLimit } from "@/lib/account/challenge";
import { markMfaOk, requireAccountSession } from "@/lib/account/session";
import { activeTotpSecret, confirmTotp, consumeRecoveryCode, disableTotp, pendingTotpSecret, startTotp } from "@/lib/account/store";
import { newTotpSecret, totpUri, verifyTotp } from "@/lib/account/totp";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action : "start";
  const code = typeof payload.code === "string" ? payload.code : "";
  const { uid, email, security } = auth.session;

  if (action === "start") {
    if (security.totpEnabled) return Response.json({ error: "enabled" }, { status: 409 });
    const secret = newTotpSecret();
    await startTotp(uid, secret);
    const uri = totpUri(secret, email);
    const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
    return Response.json({ secret, uri, qr });
  }

  if (await overLimit(`totp:${uid}`, 10, 15 * 60)) return Response.json({ error: "limit" }, { status: 429 });

  if (action === "confirm") {
    const secret = await pendingTotpSecret(uid);
    if (!secret || !verifyTotp(secret, code)) return Response.json({ error: "code" }, { status: 400 });
    const recovery = await confirmTotp(uid);
    await markMfaOk(auth.session, request);
    securityNotice(email, "Two-step verification with an authenticator app was turned on for your Mattix Account.");
    return Response.json({ ok: true, recovery });
  }

  if (action === "disable") {
    const secret = await activeTotpSecret(uid);
    if (!secret) return Response.json({ error: "code" }, { status: 400 });
    if (!verifyTotp(secret, code) && !(await consumeRecoveryCode(uid, code))) {
      return Response.json({ error: "code" }, { status: 400 });
    }
    await disableTotp(uid);
    securityNotice(email, "Two-step verification with an authenticator app was turned off for your Mattix Account.");
    return Response.json({ ok: true });
  }

  return Response.json({ error: "action" }, { status: 400 });
}
