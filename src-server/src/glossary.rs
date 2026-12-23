//! The streamer's own words: names that must stay as they are and slang with a fixed translation.
//!
//! A word is matched in what was said and replaced before translating, so the engine carries the
//! wanted spelling through ("草" said in Japanese reaches the Thai translation as "55555+").
//! Words that only show up in the finished translation are replaced there too.
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub struct Term {
    pub source: String,
    pub target: String,
    pub replacement: String,
}

/// The entries that say something; the studio may save half-filled ones.
pub fn terms_from(items: &[Value]) -> Vec<Term> {
    let text = |g: &Value, k: &str| g[k].as_str().unwrap_or_default().to_string();
    items
        .iter()
        .map(|g| Term { source: text(g, "sourcePattern"), target: text(g, "targetLang"), replacement: text(g, "replacement") })
        .filter(|t| !t.source.is_empty() && !t.replacement.is_empty())
        .collect()
}

/// The words of the glossary that were said. Longest first, so "草草" is not half replaced by "草".
pub fn terms_for(text: &str, targets: &[String], glossary: &[Term]) -> Vec<Term> {
    let mut found: Vec<Term> = glossary.iter().filter(|t| targets.contains(&t.target) && text.contains(&t.source)).cloned().collect();
    found.sort_by_key(|t| std::cmp::Reverse(t.source.chars().count()));
    found
}

/// Without spaces and sentence marks, which a recogniser puts in or leaves out as it likes.
pub fn bare(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace() && !".,!?！？。、〜~".contains(*c)).collect()
}

/// The line to translate for one target. True when the glossary already gives the full answer.
pub fn apply_terms(text: &str, target: &str, terms: &[Term]) -> (String, bool) {
    let own = || terms.iter().filter(|t| t.target == target);
    let line = bare(text);
    if let Some(exact) = own().find(|t| !bare(&t.source).is_empty() && bare(&t.source) == line) {
        return (exact.replacement.clone(), true);
    }
    (own().fold(text.to_string(), |out, t| out.replace(&t.source, &t.replacement)), false)
}

pub fn apply_to_translation(text: &str, target: &str, glossary: &[Term]) -> String {
    let mut out = text.to_string();
    for t in glossary.iter().filter(|t| t.target == target) {
        // A replacement that holds its own pattern (GG -> "เล่นดีมาก GG!") must not be applied twice.
        if t.replacement.contains(&t.source) && out.contains(&t.replacement) {
            continue;
        }
        out = out.replace(&t.source, &t.replacement);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn term(source: &str, target: &str, replacement: &str) -> Term {
        Term { source: source.into(), target: target.into(), replacement: replacement.into() }
    }

    #[test]
    fn puts_the_streamers_words_in() {
        let g = [term("草", "th", "55555+"), term("草", "en", "lol"), term("草草", "th", "ฮา")];
        let terms = terms_for("それは草草すぎる", &["th".into()], &g);
        assert_eq!(terms.len(), 2);
        assert_eq!(apply_terms("それは草草すぎる", "th", &terms), ("それはฮาすぎる".into(), false));
        assert_eq!(apply_terms("草！", "th", &terms), ("55555+".into(), true));
        assert_eq!(apply_terms("！", "th", &terms), ("！".into(), false));
    }

    #[test]
    fn a_replacement_with_its_own_word_is_put_in_once() {
        let g = [term("GG", "th", "เล่นดีมาก GG!")];
        let once = apply_to_translation("GG ทุกคน", "th", &g);
        assert_eq!(once, "เล่นดีมาก GG! ทุกคน");
        assert_eq!(apply_to_translation(&once, "th", &g), once);
        assert_eq!(apply_to_translation("GG", "en", &g), "GG");
    }
}
