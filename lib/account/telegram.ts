import "server-only";
import { createHash } from "node:crypto";

const MAX_TOKENS = 5;
const STOP_ERRORS = new Set(["PHONE_NUMBER_INVALID", "PHONE_NUMBER_NOT_AVAILABLE"]);

type GatewayToken = { token: string; accountId: string; key: string };
type GatewayResult<T> = { ok: true; result: T } | { ok: false; error: string };

function tokenKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function accountIdFromToken(token: string) {
  try {
    const bytes = Buffer.from(token, "base64url");
    if (bytes.length !== 34 || bytes[0] !== 0 || bytes[1] !== 1) return "";
    const id = bytes.readUInt32LE(2);
    return id > 0 ? String(id) : "";
  } catch {
    return "";
  }
}

function splitTokens(value: string) {
  return value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function gatewayTokens() {
  const raw = [
    ...splitTokens(process.env.TELEGRAM_GATEWAY_TOKENS ?? ""),
    ...splitTokens(process.env.TELEGRAM_GATEWAY_TOKEN ?? ""),
  ];
  const seenTokens = new Set<string>();
  const seenAccounts = new Set<string>();
  const tokens: GatewayToken[] = [];

  for (const token of raw) {
    if (tokens.length >= MAX_TOKENS) break;
    if (seenTokens.has(token)) continue;
    seenTokens.add(token);

    const accountId = accountIdFromToken(token);
    if (!accountId) {
      console.error("Telegram Gateway skipped a token because its account could not be identified");
      continue;
    }
    if (seenAccounts.has(accountId)) {
      console.error("Telegram Gateway skipped a token from the same account");
      continue;
    }
    seenAccounts.add(accountId);
    tokens.push({ token, accountId, key: tokenKey(token) });
  }

  return tokens;
}

export function telegramAppConfigured() {
  return gatewayTokens().length > 0;
}

async function gateway<T>(
  token: string,
  method: string,
  params: Record<string, string | number>,
): Promise<GatewayResult<T>> {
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
      return { ok: false, error: body?.error ?? String(response.status) };
    }
    return { ok: true, result: body.result };
  } catch {
    return { ok: false, error: "network" };
  }
}

export async function sendTelegramCode(phone: string, code: string, ttl: number) {
  const tokens = gatewayTokens();
  for (const [index, item] of tokens.entries()) {
    const sent = await gateway<{ request_id?: string }>(item.token, "sendVerificationMessage", {
      phone_number: phone,
      code,
      ttl,
    });
    if (sent.ok && sent.result.request_id) {
      return { requestId: sent.result.request_id, tokenKey: item.key };
    }
    const error = sent.ok ? "missing_request_id" : sent.error;
    console.error(`Telegram Gateway sendVerificationMessage token ${index + 1} failed: ${error}`);
    if (STOP_ERRORS.has(error)) break;
  }
  return { requestId: "", tokenKey: "" };
}

export async function reportTelegramVerified(requestId: string, code: string, key = "") {
  if (!requestId) return;
  const tokens = gatewayTokens();
  const match = key ? tokens.find((item) => item.key === key) : null;
  const candidates = match ? [match] : tokens;
  for (const item of candidates) {
    const checked = await gateway(item.token, "checkVerificationStatus", { request_id: requestId, code });
    if (checked.ok) return;
  }
}
