import { serverSecrets, solanaRpcEndpoints } from "@/lib/env";
import { bitqueryBtcBalance, bitqueryEthBalance } from "@/lib/finance/bitquery";
import { priceUsd } from "@/lib/finance/prices";
import type { AddressLookup, FinanceChain, FlowTx } from "@/lib/finance/types";
import { cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

const symbols: Record<FinanceChain, string> = {
  btc: "BTC",
  eth: "ETH",
  sol: "SOL",
};

async function readJson(url: string, init?: RequestInit) {
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    return response.json();
  } catch {
    return null;
  }
}

function withUsd(amount: number, price: number | null) {
  return price ? Number((amount * price).toFixed(2)) : null;
}

async function lookupBtc(address: string, price: number | null): Promise<AddressLookup> {
  const key = serverSecrets().blockchainApiKey;
  const keyed = key ? `https://api.blockchain.info/rawaddr/${address}?api_code=${encodeURIComponent(key)}` : "";
  const body = (await readJson(keyed || `https://blockchain.info/rawaddr/${address}`)) as {
    final_balance?: number;
    txs?: Array<{
      hash?: string;
      time?: number;
      result?: number;
      inputs?: Array<{ prev_out?: { addr?: string } }>;
      out?: Array<{ addr?: string; value?: number }>;
    }>;
  } | null;

  const data = body ?? ((await readJson(`https://blockchain.info/rawaddr/${address}`)) as typeof body);
  if (data) {
    const balance = (data.final_balance ?? 0) / 1e8;
    const txs: FlowTx[] = (data.txs ?? []).slice(0, 25).map((tx) => {
      const satoshis = tx.result ?? 0;
      const direction = satoshis > 0 ? "in" : satoshis < 0 ? "out" : "self";
      const counterparty =
        direction === "in"
          ? tx.inputs?.[0]?.prev_out?.addr ?? "unknown"
          : tx.out?.find((item) => item.addr && item.addr !== address)?.addr ?? "unknown";
      const amount = Math.abs(satoshis) / 1e8;
      return {
        hash: tx.hash ?? "",
        direction,
        amount,
        symbol: "BTC",
        counterparty,
        timestamp: tx.time ?? null,
        usd: withUsd(amount, price),
      };
    });
    return summarize("btc", address, balance, price, txs, body ? "Blockchain.com" : "blockchain.info");
  }

  const bitqueryBalance = await bitqueryBtcBalance(address);
  if (bitqueryBalance !== null) return summarize("btc", address, bitqueryBalance, price, [], "Bitquery");
  throw new Error("btc");
}

async function lookupEth(address: string, price: number | null): Promise<AddressLookup> {
  const alchemy = serverSecrets().alchemyApiKey;
  const etherscan = serverSecrets().etherscanApiKey;

  if (alchemy) {
    const endpoint = `https://eth-mainnet.g.alchemy.com/v2/${alchemy}`;
    const [balanceHex, incoming, outgoing] = await Promise.all([
      rpc(endpoint, "eth_getBalance", [address, "latest"]),
      rpc(endpoint, "alchemy_getAssetTransfers", [
        { fromBlock: "0x0", toBlock: "latest", toAddress: address, category: ["external"], maxCount: "0x19", order: "desc" },
      ]),
      rpc(endpoint, "alchemy_getAssetTransfers", [
        { fromBlock: "0x0", toBlock: "latest", fromAddress: address, category: ["external"], maxCount: "0x19", order: "desc" },
      ]),
    ]);
    if (typeof balanceHex === "string") {
      const balance = hexToEth(balanceHex);
      const txs = [
        ...mapAlchemy(incoming, "in", address, price),
        ...mapAlchemy(outgoing, "out", address, price),
      ]
        .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
        .slice(0, 25);
      return summarize("eth", address, balance, price, txs, "Alchemy");
    }
  }

  if (etherscan) {
    const [balanceBody, txBody] = await Promise.all([
      readJson(
        `https://api.etherscan.io/v2/api?chainid=1&module=account&action=balance&address=${address}&tag=latest&apikey=${etherscan}`,
      ),
      readJson(
        `https://api.etherscan.io/v2/api?chainid=1&module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&page=1&offset=25&sort=desc&apikey=${etherscan}`,
      ),
    ]);
    const rawBalance = (balanceBody as { status?: string; result?: string } | null)?.result;
    if (rawBalance && /^\d+$/.test(rawBalance)) {
      const balance = Number(rawBalance) / 1e18;
      const rows = Array.isArray((txBody as { result?: unknown } | null)?.result)
        ? ((txBody as { result: Array<Record<string, string>> }).result ?? []).slice(0, 25)
        : [];
      const txs: FlowTx[] = rows.map((tx) => {
        const amount = Number(tx.value ?? 0) / 1e18;
        const direction = tx.to?.toLowerCase() === address ? "in" : tx.from?.toLowerCase() === address ? "out" : "self";
        return {
          hash: tx.hash ?? "",
          direction,
          amount,
          symbol: "ETH",
          counterparty: direction === "in" ? tx.from ?? "unknown" : tx.to ?? "unknown",
          timestamp: tx.timeStamp ? Number(tx.timeStamp) : null,
          usd: withUsd(amount, price),
        };
      });
      return summarize("eth", address, balance, price, txs, "Etherscan");
    }
  }

  const bitqueryBalance = await bitqueryEthBalance(address);
  if (bitqueryBalance !== null) return summarize("eth", address, bitqueryBalance, price, [], "Bitquery");

  const rpcUrl = "https://cloudflare-eth.com";
  const [balanceHex, nonceHex] = await Promise.all([
    rpc(rpcUrl, "eth_getBalance", [address, "latest"]),
    rpc(rpcUrl, "eth_getTransactionCount", [address, "latest"]),
  ]);
  const balance = hexToEth(balanceHex);
  const nonce = Number.parseInt(String(nonceHex ?? "0x0"), 16);
  return summarize("eth", address, balance, price, [], `public Ethereum RPC · ${nonce} outgoing txs`);
}

