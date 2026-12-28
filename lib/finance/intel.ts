import { tagAddress, whaleUsd } from "@/lib/finance/entities";
import type { AddressLookup, FinanceChain, FlowTx } from "@/lib/finance/types";

export type TaggedTx = FlowTx & {
  entity: string | null;
  entityKind: string | null;
  whale: boolean;
};

export type RiskSignal = {
  id: string;
  level: "low" | "medium" | "high";
  title: string;
  detail: string;
};

export type WalletIntel = {
  lookup: AddressLookup;
  txs: TaggedTx[];
  interactions: number;
  uniqueCounterparties: number;
  exchangeHits: TaggedTx[];
  whales: TaggedTx[];
  risk: RiskSignal[];
};

export type PortfolioSnapshot = {
  totalUsd: number;
  inflowUsd: number;
  outflowUsd: number;
  netFlowUsd: number;
  allocation: Array<{ symbol: string; usd: number; share: number }>;
  networks: Array<{ chain: FinanceChain; usd: number; wallets: number }>;
  wallets: WalletIntel[];
};

function usdOf(tx: FlowTx) {
  return tx.usd ?? 0;
}

export function tagTx(chain: FinanceChain, tx: FlowTx): TaggedTx {
  const tag = tagAddress(chain, tx.counterparty);
  return {
    ...tx,
    entity: tag?.name ?? null,
    entityKind: tag?.kind ?? null,
    whale: usdOf(tx) >= whaleUsd,
  };
}

export function analyzeLookup(lookup: AddressLookup): WalletIntel {
  const txs = lookup.txs.map((tx) => tagTx(lookup.chain, tx));
  const counterparties = new Set(txs.map((tx) => tx.counterparty).filter((item) => item && item !== "unknown"));
  const exchangeHits = txs.filter((tx) => tx.entityKind === "exchange");
  const whales = txs.filter((tx) => tx.whale);
  const risk: RiskSignal[] = [];

  if (exchangeHits.length > 0) {
    risk.push({
      id: "exchange",
      level: "medium",
      title: "Exchange exposure",
      detail: `${exchangeHits.length} recent movements touch a tagged exchange address.`,
    });
  }
  if (whales.length > 0) {
    risk.push({
      id: "whale",
      level: "medium",
      title: "Large movement",
      detail: `${whales.length} recent transfers are at least $${whaleUsd.toLocaleString("en-US")}.`,
    });
  }
  if (lookup.outflow > lookup.inflow * 2 && lookup.outflow > 0) {
    risk.push({
      id: "outflow",
      level: "high",
      title: "Heavy outflow",
      detail: "Recent outflow is more than twice the recent inflow.",
    });
  }
  if (lookup.txs.length === 0) {
    risk.push({
      id: "coverage",
      level: "low",
      title: "Limited history",
      detail: "The current data source returned little recent transaction history.",
    });
  }
  if (risk.length === 0) {
    risk.push({
      id: "clear",
      level: "low",
      title: "No tagged risk signal",
      detail: "Recent public flow did not hit the current exchange, whale, or outflow checks.",
    });
  }

  return {
    lookup,
    txs,
    interactions: txs.length,
    uniqueCounterparties: counterparties.size,
    exchangeHits,
    whales,
    risk,
  };
}

export function buildPortfolio(lookups: AddressLookup[]): PortfolioSnapshot {
  const wallets = lookups.map(analyzeLookup);
  const totalUsd = wallets.reduce((sum, item) => sum + (item.lookup.usd ?? 0), 0);
  const inflowUsd = wallets.reduce(
    (sum, item) => sum + item.txs.filter((tx) => tx.direction === "in").reduce((inner, tx) => inner + usdOf(tx), 0),
    0,
  );
  const outflowUsd = wallets.reduce(
    (sum, item) => sum + item.txs.filter((tx) => tx.direction === "out").reduce((inner, tx) => inner + usdOf(tx), 0),
    0,
  );
  const bySymbol = new Map<string, number>();
  const byChain = new Map<FinanceChain, { usd: number; wallets: number }>();
  for (const item of wallets) {
    bySymbol.set(item.lookup.symbol, (bySymbol.get(item.lookup.symbol) ?? 0) + (item.lookup.usd ?? 0));
    const current = byChain.get(item.lookup.chain) ?? { usd: 0, wallets: 0 };
    byChain.set(item.lookup.chain, { usd: current.usd + (item.lookup.usd ?? 0), wallets: current.wallets + 1 });
  }

  return {
    totalUsd,
    inflowUsd,
    outflowUsd,
    netFlowUsd: inflowUsd - outflowUsd,
    allocation: [...bySymbol.entries()].map(([symbol, usd]) => ({
      symbol,
      usd,
      share: totalUsd > 0 ? usd / totalUsd : 0,
    })),
    networks: [...byChain.entries()].map(([chain, value]) => ({ chain, ...value })),
    wallets,
  };
}

