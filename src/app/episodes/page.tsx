import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import SiteFooter from "@/components/SiteFooter";
import { getStore } from "@/lib/store";
import styles from "../page.module.css";

export default function EpisodesPage() {
  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <h1 className={styles.title}>Episodes</h1>
        <div className={styles.controls}>
          <Link className={styles.btn} href="/">
            Live
          </Link>
        </div>
      </header>
      <Suspense fallback={<p className={styles.hint}>Loading episodes…</p>}>
        <EpisodeList />
      </Suspense>
      <SiteFooter />
    </main>
  );
}

async function EpisodeList() {
  await connection(); // read storage per request, not at build time
  const store = getStore();
  const dates = await store.listEpisodeDates().catch(() => []);
  if (dates.length === 0) {
    return (
      <p className={styles.hint}>
        No episodes saved yet. One is saved every hour by the scheduled job once it is running
        {store.kind === "memory" ? " (and storage must be configured)" : ""}.
      </p>
    );
  }
  return (
    <>
      {dates.map((d) => (
        <div key={d} className={styles.row}>
          <span className={styles.tag}>{d}</span>
          <span />
          <Link href={`/episode/${d}`}>Open episode</Link>
        </div>
      ))}
    </>
  );
}
