import { connection } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { oauthJson, readAuthorizedClient } from "@/lib/apps/oauth";
import { readAccessToken, readAppByClientId } from "@/lib/apps/store";

export const maxDuration = 60;

function cors(response: Response) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  return response;
}

export async function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}

export async function GET(request: Request) {
  await connection();
  try {
    const header = request.headers.get("authorization") ?? "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      const denied = cors(oauthJson({ error: "invalid_token" }, 401));
      denied.headers.set("WWW-Authenticate", 'Bearer realm="mattix", error="invalid_token"');
      return denied;
    }
    const saved = await readAccessToken(token);
    if (!saved) {
      const denied = cors(oauthJson({ error: "invalid_token" }, 401));
      denied.headers.set("WWW-Authenticate", 'Bearer realm="mattix", error="invalid_token"');
      return denied;
    }
    const app = await readAppByClientId(saved.client_id);
    if (!app) {
      const denied = cors(oauthJson({ error: "invalid_token" }, 401));
      denied.headers.set("WWW-Authenticate", 'Bearer realm="mattix", error="invalid_token"');
      return denied;
    }
    const live = await readAuthorizedClient(app.client_id, app.redirect_uris[0] ?? "");
    if (!live) {
      const denied = cors(oauthJson({ error: "invalid_token" }, 401));
      denied.headers.set("WWW-Authenticate", 'Bearer realm="mattix", error="invalid_token"');
      return denied;
    }
    return cors(
      oauthJson({
        sub: saved.uid,
        email: saved.email,
        email_verified: true,
      }),
    );
  } catch (error) {
    unstable_rethrow(error);
    return cors(oauthJson({ error: "server_error" }, 502));
  }
}
