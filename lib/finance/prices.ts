import "server-only";
import { serverSecrets } from "@/lib/env";
import { cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

export type PriceSymbol = "BTC" | "ETH" | "SOL";

export type SpotPrice = {
  price: number;
  source: "Alchemy" | "Coinbase" | "Kraken";
};

const coinbasePairs: Record<PriceSymbol, string> = {
  BTC: "BTC-USD",
  ETH: "ETH-USD",
  SOL: "SOL-USD",
};

async function readJson(url: string, init?: RequestInit) {
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    return response.json();
  } catch {
    return null;
  }
}

function asPrice(value: unknown) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

async function alchemyPrices(symbols: PriceSymbol[]) {
  const key = serverSecrets().alchemyApiKey;
  if (!key || symbols.length === 0) return {} as Partial<Record<PriceSymbol, number>>;

  const query = symbols.map((symbol) => `symbols=${encodeURIComponent(symbol)}`).join("&");
  const body = (await readJson(`https://api.g.alchemy.com/prices/v1/${key}/tokens/by-symbol?${query}`)) as {
    data?: Array<{ symbol?: string; prices?: Array<{ currency?: string; value?: string }> }>;
  } | null;

  const prices: Partial<Record<PriceSymbol, number>> = {};
  for (const row of body?.data ?? []) {
    const symbol = row.symbol?.toUpperCase();
    if (symbol !== "BTC" && symbol !== "ETH" && symbol !== "SOL") continue;
    const usd = row.prices?.find((item) => item.currency?.toUpperCase() === "USD")?.value;
    const price = asPrice(usd);
    if (price) prices[symbol] = price;
  }
  return prices;
}

async function coinbasePrice(symbol: PriceSymbol) {
  const body = (await readJson(`https://api.coinbase.com/v2/prices/${coinbasePairs[symbol]}/spot`)) as {
    data?: { amount?: string };
  } | null;
  return asPrice(body?.data?.amount);
}

async function krakenPrice(symbol: PriceSymbol) {
  const pair = symbol === "BTC" ? "XBTUSD" : `${symbol}USD`;
  const body = (await readJson(`https://api.kraken.com/0/public/Ticker?pair=${pair}`)) as {
    result?: Record<string, { c?: string[] }>;
  } | null;
  const ticker = Object.values(body?.result ?? {})[0];
  return asPrice(ticker?.c?.[0]);
}

export async function pricesUsd(symbols: PriceSymbol[]) {
  const unique = [...new Set(symbols)];
  const prices: Partial<Record<PriceSymbol, SpotPrice>> = {};
  const missing: PriceSymbol[] = [];

  await Promise.all(
    unique.map(async (symbol) => {
      const cached = await cacheGetJson<SpotPrice>(redisKeys.price(symbol));
      if (cached?.price) {
        prices[symbol] = cached;
        return;
      }
      missing.push(symbol);
    }),
  );

  if (missing.length === 0) return prices;

  const alchemy = await alchemyPrices(missing);
  await Promise.all(
    missing.map(async (symbol) => {
      if (alchemy[symbol]) {
        prices[symbol] = { price: alchemy[symbol]!, source: "Alchemy" };
      } else {
        const fallback = await coinbasePrice(symbol);
        if (fallback) prices[symbol] = { price: fallback, source: "Coinbase" };
        else {
          const kraken = await krakenPrice(symbol);
          if (kraken) prices[symbol] = { price: kraken, source: "Kraken" };
        }
      }
      if (prices[symbol]) await cacheSetJson(redisKeys.price(symbol), prices[symbol], 20);
    }),
  );

  return prices;
}

export async function priceUsd(symbol: PriceSymbol) {
  const prices = await pricesUsd([symbol]);
  return prices[symbol]?.price ?? null;
}
