//! Phrases streamers say all the time, with their translations, answered without asking anyone.
use crate::glossary::bare;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::OnceLock;

struct Phrases {
    lines: Vec<Value>,
    /// (language, phrase without marks) -> line
    index: HashMap<(&'static str, String), usize>,
}

fn phrases() -> &'static Phrases {
    static ALL: OnceLock<Phrases> = OnceLock::new();
    ALL.get_or_init(|| {
        let lines: Vec<Value> = serde_json::from_str(include_str!("../data/phrases.json")).expect("data/phrases.json");
        let mut index = HashMap::new();
        for (i, line) in lines.iter().enumerate() {
            for lang in ["ja", "th", "en"] {
                index.insert((lang, bare(&line[lang].as_str().unwrap_or_default().to_lowercase())), i);
            }
        }
        Phrases { lines, index }
    })
}

/// A known phrase: a JSON object with its text in "ja", "th" and "en", and its "romaji".
pub fn find(text: &str, source: &str) -> Option<&'static Value> {
    let source = ["ja", "th", "en"].into_iter().find(|l| *l == source)?;
    let all = phrases();
    all.index.get(&(source, bare(&text.to_lowercase()))).map(|i| &all.lines[*i])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_a_phrase_with_or_without_marks() {
        assert_eq!(find("こんにちは！", "ja").unwrap()["en"], "Hello everyone!");
        assert_eq!(find("good GAME", "en"), None);
        assert_eq!(find("Thank you!", "en").unwrap()["ja"], "ありがとう");
        assert_eq!(find("", "ja"), None);
        assert_eq!(find("こんにちは", "th"), None);
    }
}
