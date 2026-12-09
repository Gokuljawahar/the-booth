// The Booth's editorial agent. It reads live CoinGecko data, decides which
// Solana market stories are worth airing, flags risky ones, and writes the
// script. Every number in the script is a {fN} token tied to a source, and a
// self-check drops any line that would say a number it cannot trace.

import type { MarketCoin, Pool, SolPrice, Source } from "./coingecko";
import { THIN_POOL_RESERVE_USD, verdict, type CohortSummary } from "./cohort";
import { FactBook, findUngrounded, safeName, tokenIds, type Fact } from "./facts";
import { displayName } from "./names";

export const THRESHOLDS = {
  minCoinVolumeUsd: 250_000, // movers below this are too thin to broadcast
  minPoolReserveUsd: 50_000, // trending pools below this don't get airtime
  thinPoolReserveUsd: THIN_POOL_RESERVE_USD, // new pools below this are flagged as high risk
};

export type Segment = {
  id: string;
  kind: "open" | "finding" | "mover" | "pool" | "newpool";
  title: string;
  template: string; // contains {fN} tokens, never raw numbers
};

export type Decision = {
  action: "aired" | "skipped" | "flagged" | "dropped";
  subject: string;
  reason: string; // template with {fN} tokens
};

export type Input = {
  sol: SolPrice | null;
  markets: MarketCoin[];
  trending: Pool[];
  newPools: Pool[];
  /** The Booth's own scoreboard of past calls; omitted when nothing is tracked yet. */
  cohort?: CohortSummary | null;
  sources: {
    sol: Source;
    markets: Source;
    trending: Source;
    newPools: Source;
    cohort?: Source;
  };
};

export type Broadcast = {
  generatedAt: string;
  segments: Segment[];
  decisions: Decision[];
  facts: Fact[];
  sources: Record<string, Source>;
  cohort: CohortSummary | null;
};

type Draft = Segment & { entities: string[] };

// Names come from the open internet; offensive ones are withheld (see names.ts).
const poolName = (p: Pool) => displayName(safeName(p.name), p.address);
const coinName = (c: MarketCoin) => displayName(safeName(c.name));

// Scripts may not contain literal digits, so horizons are spoken as words.
const HORIZON_WORDS: Record<number, string> = {
  1: "an hour",
  6: "six hours",
  24: "a day",
  72: "three days",
};

