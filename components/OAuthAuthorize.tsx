"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { oauthAuthorizePath } from "@/lib/apps/next";
import { validOAuthState, validPkceChallenge } from "@/lib/apps/params";
import type { Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

export function OAuthAuthorize({
  locale,
  copy,
  finance,
  clientId,
  redirectUri,
  state,
  codeChallenge,
  codeChallengeMethod,
  responseType,
}: {
  locale: Locale;
  copy: Dictionary["apps"];
  finance: Dictionary["finance"];
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  responseType: string;
}) {
  const { user, ready } = useAuth();
  const [appName, setAppName] = useState("");
  const [clientReady, setClientReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setClientReady(false);
    setAppName("");
    setError("");
    const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri });
    void fetch(`/api/oauth/authorize?${query.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as { name?: string };
        if (!response.ok || !body.name) throw new Error("client");
        setAppName(body.name);
      })
      .catch(() => setError(copy.invalidClient))
      .finally(() => setClientReady(true));
  }, [clientId, redirectUri, copy.invalidClient]);

  async function decide(action: "allow" | "deny") {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action,
          clientId,
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod,
        }),
      });
      const body = (await response.json()) as { redirect?: string };
      if (!response.ok || !body.redirect) {
        setError(copy.authorizeFailed);
        return;
      }
      window.location.assign(body.redirect);
    } catch {
      setError(copy.authorizeFailed);
    } finally {
      setBusy(false);
    }
  }

  if (
    responseType !== "code" ||
    codeChallengeMethod !== "S256" ||
    !clientId ||
    !redirectUri ||
    !validPkceChallenge(codeChallenge) ||
    !validOAuthState(state)
  ) {
    return <p className="sheet">{copy.invalidClient}</p>;
  }
  if (!ready || !clientReady) return <p className="sheet">{finance.loading}</p>;
  if (error && !appName) return <p className="sheet">{error}</p>;
  if (!user) {
    const next = oauthAuthorizePath({
      clientId,
      redirectUri,
      state,
      codeChallenge,
      codeChallengeMethod,
      responseType,
    });
    return (
      <p className="sheet">
        {copy.consentNeedSignIn}{" "}
        <a href={`${localePath(locale, "/account")}?next=${encodeURIComponent(next)}`}>{finance.signIn}</a>
      </p>
    );
  }

  return (
    <section className="sheet account-desk">
      <h2>{copy.consentTitle.replace("{app}", appName || copy.ssoTitle)}</h2>
      <p>{copy.consentLead}</p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="account-actions">
        <button className="button" type="button" disabled={busy || !appName} onClick={() => void decide("allow")}>
          {copy.allow}
        </button>
        <button className="button ghost-ink" type="button" disabled={busy || !appName} onClick={() => void decide("deny")}>
          {copy.deny}
        </button>
      </div>
    </section>
  );
}
