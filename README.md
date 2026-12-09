# The Booth

A live broadcast of Solana markets, run by an editorial agent. It reads CoinGecko data, decides which stories are worth airing, flags risky ones, and writes the script. **Every number in the script is traceable**: hover any highlighted figure to see the exact CoinGecko request and time it came from.

Built for the Long Tail hackathon (CoinGecko API x Superteam), AI Agents track.

> Demo video: _add link here_ · Live app: _add link here_

## What the agent does

Each refresh (every 60 seconds) the agent:

1. **Gathers** SOL price, Solana-ecosystem coins by volume, trending Solana pools and brand-new Solana pools from CoinGecko.
2. **Decides** what airs, with written reasons:
   - Movers: the biggest 24-hour moves, but only coins with real volume. Thin-volume spikes are skipped.
   - Trending pools: only pools with enough liquidity to be worth mentioning.
   - New pools: reported plainly, or flagged **high risk** when liquidity is thin.
3. **Writes** the script from templates where numbers are `{fN}` tokens bound to a source, never raw digits.
4. **Checks itself**: any line containing a number with no source is dropped and logged, rather than aired.

The UI shows the broadcast, an "Editor's rundown" (aired / skipped / flagged / dropped, with reasons) and the full list of source requests. A **Listen** button reads the broadcast aloud using the browser's built-in speech.

The agent is deliberately rule-based, so its output is reproducible and judges can verify it. The thresholds are in `src/lib/agent.ts`.

## How Coingecko API is used

CoinGecko is the only data source. Requests are server-side (`src/lib/coingecko.ts`):

| Purpose | Endpoint |
| --- | --- |
| SOL price and 24h change | `/simple/price` |
| Solana-ecosystem movers | `/coins/markets?category=solana-ecosystem` |
| Trending Solana pools | `/onchain/networks/solana/trending_pools` |
| New Solana pools | `/onchain/networks/solana/new_pools` |

Results are cached for 60 seconds so many viewers share one set of calls. If CoinGecko is unreachable or the key is missing, the app says so and shows nothing. It never fills in made-up data.

Market data is attributed to the [CoinGecko API](https://www.coingecko.com/en/api) in the page footer.

## How Solana is used

The broadcast is built from Solana on-chain data: live pool liquidity, volume and price changes for Solana DEX pools, and newly created pools, all via CoinGecko's on-chain endpoints. The agent's risk flags (thin liquidity on new pools) come from that on-chain pool data.

## Setup

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # then put your CoinGecko API key in .env.local
npm run dev                  # http://localhost:3000
```

`.env.local` is git-ignored. The key stays on the server and is never sent to the browser.

Other scripts: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Project layout

- `src/lib/coingecko.ts`: API client and defensive parsers
- `src/lib/facts.ts`: fact registry and the grounding check
- `src/lib/agent.ts`: story selection, risk flags, script writing
- `src/lib/agent.test.ts`: tests (test fixtures are invented values, used only in tests)
- `src/app/api/broadcast/route.ts`: the API route
- `src/app/page.tsx`: the live broadcast UI

## Screenshots

_Add 2 to 4 screenshots or GIFs here._

## Built during the hackathon

This project was built from scratch during the hackathon window.

## Disclaimer

For information only. Not financial advice.
