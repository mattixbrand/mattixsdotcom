import "server-only";
import { serverSecrets } from "@/lib/env";

async function postGraphql(url: string, query: string, headers: Record<string, string>) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ query }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    const body = (await response.json()) as { data?: unknown; errors?: unknown };
    if (body.errors || !body.data) return null;
    return body.data;
  } catch {
    return null;
  }
}

async function bitqueryQuery(url: string, query: string) {
  const key = serverSecrets().bitqueryApiKey;
  if (!key) return null;
  const bearer = await postGraphql(url, query, { Authorization: `Bearer ${key}` });
  if (bearer) return bearer;
  return postGraphql(url, query, { "X-API-KEY": key });
}

function safeAddress(address: string) {
  return /^[a-zA-Z0-9]+$/.test(address) ? address : "";
}

export async function bitqueryEthBalance(address: string) {
  const safe = safeAddress(address);
  if (!safe) return null;
  const data = (await bitqueryQuery(
    "https://streaming.bitquery.io/graphql",
    `{ EVM(network: eth, dataset: combined) { Balances(where: { Balance: { Address: { is: "${safe}" } } Currency: { Native: true } }) { Balance { Amount } } } }`,
  )) as { EVM?: { Balances?: Array<{ Balance?: { Amount?: string | number } }> } } | null;
  const amount = Number(data?.EVM?.Balances?.[0]?.Balance?.Amount);
  return Number.isFinite(amount) ? amount : null;
}

export async function bitqueryBtcBalance(address: string) {
  const safe = safeAddress(address);
  if (!safe) return null;
  const data = (await bitqueryQuery(
    "https://graphql.bitquery.io",
    `{ bitcoin(network: bitcoin) { addressStats(address: { is: "${safe}" }) { address { balance } } } }`,
  )) as { bitcoin?: { addressStats?: Array<{ address?: { balance?: string | number } }> } } | null;
  const amount = Number(data?.bitcoin?.addressStats?.[0]?.address?.balance);
  return Number.isFinite(amount) ? amount : null;
}
