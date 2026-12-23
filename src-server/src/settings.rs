//! The user's settings, kept in vtuber_config.json. API keys are never part of them (see keys.rs).
use crate::engines::Provider;
use crate::glossary::{terms_from, Term};
use crate::hidden::Hidden;
use crate::hotkeys::Hotkeys;
use crate::util::log;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;
use std::sync::OnceLock;

pub const LANGS: [&str; 3] = ["ja", "th", "en"];
const MAX_PHRASES: usize = 48;
const MAX_PHRASE: usize = 200;

// ---- which settings exist --------------------------------------------------------------------

enum Kind {
    Text,
    Number,
    Switch,
    One(&'static [&'static str]),
}
use Kind::*;

type Fields = &'static [(&'static str, Kind)];

const STYLE: Fields = &[
    ("presetName", Text), ("fontFamily", Text), ("customFontUrl", Text), ("fontSize", Number), ("translationFontSize", Number),
    ("fontWeight", Number), ("textColor", Text), ("sourceTextColor", Text), ("secondaryTextColor", Text), ("thirdTextColor", Text),
    ("outlineColor", Text), ("outlineWidth", Number), ("glowColor", Text), ("glowBlur", Number), ("backgroundColor", Text),
    ("borderRadius", Number), ("padding", Number),
    ("layoutPreset", One(&["stacked", "side-by-side", "single-line", "manga-bubble", "minimal-bottom"])),
    ("alignment", One(&["left", "center", "right"])), ("vertical", One(&["bottom", "top"])), ("prefixStyle", One(&["none", "code", "flag"])), ("autoFadeSeconds", Number),
    ("showSourceText", Switch), ("showRomaji", Switch), ("animationType", One(&["fade", "pop", "slide-up", "typewriter"])), ("customCss", Text),
];

const AUDIO: Fields = &[
    ("deviceId", Text), ("sampleRate", Number), ("vadThreshold", Number), ("silenceTimeoutMs", Number),
    ("audioQuality", One(&["hires-48k", "hires-96k", "standard-16k"])), ("studioMicMode", Switch), ("noiseSuppression", Switch),
    ("echoCancellation", Switch), ("autoGainControl", Switch), ("micGain", Number),
];

/// Takes over only settings that exist and make sense, so an old file or a stray message cannot add
/// others. Also says which ones made no sense.
fn pick(raw: &Value, fields: Fields) -> (Map<String, Value>, Vec<&'static str>) {
    let (mut out, mut wrong) = (Map::new(), vec![]);
    for (name, kind) in fields {
        let Some(v) = raw.get(*name).filter(|v| !v.is_null()) else { continue };
        let fits = match kind {
            Text => v.is_string(),
            Number => v.is_number(),
            Switch => v.is_boolean(),
            One(choices) => v.as_str().is_some_and(|s| choices.contains(&s)),
        };
        if fits {
            out.insert(name.to_string(), v.clone());
        } else {
            wrong.push(*name);
        }
    }
    (out, wrong)
}

// ---- languages and engine ----------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Engine {
    /// The translator in Chrome and Edge: no key, runs on this PC.
    BuiltIn,
    Key(Provider),
}

impl Engine {
    pub fn id(self) -> &'static str {
        match self {
            Engine::BuiltIn => "built-in",
            Engine::Key(p) => p.id(),
        }
    }
    fn from_id(id: &str) -> Option<Engine> {
        if id == "built-in" { Some(Engine::BuiltIn) } else { Provider::from_id(id).map(Engine::Key) }
    }
}

#[derive(Clone, Debug)]
pub struct Language {
    pub source: String,
    pub targets: Vec<String>,
    pub engine: Engine,
    stt_mode: String,
    gemini_model: Option<String>,
    openai_model: Option<String>,
    /// Translate while the line is still being spoken.
    pub live: bool,
}

impl Default for Language {
    fn default() -> Self {
        Self { source: "ja".into(), targets: vec!["th".into(), "en".into()], engine: Engine::BuiltIn, stt_mode: "quality".into(), gemini_model: None, openai_model: None, live: true }
    }
}

