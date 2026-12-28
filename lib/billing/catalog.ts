export const welcomeCredits = 20;
export const welcomeDays = 14;
export const lookupCost = 1;
export const invoiceHours = 2;
export const manualInvoiceHours = 72;

export const plans = {
  free: { id: "free", walletLimit: 3 },
  monthly: { id: "monthly", walletLimit: 30 },
} as const;

export const billingPacks = [
  { id: "topup-5", kind: "topup", usd: 5, credits: 50, days: 30 },
  { id: "topup-15", kind: "topup", usd: 15, credits: 180, days: 30 },
  { id: "month-12", kind: "subscription", usd: 12, credits: 200, days: 30 },
] as const;

export type BillingPackId = (typeof billingPacks)[number]["id"];
export type BillingPack = (typeof billingPacks)[number];
export type PlanId = keyof typeof plans;

export function getPack(id: string): BillingPack | null {
  return billingPacks.find((pack) => pack.id === id) ?? null;
}

export function walletLimitFor(plan: string, planExpiresAt: Date | null) {
  const active = plan === "monthly" && planExpiresAt !== null && planExpiresAt.getTime() > Date.now();
  return active ? plans.monthly.walletLimit : plans.free.walletLimit;
}
