import { describe, expect, it } from "vitest";
import { buildBroadcast, plainText, type Input } from "./agent";
import { formatPct, formatPrice } from "./facts";
import { displayName, isOffensiveName } from "./names";
import { buildThread } from "./share";

// TEST FIXTURES ONLY: invented values to exercise the logic.
const BAD = ["tits", "butt", "ass"].join(""); // built from parts so no offensive literal sits in the source
const src = (endpoint: string) => ({ endpoint, fetchedAt: "2026-12-10T00:00:00.000Z" });
const NOW = new Date("2026-12-10T06:00:00.000Z");

const input = (over: Partial<Input> = {}): Input => ({
  sol: { usd: 150, change24hPct: 1 },
  markets: [],
  trending: [],
  newPools: [],
  sources: { sol: src("a"), markets: src("b"), trending: src("c"), newPools: src("d") },
  ...over,
});

describe("number formatting", () => {
  it("never shows negative zero and adds thousands separators", () => {
    expect(formatPct(-0.04)).toBe("0.0%");
    expect(formatPct(0)).toBe("0.0%");
    expect(formatPct(2846)).toBe("+2,846.0%");
    expect(formatPct(-1234.56)).toBe("-1,234.6%");
    expect(formatPct(4.25)).toBe("+4.3%");
  });

  it("shows unit prices in full, not compacted like volumes", () => {
    expect(formatPrice(3900.123)).toBe("$3,900.12");
    expect(formatPrice(150)).toBe("$150.00");
    expect(formatPrice(0.0296)).toBe("$0.0296");
  });
});

describe("offensive names", () => {
  it("blocks obscene names, including ones run together", () => {
    expect(isOffensiveName(`${BAD} / SOL`)).toBe(true);
    expect(isOffensiveName("Big Dick Energy")).toBe(true);
  });

  it("does not block innocent names that merely contain short words", () => {
    for (const ok of ["Class Coin", "Massive", "Peacock", "Bassline", "Assistant AI", "Cumulus", "Analytics", "Sextant", "Cockatoo"]) {
      expect(isOffensiveName(ok)).toBe(false);
    }
  });

  it("replaces a blocked name with a neutral label", () => {
    expect(displayName(`${BAD} / SOL`, "AAhuJC81ECgzeB89P9mCFj5VzNnYzwFGnUjDabMmYgHd")).toBe("Unnamed pool AAhu...YgHd");
    expect(displayName(BAD)).toBe("Unnamed token");
    expect(displayName("Fine Coin", "abc")).toBe("Fine Coin");
  });

  it("keeps blocked names out of the script, the rundown and the share thread, without dropping the segment", () => {
    const b = buildBroadcast(
      input({
        newPools: [
          { address: "AAhuJC81ECgzeB89P9mCFj5VzNnYzwFGnUjDabMmYgHd", name: `${BAD} / SOL`, priceUsd: 1, reserveUsd: 1_400, volume24hUsd: 0, change1hPct: null, change24hPct: null, createdAt: null },
        ],
      }),
      NOW,
    );
    const seg = b.segments.find((s) => s.kind === "newpool")!;
    expect(seg).toBeDefined();
    expect(plainText(seg.template, b.facts)).toContain("Unnamed pool AAhu...YgHd");
    expect(b.decisions.filter((d) => d.action === "dropped")).toEqual([]);
    const everything = JSON.stringify(b) + buildThread(b, null).join(" ");
    expect(everything.toLowerCase()).not.toContain("tits");
  });
});

describe("broadcast wording", () => {
  it("says a coin once when its name and ticker match", () => {
    const b = buildBroadcast(
      input({
        markets: [{ id: "fight", symbol: "FIGHT", name: "FIGHT", priceUsd: 0.0296, volume24hUsd: 48_000_000, change24hPct: 26, change1hPct: -0.04 }],
      }),
      NOW,
    );
    const text = plainText(b.segments.find((s) => s.kind === "mover")!.template, b.facts);
    expect(text.startsWith("FIGHT moved +26.0%")).toBe(true);
    expect(text).not.toContain("FIGHT (FIGHT)");
    expect(text).toContain("Over the last hour: 0.0%.");
  });

  it("shows a high unit price in full", () => {
    const b = buildBroadcast(
      input({
        markets: [{ id: "atc", symbol: "ATC", name: "Atlantis Coin", priceUsd: 3900.5, volume24hUsd: 22_000_000, change24hPct: 38, change1hPct: null }],
      }),
      NOW,
    );
    expect(plainText(b.segments.find((s) => s.kind === "mover")!.template, b.facts)).toContain("$3,900.50");
  });

  it("describes a pool opened under an hour ago in words, not '0h ago'", () => {
    const b = buildBroadcast(
      input({
        newPools: [
          { address: "addr0001", name: "NEW / SOL", priceUsd: 1, reserveUsd: 90_000, volume24hUsd: 0, change1hPct: null, change24hPct: null, createdAt: "2026-12-10T05:40:00.000Z" },
        ],
      }),
      NOW,
    );
    const text = plainText(b.segments.find((s) => s.kind === "newpool")!.template, b.facts);
    expect(text).toContain("opened less than an hour ago");
    expect(text).not.toContain("0h");
  });
});
