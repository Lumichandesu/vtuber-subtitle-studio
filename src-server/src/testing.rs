//! What the tests share.
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("vss-{name}-{}-{}", std::process::id(), crate::util::now_ms()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[derive(Clone)]
pub struct Call {
    pub path: String,
    pub head: String,
    pub body: Value,
}

/// Answers like the three translation services, on this PC.
pub struct FakeServices {
    pub base: String,
    calls: Arc<Mutex<Vec<Call>>>,
    next: Arc<Mutex<Option<(u16, Value)>>>,
}

impl FakeServices {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let calls = Arc::new(Mutex::new(vec![]));
        let next: Arc<Mutex<Option<(u16, Value)>>> = Default::default();
        let (log, special) = (calls.clone(), next.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let (mut stream, log, special) = (stream.unwrap(), log.clone(), special.clone());
                std::thread::spawn(move || {
                    let Ok(head) = crate::ws::read_head(&mut stream) else { return };
                    let head = String::from_utf8(head).unwrap();
                    let size = head.lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|n| n.trim().parse::<usize>().unwrap())).unwrap_or(0);
                    let mut body = vec![0; size];
                    stream.read_exact(&mut body).unwrap();
                    let body: Value = serde_json::from_slice(&body).unwrap_or_default();
                    let path = head.split(' ').nth(1).unwrap().to_string();
                    let (status, answer) = special.lock().unwrap().take().unwrap_or_else(|| (200, usual(&path, &body)));
                    log.lock().unwrap().push(Call { path, head, body });
                    let answer = answer.to_string();
                    let _ = write!(stream, "HTTP/1.1 {status} X\r\nRetry-After: 7\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}", answer.len());
                });
            }
        });
        Self { base, calls, next }
    }

    pub fn calls(&self) -> Vec<Call> {
        self.calls.lock().unwrap().clone()
    }

    /// What the next call is answered, in place of a translation.
    pub fn next(&self, status: u16, body: Value) {
        *self.next.lock().unwrap() = Some((status, body));
    }
}

fn usual(path: &str, body: &Value) -> Value {
    let text = |lang: &str| match lang {
        "th" => "คำแปลภาษาไทย",
        "en" => "English translation, with a comma",
        _ => "日本語の翻訳",
    };
    let all = |langs: &Value| Value::Object(langs.as_array().unwrap().iter().map(|l| (l.as_str().unwrap().to_string(), json!(text(l.as_str().unwrap())))).collect()).to_string();
    match path.split('/').nth(1) {
        Some("gemini") => json!({ "candidates": [{ "content": { "parts": [{ "text": all(&body["generationConfig"]["responseSchema"]["required"]) }] } }] }),
        Some("openai") => json!({ "choices": [{ "message": { "content": all(&body["response_format"]["json_schema"]["schema"]["required"]) } }] }),
        _ => json!({ "data": { "translations": [{ "translatedText": text(body["target"].as_str().unwrap()) }] } }),
    }
}
