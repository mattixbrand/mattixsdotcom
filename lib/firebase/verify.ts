import { firebaseConfig } from "@/lib/firebase/config";

export type FirebaseSession = {
  uid: string;
  email: string;
};

export async function verifySession(idToken: string): Promise<FirebaseSession | null> {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { users?: Array<{ localId?: string; email?: string }> };
  const uid = body.users?.[0]?.localId;
  if (!uid) return null;
  return { uid, email: body.users?.[0]?.email ?? "" };
}

export async function verifyIdToken(idToken: string) {
  const session = await verifySession(idToken);
  return session?.uid ?? null;
}

export function bearerToken(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}
