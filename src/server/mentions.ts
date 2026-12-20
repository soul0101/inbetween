/**
 * Where cast members are named in a scene's line. Pure (no server imports), so the interface can
 * use it too, through ./project.
 */
import type { CastItem, Mention } from "@/studio/contract";

/** Finds each phrase in the line (case-insensitive, whole words, no overlaps). */
export function locateMentions(line: string, wanted: { castId: string; phrase: string }[], known: Set<string>): Mention[] {
  const lower = line.toLowerCase();
  const out: Mention[] = [];
  const free = (s: number, e: number) => out.every((m) => e <= m.start || s >= m.end);
  for (const w of wanted) {
    if (!known.has(w.castId)) continue;
    const phrase = w.phrase.trim().toLowerCase();
    if (!phrase) continue;
    let from = 0;
    for (;;) {
      const i = lower.indexOf(phrase, from);
      if (i < 0) break;
      const end = i + phrase.length;
      const wordStart = i === 0 || !/\w/.test(lower[i - 1]);
      const wordEnd = end === lower.length || !/\w/.test(lower[end]);
      if (wordStart && wordEnd && free(i, end)) {
        out.push({ castId: w.castId, start: i, end });
        break;
      }
      from = i + 1;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Ways a line may name a prop: its name, without the article, and its head noun. */
export function propPhrases(name: string): string[] {
  const n = name.toLowerCase().replace(/^(the|a|an|her|his|their)\s+/, "").trim();
  const head = n.split(/\s+/).pop() ?? n;
  return [...new Set([n, head.length > 3 ? head : n, head.endsWith("s") ? head.slice(0, -1) : `${head}s`])];
}

/** Ways a line may name any cast item: a prop by its head noun too; others by name without the article. */
export function namePhrases(item: Pick<CastItem, "name" | "kind">): string[] {
  if (item.kind === "prop" || item.kind === "import") return propPhrases(item.name);
  const n = item.name.toLowerCase().replace(/^(the|a|an)\s+/, "").trim();
  return [...new Set([n, item.name.toLowerCase().trim()])];
}

/**
 * The mentions of a line, re-derived after it changed: phrases the old line used for each cast member
 * ("She" for Rosa) first, then every cast name (places too, as the breakdown marks them).
 */
export function deriveMentions(line: string, cast: Pick<CastItem, "id" | "name" | "kind">[], hints: { castId: string; phrase: string }[] = []): Mention[] {
  const known = new Set(cast.map((c) => c.id));
  const wanted = [...hints, ...cast.flatMap((c) => namePhrases(c).map((phrase) => ({ castId: c.id, phrase })))];
  // One mention per cast member: the first phrase that is found wins.
  const found: Mention[] = [];
  for (const w of wanted) {
    if (found.some((m) => m.castId === w.castId)) continue;
    const [m] = locateMentions(line, [w], known).filter((x) => found.every((f) => x.end <= f.start || x.start >= f.end));
    if (m) found.push(m);
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The phrases a line uses for its mentions, to carry over to the line that replaces it. */
export function mentionHints(line: string, mentions: Mention[]): { castId: string; phrase: string }[] {
  return mentions.map((m) => ({ castId: m.castId, phrase: line.slice(m.start, m.end) })).filter((h) => h.phrase.trim());
}
