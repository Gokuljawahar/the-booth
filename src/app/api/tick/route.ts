import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { MissingKeyError, fetchNewPools, fetchPoolsByAddress } from "@/lib/coingecko";
import { getLiveBroadcast } from "@/lib/live";
import { getStore } from "@/lib/store";
import { runTick } from "@/lib/tick";

// Called hourly by the GitHub Actions workflow in .github/workflows/tick.yml.
// It records new pools, re-checks due ones, and saves today's episode snapshot.

const NEW_POOL_PAGES = 3; // newest ~60 pools per run

function authorize(req: Request): "ok" | "denied" | "unconfigured" {
  const secret = process.env.CRON_SECRET;
  if (!secret) return "unconfigured";
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected) ? "ok" : "denied";
}

export async function GET(req: Request) {
  const auth = authorize(req);
  if (auth === "unconfigured") {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  if (auth === "denied") return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const now = new Date();
  const store = getStore();
  try {
    const result = await runTick({
      store,
      now,
      fetchNewPools: async () => {
        const all = [];
        for (let page = 1; page <= NEW_POOL_PAGES; page++) all.push(...(await fetchNewPools(page)).data);
        return all;
      },
      fetchPools: async (addresses) => (await fetchPoolsByAddress(addresses)).data,
    });

    // Snapshot today's episode; the last snapshot of a UTC day is that day's final episode.
    const date = now.toISOString().slice(0, 10);
    const { broadcast } = await getLiveBroadcast(now);
    await store.putEpisode(date, broadcast);

    return NextResponse.json({ ok: true, date, ...result });
  } catch (e) {
    if (e instanceof MissingKeyError) return NextResponse.json({ error: e.message }, { status: 500 });
    console.error("tick failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Tick failed." }, { status: 502 });
  }
}
