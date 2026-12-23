//! Everything the program knows while it runs, and who is told when it changes.
use crate::cache::{DiskCache, SaveIn};
use crate::captions::Captions;
use crate::engines::Services;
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
}

/// Everything that changes. Whoever holds it does no waiting: no network and no disk but one lookup.
pub struct Core {
    pub settings: Settings,
    pub session: Session,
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
        self.session.put(line);
    }

    /// Takes the overlay's text away. The session stays, so a stopped mic does not lose the export.
    pub fn hide(&mut self) {
        self.tell_raw(To::Everyone, &json!({ "type": "subtitles_cleared" }));
    }

    pub fn clear(&mut self) {
        self.session.clear();
        self.hide();
        self.tell_raw(To::Studio, &json!({ "type": "history_cleared" }));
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

    pub fn local_is(&mut self, page: u64, state: Local) {
        self.next_id += 1;
        let order = self.next_id;
        if let Some(p) = self.pages.iter_mut().find(|p| p.id == page) {
            p.local = Some((state, order));
        }
    }
}

impl App {
    pub fn new(settings: (Settings, OldKeys), config_path: PathBuf, mut keys: KeyStore, disk: Option<DiskCache>, services: Services) -> Arc<App> {
        let first_run = !config_path.exists();
        let moved = keys.load(settings.1);
        let app = Arc::new(App {
            core: Mutex::new(Core { settings: settings.0, session: Session::default(), captions: Captions::default(), pages: vec![], next_id: 0, unsaved: false }),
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
            hello["firstRun"] = json!(self.first_run);
        }
        out.send(text_frame(&hello.to_string()));
        core.pages.push(Page { id, role, out, in_obs: false, local: None });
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
