import type { Metadata } from "next";
import { PublicChrome } from "@/components/PublicChrome";
import { SocialDirectory } from "@/components/SocialDirectory";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Mattix all social media",
  description: "YouTube, Facebook, Instagram, X, LinkedIn, GitHub, TikTok, Telegram, and Discord for Mattix.",
  alternates: { canonical: "/social" },
};

export default function MattixSocialPage() {
  return (
    <PublicChrome>
      <SocialDirectory
        title="Mattix all social media"
        lead="Open the official Mattix channels. Short links such as /discord and /facebook redirect to the same profiles."
        links={site.social}
      />
    </PublicChrome>
  );
}
