import { Database } from 'bun:sqlite';
import fs from 'fs';
import path from 'path';

/**
 * Translations kept on disk in SQLite, so a phrase translated in an earlier stream is shown at
 * once after a restart instead of asking the translation service again.
 *
 * - Lives next to the settings file (`vtuber_translation_cache.sqlite`), or at
 *   `VSS_CACHE_PATH`. `VSS_CACHE_MB` caps its size (256 MB by default, `0` turns it off).
 * - New entries are written in one batch a second later, so a live caption never waits for the
 *   disk to save. A batch writes at most FLUSH_MAX entries at a time and leaves the rest for the
 *   next tick, so a big batch never holds up captions.
 * - Reading an entry writes nothing: when it was last used is noted in memory and saved with the
 *   next batch (or within a minute), so a hit costs one lookup and no disk write.
 * - The size check runs a little after start, not while the server is opening.
 * - When the file is over the cap, the entries used longest ago are dropped and the space is
 *   handed back to the disk.
 * - Any disk error turns the cache off for the rest of the run; translation goes on as before.
 */

export interface StoredTranslation {
  translations: Record<string, string>;
  romaji?: string;
}

const DEFAULT_MB = 256;
const FLUSH_MS = 1000;
/** The size is checked after this many saved entries. */
const CHECK_EVERY = 256;
const TRIM_TO = 0.9;
/** Most entries dropped in one statement, so one trim never holds the file for long. */
const TRIM_BATCH = 5000;
/** Most entries one flush writes before giving the event loop back. */
const FLUSH_MAX = 2000;
/** Hits are saved at least this often even when nothing new is translated. */
const TOUCH_FLUSH_MS = 60_000;
/** Hits noted before they are saved early. */
const TOUCH_MAX = 4096;
/** The first size check waits this long, so it never slows the start. */
const FIRST_TRIM_MS = 15_000;

export function cacheConfigFromEnv(configFilePath: string): { file: string; maxBytes: number } | null {
  const raw = process.env.VSS_CACHE_MB?.trim();
  let mb = DEFAULT_MB;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) mb = parsed;
    else console.warn(`[Cache] VSS_CACHE_MB=${JSON.stringify(raw)} is not a number; using ${DEFAULT_MB}`);
  }
  if (mb === 0) return null;
  const file = path.resolve(
    process.env.VSS_CACHE_PATH?.trim() || path.join(path.dirname(configFilePath), 'vtuber_translation_cache.sqlite'),
  );
  return { file, maxBytes: Math.floor(mb * 1024 * 1024) };
}

export class TranslationDiskCache {
  private db: Database | null;
  private readonly maxBytes: number;
  private pending = new Map<string, StoredTranslation>();
  /** Keys read since the last save, with when. */
  private touched = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private touchTimer: ReturnType<typeof setTimeout> | null = null;
  private trimTimer: ReturnType<typeof setTimeout> | null = null;
  private written = 0;
  private getStmt;
  private touchStmt;
  private putStmt;

