import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UnsubscribeForm } from "@/components/UnsubscribeForm";
import { getDictionary } from "@/lib/i18n";
import { isLocale } from "@/lib/i18n/config";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return { title: dict.account.unsubscribeTitle, description: dict.account.unsubscribeLead };
}

export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);
  const { token } = await searchParams;

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.account.eyebrow}</p>
        <h1>{dict.account.unsubscribeTitle}</h1>
        <p>{dict.account.unsubscribeLead}</p>
      </section>
      <UnsubscribeForm copy={dict.account} token={token ?? ""} />
    </main>
  );
}
