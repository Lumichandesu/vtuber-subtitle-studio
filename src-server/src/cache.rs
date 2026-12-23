//! Translations kept on disk in SQLite, so a phrase translated in an earlier stream is shown at once
//! after a restart instead of asking the translation service again.
//!
//! - Lives next to the settings file (`vtuber_translation_cache.sqlite`), or at `VSS_CACHE_PATH`.
//!   `VSS_CACHE_MB` caps its size (256 MB by default, `0` turns it off).
//! - New entries are written in one batch a second later, so a live caption never waits for the disk.
//! - Reading an entry writes nothing: when it was last used is noted in memory and saved with the
//!   next batch, or within a minute.
//! - When the file is over the cap, the entries used longest ago are dropped and the space is handed
//!   back to the disk.
//! - Any disk error turns the cache off for the rest of the run; translation goes on as before.
use crate::util::{log, now_ms};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const DEFAULT_MB: f64 = 256.0;
const FLUSH: Duration = Duration::from_secs(1);
/// Hits are saved at least this often even when nothing new is translated.
const FLUSH_HITS: Duration = Duration::from_secs(60);
/// The first size check waits this long, so it never slows the start.
pub const FIRST_TRIM: Duration = Duration::from_secs(15);
/// The size is checked after this many saved entries.
const CHECK_EVERY: usize = 256;
const TRIM_TO: f64 = 0.9;
/// Most entries dropped in one statement, so one trim never holds the file for long.
const TRIM_BATCH: i64 = 5000;
/// Most entries one timed save writes, so a caption never waits long for the file.
const FLUSH_MAX: usize = 2000;

pub fn place(config_path: &Path, own_path: Option<&str>, size_mb: Option<&str>) -> Option<(PathBuf, u64)> {
    let mb = match size_mb.map(str::trim).filter(|s| !s.is_empty()) {
        None => DEFAULT_MB,
        Some(raw) => raw.parse::<f64>().ok().filter(|n| n.is_finite() && *n >= 0.0).unwrap_or_else(|| {
            log(&format!("[Cache] VSS_CACHE_MB={raw:?} is not a number; using {DEFAULT_MB}"));
            DEFAULT_MB
        }),
    };
    if mb == 0.0 {
        return None;
    }
    let file = match own_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => p.into(),
        None => config_path.with_file_name("vtuber_translation_cache.sqlite"),
    };
    Some((file, (mb * 1048576.0) as u64))
}

pub struct DiskCache {
    db: Option<Connection>,
    max_bytes: u64,
    pending: HashMap<String, String>,
    /// Keys read since the last save, with when.
    touched: HashMap<String, i64>,
    written: usize,
    /// A save is already on its way.
    due: bool,
}

/// How long to wait before calling `flush_some`; none when a save is already on its way.
pub type SaveIn = Option<Duration>;

impl DiskCache {
    pub fn open(file: &Path, max_bytes: u64) -> rusqlite::Result<Self> {
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let db = Connection::open(file)?;
        // auto_vacuum only takes effect before the first table exists; it lets dropped entries give
        // their space back to the disk.
        db.execute_batch(
            "PRAGMA auto_vacuum = INCREMENTAL;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 1000;
             PRAGMA cache_size = -512;
             CREATE TABLE IF NOT EXISTS translations (key TEXT PRIMARY KEY, value TEXT NOT NULL, used_at INTEGER NOT NULL) WITHOUT ROWID;
             CREATE INDEX IF NOT EXISTS idx_translations_used ON translations(used_at);",
        )?;
        Ok(Self { db: Some(db), max_bytes, pending: HashMap::new(), touched: HashMap::new(), written: 0, due: false })
    }

    fn fail(&mut self, what: &str, err: rusqlite::Error) {
        log(&format!("[Cache] Could not {what}; the translation cache is off until restart: {err}"));
        self.db = None;
        self.pending.clear();
        self.touched.clear();
    }

    fn save_in(&mut self, wait: Duration) -> SaveIn {
        (!std::mem::replace(&mut self.due, true)).then_some(wait)
    }

    /// The stored translation, from the unsaved batch or the file.
    pub fn get(&mut self, key: &str) -> (Option<String>, SaveIn) {
        if let Some(text) = self.pending.get(key) {
            return (Some(text.clone()), None);
        }
        let Some(db) = &self.db else { return (None, None) };
        let row = db.prepare_cached("SELECT value FROM translations WHERE key = ?").and_then(|mut q| q.query_row([key], |r| r.get::<_, String>(0)).optional());
        match row {
            Err(err) => {
                self.fail("read", err);
                (None, None)
            }
            Ok(None) => (None, None),
            Ok(Some(value)) => {
                self.touched.insert(key.into(), now_ms());
                let text = serde_json::from_str::<Value>(&value).ok().and_then(|v| v["translations"]["t"].as_str().map(String::from));
                (text, self.save_in(FLUSH_HITS))
            }
        }
    }

