# The Booth

A daily Solana market broadcast that **keeps score on itself**. The Booth reads CoinGecko data, decides which stories are worth airing, flags risky new pools, and writes the script. Then it does the part nobody else does: it tracks every pool it flagged and reports, every episode, whether those flags held up, even when they didn't.

Built for the Long Tail hackathon (CoinGecko API x Superteam), **Analytics, Data & Media** track.

> Demo video: _add link here_ · Live app: _add link here_

## The idea

Most crypto dashboards show numbers. The Booth shows what the numbers mean, and checks its own work.

Right after the market open, each episode reports a scoreboard line in this form (placeholders shown here; the real numbers appear only in the live app, computed from tracked pools):

> Of the N new pools we flagged as high risk, X (P%) lost at least half their liquidity within a day. Of the M we did not flag, Y (Q%) did.

The wording adapts to the data. If a day of tracking is not available yet, it uses the longest shorter window with enough pools (six hours or an hour) and says which. Until at least 5 flagged pools have been tracked, it says there are too few to judge. If fewer than 5 unflagged pools exist, it reports only the flagged group.

That finding is The Booth's own dataset: every hour it records the newest Solana pools, then re-checks them later. If the flags fail to beat chance, the episode says so. A source that publishes its misses is one you can trust, and a result like this is worth sharing.

## What you get

- **Live broadcast** (`/`): market open, the scoreboard, the day's biggest liquid movers, a trending pool, and a new-pool desk with high-risk flags. A Listen button reads it aloud.
- **Daily episodes** (`/episodes`, `/episode/YYYY-MM-DD`): each UTC day keeps its final snapshot at a permalink.
- **Every number traceable**: hover any highlighted figure to see the CoinGecko request and time it came from.
- **Editor's rundown**: what the agent aired, skipped, flagged or dropped, with reasons.
- **Share kit**: a ready-to-post X thread for each episode, leading with the scoreboard finding.

## How the scoreboard works

1. **Record.** The hourly job fetches the newest Solana pools. For each new pool it stores the liquidity at first sight and whether we would flag it as high risk (liquidity under $25,000).
2. **Re-check.** After one hour, six hours, one day and three days, it fetches the pool again.
3. **Score.** A pool *collapsed* if it lost at least half of its first-seen liquidity. The flags *worked* if flagged pools collapsed more often than unflagged ones by at least 10 percentage points.
4. **Report.** Groups of fewer than 5 pools are never judged; the episode says it is still counting.

Honest limits:

- It is a **sample** of the newest pools each hour, not every launch on Solana.
- It starts counting when the job starts. Early episodes use the shortest horizon with enough data and say which one.
- A pool missing from CoinGecko counts as collapsed only when the same request returned other pools, so an API outage is never scored as a collapse.
- It is a screening aid, not financial advice.

## How the agent writes safely

Scripts are templates where every number is a `{fN}` token bound to a registered fact and its source. A self-check drops any line containing a number it cannot trace (including a digit typed into the wording by mistake), and the drop is logged in the rundown. The tests enforce this for every segment type.

## How Coingecko API is used

CoinGecko is the only data source. Requests are server-side (`src/lib/coingecko.ts`):

| Purpose | Endpoint |
| --- | --- |
| SOL price and 24h change | `/simple/price` |
| Solana-ecosystem movers | `/coins/markets?category=solana-ecosystem` |
| Trending Solana pools | `/onchain/networks/solana/trending_pools` |
| New Solana pools (recorded by the tracker) | `/onchain/networks/solana/new_pools` |
| Re-checking tracked pools | `/onchain/networks/solana/pools/multi/{addresses}` |

Data is attributed as "Data by CoinGecko API" on every page. If CoinGecko is unreachable or the key is missing, the app says so and shows nothing. It never fills in made-up data.

## How Solana is used

The scoreboard is built on Solana on-chain data: live liquidity, volume and price for Solana DEX pools, tracked from the moment each pool is first seen. The broadcast's risk flags and its self-assessment both come from that on-chain pool data.

## Setup

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # add your CoinGecko API key
npm run dev                  # http://localhost:3000
```

`.env.local` is git-ignored. The CoinGecko key stays on the server and is never sent to the browser.

### Turning on the scoreboard (storage and the hourly job)

Without storage the live broadcast still works, but history is not saved, so there is no scoreboard.

1. Create a free **Upstash Redis** database (or add the Upstash integration in Vercel). Put `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in `.env.local` and in your host's environment variables. Vercel's integration sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which also work.
2. Generate a secret (`openssl rand -hex 32`) and set it as `CRON_SECRET` on your host.
3. In the GitHub repo, add an Actions **secret** `CRON_SECRET` (same value) and an Actions **variable** `SITE_URL` (your deployed URL).
4. The workflow in `.github/workflows/tick.yml` then calls `/api/tick` every hour. You can also run it by hand from the Actions tab.

`/api/tick` rejects any request without the secret.

### Docker

```bash
docker compose up --build   # http://localhost:3000
```

Secrets come from .env.local at run time and are never copied into the image (.dockerignore excludes .env*). Set NEXT_PUBLIC_SITE_URL in your shell before building if the share links need your public URL, because that value is baked in at build time.

Other scripts: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Project layout

- `src/lib/coingecko.ts`: API client and defensive parsers
- `src/lib/facts.ts`: fact registry and the grounding check
- `src/lib/agent.ts`: story selection, risk flags, scoreboard segment, script writing
- `src/lib/cohort.ts`: the cohort tracker (record, re-check, score, verdict)
- `src/lib/tick.ts`: one run of the hourly job
- `src/lib/store.ts`: Upstash Redis storage, with an in-memory fallback for local development
- `src/lib/live.ts`: builds a broadcast from live data plus the scoreboard
- `src/lib/share.ts`: X thread builder
- `src/app/api/broadcast`, `src/app/api/tick`: API routes
- `src/app/page.tsx`, `src/app/episodes`, `src/app/episode/[date]`: the UI
- `src/lib/*.test.ts`: tests (fixtures are invented values, used only in tests)

## Screenshots

_Add 2 to 4 screenshots or GIFs here._

## Built during the hackathon

This project was built from scratch during the hackathon window (from 1 December 2026).

## Disclaimer

For information only. Not financial advice.
