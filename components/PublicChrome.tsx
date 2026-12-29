import type { ReactNode } from "react";
import { headers } from "next/headers";
import { Suspense } from "react";
import { AuthProvider } from "@/components/AuthProvider";
import { CookieNotice } from "@/components/CookieNotice";
import { LocaleLang } from "@/components/LocaleLang";
import { SiteFooter } from "@/components/SiteChrome";
import { SiteHeader } from "@/components/SiteHeader";
import { detectLocale } from "@/lib/compliance/locale";
import { getDictionary } from "@/lib/i18n";
import { isLocale, type Locale } from "@/lib/i18n/config";

async function PublicChromeReady({ children }: { children: ReactNode }) {
  const headerList = await headers();
  const hinted = headerList.get("x-locale") ?? "";
  const locale = isLocale(hinted) ? hinted : detectLocale(headerList);
  return <PublicChromeFrame locale={locale}>{children}</PublicChromeFrame>;
}

function PublicChromeFrame({ locale, children }: { locale: Locale; children: ReactNode }) {
  const dict = getDictionary(locale);
  return (
    <AuthProvider>
      <LocaleLang locale={locale} />
      <a className="skip-link" href="#content">
        {dict.nav.skip}
      </a>
      <Suspense fallback={null}>
        <SiteHeader locale={locale} labels={dict.nav} account={dict.account} />
      </Suspense>
      <div id="content">{children}</div>
      <SiteFooter locale={locale} labels={dict.footer} tagline={dict.meta.tagline} />
      <CookieNotice locale={locale} copy={dict.cookie} />
    </AuthProvider>
  );
}

export function PublicChrome({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div id="content">{children}</div>}>
      <PublicChromeReady>{children}</PublicChromeReady>
    </Suspense>
  );
}
