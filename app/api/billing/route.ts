import { ensureAccount, listInvoices } from "@/lib/billing/account";
import { billingPacks, lookupCost, plans, welcomeCredits, welcomeDays } from "@/lib/billing/catalog";
import { isBillingAdmin } from "@/lib/env";
import { bearerToken, verifySession } from "@/lib/firebase/verify";
import { cryptoAssets } from "@/lib/crypto";
import { visitorCountry } from "@/lib/compliance/locale";
import { quoteTax } from "@/lib/compliance/tax";
import { unstable_rethrow } from "next/navigation";

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token) return Response.json({ error: "auth" }, { status: 401 });
  const session = await verifySession(token);
  if (!session) return Response.json({ error: "auth" }, { status: 401 });

  try {
    const account = await ensureAccount(session.uid, session.email);
    const invoices = await listInvoices(session.uid);
    const country = visitorCountry(request.headers);
    const tax = await quoteTax(country, 0);
    return Response.json({
      account,
      invoices,
      lookupCost,
      welcomeCredits,
      welcomeDays,
      plans,
      packs: billingPacks,
      tax,
      isAdmin: isBillingAdmin(session.email),
      assets: cryptoAssets.map((asset) => ({
        id: asset.id,
        symbol: asset.symbol,
        network: asset.network,
        address: asset.address,
      })),
    });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "billing" }, { status: 502 });
  }
}
