"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { signOut } from "firebase/auth";
import { useAuth } from "@/components/AuthProvider";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";

type Gate = { uid: string; needed: boolean; totp: boolean; passkeys: number; recovery: number };

export function MfaGate({ copy, children }: { copy: Dictionary["account"]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const [gate, setGate] = useState<Gate | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready || !user) return;
    let active = true;
    void (async () => {
      const fallback = { uid: user.uid, needed: false, totp: false, passkeys: 0, recovery: 0 };
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/account/security", { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) {
          if (active) setGate(fallback);
          return;
        }
        const body = (await response.json()) as {
          mfaRequired?: boolean;
          mfaOk?: boolean;
          totpEnabled?: boolean;
          passkeys?: number;
          recoveryLeft?: number;
        };
        if (active) {
          setGate({
            uid: user.uid,
            needed: Boolean(body.mfaRequired && !body.mfaOk),
            totp: Boolean(body.totpEnabled),
            passkeys: body.passkeys ?? 0,
            recovery: body.recoveryLeft ?? 0,
          });
        }
      } catch {
        if (active) setGate(fallback);
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, user]);

  async function post(path: string, body: unknown) {
    const token = await user!.getIdToken();
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  }

  function finish(response: Response) {
    if (response.ok) {
      setGate((current) => (current ? { ...current, needed: false } : current));
      return;
    }
    setError(response.status === 429 ? copy.tooMany : copy.mfaError);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      finish(
        await post("/api/account/mfa", {
          code: String(form.get("code") ?? "").trim(),
          recovery: String(form.get("recovery") ?? "").trim(),
        }),
      );
    } catch {
      setError(copy.mfaError);
    } finally {
      setBusy(false);
    }
  }

  async function passkey() {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const optionsResponse = await post("/api/account/passkey", { action: "auth-options" });
      if (!optionsResponse.ok) throw new Error("mfa");
      const assertion = await startAuthentication({ optionsJSON: await optionsResponse.json() });
      finish(await post("/api/account/mfa", { passkey: assertion }));
    } catch {
      setError(copy.mfaError);
    } finally {
      setBusy(false);
    }
  }

  if (!ready || (user && gate?.uid !== user.uid)) return <p className="sheet">{copy.loadingSecurity}</p>;
  if (!user || !gate?.needed) return children;

  return (
    <section className="sheet account-desk">
      <h2>{copy.mfaTitle}</h2>
      <p>{copy.mfaLead}</p>
      <form className="contact-form" onSubmit={submit}>
        {gate.totp ? (
          <label>
            {copy.mfaCode}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
          </label>
        ) : null}
        {gate.recovery ? (
          <label>
            {copy.recoveryCode}
            <input name="recovery" autoComplete="off" maxLength={20} />
          </label>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {gate.totp || gate.recovery ? (
          <button className="button" type="submit" disabled={busy}>
            {copy.mfaSubmit}
          </button>
        ) : null}
        {gate.passkeys ? (
          <button className="button ghost-ink" type="button" onClick={() => void passkey()} disabled={busy}>
            {copy.usePasskey}
          </button>
        ) : null}
        <button className="text-button" type="button" onClick={() => void signOut(getFirebaseAuth())}>
          {copy.signOut}
        </button>
      </form>
    </section>
  );
}
