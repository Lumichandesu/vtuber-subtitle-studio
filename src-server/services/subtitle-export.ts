import type { SubtitlePayload } from '../types/schema';

/** The shortest time a cue stays up when the next line does not start sooner. */
const MIN_CUE_MS = 3000;

interface Cue {
  startMs: number;
  endMs: number;
  lines: string[];
}

/**
 * Turns the session history into timed cues. Only final lines are kept (a line still being
 * spoken would export as a half sentence), cues follow speaking order, and a cue lasts until the
 * line was finished, but never past the start of the next one, so players never show two at once.
 */
export function buildCues(history: SubtitlePayload[]): Cue[] {
  const finals = history.filter((s) => s.isFinal).sort((a, b) => a.timestamp - b.timestamp);
  if (finals.length === 0) return [];
  const base = finals[0].timestamp;
  return finals.map((sub, i) => {
    const startMs = Math.max(0, sub.timestamp - base);
    const next = finals[i + 1];
    const nextStart = next ? Math.max(0, next.timestamp - base) : Infinity;
    const spokenEnd = (sub.endedAt ?? 0) - base;
    const endMs = Math.max(startMs + 1, Math.min(Math.max(startMs + MIN_CUE_MS, spokenEnd), nextStart));
    const lines = [sub.rawText];
    for (const [lang, text] of Object.entries(sub.translations ?? {})) {
      lines.push(`[${lang.toUpperCase()}] ${text}`);
    }
    // A blank line inside a cue ends it early in both formats.
    return { startMs, endMs, lines: lines.map((l) => l.replace(/\r?\n\s*\n/g, '\n').trim()).filter(Boolean) };
  });
}

function stamp(ms: number, fractionSeparator: ',' | '.'): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}${fractionSeparator}${pad(ms % 1000, 3)}`;
}

export function buildSrt(history: SubtitlePayload[]): string {
  return buildCues(history)
    .map((cue, i) => `${i + 1}\n${stamp(cue.startMs, ',')} --> ${stamp(cue.endMs, ',')}\n${cue.lines.join('\n')}\n`)
    .join('\n');
}

/** WebVTT uses a full stop before the milliseconds. Only the timing lines change, never the text. */
export function buildVtt(history: SubtitlePayload[]): string {
  const cues = buildCues(history);
  if (cues.length === 0) return '';
  const body = cues
    .map((cue, i) => `${i + 1}\n${stamp(cue.startMs, '.')} --> ${stamp(cue.endMs, '.')}\n${cue.lines.join('\n')}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}
