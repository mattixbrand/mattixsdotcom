import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FinanceApp } from "@/components/FinanceApp";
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
  return privatePageMetadata(dict.finance.appTitle, dict.finance.lead);
}

export default async function FinanceDashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.finance.eyebrow}</p>
        <h1>{dict.finance.appTitle}</h1>
        <p>{dict.finance.appLead}</p>
      </section>
      <MfaGate copy={dict.account}>
        <FinanceApp locale={locale} copy={dict.finance} />
      </MfaGate>
    </main>
  );
}