  constructor(file: string, maxBytes: number) {
    this.maxBytes = maxBytes;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file, { create: true });
    // auto_vacuum only takes effect before the first table exists; it lets dropped entries give
    // their space back to the disk.
    db.exec('PRAGMA auto_vacuum = INCREMENTAL');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA busy_timeout = 1000');
    db.exec(`CREATE TABLE IF NOT EXISTS translations (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      used_at INTEGER NOT NULL
    ) WITHOUT ROWID`);
    db.exec('CREATE INDEX IF NOT EXISTS idx_translations_used ON translations(used_at)');
    this.db = db;
    this.getStmt = db.query<{ value: string }, [string]>('SELECT value FROM translations WHERE key = ?');
    this.touchStmt = db.query('UPDATE translations SET used_at = max(used_at, ?) WHERE key = ?');
    this.putStmt = db.query('INSERT OR REPLACE INTO translations (key, value, used_at) VALUES (?, ?, ?)');
    this.trimTimer = setTimeout(() => {
      this.trimTimer = null;
      this.trim();
    }, FIRST_TRIM_MS);
    (this.trimTimer as any).unref?.();
  }

  private schedule(ms: number) {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(false), ms);
    // A pending save never keeps the process alive on its own.
    (this.timer as any).unref?.();
  }

  private fail(what: string, err: unknown) {
    console.warn(`[Cache] Could not ${what}; the translation cache is off until restart:`, err);
    try {
      this.db?.close();
    } catch {}
    this.db = null;
    this.pending.clear();
    this.touched.clear();
  }

  get enabled(): boolean {
    return this.db !== null;
  }

  /** The stored translation, from the unsaved batch or the file. Notes it as used; writes nothing. */
  get(key: string): StoredTranslation | undefined {
    const queued = this.pending.get(key);
    if (queued) return queued;
    if (!this.db) return undefined;
    try {
      const row = this.getStmt.get(key);
      if (!row) return undefined;
      this.touched.set(key, Date.now());
      if (this.touched.size >= TOUCH_MAX) this.schedule(0);
      else if (!this.touchTimer) {
        this.touchTimer = setTimeout(() => {
          this.touchTimer = null;
          this.schedule(0);
        }, TOUCH_FLUSH_MS);
        (this.touchTimer as any).unref?.();
      }
      return JSON.parse(row.value) as StoredTranslation;
    } catch (err) {
      this.fail('read', err);
      return undefined;
    }
  }

  /** Queues an entry; the batch is written a second later. */
  set(key: string, value: StoredTranslation) {
    if (!this.db) return;
    this.pending.set(key, value);
    this.touched.delete(key);
    this.schedule(FLUSH_MS);
  }

  /**
   * Writes queued entries and noted hits in one transaction. With `all` false (the timer), at most
   * FLUSH_MAX entries are written and the rest go on the next tick.
   */
  flush(all = true) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.touchTimer) clearTimeout(this.touchTimer);
    this.touchTimer = null;
    if (!this.db || (this.pending.size === 0 && this.touched.size === 0)) return;
    const take = <V>(map: Map<string, V>, max: number): [string, V][] => {
      const out: [string, V][] = [];
      for (const entry of map) {
        if (out.length >= max) break;
        out.push(entry);
      }
      for (const [key] of out) map.delete(key);
      return out;
    };
    const entries = take(this.pending, all ? Infinity : FLUSH_MAX);
    const touches = take(this.touched, all ? Infinity : Math.max(0, FLUSH_MAX - entries.length));
    const now = Date.now();
    try {
      this.db.transaction(() => {
        for (const [key, value] of entries) this.putStmt.run(key, JSON.stringify(value), now);
        for (const [key, at] of touches) this.touchStmt.run(at, key);
      })();
    } catch (err) {
      return this.fail('save translations', err);
    }
    if (this.pending.size > 0 || this.touched.size > 0) this.schedule(0);
    const before = this.written;
    this.written += entries.length;
    if (Math.floor(before / CHECK_EVERY) !== Math.floor(this.written / CHECK_EVERY)) this.trim();
  }

  count(): number {
    if (!this.db) return 0;
    return this.db.query<{ n: number }, []>('SELECT count(*) AS n FROM translations').get()?.n ?? 0;
  }

  /** Bytes the entries take up, leaving out freed pages not yet handed back. */
  usedBytes(): number {
    if (!this.db) return 0;
    const pragma = (p: string) => Number(Object.values(this.db!.query(`PRAGMA ${p}`).get() as object)[0]);
    return (pragma('page_count') - pragma('freelist_count')) * pragma('page_size');
  }

  /** Drops the entries used longest ago until the file is under the cap, then hands space back. */
  trim() {
    if (!this.db) return;
    // Hits not yet saved still count, so a phrase in use is never the one dropped.
    if (this.touched.size > 0) this.flush();
    try {
      const target = this.maxBytes * TRIM_TO;
      let dropped = 0;
      for (;;) {
        const used = this.usedBytes();
        if (!(used > this.maxBytes || (dropped > 0 && used > target))) break;
        // Drop about the share of entries that is over the target, so a small cap is not emptied.
        const share = (used - target) / used;
        const batch = Math.min(TRIM_BATCH, Math.max(1, Math.ceil(this.count() * share)));
        const changes = this.db
          .query('DELETE FROM translations WHERE key IN (SELECT key FROM translations ORDER BY used_at LIMIT ?)')
          .run(batch).changes;
        if (changes === 0) break;
        dropped += changes;
      }
      this.db.exec('PRAGMA incremental_vacuum');
      if (dropped > 0) console.log(`[Cache] Dropped ${dropped} translations used longest ago to stay under the size cap.`);
    } catch (err) {
      this.fail('trim the file', err);
    }
  }

  close() {
    if (this.trimTimer) clearTimeout(this.trimTimer);
    this.trimTimer = null;
    this.flush();
    try {
      this.db?.close();
    } catch {}
    this.db = null;
  }
}

/** Opens the cache, or returns null when it is turned off or the file cannot be used. */
export function openTranslationCache(configFilePath: string): TranslationDiskCache | null {
  const config = cacheConfigFromEnv(configFilePath);
  if (!config) return null;
  try {
    return new TranslationDiskCache(config.file, config.maxBytes);
  } catch (err) {
    console.warn(`[Cache] Translation cache is off: could not open ${config.file}:`, err);
    return null;
  }
}
