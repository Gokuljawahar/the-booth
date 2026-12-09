// Turns an episode into a ready-to-post X thread. The scoreboard finding leads,
// because it is the part nobody else can publish.

import { plainText, type Broadcast } from "./agent";

export const TWEET_MAX = 280;

/** Fit text into one post: cut at a sentence end if possible, else at a word. */
export function fit(text: string, max: number = TWEET_MAX): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  if (end > max * 0.5) return cut.slice(0, end + 1);
  return `${cut.replace(/\s+\S*$/, "")}…`;
}

export function buildThread(b: Broadcast, episodeUrl: string | null): string[] {
  const idx = b.segments.map((_, i) => i);
  const lead = b.segments.findIndex((s) => s.kind === "finding");
  const order = lead >= 0 ? [lead, ...idx.filter((i) => i !== lead)] : idx;
  const tweets = order.map((i) => fit(plainText(b.segments[i].template, b.facts)));
  tweets.push(
    fit(
      episodeUrl
        ? `Data by CoinGecko API. Every figure traces to its source request in the full episode: ${episodeUrl}`
        : "Data by CoinGecko API. Every figure traces to its source request in the full episode on The Booth.",
    ),
  );
  return tweets;
}
