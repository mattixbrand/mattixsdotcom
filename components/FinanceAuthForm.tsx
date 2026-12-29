"use client";

import { useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { startAuthentication } from "@simplewebauthn/browser";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";

export function FinanceAuthForm({
  copy,
  initialMode = "in",
  next,
}: {
  copy: Dictionary["finance"];
  initialMode?: "in" | "up";
  next?: string;
}) {
  const [mode, setMode] = useState<"in" | "up">(initialMode);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetReady, setResetReady] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const auth = getFirebaseAuth();

    try {
      if (mode === "up") await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
      if (next) window.location.assign(next);
    } catch {
      setError(copy.authError);
    } finally {
      setBusy(false);
    }
  }

  async function passkey(email: string) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const optionsResponse = await fetch("/api/account/passkey-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "options", email }),
      });
      if (optionsResponse.status === 429) {
        setError(copy.passkeyBusy);
        return;
      }
      if (!optionsResponse.ok) throw new Error("passkey");
      const started = (await optionsResponse.json()) as { loginId?: string; options?: Parameters<typeof startAuthentication>[0]["optionsJSON"] };
      if (!started.loginId || !started.options) throw new Error("passkey");
      const assertion = await startAuthentication({ optionsJSON: started.options });
      const verified = await fetch("/api/account/passkey-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", loginId: started.loginId, passkey: assertion }),
      });
      const body = (await verified.json().catch(() => ({}))) as { customToken?: string };
      if (!verified.ok || !body.customToken) {
        setError(verified.status === 503 ? copy.passkeyUnavailable : copy.passkeyFailed);
        return;
      }
      const credential = await signInWithCustomToken(getFirebaseAuth(), body.customToken);
      const token = await credential.user.getIdToken();
      const completed = await fetch("/api/account/passkey-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "complete" }),
      });
      if (!completed.ok) {
        setError(copy.passkeyFailed);
        return;
      }
      if (next) window.location.assign(next);
    } catch {
      setError(copy.passkeyFailed);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError("");
    setBusy(true);
    try {
      await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
      if (next) window.location.assign(next);
    } catch {
      setError(copy.authError);
    } finally {
      setBusy(false);
    }
  }

  async function reset(email: string) {
    if (!email) {
      setError(copy.needEmail);
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/account/auth-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset-start", email }),
      });
      if (response.status === 429) {
        setError(copy.resetUnavailable);
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { delivery?: string };
      if (!response.ok || body.delivery !== "code") {
        try {
          await sendPasswordResetEmail(getFirebaseAuth(), email);
          setResetReady(false);
          setNotice(copy.resetLinkSent);
        } catch (failure) {
          if ((failure as { code?: string }).code === "auth/user-not-found") setNotice(copy.resetLinkSent);
          else setError(copy.resetUnavailable);
        }
        return;
      }
      setResetEmail(email);
      setResetReady(true);
      setNotice(copy.resetSent);
    } catch {
      setError(copy.authError);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/account/auth-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset-confirm",
          email: resetEmail,
          code: String(form.get("code") ?? "").replace(/\s+/g, ""),
          password: String(form.get("password") ?? ""),
        }),
      });
      if (response.status === 503) {
        try {
          await sendPasswordResetEmail(getFirebaseAuth(), resetEmail);
          setResetReady(false);
          setNotice(copy.resetLinkSent);
        } catch {
          setError(copy.resetUnavailable);
        }
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(body.error === "password" ? copy.resetShort : copy.resetInvalid);
        return;
      }
      setResetReady(false);
      setNotice(copy.resetDone);
    } catch {
      setError(copy.authError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="finance-auth">
    <form className="contact-form" onSubmit={submit}>
      <label>
        {copy.email}
        <input name="email" type="email" autoComplete="email" required maxLength={120} />
      </label>
      <label>
        {copy.password}
        <input name="password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} required minLength={mode === "up" ? 8 : 6} />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <p className="form-success">{notice}</p> : null}
      <button className="button" type="submit" disabled={busy}>
        {mode === "up" ? copy.createAccount : copy.signIn}
      </button>
      <button className="button ghost-ink" type="button" onClick={google} disabled={busy}>
        {copy.google}
      </button>
      {mode === "in" ? (
        <button
          className="button ghost-ink"
          type="button"
          disabled={busy}
          onClick={(event) => {
            const email = (event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement | null)?.value ?? "";
            void passkey(email.trim());
          }}
        >
          {copy.passkeySignIn}
        </button>
      ) : null}
      <button
        className="text-button"
        type="button"
        onClick={() => setMode((value) => (value === "in" ? "up" : "in"))}
      >
        {mode === "in" ? copy.needAccount : copy.haveAccount}
      </button>
      <button
        className="text-button"
        type="button"
        disabled={busy}
        onClick={(event) => {
          const email = (event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement | null)?.value ?? "";
          void reset(email.trim());
        }}
      >
        {copy.reset}
      </button>
    </form>
      {resetReady ? (
        <form className="contact-form" onSubmit={(event) => void confirmReset(event)}>
          <label>
            {copy.resetCode}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </label>
          <label>
            {copy.newPassword}
            <input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {copy.resetConfirm}
          </button>
        </form>
      ) : null}
    </div>
  );
}
