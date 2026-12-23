//! Words that must never be on stream: a real name, a street, a word the platform punishes. They are
//! taken out of what was heard before it is shown, translated, or kept for the subtitle file.
use std::borrow::Cow;

/// What stands in the place of such a word. A translator carries it through as it is.
const MARK: &str = "***";
const MAX_WORDS: usize = 200;
const MAX_LENGTH: usize = 60;

#[derive(Default)]
pub struct Hidden {
    /// As the user typed them.
    typed: Vec<String>,
    /// The same, as they are compared, the longest first.
    words: Vec<Vec<char>>,
}

/// Small letters, and one of the two Japanese alphabets that write the same sounds.
fn plain(c: char) -> char {
    match c {
        '\u{30a1}'..='\u{30f6}' => char::from_u32(c as u32 - 0x60).unwrap_or(c),
        '\u{ff01}'..='\u{ff5e}' => char::from_u32(c as u32 - 0xfee0).unwrap_or(c).to_ascii_lowercase(),
        _ => c.to_lowercase().next().unwrap_or(c),
    }
}

/// Letters of a script that puts spaces between words, where "ann" must not be found in "channel".
fn spaced(c: char) -> bool {
    c.is_alphanumeric() && (c as u32) < 0x0e00
}

impl Hidden {
    pub fn new(typed: Vec<String>) -> Self {
        let mut keep: Vec<String> = vec![];
        for word in typed {
            let word: String = word.trim().chars().take(MAX_LENGTH).collect();
            if word.chars().any(char::is_alphanumeric) && !keep.contains(&word) && keep.len() < MAX_WORDS {
                keep.push(word);
            }
        }
        let mut words: Vec<Vec<char>> = keep.iter().map(|w| w.chars().filter(|c| !c.is_whitespace()).map(plain).collect()).collect();
        words.sort_by_key(|w| std::cmp::Reverse(w.len()));
        Self { typed: keep, words }
    }

    pub fn typed(&self) -> &[String] {
        &self.typed
    }

    /// Where the word ends when it stands at `from`. A recogniser puts spaces in as it likes, so they do not count.
    fn end(text: &[char], from: usize, word: &[char]) -> Option<usize> {
        let mut at = from;
        for (i, want) in word.iter().enumerate() {
            while i > 0 && text.get(at).is_some_and(|c| c.is_whitespace()) {
                at += 1;
            }
            if plain(*text.get(at)?) != *want {
                return None;
            }
            at += 1;
        }
        let joined = |a: Option<&char>, b: Option<&char>| a.is_some_and(|c| spaced(*c)) && b.is_some_and(|c| spaced(*c));
        let inside = (from > 0 && joined(text.get(from - 1), text.get(from))) || joined(text.get(at - 1), text.get(at));
        (!inside).then_some(at)
    }

    pub fn clean<'a>(&self, text: &'a str) -> Cow<'a, str> {
        if self.words.is_empty() {
            return Cow::Borrowed(text);
        }
        let all: Vec<char> = text.chars().collect();
        let (mut out, mut at, mut found) = (String::with_capacity(text.len()), 0, false);
        while at < all.len() {
            match self.words.iter().find_map(|w| Self::end(&all, at, w)) {
                Some(end) => {
                    out.push_str(MARK);
                    (at, found) = (end, true);
                }
                None => {
                    out.push(all[at]);
                    at += 1;
                }
            }
        }
        if found { Cow::Owned(out) } else { Cow::Borrowed(text) }
    }

    /// The same for a line that is still being spoken. A word may be heard piece by piece ("สม", "สมชาย"), so
    /// an end that looks like the beginning of a hidden word waits for the next version.
    pub fn clean_unfinished<'a>(&self, text: &'a str) -> Cow<'a, str> {
        let clean = self.clean(text);
        if self.words.is_empty() {
            return clean;
        }
        let all: Vec<char> = clean.chars().collect();
        let starts = |from: usize| {
            let piece: Vec<char> = all[from..].iter().filter(|c| !c.is_whitespace()).map(|c| plain(*c)).collect();
            let inside = from > 0 && spaced(all[from - 1]) && spaced(all[from]);
            !inside && piece.len() >= 2 && self.words.iter().any(|w| piece.len() < w.len() && piece.len() * 2 >= w.len() && w.starts_with(&piece))
        };
        match (0..all.len()).find(|at| starts(*at)) {
            Some(at) => Cow::Owned(all[..at].iter().collect::<String>().trim_end().to_string()),
            None => clean,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clean(words: &[&str], text: &str) -> String {
        Hidden::new(words.iter().map(|w| w.to_string()).collect()).clean(text).into_owned()
    }

    #[test]
    fn takes_a_name_out_in_every_script() {
        assert_eq!(clean(&["Somchai"], "Hi, my name is somchai!"), "Hi, my name is ***!");
        assert_eq!(clean(&["สมชาย"], "ผมชื่อสมชายครับ"), "ผมชื่อ***ครับ");
        assert_eq!(clean(&["สมชาย"], "ผมชื่อ สม ชาย ครับ"), "ผมชื่อ *** ครับ");
        assert_eq!(clean(&["タナカ"], "たなかです、田中です"), "***です、田中です");
        assert_eq!(clean(&["New York"], "I live in new york city"), "I live in *** city");
        assert_eq!(clean(&["Ａｎｎ"], "ANN"), "***");
    }

    #[test]
    fn leaves_other_words_alone() {
        assert_eq!(clean(&["ann"], "my channel, Hannah and Ann."), "my channel, Hannah and ***.");
        assert_eq!(clean(&["7"], "17 of 70, 7"), "17 of 70, ***");
        assert_eq!(clean(&[], "anything"), "anything");
        assert_eq!(clean(&[" ", "!", "*"], "a ! * b"), "a ! * b");
        // Latin letters next to Thai or Japanese ones are a word of their own.
        assert_eq!(clean(&["Ann"], "นี่คือAnnนะ"), "นี่คือ***นะ");
    }

    #[test]
    fn a_word_that_is_only_half_heard_waits() {
        let h = Hidden::new(["สมชาย", "Somchai"].map(String::from).to_vec());
        for (heard, shown) in [("ผมชื่อส", "ผมชื่อส"), ("ผมชื่อสมช", "ผมชื่อ"), ("ผมชื่อสมชาย", "ผมชื่อ***"), ("ผมชื่อสมชายครับ", "ผมชื่อ***ครับ"), ("I am Somc", "I am"), ("handsome", "handsome"), ("so", "so")] {
            assert_eq!(h.clean_unfinished(heard), shown, "{heard}");
        }
    }

    #[test]
    fn the_longer_word_goes_first_and_words_are_kept_once() {
        let h = Hidden::new(["สม", "สมชาย", " สม ", ""].map(String::from).to_vec());
        assert_eq!(h.clean("สมชาย สม"), "*** ***");
        assert_eq!(h.typed(), ["สม", "สมชาย"]);
        assert_eq!(Hidden::new(vec!["ก".repeat(100); 1]).typed()[0].chars().count(), MAX_LENGTH);
        assert_eq!(Hidden::new((0..300).map(|i| format!("w{i}")).collect()).typed().len(), MAX_WORDS);
    }
}
