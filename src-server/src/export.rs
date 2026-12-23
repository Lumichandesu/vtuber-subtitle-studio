//! The session as a subtitle file, SRT or WebVTT.
use crate::session::Line;

/// The shortest time a cue stays up when the next line does not start sooner.
const MIN_CUE_MS: i64 = 3000;

struct Cue {
    start: i64,
    end: i64,
    text: String,
}

/// Turns the session into timed cues. Only finished lines are kept (a line still being spoken would
/// export as a half sentence), cues follow speaking order, and a cue lasts until the line was
/// finished, but never past the start of the next one, so players never show two at once.
fn cues<'a>(lines: impl Iterator<Item = &'a Line>) -> Vec<Cue> {
    let mut finals: Vec<&Line> = lines.filter(|l| l.is_final).collect();
    finals.sort_by_key(|l| l.timestamp);
    let Some(base) = finals.first().map(|l| l.timestamp) else { return vec![] };
    (0..finals.len())
        .map(|i| {
            let line = finals[i];
            let start = (line.timestamp - base).max(0);
            let spoken = line.ended_at.unwrap_or(0) - base;
            let next = finals.get(i + 1).map_or(i64::MAX, |n| (n.timestamp - base).max(0));
            let end = (start + 1).max((start + MIN_CUE_MS).max(spoken).min(next));
            let mut text = vec![tidy(&line.text)];
            text.extend(line.translations.iter().map(|(lang, t)| tidy(&format!("[{}] {t}", lang.to_uppercase()))));
            text.retain(|t| !t.is_empty());
            Cue { start, end, text: text.join("\n") }
        })
        .collect()
}

/// A blank line inside a cue ends it early in both formats.
fn tidy(text: &str) -> String {
    text.lines().map(str::trim_end).filter(|l| !l.trim().is_empty()).collect::<Vec<_>>().join("\n").trim().to_string()
}

fn stamp(ms: i64, mark: char) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}:{:02}{mark}{:03}", s / 3600, s % 3600 / 60, s % 60, ms % 1000)
}

fn body(cues: &[Cue], mark: char) -> String {
    let all: Vec<String> = cues
        .iter()
        .enumerate()
        .map(|(i, c)| format!("{}\n{} --> {}\n{}\n", i + 1, stamp(c.start, mark), stamp(c.end, mark), c.text))
        .collect();
    all.join("\n")
}

pub fn srt<'a>(lines: impl Iterator<Item = &'a Line>) -> String {
    let cues = cues(lines);
    if cues.is_empty() {
        return "1\n00:00:00,000 --> 00:00:03,000\nNo subtitles in session.\n".into();
    }
    body(&cues, ',')
}

/// WebVTT uses a full stop before the milliseconds. Only the timing lines change, never the text.
pub fn vtt<'a>(lines: impl Iterator<Item = &'a Line>) -> String {
    let cues = cues(lines);
    if cues.is_empty() {
        return "WEBVTT\n\n1\n00:00:00.000 --> 00:00:03.000\nNo subtitles in session.\n".into();
    }
    format!("WEBVTT\n\n{}", body(&cues, '.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(id: &str, at: i64, text: &str) -> Line {
        Line { id: id.into(), timestamp: at, text: text.into(), is_final: true, ..Default::default() }
    }
    fn history() -> Vec<Line> {
        let mut a = line("a", 10_000, "Hello, everyone");
        a.translations.push(("th".into(), "สวัสดี, ทุกคน".into()));
        let mut c = line("c", 12_000, "still talk");
        c.is_final = false;
        vec![a, line("b", 11_500, "Next line, please"), c]
    }

    #[test]
    fn keeps_commas_in_the_text_of_a_vtt_file() {
        let out = vtt(history().iter());
        assert!(out.starts_with("WEBVTT\n\n"));
        for part in ["Hello, everyone", "[TH] สวัสดี, ทุกคน", "00:00:00.000 --> 00:00:01.500"] {
            assert!(out.contains(part), "{part}");
        }
    }

    #[test]
    fn ends_a_cue_when_the_next_line_starts_and_leaves_out_unfinished_lines() {
        let out = srt(history().iter());
        assert!(out.contains("1\n00:00:00,000 --> 00:00:01,500\n"));
        assert!(out.contains("2\n00:00:01,500 --> 00:00:04,500\n"));
        assert!(!out.contains("still talk"));
    }

    #[test]
    fn keeps_a_long_line_up_until_it_was_finished() {
        let mut long = line("long", 1_000, "a long sentence");
        long.ended_at = Some(8_000);
        assert!(srt([long.clone()].iter()).contains("00:00:00,000 --> 00:00:07,000"));
        assert!(srt([long, line("next", 6_000, "next")].iter()).contains("00:00:00,000 --> 00:00:05,000"));
    }

    #[test]
    fn writes_cues_in_speaking_order_and_no_blank_line_inside_one() {
        let out = srt([line("late", 5_000, "second"), line("early", 1_000, "first\r\n\r\nhalf")].iter());
        assert!(out.find("first").unwrap() < out.find("second").unwrap());
        assert!(out.contains("first\nhalf\n"));
    }

    #[test]
    fn says_so_when_there_is_nothing_yet() {
        assert!(srt([].iter()).contains("No subtitles in session."));
        assert!(vtt([].iter()).starts_with("WEBVTT\n\n1\n"));
    }
}
