import { getDictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";
import { site } from "@/lib/site";

export function NotFoundView({ locale }: { locale: Locale }) {
  const dict = getDictionary(locale);
  const copy = dict.notFound;

  return (
    <main>
      <section className="page-intro not-found-hero">
        <p className="eyebrow">{site.name}</p>
        <p className="not-found-code">{copy.code}</p>
        <h1>{copy.title}</h1>
        <p>{copy.lead}</p>
        <div className="hero-actions">
          <a className="button" href={localePath(locale)}>
            {copy.home}
          </a>
          <a className="button ghost" href={localePath(locale, "/contact")}>
            {copy.contact}
          </a>
        </div>
      </section>
      <section className="sheet not-found-links">
        <h2>{copy.continue}</h2>
        <ul className="not-found-grid">
          <li>
            <a href={localePath(locale, "/videos")}>
              <strong>{dict.nav.films}</strong>
              <span>{dict.videos.lead}</span>
            </a>
          </li>
          <li>
            <a href={localePath(locale, "/services")}>
              <strong>{dict.nav.services}</strong>
              <span>{dict.home.hire}</span>
            </a>
          </li>
          <li>
            <a href="/social">
              <strong>{copy.social}</strong>
              <span>{dict.home.connectLead}</span>
            </a>
          </li>
          <li>
            <a href={site.president.profile}>
              <strong>{site.president.name}</strong>
              <span>{site.president.role}</span>
            </a>
          </li>
        </ul>
      </section>
    </main>
  );
}
