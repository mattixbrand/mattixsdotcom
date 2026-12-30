"use client";

import { useCallback, useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, updatePassword } from "firebase/auth";
import { useAuth } from "@/components/AuthProvider";
import { signOutAccount } from "@/lib/account/sign-out";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";

type SecurityState = {
  totpEnabled: boolean;
  phone: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  emailPending: boolean;
  recoveryLeft: number;
  passkeys: number;
  keys: Array<{ id: string; kind: string; createdAt: string }>;
  subscribed: boolean;
  mailReady: boolean;
  telegramReady: boolean;
  whatsappReady: boolean;
  sessions: Array<{ id: string; label: string; network: string; current: boolean; lastSeen: string; createdAt: string }>;
};

export function AccountSecurity({ copy, locale }: { copy: Dictionary["account"]; locale: string }) {
  const { user } = useAuth();
  const [state, setState] = useState<SecurityState | null>(null);
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState("");
  const [recovery, setRecovery] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneSent, setPhoneSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return null;
    const id = await user.getIdToken();
    const response = await fetch(`/api/account/security?locale=${encodeURIComponent(locale)}`, {
      headers: { Authorization: `Bearer ${id}` },
    });
    return response.ok ? ((await response.json()) as SecurityState) : null;
  }, [user, locale]);

  const apply = useCallback(
    (body: SecurityState | null) => {
      if (!body) {
        setError(copy.securityError);
        return;
      }
      setState(body);
      setPhone((current) => current || body.phone || "");
    },
    [copy.securityError],
  );

  async function refresh() {
    apply(await load());
  }

  useEffect(() => {
    if (!user) return;
    void load()
      .then(apply)
      .catch(() => apply(null));
  }, [user, load, apply]);

  async function post<T = Record<string, unknown>>(path: string, body: unknown): Promise<T | null> {
    if (!user) return null;
    const id = await user.getIdToken();
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${id}` },
      body: JSON.stringify(body),
    });
    const result = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (response.ok) return result;
    if (response.status === 429) setError(copy.tooMany);
    else if (result.error === "unavailable") setError(copy.channelUnavailable);
    else if (result.error === "code") setError(copy.mfaError);
    else setError(copy.securityError);
    return null;
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch {
      setError(copy.securityError);
    } finally {
      setBusy(false);
    }
  }

  function registerKey(attachment: "platform" | "cross-platform") {
    return run(async () => {
      const options = await post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/account/passkey", {
        action: "register-options",
        attachment,
      });
      if (!options) return;
      const attestation = await startRegistration({ optionsJSON: options });
      const saved = await post<{ recovery?: string[] }>("/api/account/passkey", { action: "register", attestation });
      if (!saved) return;
      if (saved.recovery?.length) setRecovery(saved.recovery);
      setNotice(copy.passkeySaved);
      await refresh();
    });
  }

  function formValue(form: HTMLFormElement, name: string) {
    return String(new FormData(form).get(name) ?? "").trim();
  }

  if (!user) return null;
  if (!state) {
    return (
      <section className="account-security" aria-busy={!error}>
        <h3>{copy.securityTitle}</h3>
        {error ? (
          <>
            <p className="form-error" role="alert">
              {error}
            </p>
            <button className="button ghost-ink" type="button" disabled={busy} onClick={() => void run(refresh)}>
              {copy.retry}
            </button>
          </>
        ) : (
          <p>{copy.loadingSecurity}</p>
        )}
      </section>
    );
  }

  return (
    <section className="account-security" aria-busy={busy}>
      <h3>{copy.securityTitle}</h3>
      <p>{copy.securityLead}</p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="form-success" role="status">
          {notice}
        </p>
      ) : null}

      {state?.emailVerified || user.emailVerified ? <p>{copy.emailVerified}</p> : null}

      <h4>{copy.changePassword}</h4>
      {user.providerData.some((provider) => provider.providerId === "password") ? (
        <form
          className="contact-form"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const current = formValue(form, "current");
            const next = formValue(form, "next");
            const confirm = formValue(form, "confirm");
            void run(async () => {
              if (next.length < 8 || next !== confirm) {
                setError(copy.passwordMismatch);
                return;
              }
              if (!user.email) return;
              try {
                await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
                await updatePassword(user, next);
              } catch (failure) {
                const code = (failure as { code?: string }).code;
                setError(code === "auth/wrong-password" || code === "auth/invalid-credential" ? copy.passwordWrong : copy.passwordWeak);
                return;
              }
              form.reset();
              setNotice(copy.passwordChanged);
              const id = await user.getIdToken();
              await fetch("/api/account/auth-mail", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${id}` },
                body: JSON.stringify({ action: "password-notice" }),
              }).catch(() => null);
            });
          }}
        >
          <label>
            {copy.currentPassword}
            <input name="current" type="password" autoComplete="current-password" required maxLength={128} />
          </label>
          <label>
            {copy.newPassword}
            <input name="next" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          </label>
          <label>
            {copy.confirmPassword}
            <input name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {copy.changePassword}
          </button>
        </form>
      ) : (
        <div className="account-actions">
          <p>{copy.passwordGoogle}</p>
          <button
            className="button ghost-ink"
            type="button"
            disabled={busy || !user.email}
            onClick={() =>
              void run(async () => {
                if (!user.email) return;
                await sendPasswordResetEmail(getFirebaseAuth(), user.email);
                setNotice(copy.passwordSetLink);
              })
            }
          >
            {copy.passwordSetLinkAction}
          </button>
        </div>
      )}

      <h4>{copy.totp}</h4>
      <p>{state?.totpEnabled ? copy.totpOn : copy.totpOff}</p>
      {state?.totpEnabled ? (
        <form
          className="contact-form"
          onSubmit={(event) => {
            event.preventDefault();
            const code = formValue(event.currentTarget, "code");
            void run(async () => {
              if (!(await post("/api/account/totp", { action: "disable", code }))) return;
              setNotice(copy.totpOff);
              await refresh();
            });
          }}
        >
          <label>
            {copy.mfaCode} / {copy.recoveryCode}
            <input name="code" autoComplete="one-time-code" maxLength={20} required />
          </label>
          <button className="button ghost-ink" type="submit" disabled={busy}>
            {copy.disableTotp}
          </button>
        </form>
      ) : secret ? (
        <form
          className="contact-form"
          onSubmit={(event) => {
            event.preventDefault();
            const code = formValue(event.currentTarget, "code");
            void run(async () => {
              const body = await post<{ recovery?: string[] }>("/api/account/totp", { action: "confirm", code });
              if (!body) return;
              if (body.recovery?.length) setRecovery(body.recovery);
              setSecret("");
              setQr("");
              setNotice(copy.totpOn);
              await refresh();
            });
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr ? <img src={qr} alt={copy.totpQr} width={220} height={220} /> : null}
          <p>
            {copy.totpSecret}: <code>{secret}</code>
          </p>
          <label>
            {copy.mfaCode}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {copy.confirmTotp}
          </button>
        </form>
      ) : (
        <div className="account-actions">
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const body = await post<{ secret?: string; qr?: string }>("/api/account/totp", { action: "start" });
                if (!body) return;
                setSecret(body.secret ?? "");
                setQr(body.qr ?? "");
              })
            }
          >
            {copy.enableTotp}
          </button>
        </div>
      )}

      <h4>{copy.passkey}</h4>
      <p>{copy.passkeyCount.replace("{count}", String(state?.passkeys ?? 0))}</p>
      {state?.keys?.length ? (
        <ul>
          {state.keys.map((key) => (
            <li key={key.id}>
              {key.kind === "security-key" ? copy.keySecurity : copy.keyPasskey} ·{" "}
              {new Date(key.createdAt).toLocaleDateString(locale)}{" "}
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (!(await post("/api/account/passkey", { action: "remove", id: key.id }))) return;
                    setNotice(copy.keyRemoved);
                    await refresh();
                  })
                }
              >
                {copy.removeKey}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="account-actions">
        <button className="button" type="button" disabled={busy} onClick={() => void registerKey("platform")}>
          {copy.addPasskey}
        </button>
        <button className="button ghost-ink" type="button" disabled={busy} onClick={() => void registerKey("cross-platform")}>
          {copy.addSecurityKey}
        </button>
      </div>

      <h4>{copy.recovery}</h4>
      <p>{copy.recoveryLead.replace("{count}", String(state?.recoveryLeft ?? 0))}</p>
      <div className="account-actions">
        <button
          className="button ghost-ink"
          type="button"
          disabled={busy || !(state?.totpEnabled || state?.passkeys)}
          onClick={() =>
            void run(async () => {
              const body = await post<{ recovery?: string[] }>("/api/account/recovery", {});
              if (!body) return;
              setRecovery(body.recovery ?? []);
              await refresh();
            })
          }
        >
          {copy.generateRecovery}
        </button>
      </div>
      {recovery.length ? (
        <ul>
          {recovery.map((item) => (
            <li key={item}>
              <code>{item}</code>
            </li>
          ))}
        </ul>
      ) : null}

      <h4>{copy.phone}</h4>
      <p>{state?.phoneVerified ? `${copy.phoneVerified} · ${state.phone}` : copy.phoneLead}</p>
      <form
        className="contact-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const channel = formValue(form, "channel") || (state?.whatsappReady ? "whatsapp" : "telegram");
          const number = formValue(form, "phone");
          void run(async () => {
            const started = await post<{ channel?: string }>("/api/account/phone", { action: "start", phone: number, channel });
            if (!started) return;
            setPhoneSent(true);
            setNotice(started.channel === "telegram" ? copy.telegramCodeSent : copy.codeSent);
          });
        }}
      >
        <label>
          {copy.phone}
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="+855…"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            required
          />
        </label>
        <label>
          {copy.phoneChannel}
          <select name="channel" defaultValue={state.whatsappReady ? "whatsapp" : "telegram"}>
            <option value="telegram" disabled={state ? !state.telegramReady : false}>
              {copy.channelTelegram}
            </option>
            <option value="whatsapp" disabled={state ? !state.whatsappReady : false}>
              {copy.channelWhatsapp}
            </option>
          </select>
        </label>
        {!state.telegramReady ? (
          <p className="fine-print">
            {copy.channelTelegram}: {copy.channelUnavailable}
          </p>
        ) : null}
        {state && !state.whatsappReady ? (
          <p className="fine-print">
            {copy.channelWhatsapp}: {copy.channelUnavailable}
          </p>
        ) : null}
        <button className="button" type="submit" disabled={busy || !(state.telegramReady || state.whatsappReady)}>
          {copy.sendCode}
        </button>
      </form>
      {phoneSent ? (
        <form
          className="contact-form"
          onSubmit={(event) => {
            event.preventDefault();
            const code = formValue(event.currentTarget, "code");
            void run(async () => {
              if (!(await post("/api/account/phone", { action: "confirm", code }))) return;
              setPhoneSent(false);
              setNotice(copy.phoneVerified);
              await refresh();
            });
          }}
        >
          <label>
            {copy.phoneCode}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required />
          </label>
          <button className="button ghost-ink" type="submit" disabled={busy}>
            {copy.verifyPhone}
          </button>
        </form>
      ) : null}

      <h4>{copy.devicesTitle}</h4>
      <p>{copy.devicesLead}</p>
      {state.sessions?.length ? (
        <ul>
          {state.sessions.map((session) => (
            <li key={session.id}>
              {session.label} · {session.network} · {copy.deviceLastActive}{" "}
              {new Date(session.lastSeen).toLocaleString(locale)}
              {session.current ? ` · ${copy.thisDevice}` : ""}{" "}
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const body = await post<{ current?: boolean }>("/api/account/sessions", {
                      action: "revoke",
                      id: session.id,
                    });
                    if (!body) return;
                    if (body.current) {
                      await signOutAccount(getFirebaseAuth(), await user.getIdToken());
                      return;
                    }
                    setNotice(copy.deviceSignedOut);
                    await refresh();
                  })
                }
              >
                {copy.signOutDevice}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>{copy.devicesEmpty}</p>
      )}
      <div className="account-actions">
        <button
          className="button ghost-ink"
          type="button"
          disabled={busy || (state.sessions?.filter((session) => !session.current).length ?? 0) === 0}
          onClick={() =>
            void run(async () => {
              if (!(await post("/api/account/sessions", { action: "revoke-others" }))) return;
              setNotice(copy.signedOutOthers);
              await refresh();
            })
          }
        >
          {copy.signOutOthers}
        </button>
      </div>

      {state ? (
        <>
          <h4>{copy.mailPrefs}</h4>
          <p>{state.subscribed ? copy.mailOn : copy.mailOff}</p>
          <div className="account-actions">
            <button
              className="button ghost-ink"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (!(await post("/api/mail/subscription", { subscribed: !state.subscribed }))) return;
                  await refresh();
                })
              }
            >
              {state.subscribed ? copy.mailUnsubscribe : copy.mailSubscribe}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
