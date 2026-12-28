import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { dropChallenge, overLimit, takeChallenge } from "@/lib/account/challenge";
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
    await markMfaOk(session);
    await dropChallenge(`limit:mfa:${uid}`);
    return Response.json({ ok: true });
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
    return pass();
  }

  return Response.json({ error: "mfa" }, { status: 403 });
}