export function buildBroadcast(input: Input, now: Date = new Date()): Broadcast {
  const book = new FactBook();
  const decisions: Decision[] = [];
  const drafts: Draft[] = [];
  const T = THRESHOLDS;

  // Policy thresholds are facts too (source: "policy"); register each once and reuse the token.
  let vf: string | null = null;
  let rb: string | null = null;
  const volumeFloor = () => (vf ??= book.add("Volume floor for movers", T.minCoinVolumeUsd, "usd", "policy"));
  const reserveBar = () => (rb ??= book.add("Liquidity bar for pool airtime", T.minPoolReserveUsd, "usd", "policy"));

  // 1. Market open: SOL price and day change.
  if (input.sol) {
    const price = book.add("SOL price (USD)", input.sol.usd, "price", "sol");
    const change =
      input.sol.change24hPct !== null
        ? book.add("SOL 24h change", input.sol.change24hPct, "pct", "sol")
        : null;
    drafts.push({
      id: "open",
      kind: "open",
      title: "Market open",
      template: `Welcome to The Booth. Solana is trading at ${price}${change ? `, ${change} over the past day` : ""}.`,
      entities: [],
    });
  } else {
    decisions.push({ action: "skipped", subject: "Market open", reason: "SOL price was unavailable." });
  }

  // 1b. The scoreboard: did our earlier high-risk flags hold up? Reported win or lose.
  if (input.cohort && input.cohort.tracked > 0) {
    const c = input.cohort;
    const v = verdict(c);
    const when = HORIZON_WORDS[c.horizonH] ?? "the tracking window";
    const nF = book.add("Flagged pools tracked to this point", c.flagged.n, "count", "cohort");
    let template: string;
    if (v === "filling") {
      template = `Scoreboard check: only ${nF} pools we flagged as high risk have been tracked for ${when} so far, too few to judge our flags. We keep counting and will report the result either way.`;
    } else {
      const cF = book.add("Flagged pools that collapsed", c.flagged.collapsed, "count", "cohort");
      const pF = book.add("Share of flagged pools that collapsed", c.flagged.sharePct as number, "share", "cohort");
      const lead = `Of the ${nF} new pools we flagged as high risk, ${cF} (${pF}) lost at least half their liquidity within ${when}.`;
      if (v === "flagged_only") {
        template = `${lead} Too few unflagged pools have been tracked yet to compare.`;
      } else {
        const nU = book.add("Unflagged pools tracked to this point", c.unflagged.n, "count", "cohort");
        const cU = book.add("Unflagged pools that collapsed", c.unflagged.collapsed, "count", "cohort");
        const pU = book.add("Share of unflagged pools that collapsed", c.unflagged.sharePct as number, "share", "cohort");
        template =
          v === "flags_worked"
            ? `${lead} Of the ${nU} we did not flag, ${cU} (${pU}) did. The flags earned their keep.`
            : `${lead} Of the ${nU} we did not flag, ${cU} (${pU}) did. The flags did not beat chance this time, and we are publishing that anyway.`;
      }
    }
    drafts.push({ id: "scoreboard", kind: "finding", title: "Scoreboard: did our flags hold up?", template, entities: [] });
    decisions.push({
      action: "aired",
      subject: "Scoreboard",
      reason: "Our own past calls are reported every episode, whether they were right or wrong.",
    });
  }

  // 2. Movers: biggest 24h moves among coins with real volume.
  const eligible = input.markets.filter(
    (c) => c.change24hPct !== null && c.volume24hUsd !== null && c.priceUsd !== null,
  );
  const byMove = (a: MarketCoin, b: MarketCoin) =>
    Math.abs(b.change24hPct ?? 0) - Math.abs(a.change24hPct ?? 0);
  const liquid = eligible.filter((c) => (c.volume24hUsd ?? 0) >= T.minCoinVolumeUsd).sort(byMove);
  const thin = eligible.filter((c) => (c.volume24hUsd ?? 0) < T.minCoinVolumeUsd).sort(byMove).slice(0, 3);

  for (const c of thin) {
    const vol = book.add(`${c.symbol} 24h volume`, c.volume24hUsd as number, "usd", "markets");
    decisions.push({
      action: "skipped",
      subject: coinName(c),
      reason: `Daily volume of ${vol} is under the ${volumeFloor()} floor, so this move is not broadcast.`,
    });
  }

  for (const c of liquid.slice(0, 2)) {
    const name = coinName(c);
    const symbol = displayName(safeName(c.symbol));
    // Many tokens have the same name and ticker; say it once.
    const who = name.toLowerCase() === symbol.toLowerCase() ? name : `${name} (${symbol})`;
    const ch = book.add(`${symbol} 24h change`, c.change24hPct as number, "pct", "markets");
    const price = book.add(`${symbol} price (USD)`, c.priceUsd as number, "price", "markets");
    const vol = book.add(`${symbol} 24h volume`, c.volume24hUsd as number, "usd", "markets");
    const hour =
      c.change1hPct !== null ? book.add(`${symbol} 1h change`, c.change1hPct, "pct", "markets") : null;
    drafts.push({
      id: `mover-${c.id}`,
      kind: "mover",
      title: `Mover: ${symbol}`,
      template: `${who} moved ${ch} over the past day and is now ${price}, on ${vol} of volume.${hour ? ` Over the last hour: ${hour}.` : ""}`,
      entities: [name, symbol],
    });
    decisions.push({ action: "aired", subject: name, reason: `Largest move with volume above the ${volumeFloor()} floor.` });
  }

  // 3. Trending pool with enough liquidity to be worth mentioning.
  const trendingOk = input.trending.find((p) => (p.reserveUsd ?? 0) >= T.minPoolReserveUsd);
  for (const p of input.trending.filter((x) => x !== trendingOk).slice(0, 2)) {
    if (p.reserveUsd === null) continue;
    const res = book.add(`${poolName(p)} liquidity`, p.reserveUsd, "usd", "trending");
    decisions.push({
      action: "skipped",
      subject: poolName(p),
      reason: `Trending, but only ${res} in liquidity, below the ${reserveBar()} bar for airtime.`,
    });
  }
  if (trendingOk) {
    const name = poolName(trendingOk);
    const res = book.add(`${name} liquidity`, trendingOk.reserveUsd as number, "usd", "trending");
    const vol =
      trendingOk.volume24hUsd !== null
        ? book.add(`${name} 24h volume`, trendingOk.volume24hUsd, "usd", "trending")
        : null;
    const ch =
      trendingOk.change24hPct !== null
        ? book.add(`${name} 24h price change`, trendingOk.change24hPct, "pct", "trending")
        : null;
    drafts.push({
      id: `pool-${trendingOk.address}`,
      kind: "pool",
      title: "Trending on-chain",
      template: `On-chain, ${name} is trending on Solana with ${res} in liquidity${vol ? ` and ${vol} traded over the past day` : ""}${ch ? `, price ${ch} on the day` : ""}.`,
      entities: [name],
    });
    decisions.push({ action: "aired", subject: name, reason: `Trending pool above the ${reserveBar()} liquidity bar.` });
  }

  // 4. New pool desk: report launches, flag thin liquidity as high risk.
  for (const p of input.newPools.slice(0, 2)) {
    if (p.reserveUsd === null) {
      decisions.push({ action: "skipped", subject: poolName(p), reason: "New pool had no liquidity data." });
      continue;
    }
    const name = poolName(p);
    const res = book.add(`${name} liquidity`, p.reserveUsd, "usd", "newPools");
    const ageMs = p.createdAt ? now.getTime() - new Date(p.createdAt).getTime() : NaN;
    const ageH = ageMs / 3_600_000;
    // Under an hour reads as "0h ago", so say it in words instead.
    const age = Number.isFinite(ageH) && ageH >= 1 ? book.add(`${name} age`, ageH, "hours", "newPools") : null;
    const opened = age ? `opened ${age} ago` : Number.isFinite(ageH) ? "opened less than an hour ago" : "just opened";
    if (p.reserveUsd < T.thinPoolReserveUsd) {
      drafts.push({
        id: `new-${p.address}`,
        kind: "newpool",
        title: "New pool: high risk",
        template: `New pool ${name} ${opened} with only ${res} in liquidity. Thin liquidity means a single trade can move the price sharply, so treat it as high risk.`,
        entities: [name],
      });
      decisions.push({
        action: "flagged",
        subject: name,
        reason: `Liquidity ${res} is under the ${book.add("Thin-pool threshold", T.thinPoolReserveUsd, "usd", "policy")} threshold.`,
      });
    } else {
      drafts.push({
        id: `new-${p.address}`,
        kind: "newpool",
        title: "New pool",
        template: `New pool ${name} ${opened} with ${res} in liquidity.`,
        entities: [name],
      });
      decisions.push({ action: "aired", subject: name, reason: `New pool with ${res} in liquidity.` });
    }
  }

  // Self-check: drop any segment that would say an untraceable number.
  const segments: Segment[] = [];
  for (const d of drafts) {
    const bad = findUngrounded(d.template, [...d.entities]);
    if (bad) {
      decisions.push({
        action: "dropped",
        subject: d.title,
        reason: "The script contained a number with no source, so it was not aired.",
      });
      continue;
    }
    segments.push({ id: d.id, kind: d.kind, title: d.title, template: d.template });
  }

  const used = new Set<string>();
  for (const s of segments) tokenIds(s.template).forEach((id) => used.add(id));
  for (const d of decisions) tokenIds(d.reason).forEach((id) => used.add(id));
  book.keepOnly(used);

  const all: Record<string, Source> = {
    sol: input.sources.sol,
    markets: input.sources.markets,
    trending: input.sources.trending,
    newPools: input.sources.newPools,
    cohort: input.sources.cohort ?? {
      endpoint: "Booth cohort tracker",
      fetchedAt: now.toISOString(),
    },
    policy: { endpoint: "Agent threshold (src/lib/agent.ts)", fetchedAt: now.toISOString() },
  };
  const sources: Record<string, Source> = {};
  for (const f of book.facts) sources[f.sourceKey] = all[f.sourceKey];

  return {
    generatedAt: now.toISOString(),
    segments,
    decisions,
    facts: book.facts,
    sources,
    cohort: input.cohort ?? null,
  };
}

// ---- Rendering helpers (used by the UI and by tests) ----

export type Part = { type: "text"; text: string } | { type: "fact"; fact: Fact };

export function renderParts(template: string, facts: Fact[]): Part[] {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const parts: Part[] = [];
  let last = 0;
  for (const m of template.matchAll(/\{(f\d+)\}/g)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ type: "text", text: template.slice(last, at) });
    const fact = byId.get(m[1]);
    parts.push(fact ? { type: "fact", fact } : { type: "text", text: "(unknown)" });
    last = at + m[0].length;
  }
  if (last < template.length) parts.push({ type: "text", text: template.slice(last) });
  return parts;
}

export function plainText(template: string, facts: Fact[]): string {
  return renderParts(template, facts)
    .map((p) => (p.type === "text" ? p.text : p.fact.display))
    .join("");
}
