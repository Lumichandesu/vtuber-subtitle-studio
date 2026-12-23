//! Everything the program knows while it runs, and who is told when it changes.
use crate::cache::{DiskCache, SaveIn};
use crate::captions::Captions;
use crate::engines::Services;
use crate::journal::{Found, Journal};
use crate::keys::KeyStore;
use crate::session::{Line, Session};
use crate::settings::{OldKeys, Settings};
use crate::util::{after, lock, log};
use crate::ws::{text_frame, Outbox};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// How many of the newest lines a studio window is given when it opens.
const HISTORY: usize = 100;

/// Which page is on the other end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Role {
    /// Gets everything and may change everything.
    Studio,
    /// Gets the style and the subtitles, and may only say what it has put on screen.
    Overlay,
    /// The picture inside the studio: an overlay that nobody watches, so it is not counted as one.
    Preview,
}

/// What a studio window says about the translator built into its browser.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Local {
    Ready,
    NeedsDownload,
    Unsupported,
}

pub struct Page {
    pub id: u64,
    pub role: Role,
    out: Outbox,
    in_obs: bool,
    /// The window that spoke last is asked first.
    pub local: Option<(Local, u64)>,
    /// How many times the program has looked since the page last said that it is well. Counted from its
    /// first word on, so a page that never says it is not taken for a stuck one.
    unheard: Option<u32>,
}

/// How the studio's page is doing, for the program to see to it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Health {
    /// None is open. Not a bad sign by itself: it may be on its way.
    None,
    Well,
    /// This many looks without a word from it.
    Silent(u32),
}

/// Everything that changes. Whoever holds it does no waiting: no network and no disk but one lookup.
pub struct Core {
    pub settings: Settings,
    pub session: Session,
    /// The stream before this one, still there for its subtitle file.
    pub before: Session,
    /// The actions whose key another program already has.
    taken: Vec<&'static str>,
    /// Whether the mic was on when the studio's page last said how it is.
    mic_on: bool,
    /// The next page takes the place of one that broke down, so the mic has to stay as it was.
    revived: bool,
    journal: Journal,
    pub captions: Captions,
    pages: Vec<Page>,
    next_id: u64,
    unsaved: bool,
}

pub struct App {
    pub core: Mutex<Core>,
    pub keys: Mutex<KeyStore>,
    pub disk: Mutex<Option<DiskCache>>,
    pub services: Services,
    pub port: AtomicU16,
    config_path: PathBuf,
    /// No settings were saved before this start, so the studio may pick languages that fit the user's PC.
    first_run: bool,
}

/// Who gets a message.
#[derive(Clone, Copy, PartialEq)]
pub enum To {
    Everyone,
    Studio,
}

impl Core {
    pub fn tell(&mut self, to: To, kind: &str, payload: Value) {
        self.tell_raw(to, &json!({ "type": kind, "payload": payload }));
    }

    pub fn tell_raw(&mut self, to: To, message: &Value) {
        let wanted = |p: &Page| to == To::Everyone || p.role == Role::Studio;
        if !self.pages.iter().any(wanted) {
            return;
        }
        let frame = text_frame(&message.to_string());
        for page in self.pages.iter().filter(|p| wanted(p)) {
            // A page that is gone is taken off the list by the thread that reads from it.
            page.out.send(frame.clone());
        }
    }

    pub fn pages(&self) -> &[Page] {
        &self.pages
    }

    pub fn send_to(&self, page: u64, message: &Value) -> bool {
        self.pages.iter().find(|p| p.id == page).is_some_and(|p| p.out.send(text_frame(&message.to_string())))
    }

    /// Keeps a line for the export and shows it.
    pub fn show(&mut self, line: Line) {
        self.tell(To::Everyone, if line.is_final { "subtitle_final" } else { "subtitle_live" }, line.to_json());
        self.journal.line(&line);
        self.session.put(line);
    }

    /// Takes the overlay's text away. The session stays, so a stopped mic does not lose the export.
    pub fn hide(&mut self) {
        self.tell_raw(To::Everyone, &json!({ "type": "subtitles_cleared" }));
    }

    pub fn clear(&mut self) {
        self.session.clear();
        self.journal.clear();
        self.hide();
        self.tell_raw(To::Studio, &json!({ "type": "history_cleared" }));
    }

