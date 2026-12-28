import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountDesk } from "@/components/AccountDesk";
import { getDictionary } from "@/lib/i18n";
import { isLocale } from "@/lib/i18n/config";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return { title: dict.account.title, description: dict.account.lead };
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.account.eyebrow}</p>
        <h1>{dict.account.title}</h1>
        <p>{dict.account.lead}</p>
      </section>
      <Suspense fallback={<p className="sheet">{dict.finance.loading}</p>}>
        <AccountDesk locale={locale} account={dict.account} finance={dict.finance} />
      </Suspense>
    </main>
  );
}
