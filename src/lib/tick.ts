// One run of the hourly job: record newly seen pools, then re-check the ones whose
// horizon has arrived. Dependencies are injected so this is testable without a network.

import type { Pool } from "./coingecko";
import {
  applySnapshots,
  bestSummary,
  dueHorizons,
  ingestNewPools,
  type PoolRecord,
  type Snapshot,
} from "./cohort";
import type { Store } from "./store";

export type TickDeps = {
  store: Store;
  /** The newest pools (several pages, newest first). */
  fetchNewPools: () => Promise<Pool[]>;
  /** Current data for up to MAX addresses; pools CoinGecko no longer knows are absent. */
  fetchPools: (addresses: string[]) => Promise<Pool[]>;
  now: Date;
  batchSize?: number;
};

export type TickResult = {
  store: Store["kind"];
  tracked: number;
  added: number;
  checked: number;
  batchesFailed: number;
};

export async function runTick(deps: TickDeps): Promise<TickResult> {
  const { store, now } = deps;
  const batchSize = deps.batchSize ?? 50;

  const known = new Map((await store.getPools()).map((p) => [p.address, p]));
  const changed = new Map<string, PoolRecord>();

  // 1. Record pools we have not seen before.
  const added = ingestNewPools(known, await deps.fetchNewPools(), now);
  for (const rec of added) {
    known.set(rec.address, rec);
    changed.set(rec.address, rec);
  }

  // 2. Re-check pools with a check due or a window that has just closed.
  const needsData: string[] = [];
  for (const rec of known.values()) {
    const { due } = dueHorizons(rec, now);
    if (due.length > 0) needsData.push(rec.address);
  }

  let batchesFailed = 0;
  const snaps = new Map<string, Snapshot>();
  const healthy = new Set<string>(); // addresses whose batch returned at least one pool
  for (let i = 0; i < needsData.length; i += batchSize) {
    const batch = needsData.slice(i, i + batchSize);
    try {
      const pools = await deps.fetchPools(batch);
      for (const p of pools) snaps.set(p.address, { reserveUsd: p.reserveUsd, priceUsd: p.priceUsd });
      if (pools.length > 0) batch.forEach((a) => healthy.add(a));
    } catch {
      batchesFailed += 1; // retried on the next run while the window is still open
    }
  }

  let checked = 0;
  for (const rec of known.values()) {
    const updated = applySnapshots(rec, snaps, healthy.has(rec.address), now);
    if (updated) {
      checked += updated.checks.length - rec.checks.length;
      known.set(rec.address, updated);
      changed.set(rec.address, updated);
    }
  }

  if (changed.size > 0) await store.upsertPools([...changed.values()]);
  // Page loads read only this small summary, never the full list of pools.
  if (known.size > 0) await store.putCohortSummary(bestSummary([...known.values()]));

  return {
    store: store.kind,
    tracked: known.size,
    added: added.length,
    checked,
    batchesFailed,
  };
}