    fn hotkeys(&self) -> Value {
        json!({ "keys": self.settings.hotkeys.to_json(), "taken": self.taken, "works": cfg!(windows) })
    }

    /// The stream before this one, in a few numbers.
    pub fn before(&self) -> Value {
        match self.before.lines().next() {
            Some(first) => json!({ "lines": self.before.len(), "at": first.timestamp }),
            None => Value::Null,
        }
    }

    // ---- who is watching ---------------------------------------------------------------------

    fn watching(&self) -> Value {
        let overlays = || self.pages.iter().filter(|p| p.role == Role::Overlay);
        json!({ "overlays": overlays().count(), "obs": overlays().filter(|p| p.in_obs).count() })
    }

    /// An overlay says whether OBS shows it.
    pub fn overlay_is(&mut self, page: u64, in_obs: bool) {
        let Some(p) = self.pages.iter_mut().find(|p| p.id == page && p.role == Role::Overlay && p.in_obs != in_obs) else { return };
        p.in_obs = in_obs;
        let now = self.watching();
        self.tell(To::Studio, "overlay_status", now);
    }

    /// An overlay put a line on screen. The studio's own picture counts only while no real one is open.
    pub fn shown(&mut self, page: u64, m: &Value) {
        let from_preview = self.pages.iter().any(|p| p.id == page && p.role == Role::Preview);
        if from_preview && self.pages.iter().any(|p| p.role == Role::Overlay) {
            return;
        }
        let (Some(id), true, true) = (m["id"].as_str(), m["seq"].is_number(), m["at"].is_number()) else { return };
        let id: String = id.chars().take(100).collect();
        self.tell(To::Studio, "shown", json!({ "id": id, "seq": m["seq"], "translated": m["translated"] == true, "at": m["at"] }));
    }

    // ---- is the studio's page well? ----------------------------------------------------------

    pub fn alive(&mut self, page: u64, mic_on: bool) {
        if let Some(p) = self.pages.iter_mut().find(|p| p.id == page) {
            p.unheard = Some(0);
            self.mic_on = mic_on;
        }
    }

    /// Looks once. Counted in looks and not by the clock, because a PC that sleeps does neither.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn look_after_studio(&mut self) -> Health {
        let mut health = Health::None;
        for page in self.pages.iter_mut().filter(|p| p.role == Role::Studio) {
            let silent = page.unheard.map_or(0, |n| n + 1);
            if page.unheard.is_some() {
                page.unheard = Some(silent);
            }
            health = match health {
                Health::Well => Health::Well,
                _ if silent <= 1 => Health::Well,
                Health::Silent(n) => Health::Silent(n.min(silent)),
                Health::None => Health::Silent(silent),
            };
        }
        health
    }

    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn revive(&mut self) {
        self.revived = true;
    }

    pub fn local_is(&mut self, page: u64, state: Local) {
        self.next_id += 1;
        let order = self.next_id;
        if let Some(p) = self.pages.iter_mut().find(|p| p.id == page) {
            p.local = Some((state, order));
        }
    }
}

impl App {
    pub fn new(settings: (Settings, OldKeys), config_path: PathBuf, mut keys: KeyStore, disk: Option<DiskCache>, services: Services, kept: Found) -> Arc<App> {
        let first_run = !config_path.exists();
        let moved = keys.load(settings.1);
        let app = Arc::new(App {
            core: Mutex::new(Core { settings: settings.0, session: kept.now, before: kept.before, taken: vec![], mic_on: true, revived: false, journal: kept.journal, captions: Captions::default(), pages: vec![], next_id: 0, unsaved: false }),
            keys: Mutex::new(keys),
            disk: Mutex::new(disk),
            services,
            port: AtomicU16::new(0),
            config_path,
            first_run,
        });
        if moved {
            // Saving the settings now leaves the old keys out of the file.
            app.save_now(&mut lock(&app.core));
        }
        app
    }

    pub fn port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    pub fn set_port(self: &Arc<Self>, port: u16) {
        self.port.store(port, Ordering::Relaxed);
        let mut core = lock(&self.core);
        if core.settings.last_port != Some(port) {
            core.settings.last_port = Some(port);
            self.save_soon(&mut core);
        }
    }

    // ---- settings on disk --------------------------------------------------------------------

