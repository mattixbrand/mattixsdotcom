import { ensureAccount, listInvoices } from "@/lib/billing/account";
import { billingPacks, lookupCost, plans, welcomeCredits, welcomeDays } from "@/lib/billing/catalog";
import { isBillingAdmin } from "@/lib/env";
import { requireAccountSession } from "@/lib/account/session";
import { cryptoAssets } from "@/lib/crypto";
import { visitorCountry } from "@/lib/compliance/locale";
import { defaultJurisdictions, quoteTax, quoteTaxFrom } from "@/lib/compliance/tax";
import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";

export async function GET(request: Request) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  const session = auth.session;

  try {
    const country = visitorCountry(request.headers);
    const [account, invoices, tax] = await Promise.all([
      ensureAccount(session.uid, session.email),
      listInvoices(session.uid),
      quoteTax(country, 0).catch(() => quoteTaxFrom(defaultJurisdictions, country, 0)),
    ]);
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
