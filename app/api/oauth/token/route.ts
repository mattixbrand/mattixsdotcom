import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import {
  clientSecretOk,
  newAccessToken,
  oauthJson,
  pkceChallenge,
  readAuthorizedClient,
  readClientAuth,
  validPkceVerifier,
} from "@/lib/apps/oauth";
import { saveAccessToken, takeAuthCode } from "@/lib/apps/store";

export const maxDuration = 60;

function cors(response: Response) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Pragma", "no-cache");
  return response;
}

async function readBody(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return (await request.json()) as Record<string, string>;
  const form = await request.formData();
  return Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
}

export async function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}

export async function POST(request: Request) {
  await connection();
  try {
    const body = await readBody(request);
    if ((body.grant_type ?? "") !== "authorization_code") {
      return cors(oauthJson({ error: "unsupported_grant_type" }, 400));
    }
    const auth = readClientAuth(request, body);
    const redirectUri = body.redirect_uri ?? "";
    const code = body.code ?? "";
    const verifier = body.code_verifier ?? "";
    if (!validPkceVerifier(verifier)) return cors(oauthJson({ error: "invalid_grant" }, 400));
    const app = await readAuthorizedClient(auth.clientId, redirectUri);
    if (!app || !clientSecretOk(app.secret_hash, auth.clientSecret)) {
      return cors(oauthJson({ error: "invalid_client" }, 401));
    }
    const saved = await takeAuthCode(code);
    if (
      !saved ||
      saved.client_id !== auth.clientId ||
      saved.redirect_uri !== redirectUri ||
      saved.code_challenge !== pkceChallenge(verifier)
    ) {
      return cors(oauthJson({ error: "invalid_grant" }, 400));
    }
    const token = newAccessToken();
    await saveAccessToken({ token, clientId: auth.clientId, uid: saved.uid, email: saved.email });
    return cors(
      oauthJson({
        access_token: token,
        token_type: "Bearer",
        expires_in: 3600,
        scope: "email",
      }),
    );
  } catch (error) {
    unstable_rethrow(error);
    return cors(oauthJson({ error: "server_error" }, 502));
  }
}
