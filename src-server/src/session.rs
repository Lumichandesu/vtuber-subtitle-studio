//! What was said since the program started, oldest first, for the export.
use serde_json::{json, Map, Value};
use std::collections::{HashMap, VecDeque};

/// About eight hours without a pause for breath. A line takes well under a kilobyte.
const MAX_LINES: usize = 20_000;

/// One line of speech as the studio and the overlay show it.
#[derive(Clone, Debug, Default)]
pub struct Line {
    pub id: String,
    /// Goes up with every new version of the same line.
    pub seq: i64,
    /// The version the translations belong to; lower than `seq` while a newer one is on its way.
    pub translated_seq: i64,
    /// When the line began, and when it was finished.
    pub timestamp: i64,
    pub ended_at: Option<i64>,
    pub source_lang: String,
    pub target_langs: Vec<String>,
    pub text: String,
    /// In the order the user picked the languages.
    pub translations: Vec<(String, String)>,
    pub romaji: Option<String>,
    pub is_final: bool,
    /// The line is finished and its translation is still on its way.
    pub pending: bool,
    /// From when the line was heard to when this translation was ready, measured, in ms.
    pub latency_ms: Option<i64>,
}

impl Line {
    pub fn to_json(&self) -> Value {
        let translations: Map<String, Value> = self.translations.iter().map(|(l, t)| (l.clone(), json!(t))).collect();
        let mut out = json!({
            "id": self.id, "seq": self.seq, "translatedSeq": self.translated_seq, "timestamp": self.timestamp,
            "sourceLang": self.source_lang, "targetLangs": self.target_langs, "rawText": self.text,
            "translations": translations, "isFinal": self.is_final, "pending": self.pending,
        });
        if let Some(v) = self.ended_at {
            out["endedAt"] = json!(v);
        }
        if let Some(v) = &self.romaji {
            out["romaji"] = json!(v);
        }
        if let Some(v) = self.latency_ms {
            out["latencyMs"] = json!(v);
        }
        out
    }

    /// The other way round, for a line that was kept on disk.
    pub fn from_json(v: &Value) -> Option<Line> {
        let text = |k: &str| v[k].as_str().map(String::from);
        Some(Line {
            id: text("id")?,
            seq: v["seq"].as_i64()?,
            translated_seq: v["translatedSeq"].as_i64()?,
            timestamp: v["timestamp"].as_i64()?,
            ended_at: v["endedAt"].as_i64(),
            source_lang: text("sourceLang")?,
            target_langs: v["targetLangs"].as_array()?.iter().filter_map(|l| l.as_str().map(String::from)).collect(),
            text: text("rawText")?,
            translations: v["translations"].as_object()?.iter().filter_map(|(l, t)| Some((l.clone(), t.as_str()?.to_string()))).collect(),
            romaji: text("romaji"),
            is_final: v["isFinal"] == true,
            pending: false,
            latency_ms: v["latencyMs"].as_i64(),
        })
    }
}

#[derive(Default)]
pub struct Session {
    lines: VecDeque<Line>,
    /// Where each line is, counted from the first line ever added.
    place: HashMap<String, usize>,
    dropped: usize,
}

impl Session {
    pub fn put(&mut self, line: Line) {
        if let Some(at) = self.place.get(&line.id) {
            self.lines[at - self.dropped] = line;
            return;
        }
        self.place.insert(line.id.clone(), self.dropped + self.lines.len());
        self.lines.push_back(line);
        if self.lines.len() > MAX_LINES {
            if let Some(old) = self.lines.pop_front() {
                self.place.remove(&old.id);
                self.dropped += 1;
            }
        }
    }

    pub fn lines(&self) -> impl DoubleEndedIterator<Item = &Line> {
        self.lines.iter()
    }

    pub fn len(&self) -> usize {
        self.lines.len()
    }

    pub fn clear(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_version_replaces_the_line_and_the_oldest_goes_first() {
        let mut s = Session::default();
        let line = |id: String, text: &str| Line { id, text: text.into(), ..Default::default() };
        for i in 0..MAX_LINES + 10 {
            s.put(line(format!("l{i}"), "a"));
        }
        s.put(line(format!("l{}", MAX_LINES), "b"));
        assert_eq!(s.len(), MAX_LINES);
        assert_eq!(s.lines().next().unwrap().id, "l10");
        assert_eq!(s.lines().filter(|l| l.text == "b").count(), 1);
    }
}
