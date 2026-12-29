import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { appsAccess } from "@/lib/apps/access";
import { validOAuthState, validPkceChallenge } from "@/lib/apps/params";
import { readAppByClientId, secretsMatch, validRedirectUri } from "@/lib/apps/store";
import { site } from "@/lib/site";

export { validOAuthState, validPkceChallenge };

export function oauthIssuer() {
  return site.url;
}

export function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function validPkceVerifier(value: string) {
  return /^[A-Za-z0-9._~-]{43,128}$/.test(value);
}

export function oauthRedirect(redirectUri: string, params: Record<string, string>) {
  const next = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value) next.searchParams.set(key, value);
  }
  return next.toString();
}

export function readClientAuth(request: Request, body: Record<string, string>) {
  const header = request.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
      const split = decoded.indexOf(":");
      if (split > 0) {
        return { clientId: decoded.slice(0, split), clientSecret: decoded.slice(split + 1) };
      }
    } catch {
      return { clientId: "", clientSecret: "" };
    }
  }
  return { clientId: body.client_id ?? "", clientSecret: body.client_secret ?? "" };
}

export function oauthJson(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    },
  });
}

export function newAuthCode() {
  return randomBytes(32).toString("base64url");
}

export function newAccessToken() {
  return randomBytes(32).toString("base64url");
}

export async function readAuthorizedClient(clientId: string, redirectUri: string) {
  if (!clientId || !validRedirectUri(redirectUri)) return null;
  const app = await readAppByClientId(clientId);
  if (!app || !app.redirect_uris.includes(redirectUri)) return null;
  const owner = await appsAccess(app.owner_uid, app.owner_email);
  if (!owner.allowed) return null;
  return app;
}

export function clientSecretOk(secretHash: string, secret: string) {
  return Boolean(secret) && secretsMatch(secretHash, secret);
}
