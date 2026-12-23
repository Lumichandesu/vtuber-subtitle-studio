//! Puts the subtitles into OBS for the user, over obs-websocket 5 (built into OBS 28 and later).
//! Protocol: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
//!
//! Runs only when the user presses the button. The port and password come from OBS's own settings
//! file on this PC and are used for this one local connection, never stored or shown.
use crate::ws::Client;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;

const SOURCE_NAME: &str = "Subtitle Studio";
const DEFAULT_PORT: u16 = 4455;

#[derive(Debug, PartialEq)]
pub struct ObsSettings {
    pub port: u16,
    pub password: Option<String>,
}

fn obs_folder() -> PathBuf {
    let var = |name: &str| std::env::var_os(name).map(PathBuf::from).unwrap_or_default();
    if cfg!(windows) {
        var("APPDATA").join("obs-studio")
    } else if cfg!(target_os = "macos") {
        var("HOME").join("Library/Application Support/obs-studio")
    } else {
        std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| var("HOME").join(".config")).join("obs-studio")
    }
}

/// Reads the WebSocket settings OBS saved: a JSON file in current versions, global.ini before that.
fn read_settings(folder: &Path) -> ObsSettings {
    let filled = |s: &str| Some(s.to_string()).filter(|s| !s.is_empty());
    if let Ok(raw) = std::fs::read_to_string(folder.join("plugin_config/obs-websocket/config.json")) {
        if let Ok(raw) = serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')) {
            return ObsSettings {
                port: raw["server_port"].as_u64().and_then(|p| u16::try_from(p).ok()).filter(|p| *p > 0).unwrap_or(DEFAULT_PORT),
                password: raw["server_password"].as_str().filter(|_| raw["auth_required"] != false).and_then(filled),
            };
        }
    }
    let ini = std::fs::read_to_string(folder.join("global.ini")).unwrap_or_default();
    let mut ours = false;
    let mut found = ObsSettings { port: DEFAULT_PORT, password: None };
    let mut needs_password = true;
    for line in ini.lines().map(str::trim) {
        if line.starts_with('[') {
            ours = line == "[OBSWebSocket]";
        }
        let Some((name, value)) = line.split_once('=').filter(|_| ours) else { continue };
        match name {
            "ServerPort" => found.port = value.trim().parse().unwrap_or(DEFAULT_PORT),
            "ServerPassword" => found.password = filled(value.trim()),
            "AuthRequired" => needs_password = value.trim() != "false",
            _ => {}
        }
    }
    found.password = found.password.filter(|_| needs_password);
    found
}

/// The reply to OBS's challenge, so the password itself is never sent.
fn auth_reply(password: &str, salt: &str, challenge: &str) -> String {
    let sha = |s: String| STANDARD.encode(Sha256::digest(s));
    sha(sha(format!("{password}{salt}")) + challenge)
}

enum Refusal {
    /// Nothing listens there.
    Nobody,
    Password,
    Other(String),
}

struct Obs {
    ws: Client,
    next_id: u32,
}

impl Obs {
    fn open(s: &ObsSettings) -> Result<Obs, Refusal> {
        let mut ws = Client::connect(s.port, Duration::from_secs(3)).map_err(|_| Refusal::Nobody)?;
        let hello = |ws: &mut Client| ws.receive().map(|t| serde_json::from_str::<Value>(&t).unwrap_or_default());
        let auth = hello(&mut ws).map_err(|_| Refusal::Nobody)?["d"]["authentication"].clone();
        let mut identify = json!({ "op": 1, "d": { "rpcVersion": 1, "eventSubscriptions": 0 } });
        if auth.is_object() {
            let password = s.password.as_deref().ok_or(Refusal::Password)?;
            identify["d"]["authentication"] = json!(auth_reply(password, auth["salt"].as_str().unwrap_or(""), auth["challenge"].as_str().unwrap_or("")));
        }
        ws.send(&identify.to_string()).map_err(|e| Refusal::Other(e.to_string()))?;
        match hello(&mut ws) {
            Ok(m) if m["op"] == 2 => Ok(Obs { ws, next_id: 1 }),
            Err(Some(4009)) => Err(Refusal::Password),
            Err(Some(code)) => Err(Refusal::Other(format!("closed ({code})"))),
            _ => Err(Refusal::Other("OBS did not answer".into())),
        }
    }

