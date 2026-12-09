import { describe, expect, it } from "vitest";
import type { Broadcast } from "./agent";
import type { PoolRecord } from "./cohort";
import { createMemoryStore, createUpstashStore, isValidDate } from "./store";

// TEST FIXTURES ONLY.
const rec = (address: string): PoolRecord => ({
  address,
  name: address,
  createdAt: null,
  firstSeenAt: "2026-12-10T00:00:00.000Z",
  firstReserveUsd: 1000,
  firstPriceUsd: 1,
  flagged: true,
  checks: [],
});

const episode = (): Broadcast => ({
  generatedAt: "2026-12-10T00:00:00.000Z",
  segments: [],
  decisions: [],
  facts: [],
  sources: {},
  cohort: null,
});

describe("isValidDate", () => {
  it("accepts only real YYYY-MM-DD dates, since dates become storage keys", () => {
    expect(isValidDate("2026-12-10")).toBe(true);
    for (const bad of ["2026-13-45", "2026-12-10; DEL booth:pools", "../etc", "", "12-10-2026", "2026-12-10\n"]) {
      expect(isValidDate(bad)).toBe(false);
    }
  });
});

describe("memory store", () => {
  it("upserts pools and lists episodes newest first", async () => {
    const s = createMemoryStore();
    await s.upsertPools([rec("a"), rec("b")]);
    await s.upsertPools([{ ...rec("a"), name: "renamed" }]);
    const pools = await s.getPools();
    expect(pools).toHaveLength(2);
    expect(pools.find((p) => p.address === "a")!.name).toBe("renamed");

    expect(await s.getCohortSummary()).toBeNull();
    const summary = { horizonH: 24, tracked: 2, since: null, flagged: { n: 0, collapsed: 0, sharePct: null }, unflagged: { n: 0, collapsed: 0, sharePct: null } };
    await s.putCohortSummary(summary);
    expect(await s.getCohortSummary()).toEqual(summary);

    await s.putEpisode("2026-12-10", episode());
    await s.putEpisode("2026-12-11", episode());
    expect(await s.listEpisodeDates()).toEqual(["2026-12-11", "2026-12-10"]);
    expect(await s.getEpisode("2026-12-12")).toBeNull();
  });
});

describe("upstash store", () => {
  function fake(responses: unknown[]) {
    const calls: { url: string; init: RequestInit; cmd: unknown[] }[] = [];
    const impl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init, cmd: JSON.parse(init.body as string) });
      const result = responses.shift();
      return { ok: true, status: 200, json: async () => ({ result }) } as Response;
    }) as unknown as typeof fetch;
    return { impl, calls };
  }

  it("writes pools with HSET and sends the token as a bearer header", async () => {
    const { impl, calls } = fake([2]);
    await createUpstashStore("https://example.test", "secret-token", impl).upsertPools([rec("a"), rec("b")]);
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd.slice(0, 2)).toEqual(["HSET", "booth:pools"]);
    expect(calls[0].cmd[2]).toBe("a");
    expect(JSON.parse(calls[0].cmd[3] as string).address).toBe("a");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
  });

  it("reads pools back from HGETALL and skips corrupt records", async () => {
    const { impl } = fake([["a", JSON.stringify(rec("a")), "bad", "{not json"]]);
    const pools = await createUpstashStore("https://example.test", "t", impl).getPools();
    expect(pools.map((p) => p.address)).toEqual(["a"]);
  });

  it("stores and reads the small summary with SET and GET", async () => {
    const summary = { horizonH: 24, tracked: 1, since: null, flagged: { n: 0, collapsed: 0, sharePct: null }, unflagged: { n: 0, collapsed: 0, sharePct: null } };
    const { impl, calls } = fake(["OK", JSON.stringify(summary), null]);
    const s = createUpstashStore("https://example.test", "t", impl);
    await s.putCohortSummary(summary);
    expect(calls[0].cmd.slice(0, 2)).toEqual(["SET", "booth:cohort-summary"]);
    expect(await s.getCohortSummary()).toEqual(summary);
    expect(await s.getCohortSummary()).toBeNull();
  });

  it("saves and lists episode dates through a hash, newest first", async () => {
    const { impl, calls } = fake([1, 1, ["2026-12-09", "1", "2026-12-10", "1"]]);
    const s = createUpstashStore("https://example.test", "t", impl);
    await s.putEpisode("2026-12-10", episode());
    expect(calls[1].cmd).toEqual(["HSET", "booth:episode-index", "2026-12-10", "1"]);
    expect(await s.listEpisodeDates()).toEqual(["2026-12-10", "2026-12-09"]);
  });
  it("refuses to touch storage with an invalid episode date", async () => {
    const { impl, calls } = fake([]);
    const s = createUpstashStore("https://example.test", "t", impl);
    expect(await s.getEpisode("2026-12-10; FLUSHALL")).toBeNull();
    await expect(s.putEpisode("../x", episode())).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("surfaces Upstash errors instead of hiding them", async () => {
    const impl = (async () =>
      ({ ok: true, status: 200, json: async () => ({ error: "WRONGTYPE" }) }) as Response) as unknown as typeof fetch;
    await expect(createUpstashStore("https://example.test", "t", impl).getPools()).rejects.toThrow("WRONGTYPE");
  });
});