export function answerAnalyst(question: string, portfolio: PortfolioSnapshot | null, selected: WalletIntel | null) {
  const text = question.trim().toLowerCase();
  if (!text) return "Ask about balances, flow, exchanges, large movements, or risk on the loaded wallets.";
  if (!portfolio && !selected) return "Load a wallet or refresh the portfolio first. The analyst only uses public lookup evidence.";

  if (text.includes("portfolio") || text.includes("total") || text.includes("allocation")) {
    if (!portfolio) return "Refresh the portfolio to answer allocation questions.";
    const parts = portfolio.allocation.map((item) => `${item.symbol} ${(item.share * 100).toFixed(1)}%`).join(", ");
    return `Loaded wallets total $${portfolio.totalUsd.toFixed(2)}. Allocation: ${parts || "none"}. Recent net flow is $${portfolio.netFlowUsd.toFixed(2)}.`;
  }
  if (text.includes("exchange")) {
    const hits = (selected ? [selected] : portfolio?.wallets ?? []).flatMap((item) => item.exchangeHits);
    if (hits.length === 0) return "No recent movement in the loaded evidence touches a tagged exchange address.";
    return hits
      .slice(0, 5)
      .map((tx) => `${tx.direction} ${tx.amount.toFixed(6)} ${tx.symbol} with ${tx.entity} (${tx.counterparty})`)
      .join(" ");
  }
  if (text.includes("whale") || text.includes("large")) {
    const hits = (selected ? [selected] : portfolio?.wallets ?? []).flatMap((item) => item.whales);
    if (hits.length === 0) return `No loaded transfer is at least $${whaleUsd.toLocaleString("en-US")}.`;
    return hits
      .slice(0, 5)
      .map((tx) => `${tx.direction} $${(tx.usd ?? 0).toFixed(2)} with ${tx.counterparty}`)
      .join(" ");
  }
  if (text.includes("risk") || text.includes("suspicious")) {
    const signals = (selected ? selected.risk : portfolio?.wallets.flatMap((item) => item.risk) ?? []).filter(
      (item) => item.id !== "clear",
    );
    if (signals.length === 0) return "The current checks did not raise an exchange, whale, or heavy-outflow signal.";
    return signals.map((item) => `${item.title}: ${item.detail}`).join(" ");
  }
  if (selected) {
    return `${selected.lookup.address} holds ${selected.lookup.balance.toFixed(6)} ${selected.lookup.symbol}. Recent in ${selected.lookup.inflow.toFixed(6)}, out ${selected.lookup.outflow.toFixed(6)}, ${selected.uniqueCounterparties} counterparties.`;
  }
  return `Loaded ${portfolio?.wallets.length ?? 0} wallets totaling $${(portfolio?.totalUsd ?? 0).toFixed(2)}. Ask about portfolio, exchanges, large movements, or risk.`;
}

export function investigationReport(intel: WalletIntel, notes: Array<{ title: string; body: string }>) {
  const lines = [
    `Investigation for ${intel.lookup.address} on ${intel.lookup.chain.toUpperCase()}`,
    `Balance: ${intel.lookup.balance.toFixed(6)} ${intel.lookup.symbol} (${intel.lookup.usd !== null ? `$${intel.lookup.usd.toFixed(2)}` : "USD unavailable"})`,
    `Recent flow: in ${intel.lookup.inflow.toFixed(6)}, out ${intel.lookup.outflow.toFixed(6)}`,
    `Counterparties: ${intel.uniqueCounterparties}`,
    `Exchange hits: ${intel.exchangeHits.length}`,
    `Large movements: ${intel.whales.length}`,
    "Risk:",
    ...intel.risk.map((item) => `- ${item.title}: ${item.detail}`),
    "Evidence:",
    ...intel.txs.slice(0, 12).map(
      (tx) =>
        `- ${tx.direction} ${tx.amount.toFixed(6)} ${tx.symbol} ${tx.counterparty}${tx.entity ? ` [${tx.entity}]` : ""} ${tx.hash}`,
    ),
  ];
  if (notes.length > 0) {
    lines.push("Notes:", ...notes.map((note) => `- ${note.title}: ${note.body}`));
  }
  return lines.join("\n");
}
