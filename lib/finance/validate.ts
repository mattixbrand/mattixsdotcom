import { isFinanceChain, type FinanceChain } from "@/lib/finance/types";

const patterns: Record<FinanceChain, RegExp> = {
  btc: /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/,
  eth: /^0x[a-fA-F0-9]{40}$/,
  sol: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
};

export function normalizeAddress(chain: FinanceChain, address: string) {
  const trimmed = address.trim();
  return chain === "eth" ? trimmed.toLowerCase() : trimmed;
}

export function validateWatchTarget(input: { chain?: unknown; address?: unknown; label?: unknown }) {
  const chain = typeof input.chain === "string" ? input.chain : "";
  const address = typeof input.address === "string" ? input.address.trim() : "";
  const label = typeof input.label === "string" ? input.label.trim().replace(/\s+/g, " ") : "";

  if (!isFinanceChain(chain)) return { ok: false as const, error: "chain" };
  if (!patterns[chain].test(address)) return { ok: false as const, error: "address" };
  if (label.length < 2 || label.length > 40) return { ok: false as const, error: "label" };

  return { ok: true as const, value: { chain, address: normalizeAddress(chain, address), label } };
}
