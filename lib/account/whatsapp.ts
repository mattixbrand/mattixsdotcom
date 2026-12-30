import "server-only";
import { cacheGetJson, cacheSetJson } from "@/lib/redis";

function metaApp() {
  const id = process.env.META_APP_ID?.trim() || "";
  const secret = process.env.META_APP_SECRET?.trim() || "";
  if (!id || !secret) return null;
  return { id, secret };
}

export function whatsappAppConfigured() {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_ID?.trim() &&
      process.env.WHATSAPP_AUTH_TEMPLATE?.trim(),
  );
}

async function appAccessToken() {
  const configured = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (configured) return configured;
  const app = metaApp();
  if (!app) return "";
  const cached = await cacheGetJson<{ token?: string }>("mattix:whatsapp:token");
  if (cached?.token) return cached.token;
  const url = new URL("https://graph.facebook.com/oauth/access_token");
  url.searchParams.set("client_id", app.id);
  url.searchParams.set("client_secret", app.secret);
  url.searchParams.set("grant_type", "client_credentials");
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!response?.ok) return "";
  const body = (await response.json()) as { access_token?: string };
  const token = body.access_token?.trim() || `${app.id}|${app.secret}`;
  if (token) await cacheSetJson("mattix:whatsapp:token", { token }, 3000);
  return token;
}

async function graphGet(path: string, token: string) {
  const response = await fetch(`https://graph.facebook.com/v25.0/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response?.ok) return null;
  return response.json();
}

async function resolvePhoneNumberId(token: string) {
  const configured = process.env.WHATSAPP_PHONE_ID?.trim();
  if (configured) return configured;
  const cached = await cacheGetJson<{ id?: string }>("mattix:whatsapp:phone-id");
  if (cached?.id) return cached.id;

  const app = metaApp();
  if (!app) return "";
  const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  const waba =
    wabaId ||
    ((await graphGet(`${app.id}/whatsapp_business_accounts?fields=id`, token)) as { data?: Array<{ id?: string }> } | null)
      ?.data?.[0]?.id ||
    "";
  if (!waba) return "";
  const phones = (await graphGet(`${waba}/phone_numbers?fields=id,display_phone_number`, token)) as {
    data?: Array<{ id?: string }>;
  } | null;
  const id = phones?.data?.[0]?.id?.trim() || "";
  if (id) await cacheSetJson("mattix:whatsapp:phone-id", { id }, 3600);
  return id;
}

export async function sendWhatsAppCode(phone: string, code: string) {
  const token = await appAccessToken();
  if (!token) return false;
  const phoneId = await resolvePhoneNumberId(token);
  if (!phoneId) return false;
  const template = process.env.WHATSAPP_AUTH_TEMPLATE?.trim();
  if (!template) return false;
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return false;
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: `+${digits}`,
    type: "template",
    template: {
      name: template,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en_US" },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  };
  const response = await fetch(`https://graph.facebook.com/v25.0/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (response?.ok) return true;
  const body = (await response?.json().catch(() => null)) as {
    error?: { code?: number; error_subcode?: number; message?: string };
  } | null | undefined;
  const error = body?.error;
  console.error(
    `WhatsApp send failed: ${error?.code ?? response?.status ?? "network"} ${error?.error_subcode ?? ""} ${error?.message ?? ""}`.trim(),
  );
  return false;
}
