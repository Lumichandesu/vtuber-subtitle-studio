//! The local web server: the studio page, the overlay for OBS, and what both of them ask for.
//!
//! Listening on 127.0.0.1 keeps other computers out, but not web pages: any site open in the
//! streamer's browser can send requests to 127.0.0.1, and browsers apply no CORS to WebSockets.
//! Without these checks such a page could change the overlay or use the saved keys. Two checks close
//! that:
//!
//! - Host must be a loopback name. A DNS-rebinding page reaches us under its own host name.
//! - Origin, when the client sends one, must be the studio itself: this server's own address, or the
//!   Vite dev page on port 5173. Browsers always send Origin on WebSocket and cross-origin requests;
//!   OBS and tools such as curl send none and keep working.
use crate::app::{App, Local, Role};
use crate::captions::Heard;
use crate::engines::{Provider, Trouble};
use crate::settings::LANGS;
use crate::util::{lock, log, now_ms, spawn};
use crate::ws::{accept_key, read_head, Incoming, Outbox, Reader};
use crate::{export, obs};
use serde_json::{json, Value};
use std::fs::File;
use std::io::{BufReader, Error, ErrorKind, Read, Result, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

const DEFAULT_PORT: u16 = 18890;
const DEV_PORT: u16 = 5173;
const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 200;
/// A browser keeps its connections open for the next request; an unused one ends after this long.
const IDLE: Duration = Duration::from_secs(60);

// ---- port ------------------------------------------------------------------------------------

/// Takes the first free port. The one from last time comes first, so the address saved in OBS keeps working.
pub fn listen(wanted: Option<u16>, last: Option<u16>) -> Result<TcpListener> {
    let first = wanted.unwrap_or(DEFAULT_PORT);
    let last = last.filter(|_| wanted.is_none());
    // Windows can reserve whole port ranges (Hyper-V and WSL do), so a few far apart are tried too,
    // and at last whatever the system picks.
    let ports = last.into_iter().chain(first..first.saturating_add(50)).chain([28890, 38890, 8890, 0]);
    let mut err = Error::from(ErrorKind::AddrInUse);
    for port in ports {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(l) => return Ok(l),
            Err(e) => err = e,
        }
    }
    Err(err)
}

// ---- who may ask -----------------------------------------------------------------------------

fn is_loopback(host: &str, port: u16) -> bool {
    let host = host.trim().to_ascii_lowercase();
    ["127.0.0.1", "localhost", "[::1]"].into_iter().any(|name| {
        let Some(rest) = host.strip_prefix(name) else { return false };
        if rest.is_empty() { port == 80 } else { rest.strip_prefix(':') == Some(port.to_string().as_str()) }
    })
}

fn is_studio(origin: &str, port: u16) -> bool {
    let origin = origin.trim().to_ascii_lowercase();
    origin.strip_prefix("http://").is_some_and(|host| is_loopback(host, port) || is_loopback(host, DEV_PORT))
}

// ---- requests and answers --------------------------------------------------------------------

struct Request {
    method: String,
    /// Without the query, decoded.
    path: String,
    query: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
    fn says(&self, name: &str, word: &str) -> bool {
        self.header(name).is_some_and(|v| v.split(',').any(|w| w.trim().eq_ignore_ascii_case(word)))
    }
}

