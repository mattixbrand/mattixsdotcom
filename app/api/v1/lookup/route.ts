import { refundLookupCredit, spendLookupCredit } from "@/lib/billing/account";
import { requireAccountSession } from "@/lib/account/session";
import { analyzeLookup } from "@/lib/finance/intel";
import { explainLookup, lookupAddress } from "@/lib/finance/lookup";
import { isFinanceChain } from "@/lib/finance/types";
import { normalizeAddress, validateWatchTarget } from "@/lib/finance/validate";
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
