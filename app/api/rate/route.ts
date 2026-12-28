import { connection } from "next/server";
import { cryptoAssets, quoteFromPrice, type RateQuote } from "@/lib/crypto";
import { pricesUsd, type PriceSymbol } from "@/lib/finance/prices";

export async function GET(request: Request) {
  await connection();
  const usd = Number(new URL(request.url).searchParams.get("usd"));
  if (!Number.isFinite(usd) || usd <= 0 || usd > 100000) {
    return Response.json({ error: "amount" }, { status: 400 });
  }

  const symbols = cryptoAssets.map((asset) => asset.symbol as PriceSymbol);
  const prices = await pricesUsd(symbols);
  const quotes: RateQuote[] = [];

  for (const asset of cryptoAssets) {
    const spot = prices[asset.symbol as PriceSymbol];
    if (!spot) continue;
    const quote = quoteFromPrice(usd, spot.price, asset.decimals);
    if (!quote) continue;
    quotes.push({
      asset: asset.id,
      symbol: asset.symbol,
      network: asset.network,
      address: asset.address,
      crypto: quote.crypto,
      price: spot.price.toFixed(2),
      baseUnits: quote.units,
      source: spot.source,
    });
  }

  if (quotes.length !== cryptoAssets.length) {
    return Response.json({ error: "rate" }, { status: 502 });
  }

  return Response.json(
    { usd: usd.toFixed(2), quotes },
    { headers: { "Cache-Control": "no-store" } },
  );
}
