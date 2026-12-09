import { describe, expect, it } from "vitest";
import { buildBroadcast, plainText, type Input } from "./agent";
import type { CohortSummary } from "./cohort";
import { findUngrounded } from "./facts";
import { buildThread, fit, TWEET_MAX } from "./share";

// TEST FIXTURES ONLY: invented values to exercise the logic.
const src = (endpoint: string) => ({ endpoint, fetchedAt: "2026-12-10T00:00:00.000Z" });
const NOW = new Date("2026-12-10T06:00:00.000Z");

const input = (cohort: CohortSummary | null): Input => ({
  sol: { usd: 150, change24hPct: -2.5 },
  markets: [],
  trending: [],
  newPools: [],
  cohort,
  sources: {
    sol: src("GET /simple/price"),
    markets: src("GET /coins/markets"),
    trending: src("GET /trending"),
    newPools: src("GET /new"),
    cohort: src("Booth cohort tracker"),
  },
});

const summary = (
  flagged: [number, number],
  unflagged: [number, number],
  horizonH = 24,
): CohortSummary => ({
  horizonH,
  tracked: flagged[0] + unflagged[0],
  since: "2026-12-09T00:00:00.000Z",
  flagged: { n: flagged[0], collapsed: flagged[1], sharePct: flagged[0] ? (flagged[1] / flagged[0]) * 100 : null },
  unflagged: { n: unflagged[0], collapsed: unflagged[1], sharePct: unflagged[0] ? (unflagged[1] / unflagged[0]) * 100 : null },
});

const scoreboard = (c: CohortSummary | null) => {
  const b = buildBroadcast(input(c), NOW);
  const seg = b.segments.find((s) => s.id === "scoreboard");
  return { b, seg, text: seg ? plainText(seg.template, b.facts) : null };
};

describe("scoreboard segment", () => {
  it("is absent when nothing is tracked", () => {
    expect(scoreboard(null).seg).toBeUndefined();
    expect(scoreboard(summary([0, 0], [0, 0])).seg).toBeUndefined();
  });

  it("says so when the sample is too small, without claiming a result", () => {
    const { text } = scoreboard(summary([3, 3], [10, 1]));
    expect(text).toContain("too few to judge");
    expect(text).not.toContain("earned their keep");
  });

  it("reports a win with both groups' numbers", () => {
    const { text } = scoreboard(summary([10, 8], [20, 2]));
    expect(text).toContain("8 (80%)");
    expect(text).toContain("2 (10%)");
    expect(text).toContain("earned their keep");
    expect(text).toContain("within a day");
  });

  it("publishes a loss just as plainly", () => {
    const { text } = scoreboard(summary([10, 2], [20, 8]));
    expect(text).toContain("did not beat chance");
    expect(text).toContain("publishing that anyway");
  });

  it("says too few unflagged pools when only the flagged group can be judged", () => {
    expect(scoreboard(summary([10, 8], [2, 0])).text).toContain("Too few unflagged pools");
  });

  it("speaks the shorter horizon in words", () => {
    expect(scoreboard(summary([10, 8], [20, 2], 6)).text).toContain("within six hours");
  });

  it("passes the grounding guard in every state, and is never dropped", () => {
    for (const c of [summary([3, 3], [10, 1]), summary([10, 8], [20, 2]), summary([10, 2], [20, 8]), summary([10, 8], [2, 0])]) {
      const { b, seg } = scoreboard(c);
      expect(seg).toBeDefined();
      expect(findUngrounded(seg!.template, [])).toBeNull();
      expect(b.decisions.filter((d) => d.action === "dropped")).toEqual([]);
      for (const f of b.facts) expect(b.sources[f.sourceKey]).toBeDefined();
    }
  });

  it("sits right after the market open", () => {
    const b = buildBroadcast(input(summary([10, 8], [20, 2])), NOW);
    expect(b.segments.map((s) => s.id).slice(0, 2)).toEqual(["open", "scoreboard"]);
  });
});

describe("share thread", () => {
  it("leads with the scoreboard finding and ends with the attribution and link", () => {
    const b = buildBroadcast(input(summary([10, 8], [20, 2])), NOW);
    const thread = buildThread(b, "https://example.test/episode/2026-12-10");
    expect(thread[0]).toContain("Of the 10 new pools we flagged");
    expect(thread.at(-1)).toContain("Data by CoinGecko API");
    expect(thread.at(-1)).toContain("https://example.test/episode/2026-12-10");
  });

  it("works without a site URL and without a finding", () => {
    const thread = buildThread(buildBroadcast(input(null), NOW), null);
    expect(thread[0]).toContain("Solana is trading at $150.00");
    expect(thread.at(-1)).toContain("Data by CoinGecko API");
  });

  it("keeps every post within the limit", () => {
    const long = "A sentence that runs on. ".repeat(40);
    expect(fit(long).length).toBeLessThanOrEqual(TWEET_MAX);
    expect(fit("x".repeat(500)).length).toBeLessThanOrEqual(TWEET_MAX);
    expect(fit("short")).toBe("short");
  });
});
