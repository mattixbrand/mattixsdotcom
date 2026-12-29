import { ConnectSections } from "@/components/Connect";
import { site } from "@/lib/site";

export function ShenzeSunProfile() {
  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{site.president.role}</p>
        <h1>{site.president.name}</h1>
        <p>{site.president.summary}</p>
        <div className="hero-actions">
          <a className="button" href={site.president.youtube} target="_blank" rel="noreferrer">
            YouTube
          </a>
          <a className="button ghost" href={`mailto:${site.personalEmail}`}>
            {site.personalEmail}
          </a>
          <a className="button ghost" href="/">
            Mattix
          </a>
        </div>
      </section>

      <section className="sheet about-grid">
        <div>
          <p className="eyebrow">Mattix</p>
          <h2>Role at Mattix</h2>
        </div>
        <div>
          {site.president.about.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </section>

      <section className="sheet">
        <h2>At a glance</h2>
        <ul className="profile-facts">
          <li>
            <strong>Role</strong>
            <span>{site.president.role}</span>
          </li>
          <li>
            <strong>Work</strong>
            <span>{site.shortBio}</span>
          </li>
          <li>
            <strong>Based in</strong>
            <span>{site.location}</span>
          </li>
          <li>
            <strong>Offices</strong>
            <span>Cambodia and Hong Kong</span>
          </li>
        </ul>
      </section>

      <section className="sheet">
        <h2>Shenze Sun all social media</h2>
        <p>Open the official Shenze Sun channels. A link such as /shenzesun?find=youtube redirects to that profile.</p>
        <ConnectSections sections={[{ title: "Personal channels", links: site.personalSocial, level: "h3" }]} />
        <p>
          <a href="/social">Mattix all social media</a>
        </p>
      </section>
    </main>
  );
}
