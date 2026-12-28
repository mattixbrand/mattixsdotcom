import { confirmInvoice } from "@/lib/billing/account";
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

  const invoiceId = typeof payload.invoiceId === "string" ? payload.invoiceId : "";
  const txHash = typeof payload.txHash === "string" ? payload.txHash : "";
  const senderAddress = typeof payload.senderAddress === "string" ? payload.senderAddress : "";
  if (!invoiceId || !txHash) return Response.json({ error: "confirm" }, { status: 400 });

  try {
    const result = await confirmInvoice(session.uid, invoiceId, txHash, senderAddress);
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json({ account: result.account, review: "review" in result ? result.review : false });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
