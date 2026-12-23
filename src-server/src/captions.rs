//! Captions, from what was heard to what is shown.
//!
//! 1. The spoken line goes on screen at once, before anything is translated.
//! 2. The translation joins it when it is ready: from the phrase list, from the cache, from the
//!    translator built into the browser (no key), or from the service the user put a key in for.
//! 3. While someone is still talking, at most one translation of the unfinished line is under way,
//!    and an answer to an older version of a line never replaces a newer one.
//! 4. A slow PC gets fewer translations of unfinished lines, so the game keeps its processor.
//!    Finished lines are translated at once on every PC.
//!
//! The free translator can only be used by a page, so the line goes to the open studio window and the
//! translation comes back over the same WebSocket.
use crate::app::{App, Core, Local, To};
use crate::cache::DiskCache;
use crate::engines::{Job, Provider, Translations, Trouble};
use crate::glossary::{apply_terms, apply_to_translation, terms_for};
use crate::phrases;
use crate::romaji::to_romaji;
use crate::session::Line;
use crate::settings::{Engine, Language};
use crate::util::{after, lock, now_ms, spawn};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// An unfinished line is sent to a paid or rate-limited service only this often, and only once it has grown.
const KEY_ENGINE_GAP_MS: i64 = 1200;
const KEY_ENGINE_MIN_GROWTH: usize = 6;
/// Where the free translator needs longer than this for a line, it rests twice as long as it worked
/// before the next unfinished one, which leaves two thirds of the time to the game.
const LOCAL_SLOW_MS: i64 = 50;
const LOCAL_REST: i64 = 2;
const LOCAL_REST_MAX_MS: i64 = 1500;
/// After "too many requests", unfinished lines wait this long; finished lines still go out.
const RATE_LIMIT_PAUSE_MS: i64 = 60_000;
/// An idle connection is opened again when someone starts talking, so the finished line does not wait for it.
const WARM_AGAIN_MS: i64 = 25_000;
const LOCAL_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_OPEN_LINES: usize = 50;
/// The disk cache holds the rest, so memory keeps only the phrases in use.
const MAX_IN_MEMORY: usize = 2000;

#[derive(Clone, Debug, PartialEq)]
pub struct EngineStatus {
    pub engine: Engine,
    pub trouble: Option<Trouble>,
    /// The free translator stood in when the chosen one failed.
    pub fallback: bool,
}

impl EngineStatus {
    pub fn to_json(&self) -> Value {
        let mut out = json!({ "engine": self.engine.id(), "ok": self.trouble.is_none() });
        if let Some(t) = self.trouble {
            out["code"] = json!(t.code());
        }
        if self.fallback {
            out["fallback"] = json!("built-in");
        }
        out
    }
}

/// Set when a newer version of the line makes this translation useless.
#[derive(Debug, Default)]
struct Busy(AtomicBool);

