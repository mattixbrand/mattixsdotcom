import { grantAccount, listReviewQueue, reviewInvoice } from "@/lib/billing/account";
import { listJurisdictions, updateJurisdiction } from "@/lib/compliance/tax";
import { isBillingAdmin } from "@/lib/env";
import { bearerToken, verifySession } from "@/lib/firebase/verify";
import { unstable_rethrow } from "next/navigation";

async function requireAdmin(request: Request) {
  const token = bearerToken(request);
  if (!token) return { error: Response.json({ error: "auth" }, { status: 401 }) };
  const session = await verifySession(token);
  if (!session) return { error: Response.json({ error: "auth" }, { status: 401 }) };
  if (!isBillingAdmin(session.email)) return { error: Response.json({ error: "admin" }, { status: 403 }) };
  return { session };
}

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;
  try {
    return Response.json({ orders: await listReviewQueue(), jurisdictions: await listJurisdictions() });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }

  const action = typeof payload.action === "string" ? payload.action : "";
  const note = typeof payload.note === "string" ? payload.note : "";
  try {
    if (action === "approve" || action === "reject") {
      const invoiceId = typeof payload.invoiceId === "string" ? payload.invoiceId : "";
      if (!invoiceId) return Response.json({ error: "invoice" }, { status: 400 });
      const result = await reviewInvoice(auth.session.email, invoiceId, action, note);
      if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
      return Response.json(result);
    }
    if (action === "tax") {
      const result = await updateJurisdiction(auth.session.email, {
        code: typeof payload.code === "string" ? payload.code : "",
        registrationStatus: typeof payload.registrationStatus === "string" ? payload.registrationStatus : "",
        taxName: typeof payload.taxName === "string" ? payload.taxName : "",
        taxId: typeof payload.taxId === "string" ? payload.taxId : "",
        rateBps: typeof payload.rateBps === "number" ? payload.rateBps : Number(payload.rateBps ?? 0),
        collectTax: Boolean(payload.collectTax),
        notes: typeof payload.notes === "string" ? payload.notes : "",
      });
      if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
      return Response.json(result);
    }
    if (action === "grant") {
      const uid = typeof payload.uid === "string" ? payload.uid.trim() : "";
      if (!uid) return Response.json({ error: "uid" }, { status: 400 });
      const result = await grantAccount(auth.session.email, uid, {
        credits: typeof payload.credits === "number" ? payload.credits : Number(payload.credits ?? 0),
        days: typeof payload.days === "number" ? payload.days : Number(payload.days ?? 0),
        plan: typeof payload.plan === "string" ? payload.plan : "",
        note,
      });
      if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
      return Response.json(result);
    }
    return Response.json({ error: "action" }, { status: 400 });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
