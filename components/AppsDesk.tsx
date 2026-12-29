"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import type { Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

type Access = {
  allowed: boolean;
  admin: boolean;
  planActive: boolean;
  planExpiresAt: string | null;
};

type AppRow = {
  id: string;
  name: string;
  clientId: string;
  redirectUris: string[];
  createdAt: string;
};

export function AppsDesk({
  locale,
  copy,
  finance,
}: {
  locale: Locale;
  copy: Dictionary["apps"];
  finance: Dictionary["finance"];
}) {
  const { user, ready } = useAuth();
  const [access, setAccess] = useState<Access | null>(null);
  const [apps, setApps] = useState<AppRow[]>([]);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (token: string) => {
    const response = await fetch("/api/apps", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!response.ok) throw new Error("load");
    const body = (await response.json()) as { access: Access; apps: AppRow[] };
    setAccess(body.access);
    setApps(body.apps ?? []);
  }, []);

  useEffect(() => {
    if (!user) return;
    void user
      .getIdToken()
      .then(load)
      .catch(() => setError(copy.loadFailed));
  }, [user, load, copy.loadFailed]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSecret("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          redirectUris: String(form.get("redirect") ?? "")
            .split(/\s+/)
            .map((item) => item.trim())
            .filter(Boolean),
        }),
      });
      const body = (await response.json()) as { app?: AppRow; secret?: string; error?: string };
      if (!response.ok || !body.app || !body.secret) {
        setError(body.error === "premium" ? copy.needPremium : copy.saveFailed);
        return;
      }
      setSecret(body.secret);
      event.currentTarget.reset();
      await load(token);
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function rotate(id: string) {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/apps/${id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await response.json()) as { secret?: string };
      if (!response.ok || !body.secret) {
        setError(copy.saveFailed);
        return;
      }
      setSecret(body.secret);
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/apps/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        setError(copy.saveFailed);
        return;
      }
      await load(token);
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="sheet">{finance.loading}</p>;
  if (!user) {
    return (
      <p className="sheet">
        {copy.needSignIn} <a href={localePath(locale, "/account")}>{finance.signIn}</a>
      </p>
    );
  }
  if (!access && !error) return <p className="sheet">{finance.loading}</p>;
  if (!access) {
    return (
      <p className="sheet form-error" role="alert">
        {error || copy.loadFailed}
      </p>
    );
  }

  return (
    <div className="billing-desk">
      <section className="sheet">
        <p className="eyebrow">{copy.accessEyebrow}</p>
        <h2>{access.admin ? copy.adminAccess : access.allowed ? copy.premiumAccess : copy.lockedAccess}</h2>
        <p>{access.admin ? copy.adminLead : copy.premiumLead}</p>
        {!access.allowed ? (
          <p>
            <a className="button" href={localePath(locale, "/billing")}>
              {copy.openBilling}
            </a>
          </p>
        ) : null}
      </section>

      {access.allowed ? (
        <>
          <section className="sheet">
            <h2>{copy.ssoTitle}</h2>
            <p>{copy.ssoLead}</p>
            <ol className="apps-steps">
              <li>{copy.stepAuthorize}</li>
              <li>{copy.stepToken}</li>
              <li>{copy.stepUserinfo}</li>
            </ol>
            <form className="contact-form" onSubmit={(event) => void create(event)}>
              <label>
                {copy.appName}
                <input name="name" required minLength={2} maxLength={80} placeholder="cloud.mattixs.com" />
              </label>
              <label>
                {copy.redirectUris}
                <textarea name="redirect" required rows={3} placeholder="https://cloud.mattixs.com/auth/callback" />
              </label>
              <button className="button" type="submit" disabled={busy}>
                {copy.createApp}
              </button>
            </form>
            {secret ? (
              <p className="form-success" role="status">
                {copy.secretOnce} <code>{secret}</code>
              </p>
            ) : null}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
          </section>

          <section className="sheet">
            <h2>{copy.yourApps}</h2>
            {apps.length === 0 ? <p>{copy.noApps}</p> : null}
            <ul className="finance-list">
              {apps.map((app) => (
                <li key={app.id}>
                  <strong>{app.name}</strong>
                  <span>
                    {copy.clientId}: {app.clientId}
                  </span>
                  <span>{app.redirectUris.join(" · ")}</span>
                  <div className="account-actions">
                    <button className="button ghost-ink" type="button" disabled={busy} onClick={() => void rotate(app.id)}>
                      {copy.rotateSecret}
                    </button>
                    <button className="button ghost-ink" type="button" disabled={busy} onClick={() => void remove(app.id)}>
                      {copy.deleteApp}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}