impl Busy {
    fn dropped(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

/// A line that may still change.
struct Open {
    line: Line,
    client_time: Option<i64>,
    busy: Option<Arc<Busy>>,
    last_sent_at: i64,
    last_sent: String,
    /// Counts the waits, so one that was overtaken does nothing.
    wait: u64,
}

/// A question to the studio window that is not fully answered yet.
struct Asked {
    id: u64,
    page: u64,
    busy: Arc<Busy>,
    left: Vec<String>,
    got: HashMap<String, String>,
    tell: Sender<Answer>,
}

enum Answer {
    Part(String, String),
    Done(HashMap<String, String>),
    Failed(Trouble),
}

pub struct Captions {
    pub status: EngineStatus,
    open: Vec<Open>,
    asked: Vec<Asked>,
    next_question: u64,
    memory: Memory,
    paused_until: i64,
    last_contact: HashMap<Provider, i64>,
    /// How long the free translator took last time.
    local_ms: i64,
}

impl Default for Captions {
    fn default() -> Self {
        Self {
            status: EngineStatus { engine: Engine::BuiltIn, trouble: None, fallback: false },
            open: vec![],
            asked: vec![],
            next_question: 0,
            memory: Memory::default(),
            paused_until: 0,
            last_contact: HashMap::new(),
            local_ms: 0,
        }
    }
}

impl Captions {
    fn find(&mut self, id: &str) -> Option<&mut Open> {
        self.open.iter_mut().find(|o| o.line.id == id)
    }

    /// Stops a translation that is no longer wanted.
    fn drop_busy(&mut self, id: &str) {
        let Some(busy) = self.find(id).and_then(|o| o.busy.take()) else { return };
        busy.0.store(true, Ordering::Relaxed);
        self.asked.retain(|a| !Arc::ptr_eq(&a.busy, &busy));
    }

    /// A closed studio window does not leave a line hanging.
    pub fn page_left(&mut self, page: u64) {
        self.asked.retain(|a| {
            if a.page == page {
                let _ = a.tell.send(Answer::Failed(Trouble::NoLocalTranslator));
            }
            a.page != page
        });
    }

    /// One language of an answer from the studio window.
    pub fn answer(&mut self, question: &Value, target: &Value, text: &str) {
        let (Some(id), Some(target)) = (question.as_u64(), target.as_str()) else { return };
        let Some(at) = self.asked.iter().position(|a| a.id == id) else { return };
        let asked = &mut self.asked[at];
        let Some(place) = asked.left.iter().position(|t| t == target) else { return };
        asked.left.remove(place);
        let text = text.trim();
        if !text.is_empty() {
            asked.got.insert(target.into(), text.into());
        }
        let _ = if asked.left.is_empty() {
            let asked = self.asked.remove(at);
            asked.tell.send(if asked.got.is_empty() { Answer::Failed(Trouble::BadReply) } else { Answer::Done(asked.got) })
        } else if text.is_empty() {
            Ok(())
        } else {
            asked.tell.send(Answer::Part(target.into(), text.into()))
        };
    }
}

// ---- cache ---------------------------------------------------------------------------------------

/// The phrases used last.
#[derive(Default)]
struct Memory {
    all: HashMap<String, (String, u64)>,
    clock: u64,
}

impl Memory {
    fn get(&mut self, key: &str) -> Option<String> {
        self.clock += 1;
        let (text, used) = self.all.get_mut(key)?;
        *used = self.clock;
        Some(text.clone())
    }

    fn put(&mut self, key: &str, text: &str) {
        self.clock += 1;
        self.all.insert(key.into(), (text.into(), self.clock));
        if self.all.len() > MAX_IN_MEMORY {
            // Drops the older half at once, so this happens rarely.
            let mut used: Vec<u64> = self.all.values().map(|(_, u)| *u).collect();
            let middle = *used.select_nth_unstable(MAX_IN_MEMORY / 2).1;
            self.all.retain(|_, (_, u)| *u >= middle);
        }
    }
}

fn cache_key(engine: &str, source: &str, target: &str, text: &str) -> String {
    format!("2:{engine}:{source}>{target}:{text}")
}

fn engine_label(lang: &Language) -> String {
    match lang.engine {
        Engine::BuiltIn => "built-in".into(),
        Engine::Key(p) => format!("{}/{}", p.id(), lang.model(p)),
    }
}

pub fn detect_language(text: &str) -> &'static str {
    let has = |ranges: &[(char, char)]| text.chars().any(|c| ranges.iter().any(|(a, b)| (*a..=*b).contains(&c)));
    if has(&[('\u{3040}', '\u{30ff}'), ('\u{3400}', '\u{4dbf}'), ('\u{4e00}', '\u{9fff}')]) {
        "ja"
    } else if has(&[('\u{0e00}', '\u{0e7f}')]) {
        "th"
    } else {
        "en"
    }
}

/// What is known about a line without asking anyone: glossary, phrase list, cache.
struct Known {
    found: HashMap<String, String>,
    /// What still has to be asked for.
    job: Job,
    romaji: Option<String>,
}

// ---- translating ---------------------------------------------------------------------------------

/// A translation to make. Whoever gets one runs it on a thread that may wait.
pub struct Work {
    id: String,
    seq: i64,
    lang: Language,
    known: Known,
    /// Kept for next time; only a finished line is worth that.
    keep: bool,
    /// When the line was heard, to measure how long it took.
    since: i64,
    busy: Arc<Busy>,
}

#[derive(Default)]
pub struct Heard {
    pub id: Option<String>,
    pub seq: Option<i64>,
    pub client_time: Option<i64>,
    /// The language it is in, when that is not the one being spoken (phrase buttons).
    pub source: Option<String>,
    /// Translations already known (phrase buttons), so no engine is asked.
    pub translations: Option<Translations>,
}

impl App {
    fn lookup(self: &Arc<Self>, core: &mut Core, key: &str) -> Option<String> {
        if let Some(text) = core.captions.memory.get(key) {
            return Some(text);
        }
        let (text, save) = lock(&self.disk).as_mut().map(|d: &mut DiskCache| d.get(key)).unwrap_or_default();
        self.cache_soon(save);
        if let Some(text) = &text {
            core.captions.memory.put(key, text);
        }
        text
    }

    fn known(self: &Arc<Self>, core: &mut Core, text: &str, source: &str, lang: &Language) -> Known {
        let glossary = core.settings.terms.clone();
        let terms = terms_for(text, &lang.targets, &glossary);
        let phrase = phrases::find(text, source);
        let label = engine_label(lang);
        let (mut found, mut missing) = (HashMap::new(), vec![]);
        for target in &lang.targets {
            if target == source {
                found.insert(target.clone(), text.to_string());
                continue;
            }
            let (line, whole) = apply_terms(text, target, &terms);
            let ready = match phrase.and_then(|p| p[target.as_str()].as_str()) {
                _ if whole => Some(line.clone()),
                Some(p) => Some(apply_to_translation(p, target, &glossary)),
                None => self.lookup(core, &cache_key(&label, source, target, &line)).map(|t| apply_to_translation(&t, target, &glossary)),
            };
            match ready {
                Some(t) => drop(found.insert(target.clone(), t)),
                None => missing.push((target.clone(), line)),
            }
        }
        let romaji = match phrase.and_then(|p| p["romaji"].as_str()) {
            Some(r) => Some(r.to_string()),
            None => (source == "ja").then(|| to_romaji(text)),
        };
        Known { found, job: Job { text: text.into(), source: source.into(), targets: missing, terms }, romaji }
    }

