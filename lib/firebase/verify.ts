import "server-only";
import { createHash } from "node:crypto";
import { firebaseConfig } from "@/lib/firebase/config";
import { cacheGetJson, cacheSetJson, redisKeys } from "@/lib/redis";

export type FirebaseSession = {
  uid: string;
  email: string;
  emailVerified: boolean;
};

export async function verifySession(idToken: string): Promise<FirebaseSession | null> {
  const cacheKey = redisKeys.session(createHash("sha256").update(idToken).digest("hex"));
  const cached = await cacheGetJson<FirebaseSession>(cacheKey);
  if (cached?.uid) return cached;

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const uid = body.users?.[0]?.localId;
  if (!uid) return null;
  const session = {
    uid,
    email: body.users?.[0]?.email ?? "",
    emailVerified: Boolean(body.users?.[0]?.emailVerified),
  };
  await cacheSetJson(cacheKey, session, 45);
  return session;
}

export async function verifyIdToken(idToken: string) {
  const session = await verifySession(idToken);
  return session?.uid ?? null;
}

export function bearerToken(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}