    /// Several changes in a row, like a dragged slider, are saved once.
    pub fn save_soon(self: &Arc<Self>, core: &mut Core) {
        if !std::mem::replace(&mut core.unsaved, true) {
            let app = self.clone();
            after(Duration::from_millis(200), move || app.save_if_changed());
        }
    }

    fn save_now(&self, core: &mut Core) {
        core.unsaved = false;
        core.settings.save(&self.config_path);
    }

    /// Also called before the program closes, for a change made a moment ago.
    pub fn save_if_changed(&self) {
        let mut core = lock(&self.core);
        if core.unsaved {
            self.save_now(&mut core);
        }
    }

    /// Saves everything that is still only in memory. The last thing before the end.
    pub fn close(&self) {
        self.save_if_changed();
        lock(&self.core).journal.flush();
        *lock(&self.disk) = None;
    }

    pub fn cache_soon(self: &Arc<Self>, wait: SaveIn) {
        if let Some(wait) = wait {
            let app = self.clone();
            after(wait, move || {
                let next = lock(&app.disk).as_mut().and_then(DiskCache::flush_some);
                app.cache_soon(next);
            });
        }
    }

    // ---- changes -----------------------------------------------------------------------------

    /// Runs a change of the settings, saves it, and tells the pages. `kind` is the message they get.
    pub fn change<T>(self: &Arc<Self>, to: To, kind: &str, change: impl FnOnce(&mut Settings) -> T, now: impl FnOnce(&Settings) -> Value) -> (T, Value) {
        let mut core = lock(&self.core);
        let out = change(&mut core.settings);
        let now = now(&core.settings);
        core.tell(to, kind, now.clone());
        self.save_soon(&mut core);
        (out, now)
    }

    pub fn change_style(self: &Arc<Self>, change: impl FnOnce(&mut Settings) -> bool) -> Option<Value> {
        let mut core = lock(&self.core);
        if !change(&mut core.settings) {
            return None;
        }
        let now = Value::Object(core.settings.style.clone());
        core.tell(To::Everyone, "style_updated", now.clone());
        self.save_soon(&mut core);
        Some(now)
    }

    pub fn change_language(self: &Arc<Self>, raw: &Value) -> Value {
        let before = lock(&self.core).settings.language.engine;
        let (_, now) = self.change(To::Studio, "language_updated", |s| s.change_language(raw), |s| s.language.to_json());
        if lock(&self.core).settings.language.engine != before {
            self.forget_trouble();
            self.warm_up();
        }
        now
    }

    pub fn change_glossary(self: &Arc<Self>, items: Vec<Value>) -> Value {
        self.change(To::Studio, "glossary_updated", |s| s.set_glossary(items), |s| json!(s.glossary())).1
    }

    pub fn change_hidden_words(self: &Arc<Self>, words: &Value) {
        self.change(To::Studio, "hidden_words_updated", |s| s.hide_words(words), |s| json!(s.hidden.typed()));
    }

    pub fn change_phrases(self: &Arc<Self>, phrases: &Value) {
        self.change(To::Studio, "phrases_updated", |s| s.set_phrases(phrases), |s| s.phrases.clone());
    }

    // ---- keys that work behind a game --------------------------------------------------------

    pub fn change_hotkeys(self: &Arc<Self>, raw: &Value) {
        let mut core = lock(&self.core);
        core.settings.hotkeys.change(raw);
        self.save_soon(&mut core);
        drop(core);
        // Windows gives them to the thread of the program's own window, which then says how it went.
        #[cfg(windows)]
        if crate::windows::hotkeys_changed() {
            return;
        }
        self.hotkeys_are(vec![]);
    }

    pub fn hotkeys_are(&self, taken: Vec<&'static str>) {
        let mut core = lock(&self.core);
        core.taken = taken;
        let now = core.hotkeys();
        core.tell(To::Studio, "hotkeys_updated", now);
    }

    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn hotkey(&self, action: &str) {
        let mut core = lock(&self.core);
        match action {
            "hide" => core.hide(),
            // The mic belongs to the studio's page.
            _ => core.tell_raw(To::Studio, &json!({ "type": "hotkey", "action": action })),
        }
    }

    pub fn keys_changed(&self) -> Value {
        let now = lock(&self.keys).status();
        lock(&self.core).tell(To::Studio, "keys_updated", now.clone());
        now
    }

    // ---- pages -------------------------------------------------------------------------------

