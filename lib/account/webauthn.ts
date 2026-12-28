import "server-only";

export function relyingParty(request: Request) {
  const url = new URL(request.url);
  const header = request.headers.get("origin");
  let origin = url.origin;
  if (header) {
    try {
      const parsed = new URL(header);
      if (parsed.host === (request.headers.get("host") ?? url.host)) origin = parsed.origin;
    } catch {
      // Keep the request origin.
    }
  }
  const host = new URL(origin).hostname;
  const rpID = host === "mattixs.com" || host.endsWith(".mattixs.com") ? "mattixs.com" : host;
  return { rpID, origin };
}

export function webauthnKey(uid: string, kind: "reg" | "auth") {
  return `webauthn:${kind}:${uid}`;
}
