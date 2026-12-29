import { isLocale } from "@/lib/i18n/config";
import { site, type SocialLink } from "@/lib/site";

const brandAliases: Record<string, string> = {
  youtube: "youtube",
  facebook: "facebook",
  instagram: "instagram",
  tiktok: "tiktok",
  telegram: "telegram",
  "telegram-group": "telegram-group",
  telegramgroup: "telegram-group",
  group: "telegram-group",
  discord: "discord",
  x: "x",
  twitter: "x",
  linkedin: "linkedin",
  github: "github",
};

const personAliases: Record<string, string> = {
  youtube: "youtube",
  facebook: "facebook",
  instagram: "instagram",
  tiktok: "tiktok",
  telegram: "telegram",
  weibo: "weibo",
  kofi: "kofi",
  "ko-fi": "kofi",
  x: "x",
  twitter: "x",
  linkedin: "linkedin",
};

export const socialListingPaths = new Set(["social", "shenzesun"]);

function clean(value: string) {
  return value.trim().toLowerCase().replace(/\/+$/, "");
}

function findLink(links: SocialLink[], id: string) {
  return links.find((item) => item.id === id && item.href.trim())?.href ?? "";
}

export function socialPathParts(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 1) return { locale: "", slug: clean(parts[0] ?? "") };
  if (parts.length === 2 && isLocale(parts[0] ?? "")) return { locale: parts[0] ?? "", slug: clean(parts[1] ?? "") };
  return null;
}

export function isSocialRoute(pathname: string) {
  const parts = socialPathParts(pathname);
  if (!parts?.slug) return false;
  return socialListingPaths.has(parts.slug) || Boolean(brandAliases[parts.slug]);
}

export function socialDestination(url: URL) {
  const parts = socialPathParts(url.pathname);
  if (!parts?.slug) return "";

  if (parts.slug === "shenzesun") {
    const find = clean(url.searchParams.get("find") ?? "");
    if (!find) return "";
    return findLink(site.personalSocial, personAliases[find] ?? find);
  }

  const brandId = brandAliases[parts.slug];
  return brandId ? findLink(site.social, brandId) : "";
}
