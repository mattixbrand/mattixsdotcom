import { confirmInvoice } from "@/lib/billing/account";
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
