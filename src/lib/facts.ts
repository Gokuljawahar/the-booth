// Every number the broadcast says is registered here with the source it came
// from. Scripts are written as templates containing {fN} tokens, never raw
// digits, so a number cannot reach the audience without a traceable origin.

// "pct" is a signed change (+4.2%); "share" is a proportion of a group (60%).
export type FactKind = "usd" | "price" | "pct" | "share" | "count" | "hours";

export type Fact = {
  id: string; // e.g. "f3"
  label: string;
  value: number;
  display: string;
  sourceKey: string;
};

export function formatUsd(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${v.toFixed(2)}`;
  if (abs === 0) return "$0";
  return `$${v.toPrecision(3)}`;
}

/** A unit price: never compacted to "$3.9K", always digits with separators. */
export function formatPrice(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1) return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (abs === 0) return "$0";
  return `$${v.toPrecision(3)}`;
}

export function formatPct(v: number): string {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return "0.0%"; // also avoids "-0.0%"
  const body = Math.abs(r).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${r > 0 ? "+" : "-"}${body}%`;
}

export class FactBook {
  facts: Fact[] = [];

  add(label: string, value: number, kind: FactKind, sourceKey: string): string {
    const id = `f${this.facts.length + 1}`;
    const display =
      kind === "usd"
        ? formatUsd(value)
        : kind === "price"
          ? formatPrice(value)
          : kind === "pct"
            ? formatPct(value)
            : kind === "share"
              ? `${Math.round(value)}%`
              : kind === "hours"
                ? `${Math.max(0, Math.round(value))}h`
                : String(Math.round(value));
    this.facts.push({ id, label, value, display, sourceKey });
    return `{${id}}`;
  }

  /** Drop facts that no surviving segment references. */
  keepOnly(ids: Set<string>) {
    this.facts = this.facts.filter((f) => ids.has(f.id));
  }
}

export const TOKEN_RE = /\{(f\d+)\}/g;

export function tokenIds(template: string): string[] {
  return [...template.matchAll(TOKEN_RE)].map((m) => m[1]);
}

/** Names from the API are inserted as text; strip braces so they can't forge a token. */
export function safeName(s: string): string {
  return s.replace(/[{}]/g, "").trim();
}

/**
 * Grounding check: after removing known entity names and {fN} tokens, a script
 * must contain no digits. Returns the offending leftover text, or null if clean.
 */
export function findUngrounded(template: string, entities: string[]): string | null {
  let rest = template.replace(TOKEN_RE, "");
  for (const e of entities.sort((a, b) => b.length - a.length)) {
    if (e) rest = rest.split(e).join("");
  }
  const m = rest.match(/\d+[\d.,]*/);
  return m ? m[0] : null;
}
