//! The user's own API keys.
//!
//! - Kept in Windows Credential Manager, tied to the Windows account. Where there is none, or it
//!   refuses, they go to `vtuber_keys.json` next to the settings, readable by this user only.
//! - Never part of the settings file, the messages to the pages or the log. The studio gets only "a
//!   key is saved" and its last four characters; the overlay gets nothing.
//! - GEMINI_API_KEY, OPENAI_API_KEY and GOOGLE_TRANSLATE_API_KEY still work for a provider with no
//!   saved key.
use crate::engines::Provider;
use crate::settings::OldKeys;
use crate::util::log;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Error, Result};
use std::path::{Path, PathBuf};

fn env_name(p: Provider) -> &'static str {
    match p {
        Provider::Gemini => "GEMINI_API_KEY",
        Provider::GoogleCloud => "GOOGLE_TRANSLATE_API_KEY",
        Provider::OpenAi => "OPENAI_API_KEY",
    }
}

pub struct KeyStore {
    saved: HashMap<Provider, String>,
    from_env: HashMap<Provider, String>,
    file: PathBuf,
    /// Whether the system's own key store is used; the file otherwise.
    system: bool,
}

impl KeyStore {
    pub fn new(file: PathBuf, system: bool, env: impl Fn(&str) -> Option<String>) -> Self {
        let from_env = Provider::ALL.into_iter().filter_map(|p| Some((p, env(env_name(p))?.trim().to_string()))).filter(|(_, k)| !k.is_empty()).collect();
        Self { saved: HashMap::new(), from_env, file, system: system && cfg!(windows) }
    }

    pub fn place(&self) -> &'static str {
        if self.system { "os" } else { "file" }
    }

    fn give_up_on_system(&mut self) {
        log("[Keys] The system key store is not available; keeping keys in a file next to the settings.");
        self.system = false;
    }

    /// Reads the saved keys once at start, and moves in the ones an older version kept in the settings
    /// file. True when the settings file may now be written without them.
    pub fn load(&mut self, old: OldKeys) -> bool {
        for p in Provider::ALL {
            let mut key = None;
            if self.system {
                match system::get(p.id()) {
                    Ok(k) => key = k,
                    Err(_) => self.give_up_on_system(),
                }
            }
            if let Some(key) = key.or_else(|| read(&self.file).remove(p.id())) {
                self.saved.insert(p, key);
            }
        }
        let mut moved = !old.0.is_empty();
        for (p, key) in old.0 {
            if !self.saved.contains_key(&p) {
                moved &= self.set(p, &key).is_ok();
            }
        }
        moved
    }

    /// The key to use now.
    pub fn get(&self, p: Provider) -> Option<String> {
        self.saved.get(&p).or(self.from_env.get(&p)).cloned()
    }

    pub fn set(&mut self, p: Provider, key: &str) -> Result<()> {
        if self.system && system::set(p.id(), key).is_err() {
            self.give_up_on_system();
        }
        if !self.system {
            let mut all = read(&self.file);
            all.insert(p.id().into(), key.into());
            write(&self.file, &all)?;
        }
        self.saved.insert(p, key.into());
        Ok(())
    }

    pub fn remove(&mut self, p: Provider) -> Result<()> {
        if self.system && system::remove(p.id()).is_err() {
            self.give_up_on_system();
        }
        let mut all = read(&self.file);
        if all.remove(p.id()).is_some() {
            write(&self.file, &all)?;
        }
        self.saved.remove(&p);
        Ok(())
    }

    /// What the studio may know: whether there is a key, and its end to tell two keys apart.
    pub fn status(&self) -> Value {
        let one = |p: Provider| match self.get(p) {
            None => json!({ "set": false }),
            Some(key) => {
                let mut end: Vec<char> = key.chars().rev().take(4).collect();
                end.reverse();
                json!({ "set": true, "hint": end.into_iter().collect::<String>(), "from": if self.saved.contains_key(&p) { "saved" } else { "env" } })
            }
        };
        Value::Object(Provider::ALL.into_iter().map(|p| (p.id().to_string(), one(p))).collect::<Map<_, _>>())
    }
}

// ---- file ------------------------------------------------------------------------------------

fn read(file: &Path) -> HashMap<String, String> {
    let all: Value = std::fs::read_to_string(file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    all.as_object().into_iter().flatten().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).collect()
}

fn write(file: &Path, keys: &HashMap<String, String>) -> Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let text = serde_json::to_string_pretty(keys).map_err(Error::other)?;
    std::io::Write::write_all(&mut options.open(file)?, text.as_bytes())
}

// ---- Windows Credential Manager ---------------------------------------------------------------

