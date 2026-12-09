// The Booth's editorial agent. It reads live CoinGecko data, decides which
// Solana market stories are worth airing, flags risky ones, and writes the
// script. Every number in the script is a {fN} token tied to a source, and a
// self-check drops any line that would say a number it cannot trace.

import type { MarketCoin, Pool, SolPrice, Source } from "./coingecko";
import { FactBook, findUngrounded, safeName, tokenIds, type Fact } from "./facts";

export const THRESHOLDS = {
  minCoinVolumeUsd: 250_000, // movers below this are too thin to broadcast
  minPoolReserveUsd: 50_000, // trending pools below this don't get airtime
  thinPoolReserveUsd: 25_000, // new pools below this are flagged as high risk
};

export type Segment = {
  id: string;
  kind: "open" | "mover" | "pool" | "newpool";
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
  sources: { sol: Source; markets: Source; trending: Source; newPools: Source };
};

export type Broadcast = {
  generatedAt: string;
  segments: Segment[];
  decisions: Decision[];
  facts: Fact[];
  sources: Record<string, Source>;
};

type Draft = Segment & { entities: string[] };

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
    const price = book.add("SOL price (USD)", input.sol.usd, "usd", "sol");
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
      subject: safeName(c.name),
      reason: `Daily volume of ${vol} is under the ${volumeFloor()} floor, so this move is not broadcast.`,
    });
  }

  for (const c of liquid.slice(0, 2)) {
    const name = safeName(c.name);
    const symbol = safeName(c.symbol);
    const ch = book.add(`${symbol} 24h change`, c.change24hPct as number, "pct", "markets");
    const price = book.add(`${symbol} price (USD)`, c.priceUsd as number, "usd", "markets");
    const vol = book.add(`${symbol} 24h volume`, c.volume24hUsd as number, "usd", "markets");
    const hour =
      c.change1hPct !== null ? book.add(`${symbol} 1h change`, c.change1hPct, "pct", "markets") : null;
    drafts.push({
      id: `mover-${c.id}`,
      kind: "mover",
      title: `Mover: ${symbol}`,
      template: `${name} (${symbol}) moved ${ch} over the past day and is now ${price}, on ${vol} of volume.${hour ? ` Over the last hour: ${hour}.` : ""}`,
      entities: [name, symbol],
    });
    decisions.push({ action: "aired", subject: name, reason: `Largest move with volume above the ${volumeFloor()} floor.` });
  }

  // 3. Trending pool with enough liquidity to be worth mentioning.
  const trendingOk = input.trending.find((p) => (p.reserveUsd ?? 0) >= T.minPoolReserveUsd);
  for (const p of input.trending.filter((x) => x !== trendingOk).slice(0, 2)) {
    if (p.reserveUsd === null) continue;
    const res = book.add(`${safeName(p.name)} liquidity`, p.reserveUsd, "usd", "trending");
    decisions.push({
      action: "skipped",
      subject: safeName(p.name),
      reason: `Trending, but only ${res} in liquidity, below the ${reserveBar()} bar for airtime.`,
    });
  }
  if (trendingOk) {
    const name = safeName(trendingOk.name);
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
      decisions.push({ action: "skipped", subject: safeName(p.name), reason: "New pool had no liquidity data." });
      continue;
    }
    const name = safeName(p.name);
    const res = book.add(`${name} liquidity`, p.reserveUsd, "usd", "newPools");
    const ageMs = p.createdAt ? now.getTime() - new Date(p.createdAt).getTime() : NaN;
    const age = Number.isFinite(ageMs) ? book.add(`${name} age`, ageMs / 3_600_000, "hours", "newPools") : null;
    const opened = age ? `opened ${age} ago` : "just opened";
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
    policy: { endpoint: "Agent threshold (src/lib/agent.ts)", fetchedAt: now.toISOString() },
  };
  const sources: Record<string, Source> = {};
  for (const f of book.facts) sources[f.sourceKey] = all[f.sourceKey];

  return { generatedAt: now.toISOString(), segments, decisions, facts: book.facts, sources };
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
