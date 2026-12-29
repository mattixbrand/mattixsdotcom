import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { UnsubscribeForm } from "@/components/UnsubscribeForm";
import { getDictionary, type Dictionary } from "@/lib/i18n";
import { isLocale } from "@/lib/i18n/config";
import { privatePageMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return privatePageMetadata(dict.account.unsubscribeTitle, dict.account.unsubscribeLead);
}

type UnsubscribeSearch = Promise<{ token?: string | string[] }>;

async function UnsubscribeContent({ copy, searchParams }: { copy: Dictionary["account"]; searchParams: UnsubscribeSearch }) {
  const { token } = await searchParams;
  return <UnsubscribeForm copy={copy} token={typeof token === "string" ? token : ""} />;
}

export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: UnsubscribeSearch;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.account.eyebrow}</p>
        <h1>{dict.account.unsubscribeTitle}</h1>
        <p>{dict.account.unsubscribeLead}</p>
      </section>
      <Suspense fallback={<p className="sheet">{dict.finance.loading}</p>}>
        <UnsubscribeContent copy={dict.account} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
