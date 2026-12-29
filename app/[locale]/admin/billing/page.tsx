import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminBillingDesk } from "@/components/AdminBillingDesk";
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
  return privatePageMetadata(dict.billing.adminTitle, dict.billing.adminLead);
}

export default async function AdminBillingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.billing.eyebrow}</p>
        <h1>{dict.billing.adminTitle}</h1>
        <p>{dict.billing.adminLead}</p>
      </section>
      <MfaGate copy={dict.account}>
        <AdminBillingDesk locale={locale} copy={dict.billing} finance={dict.finance} />
      </MfaGate>
    </main>
  );
}
