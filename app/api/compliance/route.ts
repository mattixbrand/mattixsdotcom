import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { billingPacks } from "@/lib/billing/catalog";
import { detectLocale, visitorColo, visitorCountry } from "@/lib/compliance/locale";
import {
  defaultJurisdictions,
  listJurisdictions,
  quoteTaxFrom,
  type TaxJurisdiction,
} from "@/lib/compliance/tax";
import { turnstileSiteKey } from "@/lib/turnstile";

export async function GET(request: Request) {
  await connection();
  const country = visitorCountry(request.headers);
  const locale = detectLocale(request.headers);
  let jurisdictions: TaxJurisdiction[] = defaultJurisdictions;
  try {
    jurisdictions = await listJurisdictions();
  } catch (error) {
    unstable_rethrow(error);
  }
  const quotes = billingPacks.map((pack) => ({
    packId: pack.id,
    ...quoteTaxFrom(jurisdictions, country, Math.round(pack.usd * 100)),
  }));
  return Response.json({
    country,
    colo: visitorColo(request.headers),
    locale,
    edge: request.headers.get("x-mattix-edge") === "1",
    turnstileSiteKey: turnstileSiteKey(),
    jurisdictions: jurisdictions.map((item) => ({
      code: item.code,
      name: item.name,
      registrationStatus: item.registrationStatus,
      taxName: item.taxName,
      collectTax: item.collectTax && item.registrationStatus === "registered",
    })),
    quotes,
  });
}
