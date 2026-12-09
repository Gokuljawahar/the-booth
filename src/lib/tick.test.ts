import { describe, expect, it } from "vitest";
import type { Pool } from "./coingecko";
import { createMemoryStore } from "./store";
import { runTick } from "./tick";

// TEST FIXTURES ONLY: invented values to exercise the logic.
const T0 = new Date("2026-12-10T00:00:00.000Z");
const hoursLater = (h: number) => new Date(T0.getTime() + h * 3_600_000);

const pool = (address: string, reserveUsd: number): Pool => ({
  address,
  name: `${address} / SOL`,
  priceUsd: 1,
  reserveUsd,
  volume24hUsd: 0,
  change1hPct: null,
  change24hPct: null,
  createdAt: null,
});

describe("runTick", () => {
  it("records new pools, then scores them when their horizon arrives", async () => {
    const store = createMemoryStore();

    const first = await runTick({
      store,
      now: T0,
      fetchNewPools: async () => [pool("thin", 5_000), pool("deep", 80_000)],
      fetchPools: async () => [],
    });
    expect(first).toMatchObject({ tracked: 2, added: 2, checked: 0, batchesFailed: 0 });

    // Later: "thin" lost most of its liquidity, "deep" held.
    const second = await runTick({
      store,
      now: hoursLater(1.2),
      fetchNewPools: async () => [],
      fetchPools: async () => [pool("thin", 1_000), pool("deep", 79_000)],
    });
    expect(second.checked).toBe(2);

    const saved = new Map((await store.getPools()).map((p) => [p.address, p]));
    expect(saved.get("thin")!.flagged).toBe(true);
    expect(saved.get("thin")!.checks[0]).toMatchObject({ horizonH: 1, status: "ok", reserveUsd: 1_000 });
    expect(saved.get("deep")!.checks[0].reserveUsd).toBe(79_000);

    // The small scoreboard summary is saved for page loads.
    const summary = await store.getCohortSummary();
    expect(summary).not.toBeNull();
    expect(summary!.tracked).toBe(2);
  });

  it("does not record a check when the data request fails, and retries on the next run", async () => {
    const store = createMemoryStore();
    await runTick({ store, now: T0, fetchNewPools: async () => [pool("a", 5_000)], fetchPools: async () => [] });

    const failed = await runTick({
      store,
      now: hoursLater(1.2),
      fetchNewPools: async () => [],
      fetchPools: async () => {
        throw new Error("upstream down");
      },
    });
    expect(failed.batchesFailed).toBe(1);
    expect((await store.getPools())[0].checks).toHaveLength(0);

    const retry = await runTick({
      store,
      now: hoursLater(1.6),
      fetchNewPools: async () => [],
      fetchPools: async () => [pool("a", 4_000)],
    });
    expect(retry.checked).toBe(1);
  });

  it("scores a pool that vanished from a healthy response, but not from an empty one", async () => {
    const store = createMemoryStore();
    await runTick({
      store,
      now: T0,
      fetchNewPools: async () => [pool("gone", 5_000), pool("stays", 6_000)],
      fetchPools: async () => [],
    });

    // Empty response: unhealthy, so nothing is scored.
    await runTick({ store, now: hoursLater(1.2), fetchNewPools: async () => [], fetchPools: async () => [] });
    expect((await store.getPools()).every((p) => p.checks.length === 0)).toBe(true);

    // Healthy response that omits "gone": it counts as missing.
    await runTick({
      store,
      now: hoursLater(1.5),
      fetchNewPools: async () => [],
      fetchPools: async () => [pool("stays", 6_000)],
    });
    const saved = new Map((await store.getPools()).map((p) => [p.address, p]));
    expect(saved.get("gone")!.checks[0].status).toBe("missing");
    expect(saved.get("stays")!.checks[0].status).toBe("ok");
  });

  it("batches data requests", async () => {
    const store = createMemoryStore();
    const many = Array.from({ length: 5 }, (_, i) => pool(`p${i}`, 5_000));
    await runTick({ store, now: T0, fetchNewPools: async () => many, fetchPools: async () => [] });

    const sizes: number[] = [];
    await runTick({
      store,
      now: hoursLater(1.2),
      batchSize: 2,
      fetchNewPools: async () => [],
      fetchPools: async (addrs) => {
        sizes.push(addrs.length);
        return addrs.map((a) => pool(a, 5_000));
      },
    });
    expect(sizes).toEqual([2, 2, 1]);
  });
});