    /// Queues an entry; the batch is written a second later.
    pub fn set(&mut self, key: &str, text: &str) -> SaveIn {
        self.db.as_ref()?;
        self.touched.remove(key);
        self.pending.insert(key.into(), text.into());
        // A save of hits may be due only in a minute, so this asks for one of its own.
        self.due = true;
        (self.pending.len() == 1).then_some(FLUSH)
    }

    /// Writes some of what is queued. Says how long to wait for the rest.
    pub fn flush_some(&mut self) -> SaveIn {
        self.due = false;
        self.flush(FLUSH_MAX);
        if self.pending.is_empty() && self.touched.is_empty() { None } else { self.save_in(Duration::ZERO) }
    }

    /// Writes at most `max` queued entries and noted hits in one transaction.
    pub fn flush(&mut self, max: usize) {
        let entries: Vec<(String, String)> = take(&mut self.pending, max);
        let hits: Vec<(String, i64)> = take(&mut self.touched, max.saturating_sub(entries.len()));
        let Some(db) = self.db.as_mut().filter(|_| !entries.is_empty() || !hits.is_empty()) else { return };
        let mut write = || {
            let tx = db.transaction()?;
            let now = now_ms();
            {
                let mut put = tx.prepare_cached("INSERT OR REPLACE INTO translations (key, value, used_at) VALUES (?, ?, ?)")?;
                for (key, text) in &entries {
                    put.execute(params![key, json!({ "translations": { "t": text } }).to_string(), now])?;
                }
                let mut touch = tx.prepare_cached("UPDATE translations SET used_at = max(used_at, ?) WHERE key = ?")?;
                for (key, at) in &hits {
                    touch.execute(params![at, key])?;
                }
            }
            tx.commit()
        };
        if let Err(err) = write() {
            return self.fail("save translations", err);
        }
        let before = self.written / CHECK_EVERY;
        self.written += entries.len();
        if before != self.written / CHECK_EVERY {
            self.trim();
        }
    }

    fn count(db: &Connection) -> rusqlite::Result<i64> {
        db.query_row("SELECT count(*) FROM translations", [], |r| r.get(0))
    }

    /// Bytes the entries take up, leaving out freed pages not yet handed back.
    fn used(db: &Connection) -> rusqlite::Result<u64> {
        let pragma = |name: &str| db.query_row(&format!("PRAGMA {name}"), [], |r| r.get::<_, i64>(0));
        Ok(((pragma("page_count")? - pragma("freelist_count")?) * pragma("page_size")?) as u64)
    }

    /// Drops the entries used longest ago until the file is under the cap, then hands space back.
    pub fn trim(&mut self) {
        // Hits not yet saved still count, so a phrase in use is never the one dropped.
        if !self.touched.is_empty() {
            self.flush(usize::MAX);
        }
        let Some(db) = &self.db else { return };
        let max = self.max_bytes as f64;
        let work = || -> rusqlite::Result<usize> {
            let mut dropped = 0;
            loop {
                let used = Self::used(db)? as f64;
                if !(used > max || (dropped > 0 && used > max * TRIM_TO)) {
                    break;
                }
                // Drop about the share of entries that is over the target, so a small cap is not emptied.
                let share = (used - max * TRIM_TO) / used;
                let batch = ((Self::count(db)? as f64 * share).ceil() as i64).clamp(1, TRIM_BATCH);
                let n = db.execute("DELETE FROM translations WHERE key IN (SELECT key FROM translations ORDER BY used_at LIMIT ?)", [batch])?;
                if n == 0 {
                    break;
                }
                dropped += n;
            }
            if dropped > 0 {
                // Gives back one page for each step, so it has to be run to its end.
                let mut hand_back = db.prepare_cached("PRAGMA incremental_vacuum")?;
                let mut steps = hand_back.query([])?;
                while steps.next()?.is_some() {}
            }
            Ok(dropped)
        };
        match work() {
            Ok(0) => {}
            Ok(n) => log(&format!("[Cache] Dropped {n} translations used longest ago to stay under the size cap.")),
            Err(err) => self.fail("trim the file", err),
        }
    }
}

impl Drop for DiskCache {
    fn drop(&mut self) {
        self.flush(usize::MAX);
    }
}

