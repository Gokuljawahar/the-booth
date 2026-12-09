import { describe, expect, it } from "vitest";
import type { Pool } from "./coingecko";
import {
  MIN_SAMPLE,
  applySnapshots,
  bestSummary,
  dueHorizons,
  ingestNewPools,
  outcomeAt,
  summarize,
  verdict,
  type PoolRecord,
  type Snapshot,
} from "./cohort";

// TEST FIXTURES ONLY: invented values to exercise the logic.
const T0 = new Date("2026-12-10T00:00:00.000Z");
const hoursLater = (h: number) => new Date(T0.getTime() + h * 3_600_000);

const pool = (address: string, reserveUsd: number | null): Pool => ({
  address,
  name: `${address} / SOL`,
  priceUsd: 1,
  reserveUsd,
  volume24hUsd: 0,
  change1hPct: null,
  change24hPct: null,
  createdAt: null,
});

const record = (address: string, firstReserveUsd: number, flagged = false): PoolRecord => ({
  address,
  name: address,
  createdAt: null,
  firstSeenAt: T0.toISOString(),
  firstReserveUsd,
  firstPriceUsd: 1,
  flagged,
  checks: [],
});

const snaps = (entries: Record<string, number | null>) =>
  new Map<string, Snapshot>(Object.entries(entries).map(([a, r]) => [a, { reserveUsd: r, priceUsd: 1 }]));

describe("ingestNewPools", () => {
  it("flags thin pools, skips unusable ones, ignores known and duplicate pools", () => {
    const known = new Map([["old", record("old", 100_000)]]);
    const added = ingestNewPools(
      known,
      [pool("thin", 5_000), pool("deep", 80_000), pool("nodata", null), pool("zero", 0), pool("old", 1), pool("thin", 5_000)],
      T0,
    );
    expect(added.map((r) => r.address)).toEqual(["thin", "deep"]);
    expect(added.find((r) => r.address === "thin")!.flagged).toBe(true);
    expect(added.find((r) => r.address === "deep")!.flagged).toBe(false);
    expect(known.size).toBe(1); // input not mutated
  });
});

describe("dueHorizons", () => {
  it("makes a horizon due inside its window and missed after it", () => {
    const r = record("a", 10_000);
    expect(dueHorizons(r, hoursLater(0.5))).toEqual({ due: [], missed: [] });
    expect(dueHorizons(r, hoursLater(1.5))).toEqual({ due: [1], missed: [] });
    expect(dueHorizons(r, hoursLater(3))).toEqual({ due: [], missed: [1] });
  });

  it("does not repeat a horizon that already has a check", () => {
    const r = { ...record("a", 10_000), checks: [{ horizonH: 1, at: "", status: "ok" as const, reserveUsd: 1, priceUsd: 1 }] };
    expect(dueHorizons(r, hoursLater(1.5))).toEqual({ due: [], missed: [] });
    expect(dueHorizons(r, hoursLater(6.5))).toEqual({ due: [6], missed: [] });
  });
});

describe("applySnapshots", () => {
  it("records an ok check with the fresh data", () => {
    const r = record("a", 10_000);
    const updated = applySnapshots(r, snaps({ a: 9_000 }), true, hoursLater(1.2))!;
    expect(updated.checks).toHaveLength(1);
    expect(updated.checks[0]).toMatchObject({ horizonH: 1, status: "ok", reserveUsd: 9_000 });
  });

  it("treats a pool absent from a healthy response as missing", () => {
    const updated = applySnapshots(record("a", 10_000), snaps({ other: 5 }), true, hoursLater(1.2))!;
    expect(updated.checks[0].status).toBe("missing");
  });

  it("does not score an API outage: unhealthy batch records nothing while the window is open", () => {
    expect(applySnapshots(record("a", 10_000), snaps({}), false, hoursLater(1.2))).toBeNull();
  });

  it("marks a horizon missed once its window has closed", () => {
    const updated = applySnapshots(record("a", 10_000), snaps({}), false, hoursLater(3))!;
    expect(updated.checks[0]).toMatchObject({ horizonH: 1, status: "missed" });
  });

  it("returns null when nothing changed", () => {
    expect(applySnapshots(record("a", 10_000), snaps({}), true, hoursLater(0.2))).toBeNull();
  });
});

describe("outcomeAt", () => {
  const withCheck = (reserve: number | null, status: "ok" | "missing" | "missed" = "ok"): PoolRecord => ({
    ...record("a", 10_000),
    checks: [{ horizonH: 24, at: "", status, reserveUsd: reserve, priceUsd: 1 }],
  });

  it("calls half the liquidity a survivor and anything below it a collapse", () => {
    expect(outcomeAt(withCheck(5_000), 24)).toBe("survived");
    expect(outcomeAt(withCheck(4_999), 24)).toBe("collapsed");
    expect(outcomeAt(withCheck(0), 24)).toBe("collapsed");
  });

  it("counts a missing pool as collapsed but ignores missed checks and unchecked horizons", () => {
    expect(outcomeAt(withCheck(null, "missing"), 24)).toBe("collapsed");
    expect(outcomeAt(withCheck(null, "missed"), 24)).toBeNull();
    expect(outcomeAt(withCheck(5_000), 6)).toBeNull();
  });
});

/** n flagged and m unflagged pools at the 24h horizon, with the given collapse counts. */
function cohort(flagged: [number, number], unflagged: [number, number]): PoolRecord[] {
  const make = (prefix: string, total: number, collapsed: number, isFlagged: boolean) =>
    Array.from({ length: total }, (_, i): PoolRecord => ({
      ...record(`${prefix}${i}`, 10_000, isFlagged),
      checks: [
        { horizonH: 24, at: "", status: "ok", reserveUsd: i < collapsed ? 1_000 : 9_000, priceUsd: 1 },
      ],
    }));
  return [...make("f", flagged[0], flagged[1], true), ...make("u", unflagged[0], unflagged[1], false)];
}

describe("summarize and verdict", () => {
  it("is 'filling' until enough flagged pools have been tracked", () => {
    expect(verdict(summarize(cohort([MIN_SAMPLE - 1, 4], [20, 2]), 24))).toBe("filling");
  });

  it("is 'flagged_only' when there are too few unflagged pools to compare", () => {
    expect(verdict(summarize(cohort([10, 8], [MIN_SAMPLE - 1, 0]), 24))).toBe("flagged_only");
  });

  it("says the flags worked only when they beat the unflagged share by the margin", () => {
    expect(verdict(summarize(cohort([10, 8], [20, 2]), 24))).toBe("flags_worked"); // 80% vs 10%
    expect(verdict(summarize(cohort([10, 3], [20, 6]), 24))).toBe("flags_not_better"); // 30% vs 30%
    expect(verdict(summarize(cohort([10, 2], [20, 8]), 24))).toBe("flags_not_better"); // worse than chance
  });

  it("computes group shares and the tracking start", () => {
    const s = summarize(cohort([10, 8], [20, 2]), 24);
    expect(s.flagged).toEqual({ n: 10, collapsed: 8, sharePct: 80 });
    expect(s.unflagged).toEqual({ n: 20, collapsed: 2, sharePct: 10 });
    expect(s.tracked).toBe(30);
    expect(s.since).toBe(T0.toISOString());
  });

  it("falls back to a shorter horizon when the one-day sample is too small", () => {
    const sixHour = cohort([8, 6], [12, 1]).map((r) => ({
      ...r,
      checks: [{ ...r.checks[0], horizonH: 6 }],
    }));
    expect(bestSummary(sixHour).horizonH).toBe(6);
    expect(bestSummary([]).horizonH).toBe(24);
  });
});
