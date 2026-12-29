import "server-only";
import { ensureAccount } from "@/lib/billing/account";
import { isBillingAdmin } from "@/lib/env";

export type AppsAccess = {
  allowed: boolean;
  admin: boolean;
  planActive: boolean;
  planExpiresAt: string | null;
};

export async function appsAccess(uid: string, email: string): Promise<AppsAccess> {
  const admin = isBillingAdmin(email);
  const account = await ensureAccount(uid, email);
  return {
    allowed: admin || account.planActive,
    admin,
    planActive: account.planActive,
    planExpiresAt: account.planExpiresAt,
  };
}
