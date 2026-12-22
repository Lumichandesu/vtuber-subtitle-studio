import type { GlossaryItem } from '../types/schema';
import type { Term } from './engines/types';

/**
 * The streamer's own words: names that must stay as they are and slang with a fixed translation.
 *
 * A word is matched in what was said and replaced before translating, so the engine carries the
 * wanted spelling through ("草" said in Japanese reaches the Thai translation as "55555+").
 * Words that only show up in the finished translation are replaced there too, as before.
 */

export function termsFor(text: string, targets: string[], glossary: GlossaryItem[]): Term[] {
  return glossary
    .filter((g) => g.sourcePattern && g.replacement && targets.includes(g.targetLang) && text.includes(g.sourcePattern))
    .map((g) => ({ source: g.sourcePattern, target: g.targetLang, replacement: g.replacement }))
    // Longest first, so "草草" is not half replaced by "草".
    .sort((a, b) => b.source.length - a.source.length);
}

/** The line to translate for one target. `whole` is true when the glossary already gives the full answer. */
export function applyTerms(text: string, target: string, terms: Term[]): { text: string; whole: boolean } {
  const own = terms.filter((t) => t.target === target);
  const bare = (s: string) => s.replace(/[\s.,!?！？。、〜~]/g, '');
  const exact = own.find((t) => bare(t.source) !== '' && bare(t.source) === bare(text));
  if (exact) return { text: exact.replacement, whole: true };
  let out = text;
  for (const t of own) out = out.replaceAll(t.source, t.replacement);
  return { text: out, whole: false };
}

export function applyToTranslation(text: string, target: string, glossary: GlossaryItem[]): string {
  let out = text;
  for (const g of glossary) {
    if (g.targetLang !== target || !g.sourcePattern || !g.replacement) continue;
    // A replacement that holds its own pattern (GG -> "เล่นดีมาก GG!") must not be applied twice.
    if (g.replacement.includes(g.sourcePattern) && out.includes(g.replacement)) continue;
    out = out.replaceAll(g.sourcePattern, g.replacement);
  }
  return out;
}
