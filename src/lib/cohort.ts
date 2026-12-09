// The cohort tracker: The Booth's own dataset.
//
// Every new Solana pool we see is recorded with its liquidity at first sight and
// whether we would have flagged it as high risk. We then re-check it after fixed
// horizons and score the flag: did flagged pools really lose their liquidity more
// often than the ones we did not flag? The result is published win or lose.
//
// Honest limits (also stated in the README and on the page):
//  - it is a sample: we only see the newest pools each time the job runs;
//  - "collapsed" means the pool lost at least half of its first-seen liquidity;
//  - a pool missing from the API counts as collapsed only if the same request
//    returned other pools, so an API outage is never scored as a collapse.

import type { Pool } from "./coingecko";

export const THIN_POOL_RESERVE_USD = 25_000; // new pools below this are flagged
export const HORIZONS_H = [1, 6, 24, 72] as const;
export const COLLAPSE_RATIO = 0.5; // collapsed = reserve fell below half of first-seen
export const MIN_SAMPLE = 5; // groups smaller than this are not judged
export const WORKED_MARGIN_POINTS = 10; // flags "worked" if flagged share beats unflagged by this

export type Snapshot = { reserveUsd: number | null; priceUsd: number | null };

export type Check = {
  horizonH: number;
  at: string;
  status: "ok" | "missing" | "missed"; // missed = the check window passed with no data
  reserveUsd: number | null;
  priceUsd: number | null;
};

export type PoolRecord = {
  address: string;
  name: string;
  createdAt: string | null;
  firstSeenAt: string;
  firstReserveUsd: number;
  firstPriceUsd: number | null;
  flagged: boolean;
  checks: Check[];
};

const ageHours = (rec: PoolRecord, now: Date) =>
  (now.getTime() - new Date(rec.firstSeenAt).getTime()) / 3_600_000;

/** Scheduled jobs run late; a check is still valid for this long after its horizon. */
const tolerance = (h: number) => Math.max(1, h / 2);

/** New records for pools we have not seen before. Does not mutate its inputs. */
export function ingestNewPools(
  known: ReadonlyMap<string, PoolRecord>,
  pools: Pool[],
  now: Date,
): PoolRecord[] {
  const added: PoolRecord[] = [];
  const seen = new Set<string>();
  for (const p of pools) {
    if (known.has(p.address) || seen.has(p.address)) continue;
    if (p.reserveUsd === null || p.reserveUsd <= 0) continue;
    seen.add(p.address);
    added.push({
      address: p.address,
      name: p.name,
      createdAt: p.createdAt,
      firstSeenAt: now.toISOString(),
      firstReserveUsd: p.reserveUsd,
      firstPriceUsd: p.priceUsd,
      flagged: p.reserveUsd < THIN_POOL_RESERVE_USD,
      checks: [],
    });
  }
  return added;
}

/** Horizons that are due now, and horizons whose window has already passed. */
export function dueHorizons(rec: PoolRecord, now: Date): { due: number[]; missed: number[] } {
  const age = ageHours(rec, now);
  const done = new Set(rec.checks.map((c) => c.horizonH));
  const due: number[] = [];
  const missed: number[] = [];
  for (const h of HORIZONS_H) {
    if (done.has(h) || age < h) continue;
    (age <= h + tolerance(h) ? due : missed).push(h);
  }
  return { due, missed };
}

/**
 * Record due checks from fresh data. `batchHealthy` is true when the request that
 * should have contained this pool returned at least one pool, so a pool that is
 * absent from a healthy response is really gone. Returns the updated record, or
 * null if nothing changed.
 */
export function applySnapshots(
  rec: PoolRecord,
  snaps: ReadonlyMap<string, Snapshot>,
  batchHealthy: boolean,
  now: Date,
): PoolRecord | null {
  const { due, missed } = dueHorizons(rec, now);
  const checks = [...rec.checks];
  const at = now.toISOString();

  for (const h of missed) {
    checks.push({ horizonH: h, at, status: "missed", reserveUsd: null, priceUsd: null });
  }
  const snap = snaps.get(rec.address);
  for (const h of due) {
    if (snap) {
      checks.push({ horizonH: h, at, status: "ok", reserveUsd: snap.reserveUsd, priceUsd: snap.priceUsd });
    } else if (batchHealthy) {
      checks.push({ horizonH: h, at, status: "missing", reserveUsd: null, priceUsd: null });
    }
    // otherwise: no usable data this time; retry on the next run while the window is open
  }
  return checks.length === rec.checks.length ? null : { ...rec, checks };
}

export type Outcome = "survived" | "collapsed";

export function outcomeAt(rec: PoolRecord, horizonH: number): Outcome | null {
  const c = rec.checks.find((x) => x.horizonH === horizonH && x.status !== "missed");
  if (!c) return null;
  if (c.status === "missing") return "collapsed";
  const ratio = (c.reserveUsd ?? 0) / rec.firstReserveUsd;
  return ratio < COLLAPSE_RATIO ? "collapsed" : "survived";
}

export type GroupStats = { n: number; collapsed: number; sharePct: number | null };

export type CohortSummary = {
  horizonH: number;
  tracked: number;
  since: string | null;
  flagged: GroupStats;
  unflagged: GroupStats;
};

function group(records: PoolRecord[], horizonH: number): GroupStats {
  let n = 0;
  let collapsed = 0;
  for (const r of records) {
    const o = outcomeAt(r, horizonH);
    if (!o) continue;
    n += 1;
    if (o === "collapsed") collapsed += 1;
  }
  return { n, collapsed, sharePct: n > 0 ? (collapsed / n) * 100 : null };
}

export function summarize(records: PoolRecord[], horizonH: number): CohortSummary {
  const since = records.reduce<string | null>(
    (min, r) => (min === null || r.firstSeenAt < min ? r.firstSeenAt : min),
    null,
  );
  return {
    horizonH,
    tracked: records.length,
    since,
    flagged: group(records.filter((r) => r.flagged), horizonH),
    unflagged: group(records.filter((r) => !r.flagged), horizonH),
  };
}

/** Longest horizon with enough flagged pools to judge; otherwise the one-day view. */
export function bestSummary(records: PoolRecord[]): CohortSummary {
  for (const h of [24, 6, 1]) {
    const s = summarize(records, h);
    if (s.flagged.n >= MIN_SAMPLE) return s;
  }
  return summarize(records, 24);
}

export type Verdict = "filling" | "flagged_only" | "flags_worked" | "flags_not_better";

export function verdict(s: CohortSummary): Verdict {
  if (s.flagged.n < MIN_SAMPLE) return "filling";
  if (s.unflagged.n < MIN_SAMPLE) return "flagged_only";
  return (s.flagged.sharePct as number) > (s.unflagged.sharePct as number) + WORKED_MARGIN_POINTS
    ? "flags_worked"
    : "flags_not_better";
}
