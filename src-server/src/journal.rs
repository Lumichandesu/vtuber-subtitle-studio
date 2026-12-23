//! The finished lines of the stream, kept in a file as they come, so that a crash, a power cut or a
//! window closed too early does not cost the subtitle file.
//!
//! Started again within a few minutes, the program goes on with the same session. Later than that a new
//! one begins, and the lines of the one before stay for download until the next.
use crate::session::{Line, Session};
use crate::util::{log, now_ms, spawn};
use serde_json::Value;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};

/// A break this long is the end of a stream.
const SAME_STREAM_MS: i64 = 10 * 60_000;

enum Note {
    Line(String),
    Clear,
    /// Answered when everything before it is on the disk.
    Flush(Sender<()>),
}

/// Whoever holds the core must not wait for a disk, so a thread of its own writes.
pub struct Journal(Option<Sender<Note>>);

impl Journal {
    /// Writes nowhere.
    pub fn off() -> Self {
        Self(None)
    }

    pub fn line(&self, line: &Line) {
        if line.is_final {
            self.send(Note::Line(line.to_json().to_string()));
        }
    }

    pub fn clear(&self) {
        self.send(Note::Clear);
    }

    pub fn flush(&self) {
        let (tx, rx) = channel();
        self.send(Note::Flush(tx));
        let _ = rx.recv_timeout(std::time::Duration::from_secs(2));
    }

    fn send(&self, note: Note) {
        if let Some(to) = &self.0 {
            let _ = to.send(note);
        }
    }
}

/// A session read back from its file.
fn read(file: &Path) -> Session {
    let mut session = Session::default();
    // Read as bytes: a line cut off in the middle by a power cut may end inside a letter.
    for line in fs::read(file).unwrap_or_default().split(|b| *b == b'\n') {
        if let Some(line) = serde_json::from_slice::<Value>(line).ok().as_ref().and_then(Line::from_json) {
            session.put(line);
        }
    }
    session
}

fn write(file: &Path, session: &Session) -> std::io::Result<File> {
    let mut to = File::create(file)?;
    let all: String = session.lines().map(|l| l.to_json().to_string() + "\n").collect();
    to.write_all(all.as_bytes())?;
    Ok(to)
}

pub struct Found {
    pub journal: Journal,
    /// The stream that goes on; empty for a new one.
    pub now: Session,
    /// The stream before it.
    pub before: Session,
}

#[cfg(test)]
impl Found {
    /// Nothing kept, nothing to keep.
    pub fn nothing() -> Self {
        Self { journal: Journal::off(), now: Session::default(), before: Session::default() }
    }
}

/// Opens the file at `now`; `before` is where the last stream goes when a new one begins.
pub fn open(now: PathBuf, before: PathBuf) -> Found {
    let mut session = read(&now);
    let last = session.lines().last().map_or(0, |l| l.ended_at.unwrap_or(l.timestamp));
    if session.len() > 0 && now_ms() - last > SAME_STREAM_MS {
        let _ = fs::rename(&now, &before);
        session = Session::default();
    }
    let old = read(&before);
    // Written anew, each line has one place in the file and not one for every change.
    let mut file = match write(&now, &session) {
        Ok(file) => file,
        Err(err) => {
            log(&format!("[Session] The lines are not kept on disk: {err}"));
            return Found { journal: Journal::off(), now: session, before: old };
        }
    };
    let (tx, rx) = channel::<Note>();
    spawn("journal", move || {
        for note in rx {
            let done = match note {
                Note::Line(line) => file.write_all((line + "\n").as_bytes()),
                // Opened again: a file cut to nothing would go on being written at its old end.
                Note::Clear => OpenOptions::new().write(true).truncate(true).open(&now).map(|f| file = f),
                Note::Flush(done) => {
                    let _ = done.send(());
                    Ok(())
                }
            };
            if let Err(err) = done {
                log(&format!("[Session] Could not write a line: {err}"));
            }
        }
    });
    Found { journal: Journal(Some(tx)), now: session, before: old }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::temp_dir;

    fn line(id: &str, text: &str, at: i64) -> Line {
        let translations = vec![("en".to_string(), format!("{text} in English"))];
        Line { id: id.into(), seq: 2, translated_seq: 2, timestamp: at, ended_at: Some(at + 900), source_lang: "th".into(), target_langs: vec!["en".into()], text: text.into(), translations, romaji: Some("a".into()), is_final: true, pending: false, latency_ms: Some(120) }
    }

    fn places() -> (PathBuf, PathBuf) {
        let dir = temp_dir("journal");
        (dir.join("now.jsonl"), dir.join("before.jsonl"))
    }

    fn texts(s: &Session) -> Vec<&str> {
        s.lines().map(|l| l.text.as_str()).collect()
    }

    #[test]
    fn a_line_comes_back_as_it_was() {
        let one = line("a", "สวัสดี", 5);
        assert_eq!(Line::from_json(&one.to_json()).unwrap().to_json(), one.to_json());
        assert!(Line::from_json(&serde_json::json!({ "rawText": "no id" })).is_none());
    }

    #[test]
    fn goes_on_after_a_crash_with_the_newest_version_of_each_line() {
        let (now, before) = places();
        let first = open(now.clone(), before.clone());
        let t = now_ms();
        first.journal.line(&line("a", "one", t));
        first.journal.line(&line("b", "two", t + 1));
        first.journal.line(&line("a", "one, changed", t));
        first.journal.line(&Line { is_final: false, ..line("c", "still talking", t + 2) });
        first.journal.flush();
        // The power went while a line was being written.
        OpenOptions::new().append(true).open(&now).unwrap().write_all("{\"id\":\"d\",\"rawText\":\"ก".as_bytes()).unwrap();
        let again = open(now.clone(), before.clone());
        assert_eq!((texts(&again.now), again.before.len()), (vec!["one, changed", "two"], 0));
        again.journal.line(&line("e", "three", t + 3));
        again.journal.flush();
        assert_eq!(texts(&open(now, before).now), ["one, changed", "two", "three"]);
    }

    #[test]
    fn a_later_start_is_a_new_stream_and_the_one_before_can_still_be_saved() {
        let (now, before) = places();
        let first = open(now.clone(), before.clone());
        first.journal.line(&line("a", "yesterday", now_ms() - SAME_STREAM_MS - 5000));
        first.journal.flush();
        let next = open(now.clone(), before.clone());
        assert_eq!((next.now.len(), texts(&next.before)), (0, vec!["yesterday"]));
        // Opened and closed without a word: the last stream stays.
        assert_eq!(texts(&open(now.clone(), before.clone()).before), ["yesterday"]);
        next.journal.line(&line("b", "today", now_ms()));
        next.journal.clear();
        next.journal.line(&line("c", "after clearing", now_ms()));
        next.journal.flush();
        assert_eq!(texts(&open(now, before).now), ["after clearing"]);
    }
}
