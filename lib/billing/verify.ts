import "server-only";
import { serverSecrets, solanaRpcEndpoints } from "@/lib/env";
import type { CryptoAssetId } from "@/lib/crypto";

type PaymentCheck = {
  asset: CryptoAssetId;
  address: string;
  amountUnits: string;
  txHash: string;
  notBefore: Date;
  senderAddress?: string;
};

async function readJson(url: string, init?: RequestInit) {
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    return response.json();
  } catch {
    return null;
  }
}

function recentEnough(timestampMs: number, notBefore: Date) {
  return timestampMs >= notBefore.getTime() - 2 * 60 * 1000;
}

function senderMatches(actual: string, expected?: string) {
  if (!expected) return true;
  return actual.trim().toLowerCase() === expected.trim().toLowerCase();
}

async function verifyEth(check: PaymentCheck) {
  if (!/^0x[a-fA-F0-9]{64}$/.test(check.txHash)) return { ok: false as const, error: "hash" };
  const alchemy = serverSecrets().alchemyApiKey;
  const endpoints = [
    ...(alchemy ? [`https://eth-mainnet.g.alchemy.com/v2/${alchemy}`] : []),
    "https://ethereum-rpc.publicnode.com",
  ];
  const rpc = (endpoint: string, method: string, params: unknown[]) =>
    readJson(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  let endpoint = endpoints[0]!;
  let txBody: unknown = null;
  let receiptBody: unknown = null;
  let headBody: unknown = null;
  for (const candidate of endpoints) {
    endpoint = candidate;
    [txBody, receiptBody, headBody] = await Promise.all([
      rpc(candidate, "eth_getTransactionByHash", [check.txHash]),
      rpc(candidate, "eth_getTransactionReceipt", [check.txHash]),
      rpc(candidate, "eth_blockNumber", []),
    ]);
    if ((headBody as { result?: string } | null)?.result && (txBody as { result?: unknown } | null)?.result) break;
  }
  const tx = (txBody as { result?: { to?: string; from?: string; value?: string; blockNumber?: string } } | null)?.result;
  const receipt = (receiptBody as { result?: { status?: string } } | null)?.result;
  if (!tx || !receipt || receipt.status !== "0x1" || !tx.blockNumber) return { ok: false as const, error: "pending" };
  const head = Number.parseInt(String((headBody as { result?: string } | null)?.result ?? "0x0"), 16);
  const mined = Number.parseInt(tx.blockNumber, 16);
  if (!Number.isFinite(head) || head - mined < 2) return { ok: false as const, error: "pending" };
  if ((tx.to ?? "").toLowerCase() !== check.address.toLowerCase()) return { ok: false as const, error: "address" };
  if (!senderMatches(tx.from ?? "", check.senderAddress)) return { ok: false as const, error: "sender" };
  if (BigInt(tx.value ?? "0x0") < BigInt(check.amountUnits)) return { ok: false as const, error: "amount" };

  const blockBody = await readJson(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: [tx.blockNumber, false] }),
  });
  const timestamp = Number.parseInt(String((blockBody as { result?: { timestamp?: string } } | null)?.result?.timestamp ?? "0x0"), 16);
  if (!recentEnough(timestamp * 1000, check.notBefore)) return { ok: false as const, error: "time" };
  return { ok: true as const, hash: check.txHash.toLowerCase(), sender: tx.from ?? "" };
}

async function verifyBtc(check: PaymentCheck) {
  if (!/^[a-fA-F0-9]{64}$/.test(check.txHash)) return { ok: false as const, error: "hash" };
  const [body, tipText] = await Promise.all([
    readJson(`https://blockchain.info/rawtx/${check.txHash}`) as Promise<{
      time?: number;
      block_height?: number;
      inputs?: Array<{ prev_out?: { addr?: string } }>;
      out?: Array<{ addr?: string; value?: number }>;
    } | null>,
    fetch("https://blockchain.info/q/getblockcount", { cache: "no-store", signal: AbortSignal.timeout(10000) })
      .then((response) => (response.ok ? response.text() : ""))
      .catch(() => ""),
  ]);
  if (!body?.block_height) return { ok: false as const, error: "pending" };
  const tip = Number.parseInt(tipText, 10);
  if (Number.isFinite(tip) && tip - body.block_height < 1) return { ok: false as const, error: "pending" };
  const sender = body.inputs?.[0]?.prev_out?.addr ?? "";
  if (!senderMatches(sender, check.senderAddress)) return { ok: false as const, error: "sender" };
  const paid = (body.out ?? []).filter((item) => item.addr === check.address).reduce((sum, item) => sum + (item.value ?? 0), 0);
  if (paid < Number(check.amountUnits)) return { ok: false as const, error: "amount" };
  if (!recentEnough((body.time ?? 0) * 1000, check.notBefore)) return { ok: false as const, error: "time" };
  return { ok: true as const, hash: check.txHash.toLowerCase(), sender };
}

async function verifySol(check: PaymentCheck) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(check.txHash)) return { ok: false as const, error: "hash" };
  for (const endpoint of solanaRpcEndpoints()) {
    const body = (await readJson(endpoint.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [check.txHash, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" }],
      }),
    })) as {
      result?: {
        blockTime?: number;
        meta?: { err?: unknown; preBalances?: number[]; postBalances?: number[] };
        transaction?: { message?: { accountKeys?: Array<string | { pubkey?: string }> } };
      };
    } | null;
    const result = body?.result;
    if (!result || result.meta?.err) continue;
    const keys = (result.transaction?.message?.accountKeys ?? []).map((item) => (typeof item === "string" ? item : item.pubkey ?? ""));
    const sender = keys[0] ?? "";
    if (!senderMatches(sender, check.senderAddress)) return { ok: false as const, error: "sender" };
    const index = keys.findIndex((key) => key === check.address);
    if (index < 0) return { ok: false as const, error: "address" };
    const gained = (result.meta?.postBalances?.[index] ?? 0) - (result.meta?.preBalances?.[index] ?? 0);
    if (gained < Number(check.amountUnits)) return { ok: false as const, error: "amount" };
    if (!recentEnough((result.blockTime ?? 0) * 1000, check.notBefore)) return { ok: false as const, error: "time" };
    return { ok: true as const, hash: check.txHash, sender };
  }
  return { ok: false as const, error: "pending" };
}

export async function verifyPayment(check: PaymentCheck) {
  if (check.asset === "eth") return verifyEth(check);
  if (check.asset === "btc") return verifyBtc(check);
  return verifySol(check);
}
