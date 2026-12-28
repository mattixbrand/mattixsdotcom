import { refundLookupCredit, spendLookupCredit } from "@/lib/billing/account";
import { bearerToken, verifySession } from "@/lib/firebase/verify";
import { analyzeLookup } from "@/lib/finance/intel";
import { explainLookup, lookupAddress } from "@/lib/finance/lookup";
import { isFinanceChain } from "@/lib/finance/types";
import { normalizeAddress, validateWatchTarget } from "@/lib/finance/validate";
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

  const chain = typeof payload.chain === "string" ? payload.chain : "";
  const address = typeof payload.address === "string" ? payload.address : "";
  if (!isFinanceChain(chain)) return Response.json({ error: "chain" }, { status: 400 });
  const checked = validateWatchTarget({ chain, address, label: "Lookup" });
  if (!checked.ok) return Response.json({ error: checked.error }, { status: 400 });

  try {
    const account = await spendLookupCredit(session.uid);
    if (!account) return Response.json({ error: "credits" }, { status: 402 });
    try {
      const lookup = await lookupAddress(chain, normalizeAddress(chain, address));
      return Response.json({
        lookup,
        explain: explainLookup(lookup),
        intel: analyzeLookup(lookup),
        account,
      });
    } catch (error) {
      unstable_rethrow(error);
      await refundLookupCredit(session.uid);
      return Response.json({ error: "lookup" }, { status: 502 });
    }
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
