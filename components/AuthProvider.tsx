"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase/client";

type AuthState = {
  user: User | null;
  ready: boolean;
};

const AuthContext = createContext<AuthState>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const auth = getFirebaseAuth();
    return onAuthStateChanged(auth, (next) => {
      setUser(next);
      setReady(true);
      if (!next || sessionStorage.getItem("mattix-subscribed") === next.uid) return;
      sessionStorage.setItem("mattix-subscribed", next.uid);
      const locale = window.location.pathname.split("/")[1] ?? "";
      void next
        .getIdToken()
        .then(async (token) => {
          const response = await fetch(`/api/account/security?locale=${encodeURIComponent(locale)}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (response.status === 401) await signOut(auth);
        })
        .catch(() => sessionStorage.removeItem("mattix-subscribed"));
    });
  }, []);

  const value = useMemo(() => ({ user, ready }), [user, ready]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