impl Language {
    /// Returns the names of the settings that made no sense.
    fn change(&mut self, raw: &Value) -> Vec<&'static str> {
        let mut wrong = vec![];
        let given = |name: &str| raw.get(name).filter(|v| !v.is_null());
        if let Some(v) = given("sourceLang") {
            match v.as_str().filter(|s| *s == "auto" || LANGS.contains(s)) {
                Some(s) => self.source = s.into(),
                None => wrong.push("sourceLang"),
            }
        }
        if let Some(v) = given("targetLangs") {
            let mut targets: Vec<String> = vec![];
            for lang in v.as_array().into_iter().flatten().filter_map(Value::as_str) {
                if LANGS.contains(&lang) && !targets.iter().any(|t| t == lang) {
                    targets.push(lang.into());
                }
            }
            if !targets.is_empty() {
                self.targets = targets;
            }
            if !v.is_array() {
                wrong.push("targetLangs");
            }
        }
        if let Some(v) = given("aiEngine") {
            match v.as_str().and_then(Engine::from_id) {
                Some(e) => self.engine = e,
                None => wrong.push("aiEngine"),
            }
        }
        if let Some(v) = given("sttMode") {
            match v.as_str().filter(|s| ["quality", "speed"].contains(s)) {
                Some(s) => self.stt_mode = s.into(),
                None => wrong.push("sttMode"),
            }
        }
        if let Some(v) = given("streamLiveTranslation") {
            match v.as_bool() {
                Some(b) => self.live = b,
                None => wrong.push("streamLiveTranslation"),
            }
        }
        for (name, model) in [("geminiModel", &mut self.gemini_model), ("openaiModel", &mut self.openai_model)] {
            if let Some(v) = given(name) {
                match v.as_str() {
                    Some(s) => *model = Some(s.trim().chars().take(100).collect()),
                    None => wrong.push(name),
                }
            }
        }
        wrong
    }

    /// The model the user picked, or the usual one. Google Cloud Translation has none to pick.
    pub fn model(&self, p: Provider) -> &str {
        let own = match p {
            Provider::Gemini => &self.gemini_model,
            Provider::OpenAi => &self.openai_model,
            Provider::GoogleCloud => &None,
        };
        own.as_deref().filter(|m| !m.is_empty()).unwrap_or(p.default_model())
    }

    pub fn to_json(&self) -> Value {
        let mut out = json!({
            "sourceLang": self.source, "targetLangs": self.targets, "aiEngine": self.engine.id(),
            "sttMode": self.stt_mode, "streamLiveTranslation": self.live,
        });
        if let Some(m) = &self.gemini_model {
            out["geminiModel"] = json!(m);
        }
        if let Some(m) = &self.openai_model {
            out["openaiModel"] = json!(m);
        }
        out
    }
}

// ---- all settings --------------------------------------------------------------------------------

pub struct Settings {
    pub style: Map<String, Value>,
    pub language: Language,
    pub audio: Map<String, Value>,
    glossary: Vec<Value>,
    /// The glossary entries that are filled in.
    pub terms: Vec<Term>,
    /// Never on screen.
    pub hidden: Hidden,
    pub hotkeys: Hotkeys,
    /// The user's own phrase buttons, or null for the ones that come with the studio.
    pub phrases: Value,
    own_presets: Vec<Value>,
    /// The port of last time, so the address saved in OBS keeps working.
    pub last_port: Option<u16>,
}

/// API keys that a version before 1.0.6 kept in the settings file.
#[derive(Default)]
pub struct OldKeys(pub Vec<(Provider, String)>);

pub fn built_in_presets() -> &'static [Value] {
    static ALL: OnceLock<Vec<Value>> = OnceLock::new();
    ALL.get_or_init(|| serde_json::from_str(include_str!("../data/presets.json")).expect("data/presets.json"))
}