    /// Shows a heard or typed line at once. What still has to be translated comes back as work.
    pub fn heard(self: &Arc<Self>, text: &str, is_final: bool, h: Heard) -> (Line, Option<Work>) {
        let mut core = lock(&self.core);
        let core = &mut *core;
        let lang = core.settings.language.clone();
        let now = now_ms();
        let id = h.id.unwrap_or_else(|| {
            core.captions.next_question += 1;
            format!("line_{now}_{}", core.captions.next_question)
        });
        if core.captions.find(&id).is_none() {
            if core.captions.open.len() >= MAX_OPEN_LINES {
                core.captions.open.remove(0);
            }
            let line = Line { id: id.clone(), timestamp: now, translated_seq: -1, ..Default::default() };
            core.captions.open.push(Open { line, client_time: None, busy: None, last_sent_at: 0, last_sent: String::new(), wait: 0 });
            self.warm_up_in(core);
        }
        let open = core.captions.find(&id).expect("just added");
        let seq = h.seq.unwrap_or(open.line.seq + 1);
        if seq <= open.line.seq {
            return (self.show(core, &id, None), None);
        }
        // From here on nothing knows the words that may not be on stream.
        let hidden = &core.settings.hidden;
        let text = if is_final { hidden.clean(text) } else { hidden.clean_unfinished(text) }.into_owned();
        let text = text.trim();
        if text.is_empty() {
            return (open.line.clone(), None);
        }
        let source = h.source.unwrap_or_else(|| if lang.source == "auto" { detect_language(text).to_string() } else { lang.source.clone() });
        open.line.seq = seq;
        open.line.text = text.into();
        open.line.is_final = is_final;
        open.line.source_lang = source.clone();
        open.client_time = h.client_time;
        open.wait += 1;

        if let Some(given) = h.translations {
            open.line.translations = given;
            open.line.translated_seq = seq;
            return (self.show(core, &id, Some(1)), None);
        }

        let known = self.known(core, text, &source, &lang);
        let open = core.captions.find(&id).expect("still there");
        open.line.romaji = known.romaji.clone();
        if known.job.targets.is_empty() {
            open.line.translations = known.found.into_iter().collect();
            open.line.translated_seq = seq;
            core.captions.drop_busy(&id);
            return (self.show(core, &id, Some(1)), None);
        }

        // The spoken line first; the translation of the unfinished line so far stays under it.
        let shown = self.show(core, &id, None);
        let work = if is_final {
            core.captions.drop_busy(&id);
            Some(self.start(core, &id, lang, known))
        } else if lang.live && self.may_translate_now(core, &id, &lang) {
            Some(self.start(core, &id, lang, known))
        } else {
            None
        };
        (shown, work)
    }

    /// Puts the line as it stands on every page, with the translations in the order the user picked.
    fn show(self: &Arc<Self>, core: &mut Core, id: &str, latency_ms: Option<i64>) -> Line {
        let targets = core.settings.language.targets.clone();
        let Some(open) = core.captions.find(id) else { return Line::default() };
        let mut line = open.line.clone();
        // A translator may bring a hidden word back in, so the finished text is looked through as well.
        let hidden = &core.settings.hidden;
        line.translations = targets.iter().filter_map(|t| line.translations.iter().find(|(l, x)| l == t && !x.is_empty())).map(|(l, x)| (l.clone(), hidden.clean(x).into_owned())).collect();
        line.romaji = line.romaji.map(|r| hidden.clean(&r).into_owned());
        line.target_langs = targets;
        line.ended_at = line.is_final.then(now_ms);
        line.pending = line.is_final && line.translated_seq < line.seq;
        line.latency_ms = latency_ms;
        core.show(line.clone());
        line
    }

    /// Whether an unfinished line may be translated now. If only the time is not right yet, it is tried
    /// again later.
    fn may_translate_now(self: &Arc<Self>, core: &mut Core, id: &str, lang: &Language) -> bool {
        let (paused_until, local_ms) = (core.captions.paused_until, core.captions.local_ms);
        let now = now_ms();
        let Some(open) = core.captions.find(id) else { return false };
        if open.busy.is_some() {
            return false; // the newest text goes out when this one is back
        }
        let rest = match lang.engine {
            Engine::BuiltIn if local_ms < LOCAL_SLOW_MS => 0,
            Engine::BuiltIn => local_ms + (local_ms * LOCAL_REST).min(LOCAL_REST_MAX_MS),
            Engine::Key(_) => {
                let (now_long, sent_long) = (open.line.text.chars().count(), open.last_sent.chars().count());
                if now < paused_until || (sent_long > 0 && now_long.abs_diff(sent_long) < KEY_ENGINE_MIN_GROWTH) {
                    return false;
                }
                KEY_ENGINE_GAP_MS
            }
        };
        let wait = open.last_sent_at + rest - now;
        if wait <= 0 {
            return true;
        }
        open.wait += 1;
        let (app, id, turn) = (self.clone(), id.to_string(), open.wait);
        after(Duration::from_millis(wait as u64), move || {
            let mut core = lock(&app.core);
            if core.captions.find(&id).is_some_and(|o| o.wait == turn) {
                if let Some(work) = app.again(&mut core, &id) {
                    app.run_apart(work);
                }
            }
        });
        false
    }

