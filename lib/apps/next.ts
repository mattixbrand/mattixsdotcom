export function safeOAuthNext(value: string | null | undefined) {
  if (!value) return "";
  if (value.includes("\\") || value.includes("://") || value.startsWith("//")) return "";
  if (value === "/oauth/authorize" || value.startsWith("/oauth/authorize?")) return value;
  return "";
}

export function oauthAuthorizePath(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  responseType: string;
}) {
  const query = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: input.responseType,
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: input.codeChallengeMethod,
  });
  return `/oauth/authorize?${query.toString()}`;
}