struct Answer {
    status: u16,
    kind: &'static str,
    more: Vec<(&'static str, String)>,
    body: Body,
}

enum Body {
    Bytes(Vec<u8>),
    File(File, u64),
}

impl Answer {
    fn text(status: u16, text: &str) -> Self {
        Self { status, kind: "text/plain; charset=utf-8", more: vec![], body: Body::Bytes(text.into()) }
    }
    fn json(value: Value) -> Self {
        Self::json_with(200, value)
    }
    fn json_with(status: u16, value: Value) -> Self {
        Self { status, kind: "application/json; charset=utf-8", more: vec![], body: Body::Bytes(value.to_string().into_bytes()) }
    }
    fn with(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.more.push((name, value.into()));
        self
    }
    fn missing() -> Self {
        Self::text(404, "Not found")
    }
}

fn read_request(from: &mut BufReader<TcpStream>, out: &mut TcpStream) -> Result<Option<Request>> {
    let bad = |what: &'static str| Error::new(ErrorKind::InvalidData, what);
    let head = match read_head(from) {
        // The browser closed a connection it no longer needs.
        Err(e) if matches!(e.kind(), ErrorKind::UnexpectedEof | ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted) => return Ok(None),
        other => other?,
    };
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut parsed = httparse::Request::new(&mut headers);
    parsed.parse(&head).map_err(|_| bad("not HTTP"))?;
    let (path, query) = parsed.path.unwrap_or("/").split_once('?').unwrap_or((parsed.path.unwrap_or("/"), ""));
    let mut req = Request {
        method: parsed.method.unwrap_or_default().into(),
        path: decode(path).ok_or(bad("bad address"))?,
        query: query.into(),
        headers: parsed.headers.iter().map(|h| (h.name.into(), String::from_utf8_lossy(h.value).into_owned())).collect(),
        body: vec![],
    };
    if req.header("transfer-encoding").is_some() {
        return Err(bad("a body without a length"));
    }
    let size = match req.header("content-length") {
        Some(n) => n.trim().parse::<usize>().ok().filter(|n| *n <= MAX_BODY).ok_or(bad("body too long"))?,
        None => 0,
    };
    if size > 0 {
        if req.says("expect", "100-continue") {
            out.write_all(b"HTTP/1.1 100 Continue\r\n\r\n")?;
        }
        req.body = vec![0; size];
        from.read_exact(&mut req.body)?;
    }
    Ok(Some(req))
}

/// Turns %20 and the like back into what they stand for.
fn decode(path: &str) -> Option<String> {
    let bytes = path.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            out.push(u8::from_str_radix(path.get(i + 1..i + 3)?, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn write_answer(out: &mut TcpStream, req: &Request, a: Answer, keep: bool) -> Result<()> {
    let reason = match a.status {
        200 => "OK",
        204 => "No Content",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        422 => "Unprocessable Entity",
        _ => "Error",
    };
    let size = match &a.body {
        Body::Bytes(b) => b.len() as u64,
        Body::File(_, n) => *n,
    };
    let mut head = format!("HTTP/1.1 {} {reason}\r\nContent-Type: {}\r\nContent-Length: {size}\r\n", a.status, a.kind);
    if let Some(origin) = req.header("origin") {
        // Only the studio gets this far (see `serve`).
        head += &format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n");
    }
    // No other page may show the studio in a frame of its own or guess at what a file is.
    head += "X-Content-Type-Options: nosniff\r\n";
    for (name, value) in &a.more {
        head += &format!("{name}: {value}\r\n");
    }
    head += if keep { "\r\n" } else { "Connection: close\r\n\r\n" };
    let mut bytes = head.into_bytes();
    let show = req.method != "HEAD";
    match a.body {
        Body::Bytes(b) => {
            if show {
                bytes.extend(b);
            }
            out.write_all(&bytes)
        }
        Body::File(file, n) => {
            out.write_all(&bytes)?;
            if show {
                std::io::copy(&mut file.take(n), out)?;
            }
            Ok(())
        }
    }
}

// ---- connections -----------------------------------------------------------------------------

pub struct Server {
    app: Arc<App>,
    ui: Option<PathBuf>,
    texts: Vec<PathBuf>,
    started: Instant,
    open: AtomicUsize,
    /// Ends the program, asked for by the program itself or a test.
    quit: Box<dyn Fn() + Send + Sync>,
}

impl Server {
    pub fn start(app: Arc<App>, listener: TcpListener, quit: impl Fn() + Send + Sync + 'static) {
        let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
        let here = std::env::current_dir().unwrap_or_default();
        let server = Arc::new(Self {
            app,
            ui: [exe.join("ui"), here.join("ui"), here.join("dist/ui")].into_iter().find(|p| p.join("index.html").is_file()),
            texts: vec![exe.join("LICENSE.txt"), here.join("LICENSE"), exe.join("THIRD-PARTY-NOTICES.txt"), here.join("dist/windows-free/THIRD-PARTY-NOTICES.txt")],
            started: Instant::now(),
            open: AtomicUsize::new(0),
            quit: Box::new(quit),
        });
        spawn("server", move || {
            for stream in listener.incoming() {
                let Ok(stream) = stream else {
                    std::thread::sleep(Duration::from_millis(50));
                    continue;
                };
                if server.open.load(Ordering::Relaxed) >= MAX_CONNECTIONS {
                    continue; // closes it
                }
                let server = server.clone();
                server.open.fetch_add(1, Ordering::Relaxed);
                spawn("connection", move || {
                    struct Count(Arc<Server>);
                    impl Drop for Count {
                        fn drop(&mut self) {
                            self.0.open.fetch_sub(1, Ordering::Relaxed);
                        }
                    }
                    let count = Count(server);
                    let _ = count.0.serve(stream);
                });
            }
        });
    }

    fn serve(&self, stream: TcpStream) -> Result<()> {
        stream.set_nodelay(true)?;
        stream.set_read_timeout(Some(IDLE))?;
        stream.set_write_timeout(Some(Duration::from_secs(30)))?;
        let mut out = stream.try_clone()?;
        let mut from = BufReader::new(stream);
        while let Some(req) = read_request(&mut from, &mut out)? {
            let port = self.app.port();
            if !req.header("host").is_some_and(|h| is_loopback(h, port)) {
                return write_answer(&mut out, &Request { headers: vec![], ..req }, Answer::text(403, "Forbidden: unknown host"), false);
            }
            if !req.header("origin").is_none_or(|o| is_studio(o, port)) {
                return write_answer(&mut out, &Request { headers: vec![], ..req }, Answer::text(403, "Forbidden: unknown origin"), false);
            }
            if req.path == "/ws" && req.says("upgrade", "websocket") {
                return self.page(&req, from, out);
            }
            let keep = !req.says("connection", "close");
            let answer = if req.method == "OPTIONS" {
                Answer::text(204, "").with("Access-Control-Allow-Methods", "GET, POST, DELETE").with("Access-Control-Allow-Headers", "Content-Type")
            } else {
                self.answer(&req)
            };
            write_answer(&mut out, &req, answer, keep)?;
            if !keep {
                break;
            }
        }
        Ok(())
    }

    // ---- files -------------------------------------------------------------------------------

    fn file(path: &Path, cache: &str) -> Option<Answer> {
        let file = File::open(path).ok()?;
        let about = file.metadata().ok().filter(|m| m.is_file())?;
        let kind = match path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
            "html" => "text/html; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "js" => "application/javascript; charset=utf-8",
            "json" => "application/json; charset=utf-8",
            "txt" | "" => "text/plain; charset=utf-8",
            "png" => "image/png",
            "webp" => "image/webp",
            "svg" => "image/svg+xml",
            "ico" => "image/x-icon",
            "woff2" => "font/woff2",
            _ => "application/octet-stream",
        };
        Some(Answer { status: 200, kind, more: vec![("Cache-Control", cache.into())], body: Body::File(file, about.len()) })
    }

    /// A file of the built studio. Only plain names below its folder: no "..", no drive, no other root.
    fn studio_file(&self, path: &str) -> Option<Answer> {
        let below = Path::new(path.trim_start_matches('/'));
        let plain = !path.contains(['\\', ':', '\0']) && below.components().all(|c| matches!(c, Component::Normal(_)));
        // Vite names every built asset after its content, so a browser may keep it until the next build.
        let cache = if path.starts_with("/assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
        Self::file(&self.ui.as_ref().filter(|_| plain)?.join(below), cache)
    }

    fn overlay() -> Answer {
        // Read from the source while developing, so a change shows after a reload.
        #[cfg(debug_assertions)]
        if let Some(answer) = Self::file(Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/public/overlay.html")), "no-cache") {
            return answer;
        }
        Answer { status: 200, kind: "text/html; charset=utf-8", more: vec![("Cache-Control", "no-cache".into())], body: Body::Bytes(include_bytes!("../public/overlay.html").to_vec()) }
    }

    fn first_text(&self, of: std::ops::Range<usize>) -> Answer {
        self.texts[of].iter().find_map(|p| Self::file(p, "no-cache")).unwrap_or_else(Answer::missing)
    }

    // ---- what can be asked -------------------------------------------------------------------

    fn answer(&self, req: &Request) -> Answer {
        let app = &self.app;
        let get = matches!(req.method.as_str(), "GET" | "HEAD");
        let core = || lock(&app.core);
        if get {
            let found = match req.path.as_str() {
                "/ping" => json!({ "status": "ok", "port": app.port(), "time": now_ms() }),
                "/api/health" => json!({ "status": "ok", "port": app.port(), "timestamp": now_ms(), "uptime": self.started.elapsed().as_secs_f64(), "subtitlesCount": core().session.len() }),
                "/api/config" => {
                    let keys = lock(&app.keys).status();
                    let core = core();
                    let s = &core.settings;
                    json!({ "port": app.port(), "style": s.style, "language": s.language.to_json(), "audio": s.audio, "presets": s.presets(), "glossary": s.glossary(), "keys": keys })
                }
                "/api/keys" => {
                    let keys = lock(&app.keys);
                    json!({ "keys": keys.status(), "place": keys.place() })
                }
                "/api/presets" => json!(core().settings.presets()),
                "/api/glossary" => json!(core().settings.glossary()),
                "/api/subtitles" => json!(core().session.lines().map(|l| l.to_json()).collect::<Vec<_>>()),
                "/api/export/srt" | "/api/export/vtt" => {
                    let core = core();
                    let lines = if req.query == "stream=before" { core.before.lines() } else { core.session.lines() };
                    return if req.path.ends_with("srt") { download(export::srt(lines), "text/plain; charset=utf-8", "srt") } else { download(export::vtt(lines), "text/vtt; charset=utf-8", "vtt") };
                }
                "/api/license" => return self.first_text(0..2),
                "/api/notices" => return self.first_text(2..4),
                "/overlay" => return Self::overlay(),
                path if path.starts_with("/api") || path.starts_with("/ws") || path.starts_with("/assets/") => return self.studio_file(path).filter(|_| path.starts_with("/assets/")).unwrap_or_else(Answer::missing),
                path => {
                    return self.studio_file(path).or_else(|| self.studio_file("/index.html")).unwrap_or_else(|| Answer::text(200, "VTuber Subtitle Studio is running. Its page has not been built yet: bun run build:ui"));
                }
            };
            return Answer::json(found);
        }

        let body: Value = if req.body.is_empty() { json!({}) } else { serde_json::from_slice(&req.body).unwrap_or(Value::Null) };
        if !body.is_object() {
            return Answer::text(422, "The body has to be a JSON object");
        }
        // A page of another site can send a form without asking first, but never JSON.
        if !req.body.is_empty() && !req.header("content-type").is_some_and(|t| t.trim_start().starts_with("application/json")) {
            return Answer::text(422, "The body has to be sent as application/json");
        }
        if let Some(id) = req.path.strip_prefix("/api/keys/") {
            return match (Provider::from_id(id), req.method.as_str()) {
                (None, _) => Answer::json_with(404, json!({ "success": false, "code": "server" })),
                (Some(p), "POST") => self.try_key(p, &body),
                (Some(p), "DELETE") => {
                    let removed = lock(&app.keys).remove(p).is_ok();
                    app.forget_trouble();
                    Answer::json(json!({ "success": removed, "keys": app.keys_changed() }))
                }
                _ => Answer::text(405, "Method not allowed"),
            };
        }
        if req.method != "POST" {
            return Answer::text(405, "Method not allowed");
        }
        let refused = |wrong: Vec<&str>| Answer::text(422, &format!("These make no sense: {}", wrong.join(", ")));
        match req.path.as_str() {
            // The program closes itself with this too, so settings changed a moment ago are still saved.
            "/api/shutdown" => {
                (self.quit)();
                Answer::json(json!({ "success": true }))
            }
            // Adds the overlay to the scene that is open in OBS. Pressed by the user, never on its own.
            "/api/obs/connect" => {
                let password = body["password"].as_str().filter(|p| !p.is_empty() && p.len() <= 1000).map(String::from);
                Answer::json(obs::add_overlay(&format!("http://127.0.0.1:{}/overlay", app.port()), password))
            }
            "/api/presets/apply" => match app.change_style(|s| s.apply_preset(body["presetId"].as_str().unwrap_or_default())) {
                Some(style) => Answer::json(json!({ "success": true, "style": style })),
                None => Answer::json(json!({ "success": false, "error": "Preset not found" })),
            },
            "/api/presets/save" => {
                let Some(name) = body["name"].as_str() else { return refused(vec!["name"]) };
                let mut core = core();
                let preset = core.settings.save_preset(format!("custom_{}", now_ms()), name, body["description"].as_str().unwrap_or_default());
                app.save_soon(&mut core);
                Answer::json(json!({ "success": true, "preset": preset }))
            }
            "/api/config/style" => {
                let mut wrong = vec![];
                let style = app.change_style(|s| {
                    wrong = s.change_style(&body);
                    true
                });
                if wrong.is_empty() { Answer::json(json!({ "success": true, "style": style })) } else { refused(wrong) }
            }
            "/api/config/language" => Answer::json(json!({ "success": true, "language": app.change_language(&body) })),
            "/api/config/audio" => {
                let mut core = core();
                let wrong = core.settings.change_audio(&body);
                app.save_soon(&mut core);
                if wrong.is_empty() { Answer::json(json!({ "success": true, "audio": core.settings.audio })) } else { refused(wrong) }
            }
            "/api/glossary" => match &body["items"] {
                Value::Array(items) => Answer::json(json!({ "success": true, "glossary": app.change_glossary(items.clone()) })),
                _ => refused(vec!["items"]),
            },
            // Shows a line as if it had been heard.
            "/api/subtitles/test" => {
                let text = body["text"].as_str().unwrap_or("こんにちは！今日も配信見に来てくれてありがとう！");
                let (line, work) = app.heard(&short(text, 2000), body["isFinal"] != false, Heard::default());
                let line = work.map_or(line, |w| app.run(w));
                Answer::json(json!({ "success": true, "subtitle": line.to_json() }))
            }
            "/api/subtitles/clear" => {
                core().clear();
                Answer::json(json!({ "success": true }))
            }
            _ => Answer::missing(),
        }
    }

    /// Tries a key with one short translation and saves it when it works. With no key in the body it
    /// tries the saved one. A key goes in and is never sent back out.
    fn try_key(&self, p: Provider, body: &Value) -> Answer {
        let key = body["key"].as_str().map(str::trim).filter(|k| !k.is_empty()).map(String::from);
        if key.as_ref().is_some_and(|k| k.len() > 500) {
            return Answer::text(422, "That is too long for a key");
        }
        let app = &self.app;
        let keep = || key.as_deref().is_some_and(|k| lock(&app.keys).set(p, k).is_ok());
        match app.test_key(p, key.clone()) {
            Ok(mut result) => {
                keep();
                app.forget_trouble();
                result["success"] = json!(true);
                result["keys"] = app.keys_changed();
                Answer::json(result)
            }
            Err(trouble) => {
                // These answers come only to a key the service knows, so the key itself is right: keep it.
                let known = matches!(trouble, Trouble::Quota | Trouble::RateLimited(_));
                let saved = known && keep();
                Answer::json(json!({ "success": false, "code": trouble.code(), "saved": saved, "keys": app.keys_changed() }))
            }
        }
    }

    // ---- live connection ---------------------------------------------------------------------

    /// Talks to one page until it closes.
    fn page(&self, req: &Request, from: BufReader<TcpStream>, mut stream: TcpStream) -> Result<()> {
        let Some(key) = req.header("sec-websocket-key") else { return write_answer(&mut stream, req, Answer::text(400, "Bad request"), false) };
        write!(stream, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n", accept_key(key.trim()))?;
        // A page may be silent for hours.
        stream.set_read_timeout(None)?;
        let role = match req.query.split('&').find_map(|p| p.strip_prefix("role=")) {
            Some("overlay") => Role::Overlay,
            Some("preview") => Role::Preview,
            _ => Role::Studio,
        };
        let out = Outbox::open(stream);
        let id = self.app.join(role, out.clone());
        struct Leave<'a>(&'a App, u64);
        impl Drop for Leave<'_> {
            fn drop(&mut self) {
                self.0.leave(self.1);
            }
        }
        let _leave = Leave(&self.app, id);
        let mut from = Reader::new(from, true);
        loop {
            match from.next()? {
                Incoming::Text(text) => match serde_json::from_str::<Value>(&text) {
                    Ok(m) => self.message(id, role, &out, &m),
                    Err(err) => log(&format!("[Page] Ignored a message that could not be read: {err}")),
                },
                Incoming::Ping(p) => drop(out.pong(&p)),
                Incoming::Close(_) => return Ok(()),
            }
        }
    }

    fn message(&self, page: u64, role: Role, out: &Outbox, m: &Value) {
        let app = &self.app;
        let kind = m["type"].as_str().unwrap_or_default();
        if kind == "ping" {
            out.send(crate::ws::text_frame(&json!({ "type": "pong", "timestamp": now_ms(), "clientTime": m["clientTime"] }).to_string()));
            return;
        }
        if role != Role::Studio {
            match kind {
                "hello" => lock(&app.core).overlay_is(page, m["obs"] == true),
                "shown" => lock(&app.core).shown(page, m),
                _ => {}
            }
            return;
        }
        match kind {
            "hello" => {
                let state = match m["local"].as_str() {
                    Some("ready") => Local::Ready,
                    Some("needs_download") => Local::NeedsDownload,
                    Some("unsupported") => Local::Unsupported,
                    _ => return,
                };
                lock(&app.core).local_is(page, state);
            }
            "alive" => lock(&app.core).alive(page, m["mic"] == true),
            "transcript_chunk" => {
                let text = short(m["text"].as_str().unwrap_or_default(), 2000);
                if text.is_empty() {
                    return;
                }
                let given: Vec<(String, String)> =
                    LANGS.iter().filter_map(|l| Some((l.to_string(), short(m["translations"][*l].as_str()?, 2000)))).filter(|(_, t)| !t.is_empty()).collect();
                let heard = Heard {
                    id: m["id"].as_str().map(|s| short(s, 100)).filter(|s| !s.is_empty()),
                    seq: m["seq"].as_i64(),
                    source: m["sourceLang"].as_str().filter(|l| LANGS.contains(l)).map(String::from),
                    client_time: m["clientTime"].as_f64().map(|t| t as i64),
                    translations: Some(given).filter(|g| !g.is_empty()),
                };
                if let Some(work) = app.heard(&text, m["isFinal"] != false, heard).1 {
                    app.run_apart(work);
                }
            }
            "translate_result" => lock(&app.core).captions.answer(&m["requestId"], &m["target"], &short(m["text"].as_str().unwrap_or_default(), 4000)),
            "update_style" => {
                app.change_style(|s| {
                    s.change_style(&m["payload"]);
                    true
                });
            }
            "update_language" => drop(app.change_language(&m["payload"])),
            "apply_preset" => drop(app.change_style(|s| s.apply_preset(m["presetId"].as_str().unwrap_or_default()))),
            "update_glossary" => {
                if let Value::Array(items) = &m["payload"] {
                    app.change_glossary(items.clone());
                }
            }
            "update_hidden_words" => app.change_hidden_words(&m["payload"]),
            "update_phrases" => app.change_phrases(&m["payload"]),
            "update_hotkeys" => app.change_hotkeys(&m["payload"]),
            "hide_subtitles" => lock(&app.core).hide(),
            "clear_subtitles" => lock(&app.core).clear(),
            _ => {}
        }
    }
}

fn download(text: String, kind: &'static str, ending: &str) -> Answer {
    Answer { status: 200, kind, more: vec![], body: Body::Bytes(text.into_bytes()) }.with("Content-Disposition", format!("attachment; filename=\"vtuber_stream_subtitles.{ending}\""))
}

/// Trimmed and no longer than this many characters.
fn short(text: &str, max: usize) -> String {
    text.chars().take(max).collect::<String>().trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_loopback_hosts_on_our_port_only() {
        for ok in ["127.0.0.1:18890", "LOCALHOST:18890", "[::1]:18890"] {
            assert!(is_loopback(ok, 18890), "{ok}");
        }
        for no in ["127.0.0.1:18891", "127.0.0.1", "evil.example:18890", "127.0.0.1.evil.example:18890", "127.0.0.1:188901", ""] {
            assert!(!is_loopback(no, 18890), "{no}");
        }
        assert!(is_loopback("localhost", 80));
    }

    #[test]
    fn accepts_the_studio_and_the_dev_page_as_origin() {
        for ok in ["http://127.0.0.1:18890", "http://localhost:18890", "http://localhost:5173"] {
            assert!(is_studio(ok, 18890), "{ok}");
        }
        for no in ["https://evil.example", "null", "*", "", "http://127.0.0.1:9999", "https://127.0.0.1:18890", "http://localhost.evil.example:18890", "http://localhost:18890/x", "http://a@localhost:18890"] {
            assert!(!is_studio(no, 18890), "{no}");
        }
    }

    #[test]
    fn goes_back_to_the_port_of_last_time_unless_it_is_taken() {
        let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let first = listen(None, Some(free)).unwrap();
        assert_eq!(first.local_addr().unwrap().port(), free);
        assert_ne!(listen(None, Some(free)).unwrap().local_addr().unwrap().port(), free);
        assert!(listen(Some(free), Some(1)).unwrap().local_addr().unwrap().port() > free);
    }

    #[test]
    fn reads_addresses() {
        assert_eq!(decode("/a%20b%2e").as_deref(), Some("/a b."));
        assert_eq!((decode("/%zz"), decode("/%4"), decode("/%ff")), (None, None, None));
    }
}
