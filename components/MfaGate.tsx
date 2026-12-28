"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { sendEmailVerification, signOut, type User } from "firebase/auth";
import { useAuth } from "@/components/AuthProvider";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";

type Gate = {
  uid: string;
  failed: boolean;
  needed: boolean;
  verified: boolean;
  totp: boolean;
  passkeys: number;
  recovery: number;
};

type SendResult = "sent" | "verified" | "link" | "limit" | "error";

const autoSends = new Map<string, Promise<SendResult>>();

async function postAs(user: User, path: string, body: unknown) {
  const token = await user.getIdToken();
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function sendVerification(user: User, ifNeeded: boolean): Promise<SendResult> {
  try {
    const response = await postAs(user, "/api/account/auth-mail", { action: "verify-start", ifNeeded });
    if (response.status === 429) return "limit";
    if (response.ok) {
      const body = (await response.json().catch(() => ({}))) as { verified?: boolean };
      return body.verified ? "verified" : "sent";
    }
  } catch {
    // Fall back to the Firebase verification link below.
  }
  try {
    await sendEmailVerification(user);
    return "link";
  } catch {
    return "error";
  }
}

function autoSend(user: User) {
  let pending = autoSends.get(user.uid);
  if (!pending) {
    pending = sendVerification(user, true).then((result) => {
      if (result !== "sent" && result !== "link") autoSends.delete(user.uid);
      return result;
    });
    autoSends.set(user.uid, pending);
  }
  return pending;
}

async function loadGate(user: User): Promise<Gate> {
  const base = { uid: user.uid, failed: false, needed: false, verified: false, totp: false, passkeys: 0, recovery: 0 };
  try {
    const token = await user.getIdToken();
    const locale = window.location.pathname.split("/")[1] ?? "";
    const response = await fetch(`/api/account/security?locale=${encodeURIComponent(locale)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok) return { ...base, failed: true };
    const body = (await response.json()) as {
      mfaRequired?: boolean;
      mfaOk?: boolean;
      emailVerified?: boolean;
      totpEnabled?: boolean;
      passkeys?: number;
      recoveryLeft?: number;
    };
    return {
      ...base,
      needed: Boolean(body.mfaRequired && !body.mfaOk),
      verified: Boolean(body.emailVerified),
      totp: Boolean(body.totpEnabled),
      passkeys: body.passkeys ?? 0,
      recovery: body.recoveryLeft ?? 0,
    };
  } catch {
    return { ...base, failed: true };
  }
}

export function MfaGate({ copy, children }: { copy: Dictionary["account"]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const [gate, setGate] = useState<Gate | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready || !user) return;
    let active = true;
    void loadGate(user).then((next) => {
      if (!active) return;
      setGate(next);
      if (next.failed || next.needed || next.verified) return;
      void autoSend(user).then((result) => {
        if (!active) return;
        if (result === "verified") setGate({ ...next, verified: true });
        else if (result === "sent") setNotice(copy.verifySent);
        else if (result === "link") {
          setLinkSent(true);
          setNotice(copy.verifyFallback);
        } else setError(result === "limit" ? copy.tooMany : copy.securityError);
      });
    });
    return () => {
      active = false;
    };
  }, [ready, user, attempt, copy]);

  function reload() {
    setError("");
    setNotice("");
    setGate(null);
    setAttempt((value) => value + 1);
  }

  function finish(response: Response) {
    if (response.ok) {
      reload();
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
        await postAs(user, "/api/account/mfa", {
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
      const optionsResponse = await postAs(user, "/api/account/passkey", { action: "auth-options" });
      if (!optionsResponse.ok) throw new Error("mfa");
      const assertion = await startAuthentication({ optionsJSON: await optionsResponse.json() });
      finish(await postAs(user, "/api/account/mfa", { passkey: assertion }));
    } catch {
      setError(copy.mfaError);
    } finally {
      setBusy(false);
    }
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await postAs(user, "/api/account/auth-mail", { action: "verify-confirm", code });
      if (!response.ok) {
        setError(response.status === 429 ? copy.tooMany : copy.verifyInvalid);
        return;
      }
      autoSends.delete(user.uid);
      await user.reload().catch(() => undefined);
      await user.getIdToken(true).catch(() => undefined);
      reload();
    } catch {
      setError(copy.securityError);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!user) return;
    setBusy(true);
    setError("");
    setNotice("");
    const result = await sendVerification(user, false);
    setBusy(false);
    if (result === "verified") reload();
    else if (result === "sent") {
      setLinkSent(false);
      setNotice(copy.verifySent);
    } else if (result === "link") {
      setLinkSent(true);
      setNotice(copy.verifyFallback);
    } else setError(result === "limit" ? copy.tooMany : copy.securityError);
  }

  async function checkLink() {
    if (!user) return;
    setBusy(true);
    setError("");
    await user.reload().catch(() => undefined);
    await user.getIdToken(true).catch(() => undefined);
    setBusy(false);
    if (user.emailVerified) {
      autoSends.delete(user.uid);
      reload();
    } else setError(copy.verifyFallback);
  }

  if (!ready || (user && gate?.uid !== user.uid)) return <p className="sheet">{copy.loadingSecurity}</p>;
  if (!user || !gate) return children;

  const signOutButton = (
    <button className="text-button" type="button" onClick={() => void signOut(getFirebaseAuth())}>
      {copy.signOut}
    </button>
  );

  if (gate.failed) {
    return (
      <section className="sheet account-desk">
        <p className="form-error" role="alert">
          {copy.securityError}
        </p>
        <div className="account-actions">
          <button className="button" type="button" onClick={reload}>
            {copy.retry}
          </button>
          {signOutButton}
        </div>
      </section>
    );
  }

  if (gate.needed) {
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
          {signOutButton}
        </form>
      </section>
    );
  }

  if (!gate.verified) {
    return (
      <section className="sheet account-desk" aria-busy={busy}>
        <h2>{copy.verifyTitle}</h2>
        <p>{copy.verifyLead.replace("{email}", user.email ?? "")}</p>
        <form className="contact-form" onSubmit={(event) => void confirmEmail(event)}>
          {notice ? (
            <p className="form-success" role="status">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {linkSent ? (
            <button className="button" type="button" onClick={() => void checkLink()} disabled={busy}>
              {copy.verifyCheck}
            </button>
          ) : (
            <>
              <label>
                {copy.emailCode}
                <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required />
              </label>
              <button className="button" type="submit" disabled={busy}>
                {copy.confirmEmail}
              </button>
            </>
          )}
          <button className="button ghost-ink" type="button" onClick={() => void resend()} disabled={busy}>
            {copy.verifyResend}
          </button>
          {signOutButton}
        </form>
      </section>
    );
  }

  return children;
}
