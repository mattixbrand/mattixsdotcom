export const financeChains = ["btc", "eth", "sol"] as const;

export type FinanceChain = (typeof financeChains)[number];

export type FinanceWallet = {
  id: string;
  label: string;
  chain: FinanceChain;
  address: string;
  createdAt?: { seconds: number } | null;
};

export type FinanceAlert = {
  id: string;
  walletId: string;
  kind: "inflow" | "outflow" | "balance" | "whale" | "exchange" | "risk";
  thresholdUsd: number;
  enabled: boolean;
};

export type FinanceNote = {
  id: string;
  title: string;
  body: string;
  address: string;
};

export type FlowTx = {
  hash: string;
  direction: "in" | "out" | "self";
  amount: number;
  symbol: string;
  counterparty: string;
  timestamp: number | null;
  usd: number | null;
};

export type AddressLookup = {
  chain: FinanceChain;
  address: string;
  balance: number;
  symbol: string;
  usd: number | null;
  priceUsd: number | null;
  txs: FlowTx[];
  inflow: number;
  outflow: number;
  source: string;
};

export function isFinanceChain(value: string): value is FinanceChain {
  return (financeChains as readonly string[]).includes(value);
}
