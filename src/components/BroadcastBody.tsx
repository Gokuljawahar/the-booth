"use client";

import { useState } from "react";
import { renderParts, type Broadcast } from "@/lib/agent";
import { MIN_SAMPLE } from "@/lib/cohort";
import { buildThread } from "@/lib/share";
import styles from "@/app/page.module.css";

type Props = {
  data: Broadcast;
  /** Public site URL (no trailing slash needed); used for the share thread link. */
  siteUrl?: string;
  storeKind?: "upstash" | "memory";
};

type OpenFact = { seg: string; i: number };

const SOURCE_LABELS: Record<string, string> = {
  sol: "SOL price",
  markets: "Coin markets",
  trending: "Trending pools",
  newPools: "New pools",
  cohort: "Booth scoreboard",
  policy: "Agent thresholds",
};

export default function BroadcastBody({ data, siteUrl = "", storeKind }: Props) {
  const [copied, setCopied] = useState<number | "all" | null>(null);
  const [openFact, setOpenFact] = useState<OpenFact | null>(null);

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
  const showScoreboard = !!c && c.flagged.n >= MIN_SAMPLE;

  return (
    <>
      {storeKind === "memory" && (
        <div className={styles.notice}>
          History is not being saved (no storage configured), so the scoreboard cannot accumulate.
        </div>
      )}

      <p className={styles.hint}>Every highlighted figure is a receipt: select it to see the request it came from.</p>

      {data.segments.map((s) => (
        <section
          key={s.id}
          className={`${styles.segment} ${s.kind === "newpool" && s.title.includes("high risk") ? styles.segmentRisk : ""} ${s.kind === "finding" ? styles.finding : ""}`}
        >
          <h2 className={styles.kicker}>{s.title}</h2>
          <p className={styles.line}>
            {renderParts(s.template, data.facts).map((p, i) =>
              p.type === "text" ? (
                <span key={i}>{p.text}</span>
              ) : (
                <button
                  key={i}
                  type="button"
                  className={styles.fact}
                  aria-expanded={openFact?.seg === s.id && openFact.i === i}
                  onClick={() =>
                    setOpenFact(openFact?.seg === s.id && openFact.i === i ? null : { seg: s.id, i })
                  }
                >
                  {p.fact.display}
                </button>
              ),
            )}
          </p>

          {openFact?.seg === s.id &&
            (() => {
              const part = renderParts(s.template, data.facts)[openFact.i];
              if (!part || part.type !== "fact") return null;
              const src = data.sources[part.fact.sourceKey];
              return (
                <div className={styles.receipt}>
                  <dl>
                    <dt>Figure</dt>
                    <dd>
                      {part.fact.label}: {part.fact.display}
                    </dd>
                    <dt>Request</dt>
                    <dd>{src?.endpoint}</dd>
                    <dt>Fetched</dt>
                    <dd>{src ? new Date(src.fetchedAt).toLocaleString() : "unknown"}</dd>
                  </dl>
                </div>
              );
            })()}

          {s.kind === "finding" && c && !showScoreboard && (
            <div className={styles.scoreboard} aria-label="Scoreboard still counting">
              {[
                { name: "Flagged high risk", n: c.flagged.n },
                { name: "Not flagged", n: c.unflagged.n },
              ].map((g) => (
                <div key={g.name} className={`${styles.score} ${styles.scoreEmpty}`}>
                  <div className={styles.scoreName}>{g.name}</div>
                  <div className={styles.scoreBig} aria-hidden="true">
                    --
                  </div>
                  <div className={styles.progress}>
                    <span style={{ width: `${Math.min(100, (g.n / MIN_SAMPLE) * 100)}%` }} />
                  </div>
                  <div className={styles.scoreSub}>
                    Still counting: {Math.min(g.n, MIN_SAMPLE)} of {MIN_SAMPLE} pools tracked
                  </div>
                </div>
              ))}
            </div>
          )}
          {s.kind === "finding" && c && showScoreboard && (
            <div className={styles.scoreboard}>
              <div className={styles.score}>
                <div className={styles.scoreName}>Flagged high risk</div>
                <div className={styles.scoreBig}>
                  {Math.round(c.flagged.sharePct ?? 0)}
                  <small>%</small>
                </div>
                <div className={styles.scoreSub}>
                  {c.flagged.collapsed} of {c.flagged.n} lost half their liquidity
                </div>
              </div>
              {c.unflagged.n >= MIN_SAMPLE && (
                <div className={`${styles.score} ${styles.scoreCalm}`}>
                  <div className={styles.scoreName}>Not flagged</div>
                  <div className={styles.scoreBig}>
                    {Math.round(c.unflagged.sharePct ?? 0)}
                    <small>%</small>
                  </div>
                  <div className={styles.scoreSub}>
                    {c.unflagged.collapsed} of {c.unflagged.n} lost half their liquidity
                  </div>
                </div>
              )}
            </div>
          )}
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
            <span className={styles.tag}>{SOURCE_LABELS[key] ?? key}</span>
            <span className={styles.mono}>{new Date(src.fetchedAt).toLocaleTimeString()}</span>
            <span className={styles.mono}>{src.endpoint}</span>
          </div>
        ))}
      </section>
    </>
  );
}
