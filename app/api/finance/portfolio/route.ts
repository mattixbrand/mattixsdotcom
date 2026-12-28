import { refundLookupCredit, spendLookupCredit } from "@/lib/billing/account";
import { bearerToken, verifySession } from "@/lib/firebase/verify";
import { buildPortfolio } from "@/lib/finance/intel";
import { lookupAddress } from "@/lib/finance/lookup";
import { isFinanceChain, type AddressLookup } from "@/lib/finance/types";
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

  const rows = Array.isArray(payload.wallets) ? payload.wallets.slice(0, 30) : [];
  const wallets = rows
    .map((item) => {
      const row = item as { chain?: unknown; address?: unknown; label?: unknown };
      return validateWatchTarget({
        chain: row.chain,
        address: row.address,
        label: typeof row.label === "string" ? row.label : "Wallet",
      });
    })
    .filter((item) => item.ok)
    .map((item) => item.value);

  if (wallets.length === 0) return Response.json({ error: "wallets" }, { status: 400 });

  const lookups: AddressLookup[] = [];
  let account = null;
  try {
    for (const wallet of wallets) {
      if (!isFinanceChain(wallet.chain)) continue;
      account = await spendLookupCredit(session.uid);
      if (!account) return Response.json({ error: "credits", account, portfolio: buildPortfolio(lookups) }, { status: 402 });
      try {
        lookups.push(await lookupAddress(wallet.chain, normalizeAddress(wallet.chain, wallet.address)));
      } catch (error) {
        unstable_rethrow(error);
        await refundLookupCredit(session.uid);
      }
    }
    return Response.json({ portfolio: buildPortfolio(lookups), account });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
