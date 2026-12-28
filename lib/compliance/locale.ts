import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/config";

export const localeChoiceCookie = "mattix-locale-choice";

export function localeFromLanguage(header: string | null) {
  const tags = (header ?? "")
    .split(",")
    .map((item) => item.split(";")[0]?.trim().toLowerCase() ?? "")
    .filter(Boolean);
  for (const tag of tags) {
    if (tag === "km" || tag.startsWith("km-")) return "km" as const;
    if (tag === "fr" || tag.startsWith("fr-")) return "fr" as const;
    if (tag === "it" || tag.startsWith("it-")) return "it" as const;
    if (tag === "zh-hant" || tag === "zh-tw" || tag === "zh-hk" || tag === "zh-mo") return "zh-Hant" as const;
    if (tag === "zh-hans" || tag === "zh-cn" || tag === "zh-sg" || tag === "zh") return "zh-Hans" as const;
    if (tag === "en" || tag.startsWith("en-")) return "en" as const;
  }
  return "";
}

export function localeFromCountry(country: string) {
  if (country === "KH") return "km" as const;
  if (country === "HK" || country === "TW" || country === "MO") return "zh-Hant" as const;
  if (country === "CN") return "zh-Hans" as const;
  if (country === "FR" || country === "BE" || country === "LU" || country === "MC") return "fr" as const;
  if (country === "IT" || country === "SM" || country === "VA") return "it" as const;
  return defaultLocale;
}

function cookieLocale(headers: Headers) {
  const cookie = headers.get("cookie") ?? "";
  const saved = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${localeChoiceCookie}=`))
    ?.slice(`${localeChoiceCookie}=`.length);
  return saved && isLocale(saved) ? saved : "";
}

export function detectLocale(headers: Headers): Locale {
  const hinted = headers.get("x-mattix-locale") ?? "";
  if (isLocale(hinted)) return hinted;
  const chosen = cookieLocale(headers);
  if (chosen) return chosen;
  const language = localeFromLanguage(headers.get("accept-language"));
  if (language && language !== "en") return language;
  return localeFromCountry(visitorCountry(headers));
}

export function visitorCountry(headers: Headers) {
  const country = (
    headers.get("x-mattix-country") ||
    headers.get("cf-ipcountry") ||
    headers.get("x-vercel-ip-country") ||
    ""
  )
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : "XX";
}

export function visitorColo(headers: Headers) {
  return (headers.get("x-mattix-colo") || "").trim().toUpperCase();
}
