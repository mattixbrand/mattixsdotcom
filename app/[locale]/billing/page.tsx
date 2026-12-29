import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BillingDesk } from "@/components/BillingDesk";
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
  return privatePageMetadata(dict.billing.title, dict.billing.lead);
}

export default async function BillingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.billing.eyebrow}</p>
        <h1>{dict.billing.title}</h1>
        <p>{dict.billing.lead}</p>
      </section>
      <MfaGate copy={dict.account}>
        <BillingDesk locale={locale} copy={dict.billing} finance={dict.finance} />
      </MfaGate>
    </main>
  );
}
