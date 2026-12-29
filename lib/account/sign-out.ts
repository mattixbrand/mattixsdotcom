import { signOut, type Auth } from "firebase/auth";

export async function signOutAccount(auth: Auth, token?: string) {
  if (token) {
    await fetch("/api/account/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "sign-out" }),
    }).catch(() => null);
  }
  await signOut(auth);
}
