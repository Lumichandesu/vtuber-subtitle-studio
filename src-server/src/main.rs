//! VTuber Subtitle Studio: one small program that opens the studio in Chrome or Edge, shows the
//! subtitles in OBS, and has them translated.
//!
//! - Started like any program on Windows, it lives in the tray and closes with the studio's window
//!   (windows.rs).
//! - `--server` runs only the server and writes its log to the console, for development and tests. On
//!   other systems that is all there is.
//! - `--quit` closes a running copy (the installer uses it), `--forget-keys` deletes the saved API keys
//!   (the uninstaller, when the user wants their data gone too).
#![cfg_attr(windows, windows_subsystem = "windows")]

mod app;
mod cache;
mod captions;
mod engines;
mod export;
mod glossary;
mod hidden;
mod hotkeys;
mod journal;
mod keys;
mod obs;
mod phrases;
mod romaji;
mod server;
mod session;
mod settings;
#[cfg(test)]
mod testing;
mod util;
#[cfg(windows)]
mod windows;
mod ws;

use app::App;
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn key_store(config: &Path) -> keys::KeyStore {
    // VSS_KEY_FILE keeps keys in that file instead of the system's key store (tests, portable setups).
    let own = env("VSS_KEY_FILE");
    let file = own.as_ref().map(PathBuf::from).unwrap_or_else(|| config.with_file_name("vtuber_keys.json"));
    keys::KeyStore::new(file, own.is_none(), env)
}

/// Starts everything but the window. `quit` is run when a request asks the program to end.
fn start(config: PathBuf, quit: impl Fn(&Arc<App>) + Send + Sync + 'static) -> std::io::Result<Arc<App>> {
    let (settings, old_keys) = settings::Settings::load(&config);
    let listener = server::listen(env("PORT").and_then(|p| p.parse().ok()), settings.last_port)?;
    let port = listener.local_addr()?.port();
    let disk = app::open_cache(cache::place(&config, env("VSS_CACHE_PATH").as_deref(), env("VSS_CACHE_MB").as_deref()));
    // Only a build made for tests can be pointed at other services than the real ones.
    let stand_in = if cfg!(debug_assertions) { env("VSS_TEST_SERVICES") } else { None };
    let kept = journal::open(config.with_file_name("vtuber_session.jsonl"), config.with_file_name("vtuber_session_before.jsonl"));
    let app = App::new((settings, old_keys), config.clone(), key_store(&config), disk, engines::Services::new(stand_in), kept);
    app.set_port(port);
    let mine = app.clone();
    server::Server::start(app.clone(), listener, move || quit(&mine));
    // Whoever started this reads the port here.
    let _ = std::fs::write(config.with_file_name("active_port.txt"), port.to_string());
    util::log(&format!("VTuber Subtitle Studio {}\nStudio:      http://127.0.0.1:{port}\nOBS overlay: http://127.0.0.1:{port}/overlay", env!("CARGO_PKG_VERSION")));
    app.warm_up();
    let trim = app.clone();
    util::after(cache::FIRST_TRIM, move || {
        if let Some(disk) = util::lock(&trim.disk).as_mut() {
            disk.trim();
        }
    });
    Ok(app)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let has = |flag: &str| args.iter().any(|a| a == flag);
    let config = std::path::absolute(env("VSS_CONFIG_PATH").unwrap_or_else(|| "vtuber_config.json".into())).unwrap_or_default();

    if has("--forget-keys") {
        let mut keys = key_store(&config);
        for p in engines::Provider::ALL {
            let _ = keys.remove(p);
        }
        return;
    }
    #[cfg(windows)]
    if !has("--server") {
        std::process::exit(windows::run(has("--quit")));
    }

    if let Some(dir) = config.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let end = |app: &Arc<App>| {
        let app = app.clone();
        util::after(std::time::Duration::from_millis(50), move || {
            app.close();
            std::process::exit(0);
        });
    };
    match start(config, end) {
        Ok(_app) => loop {
            std::thread::park();
        },
        Err(err) => {
            eprintln!("The server could not start: {err}");
            std::process::exit(1);
        }
    }
}
