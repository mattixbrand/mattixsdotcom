import "server-only";
import { createClient, type RedisClientType } from "redis";

const globalForRedis = globalThis as {
  mattixRedis?: RedisClientType;
  mattixRedisConnecting?: Promise<RedisClientType | null>;
  mattixRedisDownUntil?: number;
};

const COMMAND_TIMEOUT_MS = 1500;
const COOLDOWN_MS = 30_000;

export const redisKeys = {
  price: (symbol: string) => `mattix:price:${symbol.toLowerCase()}`,
  market: "mattix:market:snapshot",
  tax: "mattix:tax:jurisdictions",
  session: (hash: string) => `mattix:session:${hash}`,
  account: (uid: string) => `mattix:account:${uid}`,
  invoices: (uid: string) => `mattix:invoices:${uid}`,
  whatsappStatus: (hash: string) => `mattix:whatsapp-status:${hash}`,
  lookup: (chain: string, address: string) => `mattix:lookup:${chain}:${address.toLowerCase()}`,
};

function dropClient(client: RedisClientType | undefined) {
  if (client) {
    try {
      client.destroy();
    } catch {
      // Already closed.
    }
  }
  if (!client || globalForRedis.mattixRedis === client) globalForRedis.mattixRedis = undefined;
  globalForRedis.mattixRedisDownUntil = Date.now() + COOLDOWN_MS;
}

function withTimeout<T>(work: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("redis-timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export async function redisClient() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  if (globalForRedis.mattixRedis?.isReady) return globalForRedis.mattixRedis;
  if ((globalForRedis.mattixRedisDownUntil ?? 0) > Date.now()) return null;
  if (!globalForRedis.mattixRedisConnecting) {
    globalForRedis.mattixRedisConnecting = (async () => {
      const stale = globalForRedis.mattixRedis;
      if (stale) {
        globalForRedis.mattixRedis = undefined;
        try {
          stale.destroy();
        } catch {
          // Already closed.
        }
      }
      let client: RedisClientType | undefined;
      try {
        client = createClient({
          url,
          disableOfflineQueue: true,
          socket: { connectTimeout: 2000, reconnectStrategy: false },
        }) as RedisClientType;
        client.on("error", () => {});
        await withTimeout(client.connect(), 2500);
        globalForRedis.mattixRedis = client;
        return client;
      } catch {
        dropClient(client);
        return null;
      } finally {
        globalForRedis.mattixRedisConnecting = undefined;
      }
    })();
  }
  return globalForRedis.mattixRedisConnecting;
}

async function command<T>(run: (client: RedisClientType) => Promise<T>): Promise<T | null> {
  const client = await redisClient();
  if (!client) return null;
  try {
    return await withTimeout(run(client), COMMAND_TIMEOUT_MS);
  } catch {
    dropClient(client);
    return null;
  }
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await command((client) => client.get(key));
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds: number) {
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) return;
  try {
    const payload = JSON.stringify(value);
    await command((client) => client.set(key, payload, { EX: Math.round(ttlSeconds) }));
  } catch {
    // Cache writes must never break the request path.
  }
}

export async function cacheDel(...keys: string[]) {
  const unique = [...new Set(keys.filter(Boolean))];
  if (unique.length === 0) return;
  await command((client) => client.del(unique));
}

export async function invalidateAccountCache(uid: string) {
  await cacheDel(redisKeys.account(uid), redisKeys.invoices(uid));
}
