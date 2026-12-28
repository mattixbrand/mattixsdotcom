import "server-only";

function gatewayToken() {
  return process.env.TELEGRAM_GATEWAY_TOKEN?.trim() || "";
}

export function telegramAppConfigured() {
  return Boolean(gatewayToken());
}

async function gateway<T>(method: string, params: Record<string, string | number>): Promise<T | null> {
  const token = gatewayToken();
  if (!token) return null;
  try {
    const response = await fetch(`https://gatewayapi.telegram.org/${method}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(params),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; result?: T; error?: string } | null;
    if (!body?.ok || !body.result) {
      console.error(`Telegram Gateway ${method} failed: ${body?.error ?? response.status}`);
      return null;
    }
    return body.result;
  } catch {
    console.error(`Telegram Gateway ${method} failed: network`);
    return null;
  }
}

export async function sendTelegramCode(phone: string, code: string, ttl: number) {
  const result = await gateway<{ request_id?: string }>("sendVerificationMessage", { phone_number: phone, code, ttl });
  return result?.request_id ?? "";
}

export async function reportTelegramVerified(requestId: string, code: string) {
  if (requestId) await gateway("checkVerificationStatus", { request_id: requestId, code });
}