fn object(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

impl Default for Settings {
    fn default() -> Self {
        let word = |id: &str, from: &str, lang: &str, to: &str, category: &str| json!({ "id": id, "sourcePattern": from, "targetLang": lang, "replacement": to, "category": category });
        let mut settings = Self {
            style: object(built_in_presets()[0]["config"].clone()),
            language: Language::default(),
            audio: object(json!({
                "deviceId": "default", "sampleRate": 16000, "vadThreshold": 0.015, "silenceTimeoutMs": 900, "audioQuality": "hires-48k",
                "studioMicMode": true, "noiseSuppression": true, "echoCancellation": true, "autoGainControl": true, "micGain": 1,
            })),
            glossary: vec![],
            terms: vec![],
            hidden: Hidden::default(),
            hotkeys: Hotkeys::default(),
            phrases: Value::Null,
            own_presets: vec![],
            last_port: None,
        };
        settings.set_glossary(vec![
            word("1", "草", "th", "55555+", "slang"),
            word("2", "草", "en", "LOL www", "slang"),
            word("3", "たすかる", "th", "ช่วยชีวิตเลย ขอบคุณมาก!", "slang"),
            word("4", "たすかる", "en", "Bless you / Big help!", "slang"),
            word("5", "てぇてぇ", "th", "คู่จิ้นฟินมากกก!", "slang"),
            word("6", "GG", "th", "เล่นดีมาก GG!", "gaming"),
        ]);
        settings
    }
}

impl Settings {
    pub fn load(path: &Path) -> (Settings, OldKeys) {
        let mut s = Settings::default();
        let mut old = OldKeys::default();
        let Ok(raw) = fs::read_to_string(path) else { return (s, old) };
        let raw: Value = match serde_json::from_str(raw.trim_start_matches('\u{feff}')) {
            Ok(v) => v,
            Err(err) => {
                log(&format!("[Settings] The settings file could not be read, using the usual settings: {err}"));
                return (s, old);
            }
        };
        s.change_style(&raw["style"]);
        s.language.change(&raw["language"]);
        s.change_audio(&raw["audio"]);
        for (name, p) in [("geminiApiKey", Provider::Gemini), ("openaiApiKey", Provider::OpenAi)] {
            if let Some(key) = raw["language"][name].as_str().map(str::trim).filter(|k| !k.is_empty()) {
                old.0.push((p, key.into()));
            }
        }
        if let Value::Array(items) = &raw["glossary"] {
            s.set_glossary(items.clone());
        }
        s.hide_words(&raw["hiddenWords"]);
        s.hotkeys.change(&raw["hotkeys"]);
        s.set_phrases(&raw["phrases"]);
        if let Value::Array(items) = &raw["customPresets"] {
            s.own_presets = items.clone();
        }
        s.last_port = raw["port"].as_u64().filter(|p| (1024..65536).contains(p)).map(|p| p as u16);
        log("[Settings] Loaded.");
        (s, old)
    }

    /// Writes beside the file first, then in its place, so a crash never leaves half a file.
    pub fn save(&self, path: &Path) {
        let all = json!({
            "style": self.style, "language": self.language.to_json(), "audio": self.audio, "glossary": self.glossary,
            "hiddenWords": self.hidden.typed(), "hotkeys": self.hotkeys.to_json(), "phrases": self.phrases, "customPresets": self.own_presets, "port": self.last_port,
        });
        let next = path.with_extension("json.tmp");
        let write = || {
            fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))?;
            fs::write(&next, serde_json::to_string_pretty(&all)?)?;
            fs::rename(&next, path)
        };
        if let Err(err) = write() {
            log(&format!("[Settings] Could not save: {err}"));
        }
    }

    pub fn change_style(&mut self, raw: &Value) -> Vec<&'static str> {
        let (change, wrong) = pick(raw, STYLE);
        self.style.extend(change);
        wrong
    }

    pub fn change_audio(&mut self, raw: &Value) -> Vec<&'static str> {
        let (change, wrong) = pick(raw, AUDIO);
        self.audio.extend(change);
        wrong
    }

    pub fn change_language(&mut self, raw: &Value) -> Vec<&'static str> {
        self.language.change(raw)
    }

    pub fn glossary(&self) -> &[Value] {
        &self.glossary
    }

    pub fn set_glossary(&mut self, items: Vec<Value>) {
        self.glossary = items.into_iter().filter(Value::is_object).collect();
        self.terms = terms_from(&self.glossary);
    }

    pub fn hide_words(&mut self, words: &Value) {
        if let Value::Array(words) = words {
            self.hidden = Hidden::new(words.iter().filter_map(Value::as_str).map(String::from).collect());
        }
    }

    /// Phrase buttons: an id and the text in at least one language.
    pub fn set_phrases(&mut self, phrases: &Value) {
        let one = |p: &Value| {
            let texts = LANGS.iter().filter_map(|l| Some((l.to_string(), json!(p[*l].as_str().map(|t| t.trim().chars().take(MAX_PHRASE).collect::<String>()).filter(|t| !t.is_empty())?))));
            let mut out: Map<String, Value> = texts.collect();
            if out.is_empty() {
                return None;
            }
            out.insert("id".into(), json!(p["id"].as_str().filter(|id| !id.is_empty() && id.len() <= 40)?));
            Some(Value::Object(out))
        };
        self.phrases = phrases.as_array().map_or(Value::Null, |all| all.iter().filter_map(one).take(MAX_PHRASES).collect());
    }

    pub fn presets(&self) -> Vec<Value> {
        built_in_presets().iter().chain(&self.own_presets).cloned().collect()
    }

    pub fn apply_preset(&mut self, id: &str) -> bool {
        let Some(preset) = self.presets().into_iter().find(|p| p["id"] == id) else { return false };
        self.change_style(&preset["config"]);
        self.style.insert("presetName".into(), preset["name"].clone());
        true
    }

    pub fn save_preset(&mut self, id: String, name: &str, description: &str) -> Value {
        let preset = json!({ "id": id, "name": name, "description": description, "previewGradient": "from-pink-400 via-purple-500 to-indigo-500", "config": self.style });
        self.own_presets.push(preset.clone());
        preset
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_settings_that_exist_and_make_sense() {
        let mut s = Settings::default();
        assert_eq!(s.change_style(&json!({ "fontSize": 42, "textColor": 7, "alignment": "up", "evil": "x" })), ["textColor", "alignment"]);
        assert_eq!((&s.style["fontSize"], &s.style["textColor"], s.style.get("evil")), (&json!(42), &json!("#ffffff"), None));
        assert_eq!(s.change_language(&json!({ "sourceLang": "xx", "targetLangs": ["en", "xx", "en"], "aiEngine": "gemini", "geminiApiKey": "k" })), ["sourceLang"]);
        assert_eq!(s.language.to_json(), json!({ "sourceLang": "ja", "targetLangs": ["en"], "aiEngine": "gemini", "sttMode": "quality", "streamLiveTranslation": true }));
        s.change_language(&json!({ "targetLangs": [] }));
        assert_eq!(s.language.targets, ["en"]);
    }

    #[test]
    fn picks_the_model() {
        let mut s = Settings::default();
        assert_eq!(s.language.model(Provider::Gemini), Provider::Gemini.default_model());
        s.change_language(&json!({ "geminiModel": " my-model ", "openaiModel": " " }));
        assert_eq!((s.language.model(Provider::Gemini), s.language.model(Provider::OpenAi)), ("my-model", Provider::OpenAi.default_model()));
    }

    #[test]
    fn comes_back_from_the_file_as_it_was_and_drops_keys_from_old_ones() {
        let dir = crate::testing::temp_dir("settings");
        let file = dir.join("sub").join("vtuber_config.json");
        let mut s = Settings::default();
        s.change_style(&json!({ "fontSize": 40 }));
        s.set_glossary(vec![json!({ "id": "a", "sourcePattern": "x", "targetLang": "th", "replacement": "y", "category": "custom" }), json!("no")]);
        s.save_preset("own".into(), "Mine", "");
        s.last_port = Some(18891);
        s.hide_words(&json!(["Somchai", 5, " "]));
        s.hotkeys.change(&json!({ "hide": "Ctrl+Alt+H" }));
        s.set_phrases(&json!([{ "id": "p1", "th": " สวัสดี ", "en": "", "evil": "x" }, { "id": "p2" }, { "th": "no id" }, 3]));
        s.save(&file);
        let (back, old) = Settings::load(&file);
        assert!(old.0.is_empty());
        assert_eq!((&back.style["fontSize"], back.glossary().len(), back.last_port), (&json!(40), 1, Some(18891)));
        assert!(back.presets().iter().any(|p| p["name"] == "Mine"));
        assert_eq!((back.hidden.typed(), back.hotkeys.get("hide")), (&["Somchai".to_string()][..], Some("Ctrl+Alt+H")));
        assert_eq!(back.phrases, json!([{ "th": "สวัสดี", "id": "p1" }]));
        // No list at all means the phrases that come with the studio; an empty one means none.
        s.set_phrases(&json!([]));
        assert_eq!(s.phrases, json!([]));
        s.set_phrases(&Value::Null);
        assert_eq!(s.phrases, Value::Null);

        fs::write(&file, r#"{"language":{"sourceLang":"th","openaiApiKey":" old-key "},"port":80}"#).unwrap();
        let (back, old) = Settings::load(&file);
        assert_eq!((back.language.source.as_str(), back.last_port), ("th", None));
        assert_eq!(old.0, [(Provider::OpenAi, "old-key".to_string())]);
        back.save(&file);
        assert!(!fs::read_to_string(&file).unwrap().contains("old-key"));
    }

    #[test]
    fn a_preset_changes_the_look_and_keeps_the_rest() {
        let mut s = Settings::default();
        s.change_style(&json!({ "customCss": "x{}" }));
        assert!(s.apply_preset("sakura-neon"));
        assert_eq!((&s.style["fontFamily"], &s.style["customCss"]), (&json!("M PLUS Rounded 1c"), &json!("x{}")));
        assert!(!s.apply_preset("nothing"));
    }
}
