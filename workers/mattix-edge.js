const LOCALES = ["en", "fr", "km", "zh-Hans", "zh-Hant", "it"];

function cookieValue(request, name) {
  const cookie = request.headers.get("cookie") || "";
  const parts = cookie.split(";");
  for (const part of parts) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function localeFromLanguage(header) {
  const tags = header
    .split(",")
    .map((item) => item.split(";")[0].trim().toLowerCase())
    .filter(Boolean);
  for (const tag of tags) {
    if (tag === "km" || tag.startsWith("km-")) return "km";
    if (tag === "fr" || tag.startsWith("fr-")) return "fr";
    if (tag === "it" || tag.startsWith("it-")) return "it";
    if (tag === "zh-hant" || tag === "zh-tw" || tag === "zh-hk" || tag === "zh-mo") return "zh-Hant";
    if (tag === "zh-hans" || tag === "zh-cn" || tag === "zh-sg" || tag === "zh") return "zh-Hans";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return "";
}

function localeFromCountry(country) {
  if (country === "KH") return "km";
  if (country === "HK" || country === "TW" || country === "MO") return "zh-Hant";
  if (country === "CN") return "zh-Hans";
  if (country === "FR" || country === "BE" || country === "LU" || country === "MC") return "fr";
  if (country === "IT" || country === "SM" || country === "VA") return "it";
  return "en";
}

function pickLocale(request, country) {
  const saved = cookieValue(request, "mattix-locale");
  if (LOCALES.includes(saved)) return saved;
  return localeFromLanguage(request.headers.get("accept-language") || "") || localeFromCountry(country);
}

function isAssetPath(pathname) {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/cdn-cgi") ||
    /\.[a-z0-9]+$/i.test(pathname)
  );
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const cf = request.cf || {};
    const country = typeof cf.country === "string" && cf.country ? cf.country : "XX";
    const colo = typeof cf.colo === "string" ? cf.colo : "";
    const region = typeof cf.regionCode === "string" ? cf.regionCode : "";
    const locale = pickLocale(request, country);
    const first = url.pathname.split("/")[1] || "";

    if (url.hostname === "mattixs.com") {
      const redirectTo = new URL(request.url);
      redirectTo.hostname = "www.mattixs.com";
      return Response.redirect(redirectTo, 308);
    }

    if ((request.method === "GET" || request.method === "HEAD") && !isAssetPath(url.pathname) && !LOCALES.includes(first)) {
      const next = new URL(request.url);
      next.hostname = "www.mattixs.com";
      next.pathname = url.pathname === "/" ? `/${locale}` : `/${locale}${url.pathname}`;
      return Response.redirect(next, 302);
    }

    const headers = new Headers(request.headers);
    headers.set("x-mattix-country", country);
    headers.set("x-mattix-colo", colo);
    headers.set("x-mattix-region", region);
    headers.set("x-mattix-locale", LOCALES.includes(first) ? first : locale);
    headers.set("x-mattix-edge", "1");

    const originUrl = new URL(request.url);
    originUrl.hostname = "www.mattixs.com";
    const originInit = { method: request.method, headers, redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD") {
      originInit.body = request.body;
      originInit.duplex = "half";
    }
    const originResponse = await fetch(new Request(originUrl, originInit), {
      cf: { resolveOverride: "89c4113e4ac7830f.vercel-dns-017.com" },
    });
    const response = new Response(originResponse.body, originResponse);
    response.headers.set("x-mattix-country", country);
    response.headers.set("x-mattix-colo", colo);
    response.headers.set("x-mattix-locale", LOCALES.includes(first) ? first : locale);
    if (LOCALES.includes(first)) {
      response.headers.append(
        "set-cookie",
        `mattix-locale=${first}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
      );
    }
    return response;
  },
};
