import type { Metadata } from "next";
import { Suspense } from "react";
import { MfaGate } from "@/components/MfaGate";
import { OAuthAuthorize } from "@/components/OAuthAuthorize";
import { PublicChrome } from "@/components/PublicChrome";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Mattix sign-in",
  description: "Sign in with your Mattix Account.",
  robots: { index: false, follow: false },
};

async function AuthorizeContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const dict = getDictionary("en");
  const value = (key: string) => (typeof query[key] === "string" ? query[key] : "");
  return (
    <MfaGate copy={dict.account}>
      <OAuthAuthorize
        locale="en"
        copy={dict.apps}
        finance={dict.finance}
        clientId={value("client_id")}
        redirectUri={value("redirect_uri")}
        state={value("state")}
        codeChallenge={value("code_challenge")}
        codeChallengeMethod={value("code_challenge_method")}
        responseType={value("response_type")}
      />
    </MfaGate>
  );
}

export default function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const dict = getDictionary("en");
  return (
    <PublicChrome>
      <main>
        <section className="page-intro">
          <p className="eyebrow">{dict.apps.eyebrow}</p>
          <h1>{dict.apps.consentPageTitle}</h1>
          <p>{dict.apps.consentPageLead}</p>
        </section>
        <Suspense fallback={null}>
          <AuthorizeContent searchParams={searchParams} />
        </Suspense>
      </main>
    </PublicChrome>
  );
}