    /// Translates the newest text of an unfinished line, when it may.
    fn again(self: &Arc<Self>, core: &mut Core, id: &str) -> Option<Work> {
        let lang = core.settings.language.clone();
        let (text, source) = core.captions.find(id).map(|o| (o.line.text.clone(), o.line.source_lang.clone()))?;
        if !lang.live || !self.may_translate_now(core, id, &lang) {
            return None;
        }
        let known = self.known(core, &text, &source, &lang);
        Some(self.start(core, id, lang, known))
    }

    fn start(self: &Arc<Self>, core: &mut Core, id: &str, lang: Language, known: Known) -> Work {
        let busy = Arc::new(Busy::default());
        let now = now_ms();
        let open = core.captions.find(id).expect("the caller has just seen it");
        open.busy = Some(busy.clone());
        open.last_sent_at = now;
        open.last_sent = open.line.text.clone();
        Work { id: id.into(), seq: open.line.seq, lang, known, keep: open.line.is_final, since: open.client_time.unwrap_or(now), busy }
    }

    pub fn run_apart(self: &Arc<Self>, work: Work) {
        let app = self.clone();
        spawn("translate", move || drop(app.run(work)));
    }

    /// Makes the translation and shows it. Waits for it, so never call this from a thread that reads
    /// from a page. Gives back the last thing shown.
    pub fn run(self: &Arc<Self>, mut work: Work) -> Line {
        loop {
            let on_part = |target: &str, text: &str| {
                let mut core = lock(&self.core);
                let text = apply_to_translation(text, target, &core.settings.terms);
                let Some(open) = core.captions.find(&work.id).filter(|o| o.line.translated_seq <= work.seq && !work.busy.dropped()) else { return };
                put(&mut open.line.translations, target, text);
                self.show(&mut core, &work.id, Some(took(work.since)));
            };
            let answer = self.ask(&work, &on_part);

            let mut core = lock(&self.core);
            let core = &mut *core;
            if let Ok((translations, label)) = &answer {
                for (target, text) in translations {
                    let key = cache_key(label, &work.known.job.source, target, work.known.job.targets.iter().find(|(l, _)| l == target).map_or("", |(_, t)| t));
                    if work.keep {
                        core.captions.memory.put(&key, text);
                        let save = lock(&self.disk).as_mut().and_then(|d| d.set(&key, text));
                        self.cache_soon(save);
                    }
                    let text = apply_to_translation(text, target, &core.settings.terms);
                    work.known.found.insert(target.clone(), text);
                }
            }
            let mut shown = None;
            if let Some(open) = core.captions.find(&work.id) {
                let newest = open.line.translated_seq <= work.seq && !work.busy.dropped();
                if answer.is_ok() && newest {
                    open.line.translations = std::mem::take(&mut work.known.found).into_iter().collect();
                    open.line.translated_seq = work.seq;
                    shown = Some(self.show(core, &work.id, Some(took(work.since))));
                } else if answer.is_err() && open.line.is_final && open.line.seq == work.seq && !work.busy.dropped() {
                    // The spoken line is already on screen; engine_status tells the studio what went wrong.
                    open.line.translated_seq = work.seq;
                    shown = Some(self.show(core, &work.id, None));
                }
            }
            let mut next = None;
            if let Some(open) = core.captions.find(&work.id) {
                if open.busy.as_ref().is_some_and(|b| Arc::ptr_eq(b, &work.busy)) {
                    open.busy = None;
                }
                if !open.line.is_final && open.line.seq > work.seq && open.busy.is_none() {
                    next = self.again(core, &work.id);
                }
            }
            match next {
                Some(newer) => work = newer,
                None => return shown.unwrap_or_else(|| core.captions.find(&work.id).map(|o| o.line.clone()).unwrap_or_default()),
            }
        }
    }

    /// Asks the chosen engine, and the free one when the chosen one fails. Also says which one answered.
    fn ask(self: &Arc<Self>, work: &Work, on_part: &(dyn Fn(&str, &str) + Sync)) -> Result<(Translations, String), Trouble> {
        let (engine, job) = (work.lang.engine, &work.known.job);
        let answer = match engine {
            Engine::BuiltIn => self.ask_studio(job, &work.busy, on_part),
            Engine::Key(p) => self.ask_service(p, job, None, &work.lang, on_part),
        };
        if work.busy.dropped() {
            return Err(Trouble::Dropped);
        }
        let mut core = lock(&self.core);
        let trouble = match answer {
            Ok(out) => {
                self.set_status(&mut core, EngineStatus { engine, trouble: None, fallback: false });
                return Ok((out, engine_label(&work.lang)));
            }
            Err(t) => t,
        };
        if let Trouble::RateLimited(wait) = trouble {
            core.captions.paused_until = now_ms() + wait.unwrap_or(RATE_LIMIT_PAUSE_MS);
        }
        let fallback = engine != Engine::BuiltIn && core.pages().iter().any(|p| matches!(p.local, Some((Local::Ready, _))));
        self.set_status(&mut core, EngineStatus { engine, trouble: Some(trouble), fallback });
        drop(core);
        if !fallback {
            return Err(trouble);
        }
        self.ask_studio(job, &work.busy, on_part).map(|out| (out, "built-in".into()))
    }

