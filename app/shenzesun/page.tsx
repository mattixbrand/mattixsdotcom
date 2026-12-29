import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PublicChrome } from "@/components/PublicChrome";
import { ShenzeSunProfile } from "@/components/ShenzeSunProfile";
import { socialDestination } from "@/lib/social-redirect";

export const metadata: Metadata = {
  title: "Shenze Sun · Brand president of Mattix",
  description: "Shenze Sun is the brand president of Mattix. Profile, role, and official personal channels, including X and LinkedIn.",
  alternates: { canonical: "/shenzesun" },
};

async function ShenzeSunPageContent({
  searchParams,
}: {
  searchParams: Promise<{ find?: string }>;
}) {
  const { find } = await searchParams;
  if (find) {
    const destination = socialDestination(new URL(`https://www.mattixs.com/shenzesun?find=${encodeURIComponent(find)}`));
    if (destination) redirect(destination);
  }
  return <ShenzeSunProfile />;
}

export default function ShenzeSunPage({
  searchParams,
}: {
  searchParams: Promise<{ find?: string }>;
}) {
  return (
    <PublicChrome>
      <Suspense fallback={null}>
        <ShenzeSunPageContent searchParams={searchParams} />
      </Suspense>
    </PublicChrome>
  );
}
