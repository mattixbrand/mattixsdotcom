import { createInvoice } from "@/lib/billing/account";
import { visitorCountry } from "@/lib/compliance/locale";
import { verifyTurnstile } from "@/lib/turnstile";
import { requireAccountSession } from "@/lib/account/session";
import { unstable_rethrow } from "next/navigation";

export async function POST(request: Request) {
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const packId = typeof payload.packId === "string" ? payload.packId : "";
  const asset = typeof payload.asset === "string" ? payload.asset : "";
  const method = typeof payload.method === "string" ? payload.method : "crypto";
  const challenge = await verifyTurnstile(payload.turnstileToken, request, "billing");
  if (!challenge.ok) return Response.json({ error: "captcha" }, { status: 403 });
  try {
    const created = await createInvoice(session.uid, packId, asset, method, visitorCountry(request.headers));
    if (!created) return Response.json({ error: "invoice" }, { status: 400 });
    if ("error" in created) return Response.json({ error: created.error }, { status: 409 });
    return Response.json({ invoice: created.invoice });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
