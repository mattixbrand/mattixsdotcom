"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { AccountSecurity } from "@/components/AccountSecurity";
import { FinanceAuthForm } from "@/components/FinanceAuthForm";
import { MfaGate } from "@/components/MfaGate";
import { signOutAccount } from "@/lib/account/sign-out";
import { safeOAuthNext } from "@/lib/apps/next";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

export function AccountDesk({
  locale,
  account,
  finance,
}: {
  locale: Locale;
  account: Dictionary["account"];
  finance: Dictionary["finance"];
}) {
  const { user, ready } = useAuth();
  const params = useSearchParams();
  const signup = params.get("signup") === "1";
  const next = safeOAuthNext(params.get("next"));

  useEffect(() => {
    if (ready && user && next) window.location.replace(next);
  }, [ready, user, next]);

  if (!ready) return <p className="sheet">{finance.loading}</p>;

  if (!user) {
    return (
      <section className="sheet account-desk">
        <h2>{signup ? account.signUp : account.signIn}</h2>
        <p>{account.lead}</p>
        <FinanceAuthForm key={signup ? "up" : "in"} copy={finance} initialMode={signup ? "up" : "in"} next={next || undefined} />
      </section>
    );
  }

  if (next) return <p className="sheet">{finance.loading}</p>;

  return (
    <MfaGate copy={account}>
      <section className="sheet account-desk">
        <p className="eyebrow">{account.active}</p>
        <h2>{user.displayName || account.account}</h2>
        <p>{user.email}</p>
        <div className="account-actions">
          <a className="button" href={localePath(locale, "/finance/app")}>
            {account.finance}
          </a>
          <a className="button ghost-ink" href={localePath(locale, "/billing")}>
            {account.billing}
          </a>
          <button
            className="button ghost-ink"
            type="button"
            onClick={() => {
              void user.getIdToken().then((token) => signOutAccount(getFirebaseAuth(), token));
            }}
          >
            {account.signOut}
          </button>
        </div>
        <AccountSecurity copy={account} locale={locale} />
      </section>
    </MfaGate>
  );
}
