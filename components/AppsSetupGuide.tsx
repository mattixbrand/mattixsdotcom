import type { Dictionary } from "@/lib/i18n";
import { site } from "@/lib/site";

export function AppsSetupGuide({ copy }: { copy: Dictionary["apps"] }) {
  const issuer = site.url;
  const redirect = "https://cloud.mattixs.com/auth/callback";
  const authorize = `${issuer}/oauth/authorize?response_type=code&client_id=YOUR_CLIENT_ID&redirect_uri=${encodeURIComponent(redirect)}&state=RANDOM_STATE&code_challenge=PKCE_S256_CHALLENGE&code_challenge_method=S256`;
  const token = `POST ${issuer}/api/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=CODE_FROM_CALLBACK
&redirect_uri=${redirect}
&client_id=YOUR_CLIENT_ID
&client_secret=YOUR_CLIENT_SECRET
&code_verifier=PKCE_VERIFIER`;
  const userinfo = `GET ${issuer}/api/oauth/userinfo
Authorization: Bearer ACCESS_TOKEN`;
  const node = `import { createHash, randomBytes } from "node:crypto";

const issuer = "${issuer}";
const clientId = process.env.MATTIX_CLIENT_ID;
const clientSecret = process.env.MATTIX_CLIENT_SECRET;
const redirectUri = process.env.MATTIX_REDIRECT_URI; // https://your-domain.com/auth/callback

export function startMattixSignIn() {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("/oauth/authorize", issuer);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state, verifier };
}

export async function finishMattixSignIn(query, session) {
  if (query.error) throw new Error(query.error);
  if (!query.code || query.state !== session.state) throw new Error("invalid_callback");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: query.code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: session.verifier,
  });
  const tokenResponse = await fetch(issuer + "/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) throw new Error("token_exchange_failed");
  const profileResponse = await fetch(issuer + "/api/oauth/userinfo", {
    headers: { Authorization: "Bearer " + tokens.access_token },
  });
  if (!profileResponse.ok) throw new Error("userinfo_failed");
  return profileResponse.json(); // { sub, email, email_verified }
}`;

  return (
    <section className="sheet apps-setup">
      <p className="eyebrow">{copy.setupEyebrow}</p>
      <h2>{copy.setupTitle}</h2>
      <p>{copy.setupLead}</p>
      <ul className="apps-hints">
        <li>{copy.setupHintPremium}</li>
        <li>{copy.setupHintRedirect}</li>
        <li>{copy.setupHintSecret}</li>
        <li>{copy.setupHintPkce}</li>
        <li>{copy.setupHintState}</li>
        <li>{copy.setupHintServer}</li>
      </ul>
      <p>
        {copy.setupDiscovery} <code>{issuer}/.well-known/openid-configuration</code>
      </p>
      <h3>{copy.setupAuthorizeTitle}</h3>
      <pre>
        <code>{authorize}</code>
      </pre>
      <h3>{copy.setupTokenTitle}</h3>
      <pre>
        <code>{token}</code>
      </pre>
      <h3>{copy.setupUserinfoTitle}</h3>
      <pre>
        <code>{userinfo}</code>
      </pre>
      <h3>{copy.setupNodeTitle}</h3>
      <p>{copy.setupNodeLead}</p>
      <pre>
        <code>{node}</code>
      </pre>
    </section>
  );
}
