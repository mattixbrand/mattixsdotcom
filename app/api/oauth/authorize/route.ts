import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { requireAccountSession } from "@/lib/account/session";
import {
  newAuthCode,
  oauthRedirect,
  readAuthorizedClient,
  validOAuthState,
  validPkceChallenge,
} from "@/lib/apps/oauth";
import { saveAuthCode } from "@/lib/apps/store";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  try {
    const url = new URL(request.url);
    const clientId = url.searchParams.get("client_id") ?? "";
    const redirectUri = url.searchParams.get("redirect_uri") ?? "";
    const app = await readAuthorizedClient(clientId, redirectUri);
    if (!app) return Response.json({ error: "client" }, { status: 400 });
    return Response.json({ name: app.name, clientId: app.client_id });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "oauth" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  await connection();
  const auth = await requireAccountSession(request);
  if (!auth.ok) return auth.response;
  try {
    const body = (await request.json()) as {
      action?: string;
      clientId?: string;
      redirectUri?: string;
      state?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
    };
    const clientId = body.clientId?.trim() ?? "";
    const redirectUri = body.redirectUri?.trim() ?? "";
    const state = body.state?.trim() ?? "";
    const codeChallenge = body.codeChallenge?.trim() ?? "";
    const app = await readAuthorizedClient(clientId, redirectUri);
    if (!app) return Response.json({ error: "client" }, { status: 400 });
    if (!validOAuthState(state)) return Response.json({ error: "state" }, { status: 400 });
    if (body.action === "deny") {
      return Response.json({ redirect: oauthRedirect(redirectUri, { error: "access_denied", state }) });
    }
    if (body.codeChallengeMethod !== "S256" || !validPkceChallenge(codeChallenge)) {
      return Response.json({
        redirect: oauthRedirect(redirectUri, { error: "invalid_request", state }),
      });
    }
    const code = newAuthCode();
    await saveAuthCode({
      code,
      clientId,
      uid: auth.session.uid,
      email: auth.session.email,
      redirectUri,
      codeChallenge,
    });
    return Response.json({ redirect: oauthRedirect(redirectUri, { code, state }) });
  } catch (error) {
    unstable_rethrow(error);
    return Response.json({ error: "oauth" }, { status: 502 });
  }
}
