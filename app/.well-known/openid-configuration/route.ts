import { connection } from "next/server";
import { oauthIssuer } from "@/lib/apps/oauth";

export async function GET() {
  await connection();
  const issuer = oauthIssuer();
  return Response.json({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    userinfo_endpoint: `${issuer}/api/oauth/userinfo`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["email"],
    claims_supported: ["sub", "email", "email_verified"],
  });
}
