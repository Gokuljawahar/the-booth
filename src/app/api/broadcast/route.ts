import { NextResponse } from "next/server";
import {
  MissingKeyError,
  fetchMarkets,
  fetchNewPools,
  fetchSol,
  fetchTrendingPools,
} from "@/lib/coingecko";
import { buildBroadcast, type Broadcast } from "@/lib/agent";

// Cache for 60s so many viewers share one set of upstream calls (API rate limits).
const TTL_MS = 60_000;
let cache: { at: number; body: Broadcast } | null = null;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) return NextResponse.json(cache.body);

  try {
    const [sol, markets, trending, newPools] = await Promise.all([
      fetchSol(),
      fetchMarkets(),
      fetchTrendingPools(),
      fetchNewPools(),
    ]);
    const body = buildBroadcast({
      sol: sol.data,
      markets: markets.data,
      trending: trending.data,
      newPools: newPools.data,
      sources: {
        sol: sol.source,
        markets: markets.source,
        trending: trending.source,
        newPools: newPools.source,
      },
    });
    cache = { at: Date.now(), body };
    return NextResponse.json(body);
  } catch (e) {
    // Never fabricate data: if CoinGecko can't be reached, say so.
    if (e instanceof MissingKeyError) {
      return NextResponse.json({ error: e.message }, { status: 500 });
    }
    console.error("broadcast failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "CoinGecko data is unavailable right now." }, { status: 502 });
  }
}
