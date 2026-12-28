import { createInvoice } from "@/lib/billing/account";
import { visitorCountry } from "@/lib/compliance/locale";
import { verifyTurnstile } from "@/lib/turnstile";
import { bearerToken, verifySession } from "@/lib/firebase/verify";
import { unstable_rethrow } from "next/navigation";

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return Response.json({ error: "auth" }, { status: 401 });
  const session = await verifySession(token);
  if (!session) return Response.json({ error: "auth" }, { status: 401 });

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
