//! Keys that work while the game is in front: one for the mic, one that takes the subtitles off the
//! screen. None is set until the user picks one, so no game loses a key unasked.
use serde_json::{json, Map, Value};

pub const ACTIONS: [&str; 2] = ["mic", "hide"];

/// As RegisterHotKey wants them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Combo {
    pub modifiers: u32,
    pub key: u32,
}

const ALT: u32 = 1;
const CTRL: u32 = 2;
const SHIFT: u32 = 4;

/// Reads "Ctrl+Alt+M". A letter or a digit needs Ctrl or Alt, or nobody could type any more.
pub fn parse(text: &str) -> Option<Combo> {
    let mut parts: Vec<&str> = text.split('+').collect();
    let name = parts.pop()?;
    let mut modifiers = 0;
    for part in parts {
        let one = match part {
            "Alt" => ALT,
            "Ctrl" => CTRL,
            "Shift" => SHIFT,
            _ => return None,
        };
        if modifiers & one != 0 {
            return None;
        }
        modifiers |= one;
    }
    let number = |from: &str, range: std::ops::RangeInclusive<u32>| name.strip_prefix(from)?.parse::<u32>().ok().filter(|n| range.contains(n));
    let (key, alone) = match name.as_bytes() {
        [c @ (b'A'..=b'Z' | b'0'..=b'9')] => (*c as u32, false),
        _ => match name {
            "Insert" => (0x2d, true),
            "Delete" => (0x2e, false),
            "Home" => (0x24, true),
            "End" => (0x23, true),
            "PageUp" => (0x21, true),
            "PageDown" => (0x22, true),
            "Pause" => (0x13, true),
            "ScrollLock" => (0x91, true),
            _ => match (number("Num", 0..=9), number("F", 1..=24)) {
                (Some(n), _) => (0x60 + n, true),
                (_, Some(n)) => (0x70 + n - 1, true),
                _ => return None,
            },
        },
    };
    (alone || modifiers & (ALT | CTRL) != 0).then_some(Combo { modifiers, key })
}

/// The keys the user set, by action. An empty text is none.
#[derive(Clone, Default)]
pub struct Hotkeys(Map<String, Value>);

impl Hotkeys {
    pub fn change(&mut self, raw: &Value) {
        for action in ACTIONS {
            match raw[action].as_str() {
                Some("") => drop(self.0.remove(action)),
                Some(keys) if parse(keys).is_some() => {
                    // One key does one thing: the newest wish counts.
                    self.0.retain(|_, k| k != keys);
                    self.0.insert(action.into(), json!(keys));
                }
                _ => {}
            }
        }
    }

    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn get(&self, action: &str) -> Option<&str> {
        self.0.get(action)?.as_str()
    }

    pub fn to_json(&self) -> Value {
        Value::Object(self.0.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_keys_and_refuses_what_would_stop_people_from_typing() {
        assert_eq!(parse("Ctrl+Alt+M"), Some(Combo { modifiers: 3, key: 0x4d }));
        assert_eq!(parse("Ctrl+Shift+F9"), Some(Combo { modifiers: 6, key: 0x78 }));
        assert_eq!((parse("F13"), parse("Num7"), parse("Pause")), (Some(Combo { modifiers: 0, key: 0x7c }), Some(Combo { modifiers: 0, key: 0x67 }), Some(Combo { modifiers: 0, key: 0x13 })));
        for no in ["M", "Shift+M", "7", "Delete", "Ctrl+", "", "Ctrl", "Ctrl+Ctrl+M", "Win+M", "Ctrl+m", "F25", "F0", "Num10", "Ctrl+M+Alt", "Ctrl+é"] {
            assert_eq!(parse(no), None, "{no}");
        }
    }

    #[test]
    fn one_key_does_one_thing() {
        let mut h = Hotkeys::default();
        h.change(&json!({ "mic": "Ctrl+Alt+M", "hide": "nonsense", "other": "F9" }));
        assert_eq!(h.to_json(), json!({ "mic": "Ctrl+Alt+M" }));
        h.change(&json!({ "hide": "Ctrl+Alt+M" }));
        assert_eq!((h.get("mic"), h.get("hide")), (None, Some("Ctrl+Alt+M")));
        h.change(&json!({ "hide": "" }));
        assert_eq!(h.to_json(), json!({}));
    }
}
