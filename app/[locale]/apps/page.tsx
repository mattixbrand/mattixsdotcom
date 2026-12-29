import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppsDesk } from "@/components/AppsDesk";
import { AppsSetupGuide } from "@/components/AppsSetupGuide";
import { MfaGate } from "@/components/MfaGate";
import { getDictionary } from "@/lib/i18n";
import { isLocale } from "@/lib/i18n/config";
import { privatePageMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return privatePageMetadata(dict.apps.title, dict.apps.lead);
}

async function AppsPageContent({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.apps.eyebrow}</p>
        <h1>{dict.apps.title}</h1>
        <p>{dict.apps.lead}</p>
      </section>
      <MfaGate copy={dict.account}>
        <AppsDesk locale={locale} copy={dict.apps} finance={dict.finance} />
      </MfaGate>
      <AppsSetupGuide copy={dict.apps} />
    </main>
  );
}

export default function AppsPage({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <Suspense fallback={<p className="sheet">Loading…</p>}>
      <AppsPageContent params={params} />
    </Suspense>
  );
}
