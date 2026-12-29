import { readFileSync } from "node:fs";

function loadEnv(path) {
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function flag(name) {
  return process.env[name]?.trim() ? "set" : "missing";
}

async function graph(path, token) {
  const response = await fetch(`https://graph.facebook.com/v25.0/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

loadEnv(".env.local");

const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "";
const phoneId = process.env.WHATSAPP_PHONE_ID?.trim() || "";
const templateName = process.env.WHATSAPP_AUTH_TEMPLATE?.trim() || "";
const lang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en_US";

console.log(`token=${flag("WHATSAPP_ACCESS_TOKEN")}`);
console.log(`phoneId=${flag("WHATSAPP_PHONE_ID")}`);
console.log(`template=${templateName || "missing"}`);
console.log(`lang=${lang}`);
console.log(`waba=${flag("WHATSAPP_BUSINESS_ACCOUNT_ID")}`);
console.log(`metaAppId=${flag("META_APP_ID")}`);
console.log(`metaAppSecret=${flag("META_APP_SECRET")}`);
console.log(`webhookVerify=${flag("WHATSAPP_WEBHOOK_VERIFY_TOKEN")}`);

if (!token || !phoneId || !templateName) {
  console.log("whatsapp-config=incomplete");
  process.exit(1);
}

const appId = process.env.META_APP_ID?.trim() || "";
const appSecret = process.env.META_APP_SECRET?.trim() || "";
const appToken = appId && appSecret ? `${appId}|${appSecret}` : "";
if (appToken) {
  const debug = await graph(`debug_token?input_token=${encodeURIComponent(token)}`, appToken);
  const data = debug.body?.data ?? {};
  const scopes = Array.isArray(data.scopes) ? data.scopes.join(",") : "";
  const granular = Array.isArray(data.granular_scopes)
    ? data.granular_scopes
        .map((item) => `${item.scope}:${Array.isArray(item.target_ids) ? item.target_ids.length : 0}`)
        .join(",")
    : "";
  console.log(
    `token-debug=${debug.ok ? "ok" : "failed"} valid=${Boolean(data.is_valid)} type=${data.type ?? ""} app=${data.app_id ? "match" : "unknown"} scopes=${scopes} granular=${granular} error=${debug.body?.error?.message ?? ""}`,
  );
  const userId = data.user_id || data.profile_id || "";
  if (userId) {
    const assigned = await graph(`${userId}/assigned_whatsapp_business_accounts?fields=id,name`, token);
    const rows = Array.isArray(assigned.body?.data) ? assigned.body.data : [];
    console.log(`assigned-wabas=${assigned.ok ? rows.length : "failed"} error=${assigned.body?.error?.message ?? ""}`);
    for (const item of rows) console.log(`assigned-waba id=${item.id ?? ""} name=${item.name ?? ""}`);
  }
  const me = await graph("me?fields=id,name", token);
  console.log(`me=${me.ok ? "ok" : "failed"} name=${me.body?.name ?? ""} error=${me.body?.error?.message ?? ""}`);
  const businesses = await graph("me/businesses?fields=id,name", token);
  const businessRows = Array.isArray(businesses.body?.data) ? businesses.body.data : [];
  console.log(`businesses=${businesses.ok ? businessRows.length : "failed"} error=${businesses.body?.error?.message ?? ""}`);
  for (const business of businessRows) {
    console.log(`business id=${business.id ?? ""} name=${business.name ?? ""}`);
    const owned = await graph(`${business.id}/owned_whatsapp_business_accounts?fields=id,name`, token);
    const ownedRows = Array.isArray(owned.body?.data) ? owned.body.data : [];
    console.log(`owned-wabas=${owned.ok ? ownedRows.length : "failed"} error=${owned.body?.error?.message ?? ""}`);
    for (const item of ownedRows) console.log(`owned-waba id=${item.id ?? ""} name=${item.name ?? ""}`);
    const client = await graph(`${business.id}/client_whatsapp_business_accounts?fields=id,name`, token);
    const clientRows = Array.isArray(client.body?.data) ? client.body.data : [];
    console.log(`client-wabas=${client.ok ? clientRows.length : "failed"} error=${client.body?.error?.message ?? ""}`);
    for (const item of clientRows) console.log(`client-waba id=${item.id ?? ""} name=${item.name ?? ""}`);
  }
}

const probes = [
  `${phoneId}?fields=display_phone_number,verified_name,quality_rating`,
  `${phoneId}/phone_numbers?fields=id,display_phone_number`,
  `${phoneId}/message_templates?limit=5&fields=name,status,language,category`,
];
for (const path of probes) {
  const result = await graph(path, token);
  const names = Array.isArray(result.body?.data)
    ? result.body.data.map((item) => `${item.name ?? item.display_phone_number ?? item.id}:${item.status ?? ""}`).join(",")
    : "";
  console.log(
    `probe ${path.split("?")[0].split("/").slice(1).join("/") || "self"} ok=${result.ok} status=${result.status} code=${result.body?.error?.code ?? ""} names=${names} message=${result.body?.error?.message ?? ""}`,
  );
}

const phone = await graph(`${phoneId}?fields=display_phone_number,verified_name,quality_rating`, token);
if (!phone.ok) {
  const error = phone.body?.error ?? {};
  console.log(
    `phone-lookup=failed status=${phone.status} code=${error.code ?? "unknown"} subcode=${error.error_subcode ?? ""} message=${error.message ?? ""}`,
  );
  process.exit(1);
}
console.log(`phone-lookup=ok name=${phone.body.verified_name ?? ""} display=${phone.body.display_phone_number ?? ""} quality=${phone.body.quality_rating ?? ""}`);

let wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || "";
if (!wabaId) {
  const linked = await graph(`${phoneId}?fields=whatsapp_business_account`, token);
  wabaId = linked.body?.whatsapp_business_account?.id || "";
}
if (!wabaId) {
  const debug = await graph(`debug_token?input_token=${encodeURIComponent(token)}`, token);
  const scopes = debug.body?.data?.granular_scopes ?? [];
  console.log(`waba-lookup=missing debug=${debug.ok ? "ok" : "failed"}`);
} else {
  console.log(`waba-lookup=ok`);
}

if (!wabaId) {
  console.log("template-lookup=skipped");
  process.exit(1);
}

const templates = await graph(
  `${wabaId}/message_templates?name=${encodeURIComponent(templateName)}&fields=name,status,language,category,components,rejected_reason`,
  token,
);
if (!templates.ok) {
  console.log(`template-lookup=failed status=${templates.status} code=${templates.body?.error?.code ?? "unknown"}`);
  process.exit(1);
}

const rows = Array.isArray(templates.body?.data) ? templates.body.data : [];
if (!rows.length) {
  console.log("template-lookup=not-found");
  process.exit(1);
}

for (const row of rows) {
  const components = Array.isArray(row.components) ? row.components : [];
  const summary = components
    .map((item) => {
      const buttons = Array.isArray(item.buttons)
        ? item.buttons.map((button) => `${button.type}:${button.otp_type ?? button.url ?? ""}`).join(",")
        : "";
      return `${item.type}${buttons ? `[${buttons}]` : ""}`;
    })
    .join("|");
  console.log(
    `template name=${row.name} status=${row.status} lang=${row.language} category=${row.category} components=${summary} rejected=${row.rejected_reason ?? ""}`,
  );
}

const approved = rows.some((row) => row.status === "APPROVED" && row.language === lang);
console.log(`approved-for-lang=${approved}`);
if (!approved) process.exit(1);
