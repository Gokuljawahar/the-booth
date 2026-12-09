import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import BroadcastBody from "@/components/BroadcastBody";
import ListenButton from "@/components/ListenButton";
import SiteFooter from "@/components/SiteFooter";
import { getStore, isValidDate } from "@/lib/store";
import styles from "../../page.module.css";

export default function EpisodePage({ params }: { params: Promise<{ date: string }> }) {
  return (
    <main className={styles.wrap}>
      <Suspense fallback={<p className={styles.hint}>Loading episode…</p>}>
        <Episode params={params} />
      </Suspense>
      <SiteFooter />
    </main>
  );
}

async function Episode({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!isValidDate(date)) notFound();

  const store = getStore();
  const episode = await store.getEpisode(date);
  if (!episode) notFound();

  return (
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>The Booth · {date}</h1>
          <span className={styles.hint}>
            Final snapshot of this UTC day, last updated {new Date(episode.generatedAt).toUTCString()}.
          </span>
        </div>
        <div className={styles.controls}>
          <Link className={styles.btn} href="/episodes">
            All episodes
          </Link>
          <Link className={styles.btn} href="/">
            Live
          </Link>
          <ListenButton data={episode} />
        </div>
      </header>
      <BroadcastBody data={episode} storeKind={store.kind} siteUrl={process.env.NEXT_PUBLIC_SITE_URL ?? ""} />
    </>
  );
}
