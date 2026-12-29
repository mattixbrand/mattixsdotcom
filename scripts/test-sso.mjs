import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

function loadEnv(path) {
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function hashSecret(value) {
  return createHash("sha256").update(value).digest("hex");
}

function pkceChallenge(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}

function assert(name, condition) {
  if (!condition) throw new Error(name);
  console.log(`pass ${name}`);
}

loadEnv(".env.local");
const base = process.env.SSO_TEST_BASE ?? "http://localhost:3000";
const databaseUrl = process.env.DATABASE_URL;
const adminEmail = (process.env.BILLING_ADMIN_EMAILS ?? "").split(",")[0]?.trim().toLowerCase();
if (!databaseUrl || !adminEmail) {
  console.error("missing local database or billing admin config");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: databaseUrl.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, ""),
  ssl: { rejectUnauthorized: true },
  max: 1,
});

const appId = randomUUID();
const clientId = `mxapp_${randomBytes(12).toString("hex")}`;
const clientSecret = `mxs_${randomBytes(24).toString("base64url")}`;
const redirectUri = "https://cloud.mattixs.com/auth/callback";
const verifier = randomBytes(32).toString("base64url");
const challenge = pkceChallenge(verifier);
const code = randomBytes(32).toString("base64url");
const uid = "sso-test-user";
const email = "sso-test@example.com";

async function cleanup() {
  await pool.query(`DELETE FROM mattix_oauth_codes WHERE client_id = $1`, [clientId]).catch(() => undefined);
  await pool.query(`DELETE FROM mattix_oauth_tokens WHERE client_id = $1`, [clientId]).catch(() => undefined);
  await pool.query(`DELETE FROM mattix_apps WHERE id = $1`, [appId]).catch(() => undefined);
}

try {
  const discovery = await fetch(`${base}/.well-known/openid-configuration`);
  const meta = await discovery.json();
  assert("discovery status", discovery.status === 200);
  assert("discovery issuer", meta.issuer === "https://www.mattixs.com");
  assert("discovery pkce", Array.isArray(meta.code_challenge_methods_supported) && meta.code_challenge_methods_supported.includes("S256"));
  assert("discovery token auth", meta.token_endpoint_auth_methods_supported.includes("client_secret_basic"));

  const missing = await fetch(`${base}/api/oauth/authorize?client_id=missing&redirect_uri=${encodeURIComponent(redirectUri)}`);
  assert("unknown client rejected", missing.status === 400);

  const noToken = await fetch(`${base}/api/oauth/userinfo`);
  assert("userinfo requires bearer", noToken.status === 401);
  assert("userinfo www-authenticate", (noToken.headers.get("www-authenticate") ?? "").includes("invalid_token"));

  const badGrant = await fetch(`${base}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "password" }),
  });
  assert("password grant rejected", badGrant.status === 400);
  assert("token no-store", (badGrant.headers.get("cache-control") ?? "").includes("no-store"));

  await cleanup();
  await pool.query(
    `INSERT INTO mattix_apps (id, owner_uid, owner_email, name, client_id, secret_hash, redirect_uris)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [appId, "sso-test-owner", adminEmail, "SSO test app", clientId, hashSecret(clientSecret), [redirectUri]],
  );

  const client = await fetch(
    `${base}/api/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
  );
  const clientBody = await client.json();
  assert("registered client accepted", client.status === 200 && clientBody.name === "SSO test app");

  const badRedirect = await fetch(
    `${base}/api/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent("https://evil.example/callback")}`,
  );
  assert("unregistered redirect rejected", badRedirect.status === 400);

  const authorizeNoAuth = await fetch(`${base}/api/oauth/authorize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId,
      redirectUri,
      state: "state-value-1",
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
    }),
  });
  assert("authorize requires sign-in", authorizeNoAuth.status === 401);

  await pool.query(
    `INSERT INTO mattix_oauth_codes (code_hash, client_id, uid, email, redirect_uri, code_challenge, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + interval '5 minutes')`,
    [hashSecret(code), clientId, uid, email, redirectUri, challenge],
  );

  const wrongSecret = await fetch(`${base}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: "wrong-secret",
      code_verifier: verifier,
    }),
  });
  assert("wrong secret rejected", wrongSecret.status === 401);

  const wrongPkce = await fetch(`${base}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: randomBytes(32).toString("base64url"),
    }),
  });
  assert("wrong pkce rejected", wrongPkce.status === 400);

  await pool.query(
    `INSERT INTO mattix_oauth_codes (code_hash, client_id, uid, email, redirect_uri, code_challenge, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + interval '5 minutes')`,
    [hashSecret(code), clientId, uid, email, redirectUri, challenge],
  );

  const tokenResponse = await fetch(`${base}/api/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  const tokens = await tokenResponse.json();
  assert("token issued", tokenResponse.status === 200 && tokens.token_type === "Bearer" && Boolean(tokens.access_token));

  const replay = await fetch(`${base}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: verifier,
    }),
  });
  assert("code replay rejected", replay.status === 400);

  const profile = await fetch(`${base}/api/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const account = await profile.json();
  assert("userinfo account", profile.status === 200 && account.sub === uid && account.email === email && account.email_verified === true);

  const appsPage = await fetch(`${base}/en/apps`);
  const html = await appsPage.text();
  assert("apps desk page", appsPage.status === 200);
  assert("setup title", html.includes("SSO setup for cloud.mattixs.com or any domain"));
  assert("setup authorize sample", html.includes("/oauth/authorize?response_type=code"));
  assert("setup token sample", html.includes("/api/oauth/token"));
  assert("setup userinfo sample", html.includes("/api/oauth/userinfo"));

  const missingState = await fetch(
    `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${challenge}&code_challenge_method=S256`,
  );
  const missingStateHtml = await missingState.text();
  assert("authorize page loads", missingState.status === 200 && missingStateHtml.includes("Sign in with Mattix"));

  console.log("SSO tests passed");
} catch (error) {
  console.error(`SSO tests failed: ${error instanceof Error ? error.message : "unknown"}`);
  process.exitCode = 1;
} finally {
  await cleanup();
  await pool.end();
}
