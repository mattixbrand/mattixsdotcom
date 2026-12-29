"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { signOutAccount } from "@/lib/account/sign-out";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type { Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

function initialFor(name: string) {
  const letter = name.trim().charAt(0);
  return letter ? letter.toUpperCase() : "M";
}

export function AccountMenu({ locale, copy }: { locale: Locale; copy: Dictionary["account"] }) {
  const { user, ready } = useAuth();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const router = useRouter();

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }
  const signedIn = ready && Boolean(user);
  const label = signedIn ? user?.displayName || user?.email || copy.guest : copy.guest;
  const active = signedIn;

  useEffect(() => {
    function close() {
      setOpen(false);
    }
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="account-menu" ref={root}>
      <button
        className={active ? "account-avatar is-active" : "account-avatar"}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={active ? copy.active : copy.inactive}
        onClick={() => setOpen((value) => !value)}
      >
        {signedIn && user?.photoURL ? (
          // Google profile photos are remote and already sized for an avatar.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.photoURL} alt="" width={32} height={32} />
        ) : signedIn ? (
          <span>{initialFor(label)}</span>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="3.2" />
            <path d="M5.5 18.2c1.4-2.6 3.6-3.9 6.5-3.9s5.1 1.3 6.5 3.9" />
          </svg>
        )}
        <i className={active ? "account-dot is-on" : "account-dot"} />
      </button>
      {open ? (
        <div className="account-panel" id={menuId} role="menu">
          <p className="account-status">{active ? copy.active : copy.inactive}</p>
          {signedIn && user ? (
            <>
              <div className="account-identity">
                <strong>{user.displayName || copy.account}</strong>
                <span>{user.email}</span>
              </div>
              <button role="menuitem" type="button" onClick={() => go(localePath(locale, "/account"))}>
                {copy.manage}
              </button>
              <button role="menuitem" type="button" onClick={() => go(localePath(locale, "/finance/app"))}>
                {copy.finance}
              </button>
              <button role="menuitem" type="button" onClick={() => go(localePath(locale, "/billing"))}>
                {copy.billing}
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setOpen(false);
                  void user.getIdToken().then((token) => signOutAccount(getFirebaseAuth(), token));
                }}
              >
                {copy.signOut}
              </button>
            </>
          ) : (
            <>
              <button role="menuitem" type="button" onClick={() => go(localePath(locale, "/account"))}>
                {copy.signIn}
              </button>
              <button role="menuitem" type="button" onClick={() => go(`${localePath(locale, "/account")}?signup=1`)}>
                {copy.signUp}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
