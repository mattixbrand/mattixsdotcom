import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { NotFoundView } from "@/components/NotFoundView";
import { PublicChrome } from "@/components/PublicChrome";
import { detectLocale } from "@/lib/compliance/locale";
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "Page not found · Mattix",
  description: "This page is not on Mattix.",
  robots: { index: false, follow: false },
};

async function localeFromRequest(): Promise<Locale> {
  const headerList = await headers();
  const hinted = headerList.get("x-locale") ?? "";
  if (isLocale(hinted)) return hinted;
  return detectLocale(headerList);
}

async function RootNotFoundReady() {
  const locale = await localeFromRequest();
  return <NotFoundView locale={locale} />;
}

export default function RootNotFound() {
  return (
    <PublicChrome>
      <Suspense fallback={<NotFoundView locale={defaultLocale} />}>
        <RootNotFoundReady />
      </Suspense>
    </PublicChrome>
  );
}