    /// Tells a new page how things stand and keeps it up to date from then on.
    pub fn join(&self, role: Role, out: Outbox) -> u64 {
        let keys = lock(&self.keys).status();
        let mut core = lock(&self.core);
        core.next_id += 1;
        let id = core.next_id;
        let mut hello = json!({ "type": "init_state", "style": core.settings.style, "activePort": self.port() });
        if role == Role::Studio {
            hello["language"] = core.settings.language.to_json();
            hello["glossary"] = json!(core.settings.glossary());
            hello["keys"] = keys;
            hello["engine"] = core.captions.status.to_json();
            hello["overlay"] = core.watching();
            hello["hiddenWords"] = json!(core.settings.hidden.typed());
            hello["phrases"] = core.settings.phrases.clone();
            hello["hotkeys"] = core.hotkeys();
            // A page that comes back by itself must not open a mic the user had closed.
            hello["micOff"] = json!(std::mem::take(&mut core.revived) && !core.mic_on);
            hello["firstRun"] = json!(self.first_run);
            // What a window that was closed or loaded again would otherwise have lost.
            hello["history"] = core.session.lines().rev().take(HISTORY).collect::<Vec<_>>().into_iter().rev().map(|l| l.to_json()).collect();
            hello["lines"] = json!(core.session.len());
            hello["before"] = core.before();
        }
        out.send(text_frame(&hello.to_string()));
        core.pages.push(Page { id, role, out, in_obs: false, local: None, unheard: None });
        if role == Role::Overlay {
            let now = core.watching();
            core.tell(To::Studio, "overlay_status", now);
        }
        id
    }

    pub fn leave(&self, id: u64) {
        let mut core = lock(&self.core);
        let Some(at) = core.pages.iter().position(|p| p.id == id) else { return };
        let page = core.pages.remove(at);
        if page.role == Role::Overlay {
            let now = core.watching();
            core.tell(To::Studio, "overlay_status", now);
        }
        core.captions.page_left(id);
        page.out.close();
    }
}

/// Opens the translation cache, or says why there is none.
pub fn open_cache(place: Option<(PathBuf, u64)>) -> Option<DiskCache> {
    let (file, max) = place?;
    DiskCache::open(&file, max).map_err(|err| log(&format!("[Cache] Translation cache is off: {err}"))).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::temp_dir;

    fn app() -> Arc<App> {
        let dir = temp_dir("app");
        let keys = KeyStore::new(dir.join("keys.json"), false, |_| None);
        App::new(Default::default(), dir.join("config.json"), keys, None, Services::new(None), Found::nothing())
    }

    #[test]
    fn a_page_that_stops_talking_is_noticed_and_one_that_never_talked_is_left_alone() {
        let app = app();
        let look = || lock(&app.core).look_after_studio();
        assert_eq!(look(), Health::None);
        app.join(Role::Overlay, Outbox::test().0);
        assert_eq!(look(), Health::None);
        let old = app.join(Role::Studio, Outbox::test().0);
        assert_eq!((look(), look(), look()), (Health::Well, Health::Well, Health::Well));
        lock(&app.core).alive(old, true);
        assert_eq!((look(), look(), look()), (Health::Well, Health::Silent(2), Health::Silent(3)));
        lock(&app.core).alive(old, true);
        assert_eq!(look(), Health::Well);
        look();
        // A second window that is well is enough.
        app.join(Role::Studio, Outbox::test().0);
        assert_eq!(look(), Health::Well);
    }

    #[test]
    fn a_page_that_comes_back_by_itself_leaves_a_closed_mic_closed() {
        let app = app();
        let hello = || {
            let (out, got) = Outbox::test();
            let id = app.join(Role::Studio, out);
            let frame = got.recv().unwrap();
            let Ok(crate::ws::Incoming::Text(t)) = crate::ws::Reader::new(&frame[..], false).next() else { panic!() };
            (id, serde_json::from_str::<Value>(&t).unwrap()["micOff"] == true)
        };
        let (page, off) = hello();
        assert!(!off);
        lock(&app.core).alive(page, false);
        assert!(!hello().1, "opened by the user, the mic comes on as always");
        lock(&app.core).revive();
        assert!(hello().1 && !hello().1);
        lock(&app.core).alive(page, true);
        lock(&app.core).revive();
        assert!(!hello().1);
    }
}
