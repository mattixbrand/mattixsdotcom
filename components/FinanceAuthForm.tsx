"use client";

import { useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";

export function FinanceAuthForm({
  copy,
  initialMode = "in",
}: {
  copy: Dictionary["finance"];
  initialMode?: "in" | "up";
}) {
  const [mode, setMode] = useState<"in" | "up">(initialMode);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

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
    } catch {
      setError(copy.authError);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError("");
    setBusy(true);
    try {
      await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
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
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), email);
      setNotice(copy.resetSent);
    } catch {
      setError(copy.authError);
    }
  }

  return (
    <form className="contact-form finance-auth" onSubmit={submit}>
      <label>
        {copy.email}
        <input name="email" type="email" autoComplete="email" required maxLength={120} />
      </label>
      <label>
        {copy.password}
        <input name="password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} required minLength={6} />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <p className="form-success">{notice}</p> : null}
      <button className="button" type="submit" disabled={busy}>
        {mode === "up" ? copy.createAccount : copy.signIn}
      </button>
      <button className="button ghost-ink" type="button" onClick={google} disabled={busy}>
        {copy.google}
      </button>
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
        onClick={(event) => {
          const email = (event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement | null)?.value ?? "";
          void reset(email.trim());
        }}
      >
        {copy.reset}
      </button>
    </form>
  );
}
