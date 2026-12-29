import type { Metadata } from "next";
import { localePath, locales, localeTags } from "@/lib/i18n/config";

export function publicPageMetadata(
  locale: string,
  path: string,
  fields: { title?: string; description: string },
): Metadata {
  const languages: Record<string, string> = {};
  for (const alternate of locales) {
    languages[localeTags[alternate]] = localePath(alternate, path);
  }
  languages["x-default"] = localePath("en", path);
  return {
    ...(fields.title ? { title: fields.title } : {}),
    description: fields.description,
    alternates: {
      canonical: localePath(locale, path),
      languages,
    },
  };
}

export function privatePageMetadata(title: string, description: string): Metadata {
  return {
    title,
    description,
    robots: { index: false, follow: false },
  };
}
