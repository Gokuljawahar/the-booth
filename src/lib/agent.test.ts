import { describe, expect, it } from "vitest";
import { buildBroadcast, plainText, THRESHOLDS, type Input } from "./agent";
import { parseMarkets, parsePools, parseSol } from "./coingecko";
import { findUngrounded, safeName, tokenIds } from "./facts";

// TEST FIXTURES ONLY. Invented values to exercise the logic; never used at runtime.
const src = (endpoint: string) => ({ endpoint, fetchedAt: "2026-12-10T00:00:00.000Z" });
const NOW = new Date("2026-12-10T06:00:00.000Z");

const base = (): Input => ({
  sol: { usd: 150, change24hPct: -2.5 },
  markets: [
    { id: "big", symbol: "BIG", name: "Big Coin", priceUsd: 2, volume24hUsd: 5_000_000, change24hPct: 12, change1hPct: 1.5 },
    { id: "mid", symbol: "MID", name: "Mid Coin", priceUsd: 0.5, volume24hUsd: 900_000, change24hPct: -8, change1hPct: null },
    { id: "thin", symbol: "THIN", name: "Thin Coin", priceUsd: 0.01, volume24hUsd: 10_000, change24hPct: 300, change1hPct: 50 },
  ],
  trending: [
    { address: "t1", name: "TOKEN2 / SOL", priceUsd: 1, reserveUsd: 400_000, volume24hUsd: 2_000_000, change1hPct: 1, change24hPct: 30, createdAt: null },
  ],
  newPools: [
    { address: "n1", name: "RISKY / SOL", priceUsd: 0.1, reserveUsd: 8_000, volume24hUsd: 1_000, change1hPct: null, change24hPct: null, createdAt: "2026-12-10T03:00:00.000Z" },
    { address: "n2", name: "SOLID / SOL", priceUsd: 0.1, reserveUsd: 90_000, volume24hUsd: 20_000, change1hPct: null, change24hPct: null, createdAt: "2026-12-10T05:00:00.000Z" },
  ],
  sources: {
    sol: src("GET /simple/price"),
    markets: src("GET /coins/markets"),
    trending: src("GET /onchain/networks/solana/trending_pools"),
    newPools: src("GET /onchain/networks/solana/new_pools"),
  },
});

describe("buildBroadcast", () => {
  it("opens with the SOL price and day change from the data", () => {
    const b = buildBroadcast(base(), NOW);
    const open = b.segments.find((s) => s.id === "open")!;
    expect(plainText(open.template, b.facts)).toContain("$150.00");
    expect(plainText(open.template, b.facts)).toContain("-2.5%");
  });

  it("airs the biggest liquid movers and skips thin ones, with reasons", () => {
    const b = buildBroadcast(base(), NOW);
    const ids = b.segments.map((s) => s.id);
    expect(ids).toContain("mover-big");
    expect(ids).toContain("mover-mid");
    expect(ids).not.toContain("mover-thin");
    const skipped = b.decisions.find((d) => d.action === "skipped" && d.subject === "Thin Coin");
    expect(skipped).toBeDefined();
    expect(plainText(skipped!.reason, b.facts)).toContain("$10.0K");
  });

  it("flags new pools with thin liquidity as high risk and reports healthy ones plainly", () => {
    const b = buildBroadcast(base(), NOW);
    const risky = b.segments.find((s) => s.id === "new-n1")!;
    expect(risky.title).toContain("high risk");
    expect(plainText(risky.template, b.facts)).toContain("$8.0K");
    expect(plainText(risky.template, b.facts)).toContain("3h ago");
    const solid = b.segments.find((s) => s.id === "new-n2")!;
    expect(solid.title).toBe("New pool");
    expect(b.decisions.some((d) => d.action === "flagged" && d.subject === "RISKY / SOL")).toBe(true);
  });

  it("never lets a number into a script without a source", () => {
    const b = buildBroadcast(base(), NOW);
    const names = ["Big Coin", "BIG", "Mid Coin", "MID", "TOKEN2 / SOL", "RISKY / SOL", "SOLID / SOL"];
    for (const s of b.segments) expect(findUngrounded(s.template, names)).toBeNull();
    // every token resolves to a registered fact with a known source
    for (const s of b.segments) {
      for (const id of tokenIds(s.template)) {
        const f = b.facts.find((x) => x.id === id);
        expect(f).toBeDefined();
        expect(b.sources[f!.sourceKey]).toBeDefined();
      }
    }
  });

  it("does not drop any of its own segments in a normal run", () => {
    // Regression: wording with literal digits ("24 hours") made the guard drop every segment.
    const b = buildBroadcast(base(), NOW);
    expect(b.decisions.filter((d) => d.action === "dropped")).toEqual([]);
    expect(b.segments.map((s) => s.kind).sort()).toEqual(["mover", "mover", "newpool", "newpool", "open", "pool"]);
  });

  it("only reports facts that are actually used", () => {
    const b = buildBroadcast(base(), NOW);
    const used = new Set<string>();
    b.segments.forEach((s) => tokenIds(s.template).forEach((i) => used.add(i)));
    b.decisions.forEach((d) => tokenIds(d.reason).forEach((i) => used.add(i)));
    expect(b.facts.every((f) => used.has(f.id))).toBe(true);
  });

  it("skips pool airtime below the liquidity bar", () => {
    const input = base();
    input.trending[0].reserveUsd = THRESHOLDS.minPoolReserveUsd - 1;
    const b = buildBroadcast(input, NOW);
    expect(b.segments.some((s) => s.kind === "pool")).toBe(false);
  });

  it("degrades gracefully when SOL price is missing", () => {
    const input = base();
    input.sol = null;
    const b = buildBroadcast(input, NOW);
    expect(b.segments.some((s) => s.id === "open")).toBe(false);
    expect(b.decisions.some((d) => d.subject === "Market open")).toBe(true);
  });
});

describe("grounding guard", () => {
  it("catches a raw number that is not a token or a known name", () => {
    expect(findUngrounded("Price is up 5% today", [])).toBe("5");
    expect(findUngrounded("Price is {f1} today", [])).toBeNull();
    expect(findUngrounded("TOKEN2 is {f1}", ["TOKEN2"])).toBeNull();
  });

  it("stops API names from forging tokens", () => {
    expect(safeName("{f1} Coin")).toBe("f1 Coin");
  });
});

describe("parsers", () => {
  it("parses CoinGecko JSON shapes defensively", () => {
    expect(parseSol({ solana: { usd: 150, usd_24h_change: -1.2 } })).toEqual({ usd: 150, change24hPct: -1.2 });
    expect(parseSol({})).toBeNull();
    expect(parseMarkets("nope")).toEqual([]);
    const pools = parsePools({
      data: [
        {
          attributes: {
            address: "a",
            name: "X / SOL",
            base_token_price_usd: "0.5",
            reserve_in_usd: "1000.5",
            volume_usd: { h24: "250" },
            price_change_percentage: { h1: "1.5", h24: "-4" },
            pool_created_at: "2026-12-10T00:00:00Z",
          },
        },
        { attributes: { name: "missing address" } },
      ],
    });
    expect(pools).toHaveLength(1);
    expect(pools[0].reserveUsd).toBe(1000.5);
    expect(pools[0].change24hPct).toBe(-4);
  });
});