    fn ask_service(&self, p: Provider, job: &Job, key: Option<String>, lang: &Language, on_part: &(dyn Fn(&str, &str) + Sync)) -> Result<Translations, Trouble> {
        let key = key.or_else(|| lock(&self.keys).get(p)).ok_or(Trouble::NoKey)?;
        lock(&self.core).captions.last_contact.insert(p, now_ms());
        self.services.translate(p, job, &key, lang.model(p), on_part)
    }

    fn ask_studio(&self, job: &Job, busy: &Arc<Busy>, on_part: &(dyn Fn(&str, &str) + Sync)) -> Result<Translations, Trouble> {
        let started = Instant::now();
        let (tell, answers) = channel();
        let id = {
            let mut core = lock(&self.core);
            let ready = core.pages().iter().filter_map(|p| match p.local {
                Some((Local::Ready, at)) => Some((at, p.id)),
                _ => None,
            });
            let Some((_, page)) = ready.max() else {
                let downloading = core.pages().iter().any(|p| matches!(p.local, Some((Local::NeedsDownload, _))));
                return Err(if downloading { Trouble::LocalNotReady } else { Trouble::NoLocalTranslator });
            };
            core.captions.next_question += 1;
            let id = core.captions.next_question;
            core.captions.asked.push(Asked { id, page, busy: busy.clone(), left: job.targets.iter().map(|(l, _)| l.clone()).collect(), got: HashMap::new(), tell });
            let items: Vec<Value> = job.targets.iter().map(|(target, text)| json!({ "target": target, "text": text })).collect();
            core.send_to(page, &json!({ "type": "translate_request", "requestId": id, "source": job.source, "items": items }));
            id
        };
        loop {
            match answers.recv_timeout(LOCAL_TIMEOUT.saturating_sub(started.elapsed())) {
                Ok(Answer::Part(target, text)) => on_part(&target, &text),
                Ok(Answer::Done(mut got)) => {
                    lock(&self.core).captions.local_ms = started.elapsed().as_millis() as i64;
                    return Ok(job.targets.iter().filter_map(|(l, _)| got.remove_entry(l)).collect());
                }
                Ok(Answer::Failed(trouble)) => return Err(trouble),
                Err(RecvTimeoutError::Disconnected) => return Err(Trouble::Dropped),
                Err(RecvTimeoutError::Timeout) => {
                    lock(&self.core).captions.asked.retain(|a| a.id != id);
                    return Err(Trouble::Timeout);
                }
            }
        }
    }

    // ---- engine ------------------------------------------------------------------------------

    fn set_status(&self, core: &mut Core, next: EngineStatus) {
        if core.captions.status != next {
            core.captions.status = next.clone();
            core.tell(To::Studio, "engine_status", next.to_json());
        }
    }

    /// Forgets the last error, for when the engine or its key was changed.
    pub fn forget_trouble(&self) {
        let mut core = lock(&self.core);
        core.captions.paused_until = 0;
        let engine = core.settings.language.engine;
        self.set_status(&mut core, EngineStatus { engine, trouble: None, fallback: false });
    }

    /// Opens the connection to the service in use ahead of the first line.
    pub fn warm_up(self: &Arc<Self>) {
        self.warm_up_in(&mut lock(&self.core));
    }

    fn warm_up_in(self: &Arc<Self>, core: &mut Core) {
        let Engine::Key(p) = core.settings.language.engine else { return };
        let last = core.captions.last_contact.entry(p).or_default();
        if now_ms() - *last < WARM_AGAIN_MS || lock(&self.keys).get(p).is_none() {
            return;
        }
        *last = now_ms();
        let app = self.clone();
        spawn("warm-up", move || app.services.warm_up(p));
    }

