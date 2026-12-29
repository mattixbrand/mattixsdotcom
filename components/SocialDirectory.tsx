import { ConnectSections } from "@/components/Connect";
import type { SocialLink } from "@/lib/site";
import { site } from "@/lib/site";

export function SocialDirectory({
  title,
  lead,
  links,
}: {
  title: string;
  lead: string;
  links: SocialLink[];
}) {
  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{site.name}</p>
        <h1>{title}</h1>
        <p>{lead}</p>
        <p>
          <a href="/">Back to Mattix</a>
          {" · "}
          <a href="/shenzesun">Shenze Sun</a>
        </p>
      </section>
      <section className="sheet">
        <ConnectSections sections={[{ title, links }]} />
      </section>
    </main>
  );
}
