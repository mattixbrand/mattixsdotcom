import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { securityNotice } from "@/lib/account/auth-mail";
import { clientIp, overLimit, putChallenge, takeChallenge } from "@/lib/account/challenge";
import { assessSignInRisk, rememberTrust, resolveDeviceId } from "@/lib/account/devices";
import { markMfaOk, requireAccountSession } from "@/lib/account/session";
import { findPasskey, listPasskeys, updatePasskeyCounter } from "@/lib/account/store";
import { relyingParty } from "@/lib/account/webauthn";
import { createAccountCustomToken, findAccountUid } from "@/lib/firebase/admin";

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
  try {
    if (action === "complete") {
      const auth = await requireAccountSession(request, { allowPendingMfa: true, allowUnverified: true });
      if (!auth.ok) return auth.response;
      const deviceId = await resolveDeviceId(request, auth.session.uid);
      const pending = await takeChallenge<{ ok?: boolean; credentialId?: string }>(`passkey-ok:${auth.session.uid}`);
      if (!pending?.ok) return Response.json({ error: "passkey" }, { status: 403 });
      const risk = await assessSignInRisk(request, auth.session.uid, deviceId, pending.credentialId ?? "");
      if (risk.familiar) {
        await markMfaOk(auth.session, request);
        if (pending.credentialId) await rememberTrust(request, auth.session.uid, pending.credentialId);
        return Response.json({ ok: true, trusted: true });
      }
      securityNotice(
        auth.session.email,
        "A passkey or security key signed in to your Mattix Account from a new device or network. Extra verification is required.",
      );
      return Response.json({ ok: true, trusted: false, stepUp: true });
    }

    if (await overLimit(`passkey-signin:${clientIp(request)}`, 20, 15 * 60)) {
      return Response.json({ error: "limit" }, { status: 429 });
    }

    await resolveDeviceId(request);
    const { rpID, origin } = relyingParty(request);
    if (action === "options") {
      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      let allowCredentials: { id: string; transports: never }[] | undefined;
      if (email) {
        const account = await findAccountUid(email);
        if (account.uid) {
          const keys = await listPasskeys(account.uid);
          if (keys.length) {
            allowCredentials = keys.map((item) => ({
              id: item.credential_id,
              transports: (item.transports ?? []) as never,
            }));
          }
        }
      }
      const options = await generateAuthenticationOptions({
        rpID,
        allowCredentials,
        userVerification: "preferred",
      });
      const loginId = options.challenge;
      await putChallenge(`webauthn:login:${loginId}`, { challenge: options.challenge }, 300);
      return Response.json({ loginId, options });
    }

    if (action === "verify") {
      const loginId = typeof payload.loginId === "string" ? payload.loginId : "";
      const cached = loginId ? await takeChallenge<{ challenge: string }>(`webauthn:login:${loginId}`) : null;
      const assertion = payload.passkey as { id?: string } | undefined;
      const match = assertion?.id ? await findPasskey(assertion.id) : null;
      if (!cached?.challenge || !match) return Response.json({ error: "passkey" }, { status: 403 });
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
      if (!verified?.verified) return Response.json({ error: "passkey" }, { status: 403 });
      await updatePasskeyCounter(match.credential_id, verified.authenticationInfo.newCounter);
      const customToken = await createAccountCustomToken(match.uid);
      if (!customToken) return Response.json({ error: "admin" }, { status: 503 });
      if (verified.authenticationInfo.userVerified) {
        await putChallenge(`passkey-ok:${match.uid}`, { ok: true, credentialId: match.credential_id }, 120);
      }
      return Response.json({ customToken, stepUp: !verified.authenticationInfo.userVerified });
    }

    return Response.json({ error: "action" }, { status: 400 });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "passkey" }, { status: 502 });
  }
}
