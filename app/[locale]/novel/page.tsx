import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyFilms, VideoCard, VideoFrame } from "@/components/Videos";
import { getDictionary } from "@/lib/i18n";
import { isLocale, localeTags } from "@/lib/i18n/config";
import { publicPageMetadata } from "@/lib/seo";
import { site } from "@/lib/site";
import { getNovelVideos } from "@/lib/youtube";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const dict = getDictionary(locale);
  return publicPageMetadata(locale, "/novel", { title: dict.nav.novel, description: dict.novel.body });
}

export default async function NovelPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);
  const videos = await getNovelVideos();
  const featured = videos[0] ?? null;

  return (
    <main>
      <section className="page-intro">
        <p className="eyebrow">{site.novel.platform}</p>
        <h1>{site.novel.title}</h1>
        <p>{dict.novel.body}</p>
        <a className="button" href={site.novel.youtube} target="_blank" rel="noreferrer">
          {dict.novel.open}
        </a>
      </section>
      {featured ? <VideoFrame video={featured} nowPlaying={dict.home.nowPlaying} /> : null}
      <section className="sheet">
        {videos.length > 0 ? (
          <div className="video-grid">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} locale={localeTags[locale]} />
            ))}
          </div>
        ) : (
          <EmptyFilms message={dict.novel.empty} hint={dict.home.emptyHint} />
        )}
      </section>
    </main>
  );
}
