// Builds a broadcast from live CoinGecko data plus the cohort scoreboard.

import { buildBroadcast, type Broadcast } from "./agent";
import { bestSummary } from "./cohort";
import { fetchMarkets, fetchNewPools, fetchSol, fetchTrendingPools } from "./coingecko";
import { getStore, type Store } from "./store";

export type Live = { broadcast: Broadcast; storeKind: Store["kind"] };

export async function getLiveBroadcast(now: Date = new Date()): Promise<Live> {
  const store = getStore();
  const [sol, markets, trending, newPools, pools] = await Promise.all([
    fetchSol(),
    fetchMarkets(),
    fetchTrendingPools(),
    fetchNewPools(),
    // If storage is down we still broadcast; the scoreboard segment is simply left out.
    store.getPools().catch(() => []),
  ]);

  const cohort = pools.length > 0 ? bestSummary(pools) : null;

  const broadcast = buildBroadcast(
    {
      sol: sol.data,
      markets: markets.data,
      trending: trending.data,
      newPools: newPools.data,
      cohort,
      sources: {
        sol: sol.source,
        markets: markets.source,
        trending: trending.source,
        newPools: newPools.source,
        cohort: {
          endpoint: `Booth cohort tracker: ${pools.length} new Solana pools recorded from GET /onchain/networks/solana/new_pools and re-checked with GET /onchain/networks/solana/pools/multi/{addresses}`,
          fetchedAt: now.toISOString(),
        },
      },
    },
    now,
  );
  return { broadcast, storeKind: store.kind };
}