    /// Translates one short line with a key, to show that the key works.
    pub fn test_key(&self, p: Provider, key: Option<String>) -> Result<Value, Trouble> {
        let lang = lock(&self.core).settings.language.clone();
        let source = if lang.source == "auto" { "ja" } else { &lang.source };
        let target = lang.targets.iter().map(String::as_str).find(|t| *t != source).unwrap_or(if source == "en" { "th" } else { "en" });
        let text = match source {
            "th" => "สวัสดีทุกคน วันนี้มาเล่นเกมกัน",
            "en" => "Hi everyone, let's play a game today",
            _ => "皆さん、今日は一緒にゲームをしましょう",
        };
        let started = Instant::now();
        let job = Job { text: text.into(), source: source.into(), targets: vec![(target.into(), text.into())], terms: vec![] };
        let out = self.ask_service(p, &job, key, &lang, &|_, _| {})?;
        Ok(json!({ "ms": started.elapsed().as_millis() as u64, "text": out[0].1, "target": target }))
    }
}

fn took(since: i64) -> i64 {
    (now_ms() - since).max(1)
}

fn put(all: &mut Translations, target: &str, text: String) {
    match all.iter_mut().find(|(l, _)| l == target) {
        Some((_, t)) => *t = text,
        None => all.push((target.into(), text)),
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::Role;
    use crate::engines::Services;
    use crate::keys::KeyStore;
    use crate::settings::Settings;
    use crate::testing::{temp_dir, FakeServices};
    use crate::ws::{Incoming, Outbox, Reader};
    use std::sync::mpsc::Receiver;

    struct Test {
        app: Arc<App>,
        fake: FakeServices,
        /// What an overlay was sent.
        overlay: Receiver<Arc<Vec<u8>>>,
    }

    /// A studio window whose translator answers when the test says so.
    struct Studio {
        app: Arc<App>,
        page: u64,
        got: Receiver<Arc<Vec<u8>>>,
    }

    fn message(frame: &[u8]) -> Value {
        match Reader::new(frame, false).next() {
            Ok(Incoming::Text(t)) => serde_json::from_str(&t).unwrap(),
            _ => Value::Null,
        }
    }

    impl Test {
        fn new(change: Value) -> Self {
            let fake = FakeServices::start();
            let dir = temp_dir("captions");
            let mut settings = Settings::default();
            settings.set_glossary(vec![]);
            settings.change_language(&change);
            let keys = KeyStore::new(dir.join("keys.json"), false, |_| None);
            let app = App::new((settings, Default::default()), dir.join("config.json"), keys, None, Services::new(Some(fake.base.clone())), crate::journal::Found::nothing());
            let (out, overlay) = Outbox::test();
            app.join(Role::Overlay, out);
            Self { app, fake, overlay }
        }
        fn studio(&self) -> Studio {
            let (out, got) = Outbox::test();
            let page = self.app.join(Role::Studio, out);
            lock(&self.app.core).local_is(page, Local::Ready);
            Studio { app: self.app.clone(), page, got }
        }
        fn shown(&self) -> Vec<Value> {
            self.overlay.try_iter().map(|f| message(&f)).filter(|m| m["type"].as_str().unwrap_or("").starts_with("subtitle_")).map(|m| m["payload"].clone()).collect()
        }
        fn say(&self, text: &str, is_final: bool, id: &str, seq: i64) -> Option<Work> {
            self.app.heard(text, is_final, Heard { id: Some(id.into()), seq: Some(seq), ..Default::default() }).1
        }
        /// Shows the line and waits for its translation.
        fn say_all(&self, text: &str, id: &str) -> Line {
            let (line, work) = self.app.heard(text, true, Heard { id: Some(id.into()), ..Default::default() });
            work.map_or(line, |w| self.app.run(w))
        }
        fn status(&self) -> Value {
            lock(&self.app.core).captions.status.to_json()
        }
    }

    impl Studio {
        /// The next question, waited for.
        fn asked(&self) -> Value {
            loop {
                let m = message(&self.got.recv_timeout(Duration::from_secs(3)).expect("no question came"));
                if m["type"] == "translate_request" {
                    return m;
                }
            }
        }
        fn answer(&self, question: &Value) {
            for item in question["items"].as_array().unwrap() {
                let text = format!("{}:{}", item["target"].as_str().unwrap(), item["text"].as_str().unwrap());
                lock(&self.app.core).captions.answer(&question["requestId"], &item["target"], &text);
            }
        }
        fn answers_always(self) {
            std::thread::spawn(move || {
                while let Ok(f) = self.got.recv() {
                    let m = message(&f);
                    if m["type"] == "translate_request" {
                        self.answer(&m);
                    }
                }
            });
        }
    }

    fn apart(t: &Test, work: Option<Work>) -> std::thread::JoinHandle<Line> {
        let (app, work) = (t.app.clone(), work.expect("something to translate"));
        std::thread::spawn(move || app.run(work))
    }

    #[test]
    fn shows_the_spoken_line_before_any_translation_then_adds_it_to_the_same_line() {
        let t = Test::new(json!({}));
        let studio = t.studio();
        let work = t.say("今日は新しいゲームです", true, "l1", 1);
        let first = t.shown();
        assert_eq!(first.len(), 1);
        assert_eq!((&first[0]["rawText"], &first[0]["translations"], &first[0]["pending"]), (&json!("今日は新しいゲームです"), &json!({}), &json!(true)));
        let done = apart(&t, work);
        studio.answer(&studio.asked());
        done.join().unwrap();
        let after = t.shown();
        // Thai as soon as it is there, then both.
        assert_eq!(after.len(), 2);
        assert_eq!(after[0]["translations"], json!({ "th": "th:今日は新しいゲームです" }));
        assert_eq!((&after[1]["translations"], &after[1]["pending"]), (&json!({ "th": "th:今日は新しいゲームです", "en": "en:今日は新しいゲームです" }), &json!(false)));
        assert!(after[1]["latencyMs"].as_i64().unwrap() >= 1);
        assert_eq!(lock(&t.app.core).session.len(), 1);
    }

    #[test]
    fn asks_for_one_version_of_an_unfinished_line_at_a_time_and_never_lets_an_old_answer_win() {
        let t = Test::new(json!({}));
        let studio = t.studio();
        let first = apart(&t, t.say("今日は", false, "l2", 1));
        let old = studio.asked();
        assert!(t.say("今日は新しい", false, "l2", 2).is_none());
        let last = apart(&t, t.say("今日は新しい服です", true, "l2", 3));
        let new = studio.asked();
        assert_eq!((&old["items"][0]["text"], &new["items"][0]["text"]), (&json!("今日は"), &json!("今日は新しい服です")));
        studio.answer(&new);
        last.join().unwrap();
        studio.answer(&old);
        first.join().unwrap();
        let shown = t.shown();
        assert_eq!((&shown.last().unwrap()["rawText"], &shown.last().unwrap()["translations"]["th"]), (&json!("今日は新しい服です"), &json!("th:今日は新しい服です")));
        assert!(!shown.iter().any(|s| s["translations"]["th"] == "th:今日は" && s["rawText"] == "今日は新しい服です"));
    }

    #[test]
    fn translates_the_newest_words_once_the_older_ones_are_back() {
        let t = Test::new(json!({}));
        let studio = t.studio();
        let work = apart(&t, t.say("今日は", false, "l", 1));
        let q = studio.asked();
        assert!(t.say("今日は新しい", false, "l", 2).is_none());
        assert!(t.say("今日は新しいゲーム", false, "l", 3).is_none());
        studio.answer(&q);
        let q = studio.asked();
        assert_eq!(q["items"][0]["text"], "今日は新しいゲーム");
        studio.answer(&q);
        work.join().unwrap();
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(t.shown().last().unwrap()["translations"]["en"], "en:今日は新しいゲーム");
    }

    #[test]
    fn a_slow_pc_translates_unfinished_lines_less_often_and_finished_ones_at_once() {
        let t = Test::new(json!({}));
        let studio = t.studio();
        let work = apart(&t, t.say("今日", false, "l", 1));
        let q = studio.asked();
        std::thread::sleep(Duration::from_millis(120)); // a PC that needs this long for one line
        studio.answer(&q);
        work.join().unwrap();
        assert!(t.say("今日は晴れ", false, "l", 2).is_none(), "it has to rest first");
        let since = Instant::now();
        let q = studio.asked();
        assert!(since.elapsed() >= Duration::from_millis(150), "{:?}", since.elapsed());
        studio.answer(&q);
        assert!(t.say("今日は晴れです", true, "l", 3).is_some(), "a finished line does not wait");
    }

    #[test]
    fn ignores_a_version_older_than_the_one_on_screen() {
        let t = Test::new(json!({}));
        t.studio().answers_always();
        t.app.run(t.say("今日は晴れです", true, "l3", 5).unwrap());
        assert!(t.say("今日", false, "l3", 2).is_none());
        let shown = t.shown();
        assert_eq!((&shown.last().unwrap()["rawText"], &shown.last().unwrap()["isFinal"]), (&json!("今日は晴れです"), &json!(true)));
    }

    #[test]
    fn keeps_the_spoken_line_and_makes_nothing_up_when_there_is_no_translator() {
        let t = Test::new(json!({}));
        let last = t.say_all("翻訳できない行です", "l4");
        assert_eq!((last.text.as_str(), last.translations.len(), last.pending), ("翻訳できない行です", 0, false));
        assert_eq!(t.status(), json!({ "engine": "built-in", "ok": false, "code": "no_local_translator" }));
        let studio = t.studio();
        lock(&t.app.core).local_is(studio.page, Local::NeedsDownload);
        t.say_all("まだです", "l5");
        assert_eq!(t.status()["code"], "local_not_ready");
    }

    #[test]
    fn a_phrase_button_brings_its_own_translations_and_asks_nobody() {
        let t = Test::new(json!({}));
        t.studio();
        let given = vec![("en".to_string(), "Thanks for the gift!".to_string()), ("th".to_string(), "ขอบคุณสำหรับของขวัญ".to_string())];
        let (line, work) = t.app.heard("ขอบคุณสำหรับของขวัญ", true, Heard { translations: Some(given), ..Default::default() });
        assert!(work.is_none());
        assert_eq!(line.translations, [("th".to_string(), "ขอบคุณสำหรับของขวัญ".to_string()), ("en".to_string(), "Thanks for the gift!".to_string())]);
    }

    #[test]
    fn puts_the_streamers_own_words_in_from_what_was_said() {
        let t = Test::new(json!({}));
        t.app.change_glossary(vec![json!({ "id": "g", "sourcePattern": "草", "targetLang": "th", "replacement": "55555+", "category": "slang" })]);
        t.studio().answers_always();
        let line = t.say_all("それは草すぎる", "g1");
        assert_eq!(line.translations[0].1, "th:それは55555+すぎる");
        assert_eq!(line.translations[1].1, "en:それは草すぎる");
        assert_eq!(t.say_all("草！", "g2").translations[0].1, "55555+");
    }

    #[test]
    fn a_hidden_word_reaches_neither_the_screen_nor_a_translator_nor_the_subtitle_file() {
        let t = Test::new(json!({ "sourceLang": "th", "targetLangs": ["en"] }));
        lock(&t.app.core).settings.hide_words(&json!(["สมชาย", "Somchai"]));
        let studio = t.studio();
        assert!(t.say("ส", false, "a", 1).is_some() && t.say("สมชา", false, "a", 2).is_none());
        let work = t.say("สมชายมาแล้ว", true, "a", 3);
        let done = apart(&t, work);
        let question = studio.asked();
        assert_eq!(question["items"][0]["text"], "***มาแล้ว");
        lock(&t.app.core).captions.answer(&question["requestId"], &json!("en"), "Somchai is here");
        assert_eq!(done.join().unwrap().translations, [("en".to_string(), "*** is here".to_string())]);
        assert!(t.shown().iter().all(|l| !l.to_string().contains("สมช") && !l.to_string().contains("Somchai")));
        assert!(lock(&t.app.core).session.lines().all(|l| !l.to_json().to_string().contains("สมช")));
    }

    #[test]
    fn a_closed_studio_window_does_not_leave_a_line_hanging() {
        let t = Test::new(json!({}));
        let studio = t.studio();
        let work = apart(&t, t.say("閉じるテストです", true, "c", 1));
        studio.asked();
        t.app.leave(studio.page);
        assert!(!work.join().unwrap().pending);
    }

    #[test]
    fn a_known_phrase_needs_no_translator() {
        let t = Test::new(json!({ "targetLangs": ["en", "th"] }));
        let line = t.say_all("こんにちは", "p");
        assert_eq!((line.translations[0].1.as_str(), line.romaji.as_deref()), ("Hello everyone!", Some("Konnichiwa")));
    }

    // ---- with a key ----------------------------------------------------------------------------

    fn with_key() -> Test {
        let t = Test::new(json!({ "aiEngine": "gemini" }));
        lock(&t.app.keys).set(Provider::Gemini, "test-key-1234").unwrap();
        t
    }

    #[test]
    fn sends_far_fewer_requests_than_the_recogniser_sends_words() {
        let t = with_key();
        let words: Vec<char> = "今日はみんなと一緒に新しいゲームを最後まで遊びます".chars().collect();
        for i in 1..=words.len() {
            let text: String = words[..i].iter().collect();
            if let Some(work) = t.say(&text, false, "k1", i as i64) {
                t.app.run_apart(work);
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        let text: String = words.iter().collect();
        let last = t.app.run(t.say(&text, true, "k1", 100).unwrap());
        assert_eq!(last.translations, [("th".to_string(), "คำแปลภาษาไทย".to_string()), ("en".to_string(), "English translation, with a comma".to_string())]);
        assert!(t.fake.calls().len() <= 3, "{}", t.fake.calls().len());
    }

    #[test]
    fn falls_back_to_the_translator_on_this_pc_and_says_why() {
        let t = with_key();
        t.studio().answers_always();
        t.fake.next(400, json!({ "error": { "details": [{ "reason": "API_KEY_INVALID" }] } }));
        assert_eq!(t.say_all("鍵が古いときの行", "f").translations[0].1, "th:鍵が古いときの行");
        assert_eq!(t.status(), json!({ "engine": "gemini", "ok": false, "code": "bad_key", "fallback": "built-in" }));
    }

    #[test]
    fn a_translated_phrase_is_not_asked_again_not_even_after_a_restart_but_a_failed_one_is() {
        let t = with_key();
        let file = temp_dir("captions-cache").join("cache.sqlite");
        let restart = || {
            *lock(&t.app.disk) = None;
            lock(&t.app.core).captions.memory = Memory::default();
            *lock(&t.app.disk) = Some(DiskCache::open(&file, 1 << 30).unwrap());
        };
        restart();
        t.app.change_language(&json!({ "targetLangs": ["th"] }));
        t.fake.next(503, json!({}));
        assert!(t.say_all("再起動のテストです", "r0").translations.is_empty());
        assert_eq!(t.say_all("再起動のテストです", "r1").translations.len(), 1);
        assert_eq!(t.fake.calls().len(), 2);
        restart();
        assert_eq!(t.say_all("再起動のテストです", "r2").translations.len(), 1);
        assert_eq!(t.fake.calls().len(), 2);
        // Adding a language reuses the one already known and asks only for the new one.
        t.app.change_language(&json!({ "targetLangs": ["th", "en"] }));
        assert_eq!(t.say_all("再起動のテストです", "r3").translations.len(), 2);
        assert_eq!(t.fake.calls()[2].body["generationConfig"]["responseSchema"]["required"], json!(["en"]));
        // Another engine does not get the first one's wording.
        lock(&t.app.keys).set(Provider::OpenAi, "test-key-5678").unwrap();
        t.app.change_language(&json!({ "aiEngine": "openai" }));
        t.say_all("再起動のテストです", "r4");
        assert!(t.fake.calls()[3].path.starts_with("/openai/"));
    }

    #[test]
    fn a_key_is_tried_with_one_line() {
        let t = Test::new(json!({}));
        let out = t.app.test_key(Provider::Gemini, Some("k".into())).unwrap();
        assert_eq!((&out["text"], &out["target"]), (&json!("คำแปลภาษาไทย"), &json!("th")));
        assert_eq!(t.app.test_key(Provider::Gemini, None), Err(Trouble::NoKey));
    }

    #[test]
    fn memory_keeps_the_phrases_used_last() {
        let mut m = Memory::default();
        for i in 0..=MAX_IN_MEMORY {
            m.put(&format!("k{i}"), "x");
            m.get("k0");
        }
        assert!(m.all.len() <= MAX_IN_MEMORY && m.get("k0").is_some() && m.get("k1").is_none());
        assert!(m.get(&format!("k{MAX_IN_MEMORY}")).is_some());
    }
}
