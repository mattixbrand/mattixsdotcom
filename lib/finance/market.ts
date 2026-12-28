import "server-only";
import { pricesUsd, type PriceSymbol } from "@/lib/finance/prices";
import { cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

export type MarketRow = {
  symbol: PriceSymbol;
  priceUsd: number | null;
  change24h: number | null;
  volume24h: number | null;
  high24h: number | null;
  low24h: number | null;
  source: string;
};

async function readJson(url: string) {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return response.json();
  } catch {
    return null;
  }
}

function num(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function marketSnapshot(): Promise<MarketRow[]> {
  const cached = await cacheGetJson<MarketRow[]>(redisKeys.market);
  if (cached?.length) return cached;

  const symbols: PriceSymbol[] = ["BTC", "ETH", "SOL"];
  const prices = await pricesUsd(symbols);
  const rows = await Promise.all(
    symbols.map(async (symbol) => {
      const product = (await readJson(`https://api.coinbase.com/api/v3/brokerage/market/products/${symbol}-USD`)) as {
        price?: string;
        volume_24h?: string;
        price_percentage_change_24h?: string;
      } | null;
      const stats = product
        ? null
        : ((await readJson(`https://api.exchange.coinbase.com/products/${symbol}-USD/stats`)) as {
            open?: string;
            high?: string;
            low?: string;
            last?: string;
            volume?: string;
          } | null);
      const price = prices[symbol]?.price ?? num(product?.price) ?? num(stats?.last);
      const open = num(stats?.open);
      const change = num(product?.price_percentage_change_24h);
      return {
        symbol,
        priceUsd: price,
        change24h: change ?? (price && open ? ((price - open) / open) * 100 : null),
        volume24h: num(product?.volume_24h) ?? num(stats?.volume),
        high24h: num(stats?.high),
        low24h: num(stats?.low),
        source: prices[symbol]?.source ?? "Coinbase",
      };
    }),
  );
  await cacheSetJson(redisKeys.market, rows, 20);
  return rows;
}
