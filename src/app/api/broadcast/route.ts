import { NextResponse } from "next/server";
import { MissingKeyError } from "@/lib/coingecko";
import { getLiveBroadcast, type Live } from "@/lib/live";

// Cache for 60s so many viewers share one set of upstream calls (API rate limits).
const TTL_MS = 60_000;
let cache: { at: number; body: Live["broadcast"] & { storeKind: Live["storeKind"] } } | null = null;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) return NextResponse.json(cache.body);

  try {
    const { broadcast, storeKind } = await getLiveBroadcast();
    const body = { ...broadcast, storeKind };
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
