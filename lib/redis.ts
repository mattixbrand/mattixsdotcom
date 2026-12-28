import "server-only";
import { createClient, type RedisClientType } from "redis";

const globalForRedis = globalThis as {
  mattixRedis?: RedisClientType;
  mattixRedisConnecting?: Promise<RedisClientType | null>;
};

export const redisKeys = {
  price: (symbol: string) => `mattix:price:${symbol.toLowerCase()}`,
  market: "mattix:market:snapshot",
  tax: "mattix:tax:jurisdictions",
  session: (hash: string) => `mattix:session:${hash}`,
  account: (uid: string) => `mattix:account:${uid}`,
  invoices: (uid: string) => `mattix:invoices:${uid}`,
  lookup: (chain: string, address: string) => `mattix:lookup:${chain}:${address.toLowerCase()}`,
};

export async function redisClient() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  if (globalForRedis.mattixRedis?.isOpen) return globalForRedis.mattixRedis;
  if (!globalForRedis.mattixRedisConnecting) {
    globalForRedis.mattixRedisConnecting = (async () => {
      const client = createClient({
        url,
        socket: { connectTimeout: 2000 },
      }) as RedisClientType;
      client.on("error", () => {});
      try {
        await client.connect();
        globalForRedis.mattixRedis = client;
        return client;
      } catch {
        globalForRedis.mattixRedisConnecting = undefined;
        return null;
      }
    })();
  }
  return globalForRedis.mattixRedisConnecting;
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  try {
    const client = await redisClient();
    if (!client) return null;
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds: number) {
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) return;
  try {
    const client = await redisClient();
    if (!client) return;
    await client.set(key, JSON.stringify(value), { EX: Math.round(ttlSeconds) });
  } catch {
    // Cache writes must never break the request path.
  }
}

export async function cacheDel(...keys: string[]) {
  const unique = [...new Set(keys.filter(Boolean))];
  if (unique.length === 0) return;
  try {
    const client = await redisClient();
    if (!client) return;
    await client.del(unique);
  } catch {
    // Invalidation failures fall back to TTL expiry.
  }
}

export async function invalidateAccountCache(uid: string) {
  await cacheDel(redisKeys.account(uid), redisKeys.invoices(uid));
}