fn take<V>(map: &mut HashMap<String, V>, max: usize) -> Vec<(String, V)> {
    if map.len() <= max {
        return map.drain().collect();
    }
    let keys: Vec<String> = map.keys().take(max).cloned().collect();
    keys.into_iter().filter_map(|k| map.remove_entry(&k)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const BIG: u64 = 1 << 30;
    fn file(name: &str) -> PathBuf {
        crate::testing::temp_dir(name).join("cache.sqlite")
    }
    fn text(c: &mut DiskCache, key: &str) -> Option<String> {
        c.get(key).0
    }

    #[test]
    fn lives_next_to_the_settings_and_can_be_turned_off() {
        let config = Path::new("/some/dir/vtuber_config.json");
        assert_eq!(place(config, None, None), Some(("/some/dir/vtuber_translation_cache.sqlite".into(), 256 << 20)));
        assert_eq!(place(config, Some("/x.sqlite"), Some("0.5")), Some(("/x.sqlite".into(), 512 << 10)));
        assert_eq!(place(config, None, Some("0")), None);
        assert_eq!(place(config, None, Some("lots")).unwrap().1, 256 << 20);
    }

    #[test]
    fn keeps_entries_across_reopen() {
        let file = file("reopen");
        let mut c = DiskCache::open(&file, BIG).unwrap();
        assert_eq!(c.set("ja>th:こんにちは", "สวัสดี"), Some(FLUSH));
        assert_eq!(c.set("other", "x"), None);
        // Readable at once from the unsaved batch.
        assert_eq!(text(&mut c, "ja>th:こんにちは").as_deref(), Some("สวัสดี"));
        drop(c);
        let mut again = DiskCache::open(&file, BIG).unwrap();
        assert_eq!(text(&mut again, "ja>th:こんにちは").as_deref(), Some("สวัสดี"));
        assert_eq!(text(&mut again, "missing"), None);
    }

    #[test]
    fn reads_what_the_versions_before_1_0_8_saved() {
        let file = file("older");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(r#"CREATE TABLE translations (key TEXT PRIMARY KEY, value TEXT NOT NULL, used_at INTEGER NOT NULL) WITHOUT ROWID;
            INSERT INTO translations VALUES ('2:gemini/m:ja>th:x', '{"translations":{"t":"เก่า"}}', 1);"#).unwrap();
        drop(db);
        assert_eq!(text(&mut DiskCache::open(&file, BIG).unwrap(), "2:gemini/m:ja>th:x").as_deref(), Some("เก่า"));
    }

    #[test]
    fn stays_under_the_cap_and_drops_the_entries_used_longest_ago() {
        let file = file("cap");
        let cap = 512 * 1024;
        let mut c = DiskCache::open(&file, cap).unwrap();
        let long = "あ".repeat(200);
        for i in 0..4000 {
            c.set(&format!("key {i}"), &format!("{long} {i}"));
            if i % 100 == 99 || i == 50 {
                c.flush(usize::MAX);
            }
            if i == 50 {
                // Used often: kept while newer ones come in.
                Connection::open(&file).unwrap().execute("UPDATE translations SET used_at = used_at + 100000000 WHERE key = 'key 5'", []).unwrap();
            }
        }
        c.flush(usize::MAX);
        c.trim();
        assert!(DiskCache::used(c.db.as_ref().unwrap()).unwrap() <= cap);
        assert!(text(&mut c, "key 3999").is_some() && text(&mut c, "key 5").is_some() && text(&mut c, "key 0").is_none());
        drop(c);
        assert!(std::fs::metadata(&file).unwrap().len() <= cap + 64 * 1024);
    }

    #[test]
    fn a_hit_writes_nothing_until_the_next_save() {
        let file = file("touch");
        let mut c = DiskCache::open(&file, BIG).unwrap();
        c.set("old", "เก่า");
        c.flush_some();
        let used_at = || Connection::open(&file).unwrap().query_row("SELECT used_at FROM translations WHERE key = 'old'", [], |r| r.get::<_, i64>(0)).unwrap();
        let saved = used_at();
        std::thread::sleep(Duration::from_millis(5));
        assert_eq!(c.get("old"), (Some("เก่า".into()), Some(FLUSH_HITS)));
        assert_eq!(used_at(), saved);
        assert_eq!(c.set("new", "ใหม่"), Some(FLUSH));
        assert_eq!(c.flush_some(), None);
        assert!(used_at() > saved);
    }

    #[test]
    fn a_big_batch_is_written_in_steps() {
        let mut c = DiskCache::open(&file("steps"), BIG).unwrap();
        for i in 0..5000 {
            c.set(&format!("k{i}"), "x");
        }
        let count = |c: &DiskCache| DiskCache::count(c.db.as_ref().unwrap()).unwrap();
        assert_eq!((c.flush_some(), count(&c)), (Some(Duration::ZERO), 2000));
        assert_eq!((c.flush_some(), count(&c)), (Some(Duration::ZERO), 4000));
        assert_eq!((c.flush_some(), count(&c)), (None, 5000));
    }

    #[test]
    fn a_broken_file_is_an_error_not_a_crash() {
        let file = file("broken");
        std::fs::write(&file, "not a database, just text that fills the first page of the file".repeat(100)).unwrap();
        assert!(DiskCache::open(&file, BIG).is_err());
    }
}
