"use client";

import { useState } from "react";
import { renderParts, type Broadcast } from "@/lib/agent";
import { buildThread } from "@/lib/share";
import styles from "@/app/page.module.css";

type Props = {
  data: Broadcast;
  /** Public site URL (no trailing slash needed); used for the share thread link. */
  siteUrl?: string;
  storeKind?: "upstash" | "memory";
};

export default function BroadcastBody({ data, siteUrl = "", storeKind }: Props) {
  const [copied, setCopied] = useState<number | "all" | null>(null);

  const date = data.generatedAt.slice(0, 10);
  const url = siteUrl ? `${siteUrl.replace(/\/$/, "")}/episode/${date}` : null;
  const thread = buildThread(data, url);

  const copy = async (text: string, key: number | "all") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // clipboard blocked: the text is still selectable on screen
    }
  };

  const c = data.cohort;

  return (
    <>
      {storeKind === "memory" && (
        <div className={styles.notice}>
          History is not being saved (no storage configured), so the scoreboard cannot accumulate.
        </div>
      )}

      <p className={styles.hint}>
        Every highlighted figure is traceable: hover it to see the request it came from.
      </p>

      {data.segments.map((s) => (
        <section
          key={s.id}
          className={`${styles.segment} ${s.kind === "newpool" && s.title.includes("high risk") ? styles.segmentRisk : ""} ${s.kind === "finding" ? styles.finding : ""}`}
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

      {c && (
        <p className={styles.tracker}>
          Scoreboard method: we record the newest Solana pools each hour (a sample, not every launch), flag the thin
          ones as high risk, then re-check liquidity later. &quot;Collapsed&quot; means a pool lost at least half of its
          first-seen liquidity. Tracking {c.tracked} pools
          {c.since ? ` since ${new Date(c.since).toLocaleDateString()}` : ""}.
        </p>
      )}

      <section className={styles.section}>
        <h2 className={styles.h2}>Share this episode</h2>
        {thread.map((t, i) => (
          <div key={i} className={styles.tweet}>
            <span>{t}</span>
            <button className={styles.btn} onClick={() => copy(t, i)}>
              {copied === i ? "Copied" : "Copy"}
            </button>
          </div>
        ))}
        <button className={styles.btn} onClick={() => copy(thread.join("\n\n"), "all")}>
          {copied === "all" ? "Copied" : "Copy whole thread"}
        </button>
      </section>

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
  );
}
