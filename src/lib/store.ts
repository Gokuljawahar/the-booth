// Storage for the cohort tracker and the daily episodes.
//
// Production uses Upstash Redis over its REST API (free tier, no SDK needed).
// Without Upstash credentials we fall back to process memory, which is fine for
// local development but loses history on restart; the UI says so when it happens.

import type { Broadcast } from "./agent";
import type { CohortSummary, PoolRecord } from "./cohort";

export interface Store {
  kind: "upstash" | "memory";
  getPools(): Promise<PoolRecord[]>;
  /** Insert or replace the given pool records. */
  upsertPools(pools: PoolRecord[]): Promise<void>;
  /** Small precomputed scoreboard, so page loads never read every tracked pool. */
  getCohortSummary(): Promise<CohortSummary | null>;
  putCohortSummary(summary: CohortSummary): Promise<void>;
  getEpisode(date: string): Promise<Broadcast | null>;
  putEpisode(date: string, episode: Broadcast): Promise<void>;
  listEpisodeDates(): Promise<string[]>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Dates become part of storage keys, so only accept the exact YYYY-MM-DD shape. */
export const isValidDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

const K_POOLS = "booth:pools";
const K_DATES = "booth:episode-index"; // hash: date -> "1" (HGETALL works on every Upstash-compatible proxy)
const K_SUMMARY = "booth:cohort-summary";
const kEpisode = (d: string) => `booth:episode:${d}`;

export function createMemoryStore(): Store {
  const pools = new Map<string, PoolRecord>();
  const episodes = new Map<string, Broadcast>();
  let summary: CohortSummary | null = null;
  return {
    kind: "memory",
    async getCohortSummary() {
      return summary;
    },
    async putCohortSummary(s) {
      summary = s;
    },
    async getPools() {
      return [...pools.values()];
    },
    async upsertPools(list) {
      for (const p of list) pools.set(p.address, p);
    },
    async getEpisode(date) {
      return episodes.get(date) ?? null;
    },
    async putEpisode(date, episode) {
      episodes.set(date, episode);
    },
    async listEpisodeDates() {
      return [...episodes.keys()].sort().reverse();
    },
  };
}

type Cmd = (string | number)[];

export function createUpstashStore(
  url: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Store {
  async function run<T>(cmd: Cmd): Promise<T> {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}`);
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) throw new Error(`Upstash error: ${json.error}`);
    return json.result as T;
  }

  return {
    kind: "upstash",
    async getCohortSummary() {
      const raw = await run<string | null>(["GET", K_SUMMARY]);
      try {
        return raw ? (JSON.parse(raw) as CohortSummary) : null;
      } catch {
        return null;
      }
    },
    async putCohortSummary(s) {
      await run(["SET", K_SUMMARY, JSON.stringify(s)]);
    },
    async getPools() {
      const flat = (await run<string[] | null>(["HGETALL", K_POOLS])) ?? [];
      const out: PoolRecord[] = [];
      for (let i = 1; i < flat.length; i += 2) {
        try {
          out.push(JSON.parse(flat[i]) as PoolRecord);
        } catch {
          // skip a corrupt record rather than failing the whole read
        }
      }
      return out;
    },
    async upsertPools(list) {
      // Chunked so one request never carries an enormous body.
      for (let i = 0; i < list.length; i += 100) {
        const cmd: Cmd = ["HSET", K_POOLS];
        for (const p of list.slice(i, i + 100)) cmd.push(p.address, JSON.stringify(p));
        await run(cmd);
      }
    },
    async getEpisode(date) {
      if (!isValidDate(date)) return null;
      const raw = await run<string | null>(["GET", kEpisode(date)]);
      return raw ? (JSON.parse(raw) as Broadcast) : null;
    },
    async putEpisode(date, episode) {
      if (!isValidDate(date)) throw new Error("Invalid episode date");
      await run(["SET", kEpisode(date), JSON.stringify(episode)]);
      await run(["HSET", K_DATES, date, "1"]);
    },
    async listEpisodeDates() {
      const flat = (await run<string[] | null>(["HGETALL", K_DATES])) ?? [];
      const dates = flat.filter((_, i) => i % 2 === 0);
      return dates.filter(isValidDate).sort().reverse();
    },
  };
}

let singleton: Store | null = null;

export function getStore(): Store {
  if (singleton) return singleton;
  // Vercel's Upstash integration sets the KV_* names; Upstash's own console uses UPSTASH_*.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  singleton = url && token ? createUpstashStore(url, token) : createMemoryStore();
  return singleton;
}
