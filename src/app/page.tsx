"use client";

import { useEffect, useState } from "react";
import { plainText, renderParts, type Broadcast } from "@/lib/agent";
import styles from "./page.module.css";

const REFRESH_MS = 60_000;

export default function Home() {
  const [data, setData] = useState<Broadcast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);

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
          setData(json as Broadcast);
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

  const toggleSpeech = () => {
    if (!data || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const text = data.segments.map((s) => plainText(s.template, data.facts)).join(" ");
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  };

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>The Booth</h1>
          <span className={styles.onair}>
            <span className={styles.dot} /> ON AIR · SOLANA MARKETS
          </span>
        </div>
        <div className={styles.controls}>
          {data && <span>Updated {new Date(data.generatedAt).toLocaleTimeString()}</span>}
          <button className={styles.btn} onClick={toggleSpeech} disabled={!data}>
            {speaking ? "Stop" : "Listen"}
          </button>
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
        <>
          <p className={styles.hint}>
            Every highlighted figure is traceable: hover it to see the CoinGecko request it came from.
          </p>

          {data.segments.map((s) => (
            <section
              key={s.id}
              className={`${styles.segment} ${s.kind === "newpool" && s.title.includes("high risk") ? styles.segmentRisk : ""}`}
            >
              <div className={styles.kicker}>{s.title}</div>
              <p className={styles.line}>
                {renderParts(s.template, data.facts).map((p, i) =>
                  p.type === "text" ? (
                    <span key={i}>{p.text}</span>
                  ) : (
                    <span
                      key={i}
                      className={styles.fact}
                      title={`${p.fact.label}\n${data.sources[p.fact.sourceKey]?.endpoint}\nfetched ${data.sources[p.fact.sourceKey]?.fetchedAt}`}
                    >
                      {p.fact.display}
                    </span>
                  ),
                )}
              </p>
            </section>
          ))}

          <section className={styles.section}>
            <h2 className={styles.h2}>Editor&apos;s rundown: what the agent decided</h2>
            {data.decisions.map((d, i) => (
              <div key={i} className={styles.row}>
                <span className={`${styles.tag} ${styles[d.action]}`}>{d.action}</span>
                <span>{d.subject}</span>
                <span>
                  {renderParts(d.reason, data.facts).map((p, j) =>
                    p.type === "text" ? <span key={j}>{p.text}</span> : <b key={j}>{p.fact.display}</b>,
                  )}
                </span>
              </div>
            ))}
          </section>

          <section className={styles.section}>
            <h2 className={styles.h2}>Sources</h2>
            {Object.entries(data.sources).map(([key, src]) => (
              <div key={key} className={styles.row}>
                <span className={styles.tag}>{key}</span>
                <span className={styles.mono}>{new Date(src.fetchedAt).toLocaleTimeString()}</span>
                <span className={styles.mono}>{src.endpoint}</span>
              </div>
            ))}
          </section>
        </>
      )}

      <footer className={styles.footer}>
        Market data by{" "}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
          CoinGecko API
        </a>
        . On-chain data from Solana pools via CoinGecko. For information only, not financial advice.
      </footer>
    </main>
  );
}
