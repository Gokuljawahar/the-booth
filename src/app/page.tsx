"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Broadcast } from "@/lib/agent";
import BroadcastBody from "@/components/BroadcastBody";
import ListenButton from "@/components/ListenButton";
import SiteFooter from "@/components/SiteFooter";
import styles from "./page.module.css";

const REFRESH_MS = 60_000;

type Live = Broadcast & { storeKind?: "upstash" | "memory" };

export default function Home() {
  const [data, setData] = useState<Live | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bumping `tick` (on a timer or via the Refresh button) re-runs the fetch effect.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/broadcast", { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Request failed");
        if (!cancelled) {
          setData(json as Live);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Request failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tick]);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>The Booth</h1>
          <span className={styles.onair}>
            <span className={styles.dot} /> On air
          </span>
          <span className={styles.tagline}>Solana markets, with every call graded</span>
        </div>
        <div className={styles.controls}>
          {data && <span>Updated {new Date(data.generatedAt).toLocaleTimeString()}</span>}
          <Link className={styles.btn} href="/episodes">
            Episodes
          </Link>
          <ListenButton data={data} />
          <button className={styles.btn} onClick={() => setTick((n) => n + 1)}>
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div className={styles.error}>
          <strong>No broadcast right now.</strong> {error}
        </div>
      )}

      {data && (
        <BroadcastBody
          data={data}
          storeKind={data.storeKind}
          siteUrl={process.env.NEXT_PUBLIC_SITE_URL ?? ""}
        />
      )}

      <SiteFooter />
    </main>
  );
}
