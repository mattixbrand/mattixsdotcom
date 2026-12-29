import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FinanceAuthForm } from "@/components/FinanceAuthForm";
import { getDictionary } from "@/lib/i18n";
import { isLocale, localePath } from "@/lib/i18n/config";
import { publicPageMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return publicPageMetadata(locale, "/finance", { title: dict.finance.title, description: dict.finance.lead });
}

export default async function FinancePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{dict.finance.eyebrow}</p>
        <h1>{dict.finance.title}</h1>
        <p>{dict.finance.lead}</p>
        <p>
          <a className="button" href={localePath(locale, "/finance/app")}>
            {dict.finance.openApp}
          </a>{" "}
          <a className="button ghost-ink" href={localePath(locale, "/billing")}>
            {dict.account.billing}
          </a>
        </p>
      </section>
      <section className="sheet">
        <h2>{dict.finance.visionTitle}</h2>
        <div className="finance-grid finance-vision">
          {dict.finance.products.map((product) => (
            <article key={product.name}>
              <p className="eyebrow">{product.role}</p>
              <h3>{product.name}</h3>
              <p>{product.detail}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="sheet">
        <h2>{dict.finance.modulesTitle}</h2>
        <ul className="finance-list">
          {dict.finance.modules.map((item) => (
            <li key={item.name}>
              <strong>{item.name}</strong>
              <span>{item.detail}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="sheet finance-grid">
        <div>
          <h2>{dict.finance.whatTitle}</h2>
          <ul>
            {dict.finance.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
        <FinanceAuthForm copy={dict.finance} next={localePath(locale, "/account")} />
      </section>
    </main>
  );
}
