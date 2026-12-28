import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { after, connection } from "next/server";
import { cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

const MAX_BODY = 3 * 1024 * 1024;
const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, played: 4, failed: 5 };

type WhatsAppStatus = { id?: string; status?: string; timestamp?: string; errors?: Array<{ code?: number }> };
type WhatsAppPayload = {
  object?: string;
  entry?: Array<{ changes?: Array<{ field?: string; value?: { statuses?: WhatsAppStatus[] } }> }>;
};

function sameSecret(left: string, right: string) {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || "";
  const token = params.get("hub.verify_token") ?? "";
  const challenge = params.get("hub.challenge") ?? "";
  if (!expected || params.get("hub.mode") !== "subscribe" || !challenge || !sameSecret(token, expected)) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

async function recordStatus(item: WhatsAppStatus) {
  const status = item.status ?? "";
  if (!item.id || !STATUS_RANK[status]) return;
  const key = redisKeys.whatsappStatus(createHash("sha256").update(item.id).digest("hex"));
  const current = await cacheGetJson<{ status: string }>(key);
  if (current && (STATUS_RANK[current.status] ?? 0) >= STATUS_RANK[status]!) return;
  const errorCode = item.errors?.[0]?.code ?? null;
  await cacheSetJson(key, { status, at: Number(item.timestamp) || 0, errorCode }, 24 * 60 * 60);
  if (status === "failed") console.error(`WhatsApp delivery failed: ${errorCode ?? "unknown"}`);
}

export async function POST(request: Request) {
  const secret = process.env.META_APP_SECRET?.trim() || "";
  if (!secret) return new Response("Unavailable", { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("Too large", { status: 413 });

  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > MAX_BODY) return new Response("Too large", { status: 413 });
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  if (!sameSecret(signature, expected)) return new Response("Forbidden", { status: 403 });

  let payload: WhatsAppPayload;
  try {
    payload = JSON.parse(raw.toString("utf8")) as WhatsAppPayload;
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  if (payload.object === "whatsapp_business_account" && Array.isArray(payload.entry)) {
    const statuses = payload.entry
      .flatMap((entry) => entry.changes ?? [])
      .filter((change) => change.field === "messages")
      .flatMap((change) => change.value?.statuses ?? []);
    if (statuses.length) {
      after(async () => {
        for (const item of statuses) await recordStatus(item);
      });
    }
  }
  return new Response("OK", { status: 200 });
}
