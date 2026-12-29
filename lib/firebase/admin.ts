import "server-only";
import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { firebaseConfig } from "@/lib/firebase/config";

type ServiceAccount = { project_id?: string; client_email?: string; private_key?: string };
type IdentityUser = { localId?: string; email?: string; displayName?: string; disabled?: boolean };

const globalForAdmin = globalThis as { mattixFirebaseToken?: { value: string; expiresAt: number } };
const TIMEOUT_MS = 8000;

function parseAccount(raw: string): ServiceAccount | null {
  const text = raw.trim();
  if (!text) return null;
  for (const candidate of [text, Buffer.from(text, "base64").toString("utf8")]) {
    try {
      const account = JSON.parse(candidate) as ServiceAccount;
      if (account?.client_email && account.private_key) return account;
    } catch {
      // Try the next encoding.
    }
  }
  return null;
}

async function serviceAccount() {
  const inline = parseAccount(process.env.FIREBASE_SERVICE_ACCOUNT ?? "");
  if (inline) return inline;
  const file = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (!file) return null;
  try {
    return parseAccount(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function serviceAccessToken() {
  const cached = globalForAdmin.mattixFirebaseToken;
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
  const account = await serviceAccount();
  if (!account?.client_email || !account.private_key) return "";
  try {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(
      JSON.stringify({
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(account.private_key.replace(/\\n/g, "\n")).toString("base64url");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${header}.${claims}.${signature}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return "";
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) return "";
    globalForAdmin.mattixFirebaseToken = {
      value: body.access_token,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    };
    return body.access_token;
  } catch {
    return "";
  }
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
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const next = (await response.json()) as { access_token?: string };
    return next.access_token ?? "";
  } catch {
    return "";
  }
}

async function accessToken() {
  return (await serviceAccessToken()) || (await cliAccessToken());
}

async function adminFetch<T>(path: string, payload: Record<string, unknown>): Promise<T | null> {
  const token = await accessToken();
  if (!token) return null;
  try {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function findAccountUid(email: string): Promise<{ available: boolean; uid: string }> {
  const lookup = await adminFetch<{ users?: IdentityUser[] }>("/accounts:lookup", { email: [email] });
  if (!lookup) return { available: false, uid: "" };
  const user = lookup.users?.[0];
  return { available: true, uid: user && !user.disabled ? (user.localId ?? "") : "" };
}

export async function listAccountEmails() {
  const found: Array<{ uid: string; email: string; name: string }> = [];
  const token = await accessToken();
  if (!token) return found;
  let next = "";
  try {
    do {
      const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}/accounts:batchGet`);
      url.searchParams.set("maxResults", "500");
      if (next) url.searchParams.set("nextPageToken", next);
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) break;
      const body = (await response.json()) as { users?: IdentityUser[]; nextPageToken?: string };
      for (const user of body.users ?? []) {
        if (user.localId && user.email && !user.disabled) {
          found.push({ uid: user.localId, email: user.email, name: user.displayName ?? "" });
        }
      }
      next = body.nextPageToken ?? "";
    } while (next && found.length < 5000);
  } catch {
    // Return whatever was collected; callers also backfill from billing accounts.
  }
  return found;
}

export async function createAccountCustomToken(uid: string) {
  const account = await serviceAccount();
  if (!uid || !account?.client_email || !account.private_key) return "";
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      sub: account.client_email,
      aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
      iat: now,
      exp: now + 3600,
      uid,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(account.private_key.replace(/\\n/g, "\n")).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

export async function passwordAdminReady() {
  return Boolean(await accessToken());
}

export async function setAccountPassword(email: string, password: string) {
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
  const updated = await adminFetch("/accounts:update", { localId: uid, emailVerified: true });
  return Boolean(updated);
}