#[cfg(windows)]
mod system {
    //! The same entries that versions 1.0.6 and 1.0.7 made, so an update keeps the keys: a generic
    //! credential "VTuber Subtitle Studio/gemini" with the key as UTF-8.
    use std::io::{Error, Result};
    use std::ptr::{null_mut, slice_from_raw_parts};
    use windows_sys::Win32::Foundation::ERROR_NOT_FOUND;
    use windows_sys::Win32::Security::Credentials::*;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }
    fn target(id: &str) -> Vec<u16> {
        wide(&format!("VTuber Subtitle Studio/{id}"))
    }
    fn missing(err: Error) -> Result<()> {
        if err.raw_os_error() == Some(ERROR_NOT_FOUND as i32) { Ok(()) } else { Err(err) }
    }

    pub fn get(id: &str) -> Result<Option<String>> {
        let mut found: *mut CREDENTIALW = null_mut();
        // SAFETY: the target is a zero-ended string; Windows gives back one block, freed below.
        unsafe {
            if CredReadW(target(id).as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 {
                return missing(Error::last_os_error()).map(|_| None);
            }
            let c = &*found;
            let key = if c.CredentialBlob.is_null() { None } else { String::from_utf8((*slice_from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize)).to_vec()).ok() };
            CredFree(found.cast());
            Ok(key.filter(|k| !k.is_empty()))
        }
    }

    pub fn set(id: &str, key: &str) -> Result<()> {
        let (mut target, mut name, mut blob) = (target(id), wide(id), key.as_bytes().to_vec());
        // SAFETY: every pointer lives until the call is back; Windows copies what it keeps.
        unsafe {
            let mut c: CREDENTIALW = std::mem::zeroed();
            c.Type = CRED_TYPE_GENERIC;
            c.TargetName = target.as_mut_ptr();
            c.UserName = name.as_mut_ptr();
            c.CredentialBlobSize = blob.len() as u32;
            c.CredentialBlob = blob.as_mut_ptr();
            // Stays on this PC; "enterprise" could follow a roaming profile to other machines.
            c.Persist = CRED_PERSIST_LOCAL_MACHINE;
            if CredWriteW(&c, 0) == 0 { Err(Error::last_os_error()) } else { Ok(()) }
        }
    }

    pub fn remove(id: &str) -> Result<()> {
        // SAFETY: a zero-ended string that outlives the call.
        if unsafe { CredDeleteW(target(id).as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 { missing(Error::last_os_error()) } else { Ok(()) }
    }
}

#[cfg(not(windows))]
mod system {
    use std::io::{ErrorKind, Result};
    pub fn get(_: &str) -> Result<Option<String>> {
        Err(ErrorKind::Unsupported.into())
    }
    pub fn set(_: &str, _: &str) -> Result<()> {
        Err(ErrorKind::Unsupported.into())
    }
    pub fn remove(_: &str) -> Result<()> {
        Err(ErrorKind::Unsupported.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(file: &Path) -> KeyStore {
        KeyStore::new(file.into(), false, |_| None)
    }

    #[test]
    fn keeps_a_key_across_a_restart_and_says_only_that_it_is_there() {
        let file = crate::testing::temp_dir("keys").join("vtuber_keys.json");
        let mut keys = store(&file);
        keys.load(OldKeys::default());
        assert_eq!(keys.status()["gemini"], json!({ "set": false }));
        keys.set(Provider::Gemini, "AIza-long-secret-WXYZ").unwrap();
        assert_eq!(keys.status()["gemini"], json!({ "set": true, "hint": "WXYZ", "from": "saved" }));
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&file).unwrap().permissions()) & 0o077, 0);

        let mut again = store(&file);
        again.load(OldKeys::default());
        assert_eq!(again.get(Provider::Gemini).as_deref(), Some("AIza-long-secret-WXYZ"));
        again.remove(Provider::Gemini).unwrap();
        assert_eq!(again.get(Provider::Gemini), None);
        assert!(!std::fs::read_to_string(&file).unwrap().contains("long-secret"));
    }

    #[test]
    fn moves_a_key_from_an_older_settings_file_once() {
        let file = crate::testing::temp_dir("keys-old").join("vtuber_keys.json");
        let old = || OldKeys(vec![(Provider::Gemini, "old-key-1111".into())]);
        let mut keys = store(&file);
        assert!(keys.load(old()));
        assert_eq!(keys.get(Provider::Gemini).as_deref(), Some("old-key-1111"));
        keys.set(Provider::Gemini, "new-key-2222").unwrap();
        let mut again = store(&file);
        assert!(again.load(old()));
        assert_eq!(again.get(Provider::Gemini).as_deref(), Some("new-key-2222"));
    }

    #[test]
    fn uses_an_environment_key_when_none_is_saved() {
        let file = crate::testing::temp_dir("keys-env").join("vtuber_keys.json");
        let mut keys = KeyStore::new(file, false, |n| (n == "OPENAI_API_KEY").then(|| " env-key-3333 ".into()));
        assert!(!keys.load(OldKeys::default()));
        assert_eq!(keys.get(Provider::OpenAi).as_deref(), Some("env-key-3333"));
        assert_eq!(keys.status()["openai"], json!({ "set": true, "hint": "3333", "from": "env" }));
    }
}