    fn ask(&mut self, kind: &str, data: Value) -> Result<Value, String> {
        let id = self.next_id.to_string();
        self.next_id += 1;
        self.ws.send(&json!({ "op": 6, "d": { "requestType": kind, "requestId": id, "requestData": data } }).to_string()).map_err(|e| format!("{kind}: {e}"))?;
        loop {
            let m: Value = serde_json::from_str(&self.ws.receive().map_err(|_| format!("{kind}: no answer"))?).unwrap_or_default();
            if m["op"] != 7 || m["d"]["requestId"] != id.as_str() {
                continue;
            }
            let status = &m["d"]["requestStatus"];
            return if status["result"] == true { Ok(m["d"]["responseData"].clone()) } else { Err(format!("{kind}: {}", status["comment"].as_str().map_or_else(|| status["code"].to_string(), String::from))) };
        }
    }
}

fn is_ours(url: &Value) -> bool {
    let Some(rest) = url.as_str().and_then(|u| u.strip_prefix("http://").or(u.strip_prefix("https://"))) else { return false };
    let Some(rest) = rest.strip_prefix("127.0.0.1").or(rest.strip_prefix("localhost")) else { return false };
    let path = match rest.strip_prefix(':') {
        Some(port) => port.trim_start_matches(|c: char| c.is_ascii_digit()),
        None => rest,
    };
    path == "/overlay" || path.starts_with("/overlay?")
}

/// Adds the overlay to the scene on air, or brings an earlier one up to date. The answer has a "state":
/// "added" or "updated" with the scene, "obs_closed", "websocket_off" (OBS is open, but its WebSocket
/// server is switched off, as in a new OBS), "needs_password", or "failed" with a reason.
pub fn add_overlay(url: &str, password: Option<String>) -> Value {
    let mut settings = read_settings(&obs_folder());
    if password.is_some() {
        settings.password = password;
    }
    add_with(url, &settings, obs_is_running)
}

fn add_with(url: &str, settings: &ObsSettings, running: impl Fn() -> bool) -> Value {
    let mut obs = match Obs::open(settings) {
        Ok(obs) => obs,
        Err(Refusal::Password) => return json!({ "state": "needs_password" }),
        Err(Refusal::Other(reason)) => return json!({ "state": "failed", "reason": reason }),
        Err(Refusal::Nobody) => return json!({ "state": if running() { "websocket_off" } else { "obs_closed" } }),
    };
    match put(&mut obs, url) {
        Ok((state, scene)) => json!({ "state": state, "scene": scene }),
        Err(reason) => json!({ "state": "failed", "reason": reason }),
    }
}

fn put(obs: &mut Obs, url: &str) -> Result<(&'static str, Value), String> {
    let video = obs.ask("GetVideoSettings", json!({}))?;
    let scene = obs.ask("GetCurrentProgramScene", json!({}))?;
    let scene = if scene["sceneName"].is_string() { scene["sceneName"].clone() } else { scene["currentProgramSceneName"].clone() };
    let settings = json!({
        "url": url, "width": video["baseWidth"], "height": video["baseHeight"],
        // The overlay has no sound and must keep its connection while another scene is on air.
        "reroute_audio": false, "shutdown": false, "restart_when_active": false,
    });

    let names = |v: Value| -> Vec<String> { v["inputs"].as_array().into_iter().flatten().filter_map(|i| i["inputName"].as_str().map(String::from)).collect() };
    for name in names(obs.ask("GetInputList", json!({ "inputKind": "browser_source" }))?) {
        if !is_ours(&obs.ask("GetInputSettings", json!({ "inputName": name }))?["inputSettings"]["url"]) {
            continue;
        }
        obs.ask("SetInputSettings", json!({ "inputName": name, "inputSettings": settings }))?;
        let items = obs.ask("GetSceneItemList", json!({ "sceneName": scene }))?;
        match items["sceneItems"].as_array().into_iter().flatten().find(|i| i["sourceName"] == name.as_str()) {
            None => drop(obs.ask("CreateSceneItem", json!({ "sceneName": scene, "sourceName": name }))?),
            Some(item) if item["sceneItemEnabled"] != true => drop(obs.ask("SetSceneItemEnabled", json!({ "sceneName": scene, "sceneItemId": item["sceneItemId"], "sceneItemEnabled": true }))?),
            Some(_) => {}
        }
        return Ok(("updated", scene));
    }

    let taken = names(obs.ask("GetInputList", json!({}))?);
    let name = (1..).map(|n| if n == 1 { SOURCE_NAME.to_string() } else { format!("{SOURCE_NAME} {n}") }).find(|n| !taken.contains(n)).unwrap_or_default();
    obs.ask("CreateInput", json!({ "sceneName": scene, "inputName": name, "inputKind": "browser_source", "inputSettings": settings, "sceneItemEnabled": true }))?;
    Ok(("added", scene))
}

