import { billingPacks } from "@/lib/billing/catalog";
import { detectLocale, visitorColo, visitorCountry } from "@/lib/compliance/locale";
import { listJurisdictions, quoteTax } from "@/lib/compliance/tax";
import { turnstileSiteKey } from "@/lib/turnstile";

export async function GET(request: Request) {
  const country = visitorCountry(request.headers);
  const locale = detectLocale(request.headers);
  try {
    const jurisdictions = await listJurisdictions();
    const quotes = await Promise.all(
      billingPacks.map(async (pack) => ({
        packId: pack.id,
        ...(await quoteTax(country, Math.round(pack.usd * 100))),
      })),
    );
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
  } catch {
    return Response.json({ error: "compliance" }, { status: 502 });
  }
}
