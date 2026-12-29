import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { securityNotice } from "@/lib/account/auth-mail";
import { putChallenge, takeChallenge } from "@/lib/account/challenge";
import { rememberTrust } from "@/lib/account/devices";
import { markMfaOk, requireAccountSession } from "@/lib/account/session";
import { deletePasskey, ensureRecoveryCodes, listPasskeys, savePasskey } from "@/lib/account/store";
import { relyingParty, webauthnKey } from "@/lib/account/webauthn";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request, { allowPendingMfa: true, allowUnverified: true });
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action : "";
  const { uid, email } = auth.session;
  const { rpID, origin } = relyingParty(request);
  const existing = await listPasskeys(uid);
  const credentials = existing.map((item) => ({
    id: item.credential_id,
    transports: (item.transports ?? []) as never,
  }));

  if (action === "auth-options") {
    if (!credentials.length) return Response.json({ error: "passkey" }, { status: 400 });
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: credentials,
      userVerification: "preferred",
    });
    await putChallenge(webauthnKey(uid, "auth"), { challenge: options.challenge }, 300);
    return Response.json(options);
  }

  if (!auth.session.mfaOk) return Response.json({ error: "mfa" }, { status: 403 });
  if (!auth.session.emailVerified) return Response.json({ error: "verify" }, { status: 403 });

  if (action === "register-options") {
    const securityKey = payload.attachment === "cross-platform";
    const options = await generateRegistrationOptions({
      rpName: "Mattix",
      rpID,
      userName: email || uid,
      userID: new TextEncoder().encode(uid),
      attestationType: "none",
      excludeCredentials: credentials,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      preferredAuthenticatorType: securityKey ? "securityKey" : undefined,
    });
    await putChallenge(
      webauthnKey(uid, "reg"),
      { challenge: options.challenge, kind: securityKey ? "security-key" : "passkey" },
      300,
    );
    return Response.json(options);
  }

  if (action === "register") {
    const cached = await takeChallenge<{ challenge: string; kind: string }>(webauthnKey(uid, "reg"));
    if (!cached?.challenge) return Response.json({ error: "challenge" }, { status: 400 });
    const verified = await verifyRegistrationResponse({
      response: payload.attestation as never,
      expectedChallenge: cached.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
    }).catch(() => null);
    if (!verified?.verified || !verified.registrationInfo) return Response.json({ error: "passkey" }, { status: 400 });
    const credential = verified.registrationInfo.credential;
    const saved = await savePasskey(
      uid,
      credential.id,
      Buffer.from(credential.publicKey).toString("base64url"),
      credential.counter,
      credential.transports ?? [],
      cached.kind,
    );
    if (!saved) return Response.json({ error: "passkey" }, { status: 409 });
    await markMfaOk(auth.session, request);
    await rememberTrust(request, uid, credential.id);
    const recovery = await ensureRecoveryCodes(uid);
    securityNotice(email, `A new ${cached.kind === "security-key" ? "security key" : "passkey"} was added to your Mattix Account.`);
    return Response.json({ ok: true, recovery });
  }

  if (action === "remove") {
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!id || !(await deletePasskey(uid, id))) return Response.json({ error: "passkey" }, { status: 404 });
    securityNotice(email, "A passkey or security key was removed from your Mattix Account.");
    return Response.json({ ok: true });
  }

  return Response.json({ error: "action" }, { status: 400 });
}
