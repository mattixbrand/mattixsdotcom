import "server-only";

export function turnstileSiteKey() {
  if (!process.env.TURNSTILE_SECRET?.trim()) return "";
  return process.env.TURNSTILE_SITE_KEY?.trim() || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
}

export async function verifyTurnstile(token: unknown, request: Request, action: string) {
  const secret = process.env.TURNSTILE_SECRET?.trim() ?? "";
  if (!secret) return { ok: true as const, skipped: true };
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false as const };
  }

  const host = new URL(request.url).hostname;
  const expectedHostnames = new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? "www.mattixs.com,mattixs.com,localhost")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
  if (process.env.NODE_ENV === "production") {
    expectedHostnames.delete("localhost");
    expectedHostnames.delete("127.0.0.1");
  }

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "",
      }),
    });
    if (!response.ok) return { ok: false as const };
    const result = (await response.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
    };
    if (!result.success) return { ok: false as const };
    if (result.action && result.action !== action) return { ok: false as const };
    if (result.hostname && expectedHostnames.size > 0 && !expectedHostnames.has(result.hostname) && result.hostname !== host) {
      return { ok: false as const };
    }
    return { ok: true as const, skipped: false };
  } catch {
    return { ok: false as const };
  }
}
