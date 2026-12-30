import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { confirmMfaEmail, startMfaEmail } from "@/lib/account/auth-mail";
import { dropChallenge, overLimit, takeChallenge } from "@/lib/account/challenge";
import { confirmPhoneMfa, startPhoneChallenge } from "@/lib/account/phone";
import { whatsappAppConfigured } from "@/lib/account/whatsapp";
import { rememberTrust } from "@/lib/account/devices";
import { requireAccountSession, markMfaOk } from "@/lib/account/session";
import { activeTotpSecret, consumeRecoveryCode, listPasskeys, updatePasskeyCounter } from "@/lib/account/store";
import { verifyTotp } from "@/lib/account/totp";
import { relyingParty, webauthnKey } from "@/lib/account/webauthn";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request, { allowPendingMfa: true, allowUnverified: true });
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const session = auth.session;
  const { uid } = session;
  if (await overLimit(`mfa:${uid}`, 10, 15 * 60)) return Response.json({ error: "limit" }, { status: 429 });

  async function pass() {
    await markMfaOk(session, request);
    await dropChallenge(`limit:mfa:${uid}`);
    return Response.json({ ok: true });
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  if (action === "email-start") {
    if (!session.emailVerified || !session.email) return Response.json({ error: "verify" }, { status: 403 });
    const started = await startMfaEmail(uid, session.email);
    if (started === "limit") return Response.json({ error: "limit" }, { status: 429 });
    if (started !== "ok") return Response.json({ error: "send" }, { status: 502 });
    return Response.json({ ok: true });
  }
  if (action === "email-confirm") {
    const emailCode = typeof payload.code === "string" ? payload.code : "";
    if (!(await confirmMfaEmail(uid, session.email, emailCode))) return Response.json({ error: "mfa" }, { status: 403 });
    return pass();
  }
  if (action === "phone-start") {
    if (!session.security.phoneVerified || !session.security.phone) return Response.json({ error: "phone" }, { status: 403 });
    const channel =
      typeof payload.channel === "string" ? payload.channel : whatsappAppConfigured() ? "whatsapp" : "telegram";
    if (!["telegram", "whatsapp"].includes(channel)) return Response.json({ error: "channel" }, { status: 400 });
    const started = await startPhoneChallenge(uid, session.security.phone, channel);
    if (started === "limit") return Response.json({ error: "limit" }, { status: 429 });
    if (started === "unavailable") return Response.json({ error: "unavailable" }, { status: 503 });
    if (started !== "telegram" && started !== "whatsapp") return Response.json({ error: "send" }, { status: 502 });
    return Response.json({ ok: true, channel: started });
  }
  if (action === "phone-confirm") {
    const phoneCode = typeof payload.code === "string" ? payload.code : "";
    if (!session.security.phoneVerified || !(await confirmPhoneMfa(uid, session.security.phone, phoneCode))) {
      return Response.json({ error: "mfa" }, { status: 403 });
    }
    return pass();
  }

  const code = typeof payload.code === "string" ? payload.code : "";
  const recovery = typeof payload.recovery === "string" ? payload.recovery : "";

  if (code) {
    const secret = await activeTotpSecret(uid);
    if (secret && verifyTotp(secret, code)) return pass();
  }

  if (recovery && (await consumeRecoveryCode(uid, recovery))) return pass();

  if (payload.passkey) {
    const cached = await takeChallenge<{ challenge: string }>(webauthnKey(uid, "auth"));
    if (!cached?.challenge) return Response.json({ error: "mfa" }, { status: 403 });
    const keys = await listPasskeys(uid);
    const { rpID, origin } = relyingParty(request);
    const body = payload.passkey as { id?: string };
    const match = keys.find((item) => item.credential_id === body.id);
    if (!match) return Response.json({ error: "mfa" }, { status: 403 });
    const verified = await verifyAuthenticationResponse({
      response: payload.passkey as never,
      expectedChallenge: cached.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
      credential: {
        id: match.credential_id,
        publicKey: Buffer.from(match.public_key, "base64url"),
        counter: Number(match.counter),
        transports: (match.transports ?? []) as never,
      },
    }).catch(() => null);
    if (!verified?.verified) return Response.json({ error: "mfa" }, { status: 403 });
    await updatePasskeyCounter(match.credential_id, verified.authenticationInfo.newCounter);
    await rememberTrust(request, uid, match.credential_id);
    return pass();
  }

  return Response.json({ error: "mfa" }, { status: 403 });
}
