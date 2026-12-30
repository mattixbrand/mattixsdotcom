import { securityNotice } from "@/lib/account/auth-mail";
import { confirmPhoneChallenge, normalizePhone, startPhoneChallenge } from "@/lib/account/phone";
import { markMfaOk, requireAccountSession } from "@/lib/account/session";
import { savePhone } from "@/lib/account/store";
import { whatsappAppConfigured } from "@/lib/account/whatsapp";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const action = typeof payload.action === "string" ? payload.action : "start";
  if (action === "start") {
    const phone = normalizePhone(typeof payload.phone === "string" ? payload.phone : "");
    const channel =
      typeof payload.channel === "string" ? payload.channel : whatsappAppConfigured() ? "whatsapp" : "telegram";
    if (!phone) return Response.json({ error: "phone" }, { status: 400 });
    if (!["telegram", "whatsapp"].includes(channel)) return Response.json({ error: "channel" }, { status: 400 });
    const started = await startPhoneChallenge(auth.session.uid, phone, channel);
    if (started === "limit") return Response.json({ error: "limit" }, { status: 429 });
    if (started === "unavailable") return Response.json({ error: "unavailable" }, { status: 503 });
    if (started !== "telegram" && started !== "whatsapp") return Response.json({ error: "send" }, { status: 502 });
    return Response.json({ ok: true, channel: started });
  }

  const code = typeof payload.code === "string" ? payload.code : "";
  const phone = await confirmPhoneChallenge(auth.session.uid, code);
  if (!phone) return Response.json({ error: "code" }, { status: 400 });
  await savePhone(auth.session.uid, phone, true);
  await markMfaOk(auth.session, request);
  securityNotice(auth.session.email, `The phone number ending in ${phone.slice(-3)} was verified on your Mattix Account.`);
  return Response.json({ ok: true, phone });
}