async function lookupSol(address: string, price: number | null): Promise<AddressLookup> {
  for (const endpoint of solanaRpcEndpoints()) {
    const [balanceBody, signatures] = await Promise.all([
      rpc(endpoint.url, "getBalance", [address]),
      rpc(endpoint.url, "getSignaturesForAddress", [address, { limit: 15 }]),
    ]);
    if (balanceBody === null) continue;
    const lamports =
      typeof balanceBody === "object" && balanceBody && "value" in balanceBody
        ? Number((balanceBody as { value: number }).value)
        : Number(balanceBody ?? 0);
    const balance = lamports / 1e9;
    const rows = Array.isArray(signatures) ? signatures : [];
    const txs: FlowTx[] = rows.map((item: { signature?: string; blockTime?: number }) => ({
      hash: item.signature ?? "",
      direction: "self",
      amount: 0,
      symbol: "SOL",
      counterparty: address,
      timestamp: item.blockTime ?? null,
      usd: null,
    }));
    return summarize("sol", address, balance, price, txs, endpoint.source);
  }
  throw new Error("sol");
}

async function rpc(url: string, method: string, params: unknown[]) {
  const body = (await readJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })) as { result?: unknown } | null;
  return body?.result ?? null;
}

function hexToEth(value: unknown) {
  if (typeof value !== "string") return 0;
  return Number.parseInt(value, 16) / 1e18;
}

function mapAlchemy(result: unknown, direction: "in" | "out", address: string, price: number | null): FlowTx[] {
  const transfers = (result as { transfers?: Array<Record<string, unknown>> } | null)?.transfers ?? [];
  return transfers.map((tx) => {
    const amount = Number(tx.value ?? 0);
    const from = String(tx.from ?? "unknown");
    const to = String(tx.to ?? "unknown");
    return {
      hash: String(tx.hash ?? ""),
      direction,
      amount,
      symbol: "ETH",
      counterparty: direction === "in" ? from : to,
      timestamp: null,
      usd: withUsd(amount, price),
    };
  });
}

function summarize(
  chain: FinanceChain,
  address: string,
  balance: number,
  price: number | null,
  txs: FlowTx[],
  source: string,
): AddressLookup {
  const inflow = txs.filter((tx) => tx.direction === "in").reduce((sum, tx) => sum + tx.amount, 0);
  const outflow = txs.filter((tx) => tx.direction === "out").reduce((sum, tx) => sum + tx.amount, 0);
  return {
    chain,
    address,
    balance,
    symbol: symbols[chain],
    usd: withUsd(balance, price),
    priceUsd: price,
    txs,
    inflow,
    outflow,
    source,
  };
}

export async function lookupAddress(chain: FinanceChain, address: string) {
  const cached = await cacheGetJson<AddressLookup>(redisKeys.lookup(chain, address));
  if (cached?.address) return cached;

  const price = await priceUsd(symbols[chain] as "BTC" | "ETH" | "SOL");
  const lookup = chain === "btc" ? await lookupBtc(address, price) : chain === "eth" ? await lookupEth(address, price) : await lookupSol(address, price);
  await cacheSetJson(redisKeys.lookup(chain, address), lookup, 30);
  return lookup;
}

export function explainLookup(lookup: AddressLookup) {
  const net = lookup.inflow - lookup.outflow;
  const top = [...lookup.txs]
    .filter((tx) => tx.counterparty && tx.counterparty !== "unknown")
    .slice(0, 3)
    .map((tx) => tx.counterparty);
  return {
    net,
    headline:
      lookup.txs.length === 0
        ? `${lookup.address} holds ${lookup.balance.toFixed(6)} ${lookup.symbol}. Recent flow data is limited on the current data source.`
        : `${lookup.symbol} flow on the latest ${lookup.txs.length} movements: in ${lookup.inflow.toFixed(6)}, out ${lookup.outflow.toFixed(6)}, net ${net.toFixed(6)}.`,
    counterparties: top,
  };
}
