import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { emailVerificationPending } from "@/lib/account/auth-mail";
import { assessSignInRisk, listAccountSessions, resolveDeviceId } from "@/lib/account/devices";
import { requireAccountSession } from "@/lib/account/session";
import { listPasskeys } from "@/lib/account/store";
import { telegramAppConfigured } from "@/lib/account/telegram";
import { whatsappAppConfigured } from "@/lib/account/whatsapp";
import { mailConfigured } from "@/lib/mail";
import { registerAccountSubscriber } from "@/lib/mail/subscribe";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAccountSession(request, { allowPendingMfa: true, allowUnverified: true });
  if (!auth.ok) return auth.response;
  const { session } = auth;
  try {
    const deviceId = await resolveDeviceId(request, session.uid);
    const security = session.security;
    const locale = new URL(request.url).searchParams.get("locale") ?? "";
    const risk = await assessSignInRisk(request, session.uid, deviceId);
    const subscription =
      session.email && session.emailVerified && session.mfaOk
        ? await registerAccountSubscriber({ uid: session.uid, email: session.email, locale }).catch(() => null)
        : null;
    if (!session.mfaOk) {
      return Response.json({
        mfaRequired: true,
        mfaOk: false,
        totpEnabled: security.totpEnabled,
        passkeys: security.passkeys,
        recoveryLeft: security.recoveryLeft,
        emailVerified: session.emailVerified,
        phoneVerified: security.phoneVerified,
        phone: security.phoneVerified ? security.phone : "",
        telegramReady: telegramAppConfigured(),
        whatsappReady: whatsappAppConfigured(),
        stepUp: risk.familiar ? "" : "new-device",
      });
    }
    const keys = security.passkeys ? await listPasskeys(session.uid) : [];
    return Response.json({
      email: session.email,
      mfaRequired: session.mfaRequired,
      mfaOk: session.mfaOk,
      totpEnabled: security.totpEnabled,
      totpPending: security.totpPending,
      phone: security.phone,
      phoneVerified: security.phoneVerified,
      emailVerified: session.emailVerified,
      emailPending: session.emailVerified ? false : await emailVerificationPending(session.uid),
      recoveryLeft: security.recoveryLeft,
      passkeys: security.passkeys,
      keys: keys.map((key) => ({ id: key.credential_id, kind: key.kind, createdAt: key.created_at })),
      subscribed: subscription === "subscribed",
      mailReady: mailConfigured(),
      telegramReady: telegramAppConfigured(),
      whatsappReady: whatsappAppConfigured(),
      sessions: await listAccountSessions(session.uid, session.sessionId),
    });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "security" }, { status: 502 });
  }
}
