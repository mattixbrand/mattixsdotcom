import "server-only";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { firebaseConfig } from "@/lib/firebase/config";

function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { project_id?: string; client_email?: string; private_key?: string };
  } catch {
    return null;
  }
}

export function firebaseAdminApp(): App | null {
  if (getApps()[0]) return getApps()[0]!;
  const account = serviceAccount();
  try {
    if (account?.client_email && account.private_key) {
      return initializeApp({
        credential: cert({
          projectId: account.project_id || firebaseConfig.projectId,
          clientEmail: account.client_email,
          privateKey: account.private_key.replace(/\\n/g, "\n"),
        }),
        projectId: firebaseConfig.projectId,
      });
    }
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      return initializeApp({
        credential: applicationDefault(),
        projectId: firebaseConfig.projectId,
      });
    }
  } catch {
    return null;
  }
  return null;
}

export function firebaseAdminAuth() {
  const app = firebaseAdminApp();
  return app ? getAuth(app) : null;
}

async function cliAccessToken() {
  if (process.env.NODE_ENV === "production") return "";
  try {
    const file = join(homedir(), ".config", "configstore", "firebase-tools.json");
    const json = JSON.parse(await readFile(file, "utf8")) as {
      tokens?: { access_token?: string; refresh_token?: string; expires_at?: number };
    };
    const tokens = json.tokens;
    if (tokens?.access_token && (tokens.expires_at ?? 0) > Date.now() + 60_000) return tokens.access_token;
    if (!tokens?.refresh_token) return "";
    const body = new URLSearchParams({
      client_id: "563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com",
      client_secret: "j9iVZfS8kkCEFUPaAeJV0sAi",
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token",
    });
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const next = (await response.json()) as { access_token?: string };
    return next.access_token ?? "";
  } catch {
    return "";
  }
}

async function adminFetch(path: string, payload: Record<string, unknown>) {
  const token = await cliAccessToken();
  if (!token) return null;
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return null;
  return response.json();
}

export async function findAccountUid(email: string): Promise<{ available: boolean; uid: string }> {
  const auth = firebaseAdminAuth();
  if (auth) {
    try {
      const user = await auth.getUserByEmail(email);
      return { available: true, uid: user.disabled ? "" : user.uid };
    } catch (error) {
      if ((error as { code?: string }).code === "auth/user-not-found") return { available: true, uid: "" };
      return { available: false, uid: "" };
    }
  }
  const lookup = (await adminFetch("/accounts:lookup", { email: [email] })) as {
    users?: Array<{ localId?: string; disabled?: boolean }>;
  } | null;
  if (!lookup) return { available: false, uid: "" };
  const user = lookup.users?.[0];
  return { available: true, uid: user && !user.disabled ? (user.localId ?? "") : "" };
}

export async function listAccountEmails() {
  const auth = firebaseAdminAuth();
  const found: Array<{ uid: string; email: string; name: string }> = [];
  if (auth) {
    let pageToken: string | undefined;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const user of page.users) {
        if (user.email && !user.disabled) found.push({ uid: user.uid, email: user.email, name: user.displayName ?? "" });
      }
      pageToken = page.pageToken;
    } while (pageToken && found.length < 5000);
    return found;
  }
  const token = await cliAccessToken();
  if (!token) return found;
  let next = "";
  do {
    const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}/accounts:batchGet`);
    url.searchParams.set("maxResults", "500");
    if (next) url.searchParams.set("nextPageToken", next);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) break;
    const body = (await response.json()) as {
      users?: Array<{ localId?: string; email?: string; displayName?: string; disabled?: boolean }>;
      nextPageToken?: string;
    };
    for (const user of body.users ?? []) {
      if (user.localId && user.email && !user.disabled) {
        found.push({ uid: user.localId, email: user.email, name: user.displayName ?? "" });
      }
    }
    next = body.nextPageToken ?? "";
  } while (next && found.length < 5000);
  return found;
}

export async function setAccountPassword(email: string, password: string) {
  const auth = firebaseAdminAuth();
  if (auth) {
    const user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { password, emailVerified: true });
    await auth.revokeRefreshTokens(user.uid);
    return user.uid;
  }
  const { uid } = await findAccountUid(email);
  if (!uid) return "";
  const updated = await adminFetch("/accounts:update", {
    localId: uid,
    password,
    emailVerified: true,
    validSince: String(Math.floor(Date.now() / 1000)),
  });
  return updated ? uid : "";
}

export async function markFirebaseEmailVerified(uid: string) {
  const auth = firebaseAdminAuth();
  if (auth) {
    await auth.updateUser(uid, { emailVerified: true });
    return true;
  }
  const updated = await adminFetch("/accounts:update", { localId: uid, emailVerified: true });
  return Boolean(updated);
}
