// CoinGecko API client. Server-side only: the key never reaches the browser.
// Every call returns the data plus a `source` (endpoint + fetch time) so each
// number we broadcast can be traced back to the request that produced it.

export type Source = { endpoint: string; fetchedAt: string };
export type CgResult<T> = { data: T; source: Source };

export class MissingKeyError extends Error {}

const DEFAULT_BASE = "https://pro-api.coingecko.com/api/v3";

function config() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    throw new MissingKeyError(
      "COINGECKO_API_KEY is not set. Copy .env.example to .env.local and add your key.",
    );
  }
  return {
    key,
    base: process.env.COINGECKO_API_BASE ?? DEFAULT_BASE,
    header: process.env.COINGECKO_API_KEY_HEADER ?? "x-cg-pro-api-key",
  };
}

async function cg<T>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<CgResult<T>> {
  const { key, base, header } = config();
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]),
  ).toString();
  const endpoint = qs ? `${path}?${qs}` : path;
  const res = await fetch(`${base}${endpoint}`, {
    headers: { accept: "application/json", [header]: key },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status} for ${path}`);
  const data = (await res.json()) as T;
  return { data, source: { endpoint: `GET ${endpoint}`, fetchedAt: new Date().toISOString() } };
}

const num = (v: unknown): number | null => {
  const x = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(x) ? x : null;
};

// ---- Normalised shapes the agent works with ----

export type SolPrice = { usd: number; change24hPct: number | null };

export type MarketCoin = {
  id: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
  change1hPct: number | null;
};

export type Pool = {
  address: string;
  name: string;
  priceUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  createdAt: string | null;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export function parseSol(json: unknown): SolPrice | null {
  const s = obj(obj(json).solana);
  const usd = num(s.usd);
  return usd === null ? null : { usd, change24hPct: num(s.usd_24h_change) };
}

export function parseMarkets(json: unknown): MarketCoin[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((raw) => {
    const c = obj(raw);
    if (typeof c.id !== "string" || typeof c.name !== "string") return [];
    return [
      {
        id: c.id,
        symbol: typeof c.symbol === "string" ? c.symbol.toUpperCase() : c.id,
        name: c.name,
        priceUsd: num(c.current_price),
        volume24hUsd: num(c.total_volume),
        change24hPct: num(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h),
        change1hPct: num(c.price_change_percentage_1h_in_currency),
      },
    ];
  });
}

export function parsePools(json: unknown): Pool[] {
  const list = obj(json).data;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    const a = obj(obj(raw).attributes);
    if (typeof a.address !== "string" || typeof a.name !== "string") return [];
    const change = obj(a.price_change_percentage);
    return [
      {
        address: a.address,
        name: a.name,
        priceUsd: num(a.base_token_price_usd),
        reserveUsd: num(a.reserve_in_usd),
        volume24hUsd: num(obj(a.volume_usd).h24),
        change1hPct: num(change.h1),
        change24hPct: num(change.h24),
        createdAt: typeof a.pool_created_at === "string" ? a.pool_created_at : null,
      },
    ];
  });
}

// ---- Endpoints ----

export async function fetchSol() {
  const r = await cg<unknown>("/simple/price", {
    ids: "solana",
    vs_currencies: "usd",
    include_24hr_change: true,
  });
  return { data: parseSol(r.data), source: r.source };
}

export async function fetchMarkets() {
  const r = await cg<unknown>("/coins/markets", {
    vs_currency: "usd",
    category: "solana-ecosystem",
    order: "volume_desc",
    per_page: 50,
    page: 1,
    price_change_percentage: "1h,24h",
  });
  return { data: parseMarkets(r.data), source: r.source };
}

export async function fetchTrendingPools() {
  const r = await cg<unknown>("/onchain/networks/solana/trending_pools", { page: 1 });
  return { data: parsePools(r.data), source: r.source };
}

export async function fetchNewPools(page = 1) {
  const r = await cg<unknown>("/onchain/networks/solana/new_pools", { page });
  return { data: parsePools(r.data), source: r.source };
}

/** Max addresses per request on the Analyst plan (per the CoinGecko docs). */
export const MAX_POOLS_PER_REQUEST = 50;

/**
 * Current data for specific pools. Pools CoinGecko no longer knows are simply
 * absent from the response, so the caller decides what "absent" means.
 */
export async function fetchPoolsByAddress(addresses: string[]) {
  if (addresses.length === 0) return { data: [] as Pool[], source: null };
  const r = await cg<unknown>(
    `/onchain/networks/solana/pools/multi/${addresses.slice(0, MAX_POOLS_PER_REQUEST).join(",")}`,
  );
  return { data: parsePools(r.data), source: r.source };
}