#[cfg(windows)]
fn obs_is_running() -> bool {
    crate::windows::is_running("obs64.exe")
}
#[cfg(not(windows))]
fn obs_is_running() -> bool {
    std::process::Command::new("pgrep").args(["-x", "obs"]).stdout(std::process::Stdio::null()).status().is_ok_and(|s| s.success())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ws::{accept_key, read_head, text_frame, Incoming, Reader};
    use std::io::Write;
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    const URL: &str = "http://127.0.0.1:18890/overlay";

    #[derive(Clone)]
    struct Source {
        name: String,
        settings: Value,
        in_scene: bool,
        enabled: bool,
    }
    fn source(name: &str, url: &str, in_scene: bool, enabled: bool) -> Source {
        Source { name: name.into(), settings: json!({ "url": url }), in_scene, enabled }
    }

    /// The parts of obs-websocket 5 the button uses.
    struct FakeObs {
        port: u16,
        sources: Arc<Mutex<Vec<Source>>>,
        heard: Arc<Mutex<String>>,
    }

    fn fake(password: Option<&'static str>, sources: Vec<Source>) -> FakeObs {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let sources = Arc::new(Mutex::new(sources));
        let heard = Arc::new(Mutex::new(String::new()));
        let (all, log) = (sources.clone(), heard.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let head = String::from_utf8(read_head(&mut stream).unwrap()).unwrap();
                let key = head.lines().find_map(|l| l.strip_prefix("Sec-WebSocket-Key: ")).unwrap();
                write!(stream, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n", accept_key(key)).unwrap();
                let (salt, challenge) = ("c2FsdA==", "Y2hhbGxlbmdl");
                let auth = password.map(|_| json!({ "salt": salt, "challenge": challenge }));
                stream.write_all(&text_frame(&json!({ "op": 0, "d": { "rpcVersion": 1, "authentication": auth } }).to_string())).unwrap();
                let mut from = Reader::new(stream.try_clone().unwrap(), true);
                while let Ok(Incoming::Text(raw)) = from.next() {
                    log.lock().unwrap().push_str(&raw);
                    let m: Value = serde_json::from_str(&raw).unwrap();
                    let d = &m["d"];
                    if m["op"] == 1 {
                        if password.is_some_and(|p| d["authentication"] != auth_reply(p, salt, challenge)) {
                            stream.write_all(&[0x88, 2, 0x0f, 0xa9]).unwrap(); // 4009
                            break;
                        }
                        stream.write_all(&text_frame(&json!({ "op": 2, "d": { "negotiatedRpcVersion": 1 } }).to_string())).unwrap();
                        continue;
                    }
                    let answer = reply(&mut all.lock().unwrap(), d["requestType"].as_str().unwrap(), &d["requestData"]);
                    stream.write_all(&text_frame(&json!({ "op": 7, "d": { "requestType": d["requestType"], "requestId": d["requestId"], "requestStatus": { "result": true, "code": 100 }, "responseData": answer } }).to_string())).unwrap();
                }
            }
        });
        FakeObs { port, sources, heard }
    }

    fn reply(all: &mut Vec<Source>, kind: &str, d: &Value) -> Value {
        let at = |all: &[Source], name: &Value| all.iter().position(|s| s.name == name.as_str().unwrap()).unwrap();
        match kind {
            "GetVideoSettings" => json!({ "baseWidth": 1920, "baseHeight": 1080 }),
            "GetCurrentProgramScene" => json!({ "sceneName": "Main" }),
            "GetInputList" => json!({ "inputs": all.iter().map(|s| json!({ "inputName": s.name })).collect::<Vec<_>>() }),
            "GetInputSettings" => json!({ "inputSettings": all[at(all, &d["inputName"])].settings }),
            "SetInputSettings" => {
                let i = at(all, &d["inputName"]);
                all[i].settings.as_object_mut().unwrap().extend(d["inputSettings"].as_object().unwrap().clone());
                json!({})
            }
            "GetSceneItemList" => json!({ "sceneItems": all.iter().enumerate().filter(|(_, s)| s.in_scene).map(|(i, s)| json!({ "sourceName": s.name, "sceneItemId": i, "sceneItemEnabled": s.enabled })).collect::<Vec<_>>() }),
            "SetSceneItemEnabled" => {
                all[d["sceneItemId"].as_u64().unwrap() as usize].enabled = d["sceneItemEnabled"] == true;
                json!({})
            }
            "CreateSceneItem" => {
                let i = at(all, &d["sourceName"]);
                all[i].in_scene = true;
                json!({})
            }
            "CreateInput" => {
                all.push(Source { name: d["inputName"].as_str().unwrap().into(), settings: d["inputSettings"].clone(), in_scene: true, enabled: true });
                json!({})
            }
            other => panic!("{other}"),
        }
    }

    fn press(obs: &FakeObs, password: Option<&str>) -> Value {
        add_with(URL, &ObsSettings { port: obs.port, password: password.map(String::from) }, || false)
    }

    #[test]
    fn adds_a_browser_source_the_size_of_the_canvas_to_the_scene_on_air() {
        let obs = fake(None, vec![source("Game", "", true, true)]);
        assert_eq!(press(&obs, None), json!({ "state": "added", "scene": "Main" }));
        let s = obs.sources.lock().unwrap()[1].clone();
        assert_eq!((s.name.as_str(), s.in_scene), ("Subtitle Studio", true));
        assert_eq!((&s.settings["url"], &s.settings["width"], &s.settings["height"], &s.settings["shutdown"]), (&json!(URL), &json!(1920), &json!(1080), &json!(false)));
    }

    #[test]
    fn brings_an_earlier_source_up_to_date_instead_of_adding_a_second_one() {
        let obs = fake(None, vec![source("My subs", "http://localhost:18891/overlay", true, false)]);
        assert_eq!(press(&obs, None)["state"], "updated");
        let all = obs.sources.lock().unwrap();
        assert_eq!((all.len(), all[0].enabled, &all[0].settings["url"]), (1, true, &json!(URL)));
    }

    #[test]
    fn puts_it_into_the_current_scene_when_it_is_only_in_another_one() {
        let obs = fake(None, vec![source("Subtitle Studio", URL, false, true)]);
        assert_eq!(press(&obs, None)["state"], "updated");
        assert!(obs.sources.lock().unwrap()[0].in_scene);
    }

    #[test]
    fn does_not_touch_a_source_of_the_same_name_that_is_not_ours() {
        let obs = fake(None, vec![source("Subtitle Studio", "https://example.com", true, true)]);
        assert_eq!(press(&obs, None)["state"], "added");
        let all = obs.sources.lock().unwrap();
        assert_eq!((all[1].name.as_str(), &all[0].settings["url"]), ("Subtitle Studio 2", &json!("https://example.com")));
    }

    #[test]
    fn signs_in_with_the_password_and_asks_for_it_when_it_is_missing_or_wrong() {
        let obs = fake(Some("hunter2"), vec![]);
        assert_eq!(press(&obs, None), json!({ "state": "needs_password" }));
        assert_eq!(press(&obs, Some("nope")), json!({ "state": "needs_password" }));
        assert_eq!(press(&obs, Some("hunter2"))["state"], "added");
        assert!(!obs.heard.lock().unwrap().contains("hunter2"));
    }

    #[test]
    fn says_whether_obs_is_closed_or_only_its_door() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let settings = ObsSettings { port, password: None };
        assert_eq!(add_with(URL, &settings, || false), json!({ "state": "obs_closed" }));
        assert_eq!(add_with(URL, &settings, || true), json!({ "state": "websocket_off" }));
    }

    #[test]
    fn knows_its_own_address() {
        for (url, ours) in [(URL, true), ("http://localhost/overlay?x=1", true), ("http://localhost:1/overlays", false), ("http://127.0.0.1.evil.example/overlay", false), ("https://example.com/overlay", false)] {
            assert_eq!(is_ours(&json!(url)), ours, "{url}");
        }
    }

    #[test]
    fn reads_obs_settings_new_and_old() {
        let dir = crate::testing::temp_dir("obs");
        assert_eq!(read_settings(&dir), ObsSettings { port: 4455, password: None });
        std::fs::write(dir.join("global.ini"), "[General]\nFirstRun=true\n\n[OBSWebSocket]\nServerEnabled=true\nServerPort=4456\nAuthRequired=false\nServerPassword=old\n\n[Other]\nServerPort=1\n").unwrap();
        assert_eq!(read_settings(&dir), ObsSettings { port: 4456, password: None });
        std::fs::create_dir_all(dir.join("plugin_config/obs-websocket")).unwrap();
        std::fs::write(dir.join("plugin_config/obs-websocket/config.json"), "\u{feff}{\"server_enabled\":true,\"server_port\":4460,\"auth_required\":true,\"server_password\":\"abc\"}").unwrap();
        assert_eq!(read_settings(&dir), ObsSettings { port: 4460, password: Some("abc".into()) });
    }
}
