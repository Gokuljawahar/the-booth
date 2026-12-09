// Token and pool names come from the open internet, and some are offensive.
// The broadcast is read aloud and posted to X, so we withhold such names.
// This is a best-effort filter, not a guarantee.

// Distinctive substrings only: short common words would block innocent names.
const BLOCKED_SUBSTRINGS = [
  "fuck", "shit", "cunt", "nigg", "fagg", "retard", "rapist", "nazi", "hitler", "bitch",
  "whore", "slut", "penis", "vagina", "pussy", "porn", "tits", "titty", "boobs", "asshole",
  "buttass", "blowjob", "cocksuck", "jihad", "kkk",
];
// Short words are blocked only when they stand alone as a word.
const BLOCKED_WORDS = new Set(["ass", "cum", "dick", "cock", "anal", "sex", "rape"]);

export function isOffensiveName(name: string): boolean {
  const squashed = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (BLOCKED_SUBSTRINGS.some((t) => squashed.includes(t))) return true;
  return name
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((w) => BLOCKED_WORDS.has(w));
}

/** The name to broadcast: the real one, or a neutral label built from the address. */
export function displayName(name: string, address?: string): string {
  if (!isOffensiveName(name)) return name;
  return address && address.length >= 8
    ? `Unnamed pool ${address.slice(0, 4)}...${address.slice(-4)}`
    : "Unnamed token";
}
