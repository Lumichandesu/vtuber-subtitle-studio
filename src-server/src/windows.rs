//! The program as a user of Windows sees it: an icon in the tray, the studio in a Chrome or Edge window
//! of its own, and both closing together.
use crate::app::{App, Health};
use crate::hotkeys;
use crate::util::{lock, log, log_to, now_ms, spawn};
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicIsize, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use windows_sys::core::BOOL;
use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;
use windows_sys::Win32::System::DataExchange::*;
use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Memory::*;
use windows_sys::Win32::System::Ole::CF_UNICODETEXT;
use windows_sys::Win32::System::Registry::*;
use windows_sys::Win32::System::Threading::*;
use windows_sys::Win32::UI::HiDpi::GetDpiForSystem;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT};
use windows_sys::Win32::UI::Shell::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

const APP_NAME: &str = "VTuber Subtitle Studio";
/// The title in index.html. An ordinary browser tab with this page has the browser's name after it, so
/// only the program's own window is ever closed.
const PAGE_TITLE: &str = "VTuber Subtitle Studio (Made By Lumichandesu)";
const SINGLE: &str = "Local\\VTuberSubtitleStudio";

const FROM_TRAY: u32 = WM_APP + 1;
const OPEN: u32 = WM_APP + 2;
const QUIT: u32 = WM_APP + 3;
const HOTKEYS: u32 = WM_APP + 4;
const REVIVE: u32 = WM_APP + 5;
const MENU_OPEN: usize = 1;
const MENU_COPY: usize = 2;
const MENU_EXIT: usize = 3;

struct Program {
    app: Arc<App>,
    data: PathBuf,
}
static PROGRAM: OnceLock<Program> = OnceLock::new();
/// The hidden window that gets the tray's and our own messages.
static WINDOW: AtomicIsize = AtomicIsize::new(0);
/// What Windows sends when the taskbar was started anew and has forgotten the icon.
static TASKBAR_IS_NEW: AtomicU32 = AtomicU32::new(0);
/// Whether something waits for the studio's browser to end, and closes the program then.
static WATCHED: AtomicBool = AtomicBool::new(false);
/// When the browser was last started, in milliseconds. For a moment it has neither a window nor a lockfile.
static STARTED: AtomicI64 = AtomicI64::new(0);
/// How often a press on the icon has waited for a browser that is still on its way.
static WAITED: AtomicU32 = AtomicU32::new(0);

/// The browser was ended because its page had broken down: another one takes its place.
static REVIVING: AtomicBool = AtomicBool::new(false);

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn post(message: u32) {
    let window = WINDOW.load(Ordering::Relaxed);
    if window != 0 {
        // SAFETY: a message with no pointers in it; a window that is gone makes it fail.
        unsafe { PostMessageW(window as HWND, message, 0, 0) };
    }
}

// ---- words ---------------------------------------------------------------------------------------

fn say<'a>(th: &'a str, ja: &'a str, en: &'a str) -> &'a str {
    // SAFETY: takes nothing and only returns a number.
    match unsafe { GetUserDefaultUILanguage() } & 0x3ff {
        0x1e => th,
        0x11 => ja,
        _ => en,
    }
}

fn tell(text: &str) {
    log(text);
    // An automated run (the build's own check) has nobody to press OK.
    if crate::env("VSS_NO_DIALOGS").is_none() {
        // SAFETY: both strings end with a zero and outlive the call.
        unsafe { MessageBoxW(null_mut(), wide(text).as_ptr(), wide(APP_NAME).as_ptr(), MB_OK | MB_ICONWARNING | MB_SETFOREGROUND) };
    }
}

// ---- start ---------------------------------------------------------------------------------------

/// Runs the program until it is closed, and gives back its exit code.
pub fn run(quit: bool) -> i32 {
    // SAFETY: plain calls into Windows with zero-ended strings that outlive them. The handles stay open
    // until the process ends, which is what holds the name.
    let (open, stop) = unsafe {
        let single = CreateMutexW(null(), 1, wide(SINGLE).as_ptr());
        let first = GetLastError() != ERROR_ALREADY_EXISTS;
        let open = CreateEventW(null(), 0, 0, wide(&format!("{SINGLE}.Open")).as_ptr());
        let stop = CreateEventW(null(), 0, 0, wide(&format!("{SINGLE}.Quit")).as_ptr());
        if !first {
            // Already running: bring its window up, or (for the installer) close it and wait until it is gone.
            if !quit {
                AllowSetForegroundWindow(ASFW_ANY);
                SetEvent(open);
                return 0;
            }
            SetEvent(stop);
            return if matches!(WaitForSingleObject(single, 15_000), WAIT_OBJECT_0 | WAIT_ABANDONED) { 0 } else { 1 };
        }
        (open as isize, stop as isize)
    };
    if quit {
        return 0;
    }

    // Settings, the translation cache and the studio's own browser profile. An update never touches it.
    let data = crate::env("VSS_DATA_DIR").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(crate::env("LOCALAPPDATA").unwrap_or_default()).join(APP_NAME));
    let _ = std::fs::create_dir_all(&data);
    let log_file = data.join("server.log");
    log_to(&log_file);
    std::panic::set_hook(Box::new(|p| log(&format!("[Bug] stopped at {}", p.location().map(|l| l.to_string()).unwrap_or_default()))));
    take_over_old_settings(&data);
    // Subtitles should not stutter while a game takes the processor.
    // SAFETY: the handle stands for this process itself.
    unsafe { SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS) };

    let app = match crate::start(data.join("vtuber_config.json"), |_| post(QUIT)) {
        Ok(app) => app,
        Err(err) => {
            log(&format!("The server could not start: {err}"));
            let text = say("โปรแกรมเริ่มทำงานไม่สำเร็จ รายละเอียดอยู่ในไฟล์นี้", "起動に失敗しました。詳しくはこのファイルをご覧ください。", "The program did not get going. This file has the details.");
            tell(&format!("{text}\n\n{}", log_file.display()));
            return 1;
        }
    };
    let _ = PROGRAM.set(Program { app: app.clone(), data });

    // SAFETY: the class and the window live as long as this thread, whose loop below serves them.
    unsafe {
        let class = wide("VTuberSubtitleStudio");
        let mut c: WNDCLASSW = std::mem::zeroed();
        c.lpfnWndProc = Some(on_message);
        c.hInstance = GetModuleHandleW(null());
        c.lpszClassName = class.as_ptr();
        RegisterClassW(&c);
        TASKBAR_IS_NEW.store(RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()), Ordering::Relaxed);
        // Never shown. A window that takes only messages would not hear that the taskbar is new.
        let window = CreateWindowExW(0, class.as_ptr(), wide(APP_NAME).as_ptr(), 0, 0, 0, 0, 0, null_mut(), null_mut(), c.hInstance, null());
        WINDOW.store(window as isize, Ordering::Relaxed);
        tray(window, NIM_ADD);

        spawn("signals", move || loop {
            let both = [open as HANDLE, stop as HANDLE];
            match WaitForMultipleObjects(2, both.as_ptr(), 0, INFINITE) {
                WAIT_OBJECT_0 => post(OPEN),
                n if n == WAIT_OBJECT_0 + 1 => post(QUIT),
                _ => return,
            }
        });
        register_hotkeys(window);
        open_window();
        let mut m: MSG = std::mem::zeroed();
        while GetMessageW(&mut m, null_mut(), 0, 0) > 0 {
            TranslateMessage(&m);
            DispatchMessageW(&m);
        }
    }
    app.close();
    0
}

/// Before 1.0.6 the settings were beside the program. They move along the first time.
fn take_over_old_settings(data: &Path) {
    let Some(beside) = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)) else { return };
    for name in ["vtuber_config.json", "vtuber_translation_cache.sqlite"] {
        if beside.join(name).is_file() && !data.join(name).exists() {
            let _ = std::fs::copy(beside.join(name), data.join(name));
        }
    }
}

/// SAFETY: called by Windows on the thread that made the window.
unsafe extern "system" fn on_message(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match message {
        FROM_TRAY => match l as u32 & 0xffff {
            WM_LBUTTONUP => open_window(),
            WM_RBUTTONUP | WM_CONTEXTMENU => menu(window),
            _ => {}
        },
        OPEN => open_window(),
        HOTKEYS => register_hotkeys(window),
        REVIVE => start_browser(true),
        WM_HOTKEY => {
            if let (Some(p), Some(action)) = (PROGRAM.get(), hotkeys::ACTIONS.get(w)) {
                p.app.hotkey(action);
            }
        }
        QUIT => {
            tray(window, NIM_DELETE);
            close_window();
            PostQuitMessage(0);
        }
        // Windows is shutting down or the user signs out: this may be the last moment to save.
        WM_ENDSESSION if w != 0 => {
            if let Some(p) = PROGRAM.get() {
                p.app.close();
            }
        }
        m if m != 0 && m == TASKBAR_IS_NEW.load(Ordering::Relaxed) => tray(window, NIM_ADD),
        _ => return DefWindowProcW(window, message, w, l),
    }
    0
}

// ---- keys that work behind a game ----------------------------------------------------------------

/// False when there is no window to register them for, as with `--server`.
pub fn hotkeys_changed() -> bool {
    post(HOTKEYS);
    WINDOW.load(Ordering::Relaxed) != 0
}

/// SAFETY: `window` is the program's own, and this runs on its thread.
unsafe fn register_hotkeys(window: HWND) {
    let Some(p) = PROGRAM.get() else { return };
    let set = lock(&p.app.core).settings.hotkeys.clone();
    let mut taken = vec![];
    for (id, action) in hotkeys::ACTIONS.into_iter().enumerate() {
        UnregisterHotKey(window, id as i32);
        let Some(combo) = set.get(action).and_then(hotkeys::parse) else { continue };
        if RegisterHotKey(window, id as i32, combo.modifiers | MOD_NOREPEAT, combo.key) == 0 {
            log(&format!("[Keys] The key for \"{action}\" belongs to another program."));
            taken.push(action);
        }
    }
    p.app.hotkeys_are(taken);
}

// ---- tray ----------------------------------------------------------------------------------------

/// SAFETY: `window` is the program's own.
unsafe fn tray(window: HWND, what: NOTIFY_ICON_MESSAGE) {
    let mut n: NOTIFYICONDATAW = std::mem::zeroed();
    n.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
    n.hWnd = window;
    n.uID = 1;
    n.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
    n.uCallbackMessage = FROM_TRAY;
    // The icon the build puts into the program (scripts/package.ts); without one, the usual one of Windows.
    let size = GetSystemMetrics(SM_CXSMICON);
    n.hIcon = LoadImageW(GetModuleHandleW(null()), 1 as _, IMAGE_ICON, size, size, LR_SHARED) as HICON;
    if n.hIcon.is_null() {
        n.hIcon = LoadIconW(null_mut(), IDI_APPLICATION);
    }
    for (to, from) in n.szTip.iter_mut().zip(wide(APP_NAME)) {
        *to = from;
    }
    Shell_NotifyIconW(what, &n);
}

/// SAFETY: `window` is the program's own.
unsafe fn menu(window: HWND) {
    let menu = CreatePopupMenu();
    let add = |id: usize, text: &str| AppendMenuW(menu, MF_STRING, id, wide(text).as_ptr());
    add(MENU_OPEN, say("เปิดหน้าต่างโปรแกรม", "ウィンドウを開く", "Open the studio"));
    add(MENU_COPY, say("คัดลอกที่อยู่สำหรับ OBS", "OBS 用アドレスをコピー", "Copy the address for OBS"));
    AppendMenuW(menu, MF_SEPARATOR, 0, null());
    add(MENU_EXIT, say("ปิดโปรแกรม", "終了", "Exit"));
    SetMenuDefaultItem(menu, MENU_OPEN as u32, 0);
    let mut at = POINT { x: 0, y: 0 };
    GetCursorPos(&mut at);
    // Without this the menu stays open when the user clicks elsewhere.
    SetForegroundWindow(window);
    let picked = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON, at.x, at.y, 0, window, null());
    DestroyMenu(menu);
    match picked as usize {
        MENU_OPEN => open_window(),
        MENU_COPY => copy(window, &format!("{}overlay", address())),
        MENU_EXIT => post(QUIT),
        _ => {}
    }
}

/// SAFETY: `window` is the program's own.
unsafe fn copy(window: HWND, text: &str) {
    let text = wide(text);
    if OpenClipboard(window) == 0 {
        return;
    }
    EmptyClipboard();
    let memory = GlobalAlloc(GMEM_MOVEABLE, text.len() * 2);
    let to = GlobalLock(memory) as *mut u16;
    if !to.is_null() {
        to.copy_from_nonoverlapping(text.as_ptr(), text.len());
        GlobalUnlock(memory);
        // From here on the block belongs to the clipboard.
        SetClipboardData(CF_UNICODETEXT as u32, memory as HANDLE);
    }
    CloseClipboard();
}

fn address() -> String {
    format!("http://127.0.0.1:{}/", PROGRAM.get().map_or(0, |p| p.app.port()))
}

// ---- the studio's window -------------------------------------------------------------------------

/// The browser window that shows the studio, with its process.
fn studio_window() -> Option<(HWND, u32)> {
    unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
        let mut title = [0u16; 128];
        let n = GetWindowTextW(window, title.as_mut_ptr(), title.len() as i32);
        if n > 0 && IsWindowVisible(window) != 0 && String::from_utf16_lossy(&title[..n as usize]) == PAGE_TITLE {
            let mut id = 0;
            GetWindowThreadProcessId(window, &mut id);
            if matches!(program_of(id).as_deref(), Some("chrome.exe" | "msedge.exe")) {
                *(found as *mut Option<(HWND, u32)>) = Some((window, id));
                return 0;
            }
        }
        1
    }
    let mut found = None;
    // SAFETY: `look` runs only during this call, while `found` is alive.
    unsafe { EnumWindows(Some(look), &mut found as *mut _ as LPARAM) };
    found
}

/// The file name of a running program, in small letters.
fn program_of(id: u32) -> Option<String> {
    let mut path = [0u16; 1024];
    let mut n = path.len() as u32;
    // SAFETY: the handle is closed again, and Windows is told how long the buffer is.
    let ok = unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id);
        if process.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut n);
        CloseHandle(process);
        ok
    };
    let path = String::from_utf16_lossy(&path[..n as usize]);
    (ok != 0).then(|| path.rsplit('\\').next().unwrap_or_default().to_ascii_lowercase())
}

/// Whether a program of this name runs.
pub fn is_running(name: &str) -> bool {
    // SAFETY: the snapshot is closed again, and the entry says how large it is.
    unsafe {
        let all = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if all == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut one: PROCESSENTRY32W = std::mem::zeroed();
        one.dwSize = size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(all, &mut one);
        let mut found = false;
        while more != 0 && !found {
            let n = one.szExeFile.iter().position(|c| *c == 0).unwrap_or(one.szExeFile.len());
            found = String::from_utf16_lossy(&one.szExeFile[..n]).eq_ignore_ascii_case(name);
            more = Process32NextW(all, &mut one);
        }
        CloseHandle(all);
        found
    }
}

/// Where a browser is installed: where Windows was told, or in one of the usual folders.
fn find_browser(exe: &str, usual: &str) -> Option<PathBuf> {
    let key = wide(&format!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{exe}"));
    let told = [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().filter_map(|root| {
        let mut path = [0u16; 1024];
        let mut bytes = size_of_val(&path) as u32;
        // SAFETY: Windows is told how long the buffer is, and ends what it writes with a zero.
        let err = unsafe { RegGetValueW(root, key.as_ptr(), null(), RRF_RT_REG_SZ, null_mut(), path.as_mut_ptr().cast(), &mut bytes) };
        let n = path.iter().position(|c| *c == 0)?;
        (err == ERROR_SUCCESS).then(|| PathBuf::from(String::from_utf16_lossy(&path[..n]).trim_matches('"')))
    });
    let folders = ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].into_iter().filter_map(|name| Some(PathBuf::from(crate::env(name)?).join(usual)));
    told.chain(folders).find(|p| p.is_file())
}

fn open_window() {
    // Never a second one: two studios would both listen to the mic.
    if let Some((window, id)) = studio_window() {
        log("[Window] Brought to the front.");
        WAITED.store(0, Ordering::Relaxed);
        // SAFETY: a window that has gone since makes these fail, no more.
        unsafe {
            if IsIconic(window) != 0 {
                ShowWindow(window, SW_RESTORE);
            }
            SetForegroundWindow(window);
        }
        // Left behind by a copy of the program that was killed: from now on it belongs to this one.
        // SAFETY: `watch` closes the handle; for a process that is gone there is none.
        watch(unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, id) } as isize);
        return;
    }
    // The browser is still starting and has no window to show yet.
    if WATCHED.load(Ordering::Relaxed) && WAITED.fetch_add(1, Ordering::Relaxed) < 20 {
        spawn("again", || {
            std::thread::sleep(Duration::from_millis(250));
            post(OPEN);
        });
        return;
    }
    WAITED.store(0, Ordering::Relaxed);
    start_browser(false);
}

/// `behind` keeps the window minimised and leaves whatever is in front there: a game must not lose the screen.
fn start_browser(behind: bool) {
    // Chrome first: the free translator that needs no key is part of it, and only of some Edge installs.
    let chrome = find_browser("chrome.exe", "Google\\Chrome\\Application\\chrome.exe").map(|p| (p, "chrome"));
    let Some((browser, profile)) = chrome.or_else(|| find_browser("msedge.exe", "Microsoft\\Edge\\Application\\msedge.exe").map(|p| (p, "edge"))) else {
        tell(say("ต้องมี Google Chrome หรือ Microsoft Edge โปรแกรมจะเปิดหน้านี้ในเบราว์เซอร์ที่มีให้แทน", "Google Chrome か Microsoft Edge が必要です。今あるブラウザで開きます。", "Google Chrome or Microsoft Edge is needed. The page opens in the browser you have instead."));
        // SAFETY: zero-ended strings that outlive the call.
        unsafe { ShellExecuteW(null_mut(), null(), wide(&address()).as_ptr(), null(), null(), SW_SHOWNORMAL) };
        return;
    };
    // Its own profile: the mic permission and the downloaded translator stay with the program, and the
    // settings that keep it at full speed behind a game apply even while the user's own browser is open.
    let profile = PROGRAM.get().map(|p| p.data.join(profile)).unwrap_or_default();
    let place = window_place();
    let (x, y, width, height) = place;
    // Out of sight until it is minimised: Chrome does not take the wish to start that way for a window like ours.
    let (x, y) = if behind { (-20_000, -20_000) } else { (x, y) };
    let own = [
        format!("--app={}", address()),
        format!("--user-data-dir=\"{}\"", profile.display()),
        format!("--window-size={width},{height}"),
        format!("--window-position={x},{y}"),
    ];
    let mut line = format!("\"{}\"", browser.display());
    for arg in own.iter().map(String::as_str).chain(BROWSER_FLAGS.iter().copied()).chain(crate::env("VSS_BROWSER_ARGS").as_deref()) {
        line += " ";
        line += arg;
    }
    // SAFETY: takes nothing and only returns a handle.
    let in_front = unsafe { GetForegroundWindow() } as isize;
    match launch(&line) {
        Ok((process, id)) => {
            if behind {
                spawn("behind", move || keep_behind(id, place, in_front));
            }
            log(if behind { "[Window] Opened again, behind the others." } else { "[Window] Opened." });
            STARTED.store(now_ms(), Ordering::Relaxed);
            watch(process);
        }
        Err(err) => tell(&format!("{}\n\n{err}", say("เปิดหน้าต่างไม่ได้", "ウィンドウを開けませんでした。", "The window could not open."))),
    }
}

/// Minimises the new window of this process as soon as there is one, with its usual place to come back to.
/// Windows does not let it take the front from a game that is being played. Where nobody touched a key for a
/// while it does, so for a moment whatever was in front gets the front back.
fn keep_behind(id: u32, place: (i32, i32, i32, i32), in_front: isize) {
    unsafe extern "system" fn look(window: HWND, found: LPARAM) -> BOOL {
        let (id, to) = *(found as *mut (u32, *mut HWND));
        let mut owner = 0;
        GetWindowThreadProcessId(window, &mut owner);
        if owner == id && IsWindowVisible(window) != 0 {
            *to = window;
            return 0;
        }
        1
    }
    for _ in 0..1000 {
        let mut window: HWND = null_mut();
        let mut find = (id, &mut window as *mut HWND);
        // SAFETY: `look` runs only during the first call, while both are alive. A window that is gone makes the
        // others fail, no more.
        unsafe {
            EnumWindows(Some(look), &mut find as *mut _ as LPARAM);
            if !window.is_null() {
                let zoom = GetDpiForSystem().max(96) as i32;
                let (x, y, w, h) = place;
                let px = |n: i32| n * zoom / 96;
                let mut p: WINDOWPLACEMENT = std::mem::zeroed();
                p.length = size_of::<WINDOWPLACEMENT>() as u32;
                p.showCmd = SW_SHOWMINNOACTIVE as u32;
                p.rcNormalPosition = RECT { left: px(x), top: px(y), right: px(x + w), bottom: px(y + h) };
                SetWindowPlacement(window, &p);
                break;
            }
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    for _ in 0..150 {
        // SAFETY: plain calls with handles; one that is gone makes them fail.
        unsafe {
            let now = GetForegroundWindow();
            let mut owner = 0;
            let thread = GetWindowThreadProcessId(now, &mut owner);
            if owner == id {
                if IsIconic(now) == 0 {
                    ShowWindow(now, SW_SHOWMINNOACTIVE);
                }
                // Only who has the front may give it away, so for one call this thread counts as part of it.
                AttachThreadInput(GetCurrentThreadId(), thread, 1);
                SetForegroundWindow(in_front as HWND);
                AttachThreadInput(GetCurrentThreadId(), thread, 0);
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Starts a program. Gives back its process, which `watch` closes, and its number.
fn launch(line: &str) -> std::io::Result<(isize, u32)> {
    let mut line = wide(line);
    // SAFETY: the text ends with a zero and Windows may write in it; both records are filled in by size, and
    // the thread's handle is closed.
    unsafe {
        let mut how: STARTUPINFOW = std::mem::zeroed();
        how.cb = size_of::<STARTUPINFOW>() as u32;
        let mut got: PROCESS_INFORMATION = std::mem::zeroed();
        if CreateProcessW(null(), line.as_mut_ptr(), null(), null(), 0, 0, null(), null(), &how, &mut got) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        CloseHandle(got.hThread);
        Ok((got.hProcess as isize, got.dwProcessId))
    }
}

const BROWSER_FLAGS: &[&str] = &[
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-search-engine-choice-screen",
    // Ends with its window.
    "--disable-background-mode",
    // Listening and translating go on at full speed behind a game. Drawing does not: a window that is
    // fully covered is not painted, which is why no flag here forbids that.
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    // Parts of the browser that this window never uses, each with a process or memory of its own.
    // Component updates have to stay on: they bring the translator.
    "--disable-extensions",
    "--disable-component-extensions-with-background-pages",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-breakpad",
    "--renderer-process-limit=1",
    "--disable-features=SpareRendererForSitePerProcess,MediaRouter,OptimizationHints,Translate",
];

/// Centred on the main screen, a little smaller than it. In the browser's units, which do not grow with
/// the size of text set in Windows.
fn window_place() -> (i32, i32, i32, i32) {
    let mut s = RECT { left: 0, top: 0, right: 1280, bottom: 720 };
    // SAFETY: Windows fills in one rectangle.
    let zoom = unsafe {
        SystemParametersInfoW(SPI_GETWORKAREA, 0, (&mut s as *mut RECT).cast(), 0);
        GetDpiForSystem().max(96) as i32
    };
    let unit = |n: i32| n * 96 / zoom;
    let (left, top, w, h) = (unit(s.left), unit(s.top), unit(s.right - s.left), unit(s.bottom - s.top));
    let (width, height) = ((w * 92 / 100).min(1600), (h * 92 / 100).min(960));
    (left + (w - width) / 2, top + (h - height) / 2, width, height)
}

/// Whether the studio's browser runs. It keeps "lockfile" in its profile for as long as it does, which is
/// a surer sign than the process started here: that one may hand over to another.
fn browser_runs() -> bool {
    PROGRAM.get().is_some_and(|p| ["chrome", "edge"].iter().any(|profile| p.data.join(profile).join("lockfile").exists()))
}

/// Closing the window ends the program. One watch is enough: all its windows are of one browser. Takes over
/// the handle of the browser's process.
fn watch(process: isize) {
    if WATCHED.swap(true, Ordering::Relaxed) {
        // SAFETY: nobody else has this handle.
        unsafe { CloseHandle(process as HANDLE) };
        return;
    }
    spawn("watch", move || {
        let mut nurse = Nurse::default();
        if process != 0 {
            // SAFETY: the handle is open until the line after the loop.
            while unsafe { WaitForSingleObject(process as HANDLE, LOOK_MS) } == WAIT_TIMEOUT {
                nurse.look();
            }
            // SAFETY: as above.
            unsafe { CloseHandle(process as HANDLE) };
        }
        // The browser may have handed over to another process of its own.
        let (mut gone, mut rounds) = (0, 0);
        while gone < 3 {
            std::thread::sleep(Duration::from_millis(400));
            gone = if browser_runs() { 0 } else { gone + 1 };
            rounds += 1;
            if rounds % (LOOK_MS / 400) == 0 {
                nurse.look();
            }
        }
        WATCHED.store(false, Ordering::Relaxed);
        if REVIVING.swap(false, Ordering::Relaxed) {
            return post(REVIVE);
        }
        log("[Window] Closed.");
        post(QUIT);
    });
}

const LOOK_MS: u32 = 5000;
/// A page of a window that is there reconnects within a second or two. One that does not has crashed.
const CRASHED_AFTER: u32 = 2;
/// A page says every few seconds that it is well. A PC that is busy loading a game may keep it from that for
/// a while, so it gets half a minute.
const STUCK_AFTER: u32 = 6;
/// If it goes on breaking down, starting it again helps nobody.
const MOST_REVIVALS: usize = 3;
const REVIVALS_WITHIN: Duration = Duration::from_secs(600);

/// Notices when the studio's page has crashed or hangs, and has the browser started again: in the middle of
/// a stream nobody is looking at that window.
#[derive(Default)]
struct Nurse {
    seen: bool,
    missing: u32,
}

impl Nurse {
    fn look(&mut self) {
        static REVIVALS: Mutex<Vec<Instant>> = Mutex::new(vec![]);
        let Some(p) = PROGRAM.get() else { return };
        let health = lock(&p.app.core).look_after_studio();
        let Some((_, id)) = studio_window() else { return self.missing = 0 };
        let why = match health {
            Health::Well => {
                (self.seen, self.missing) = (true, 0);
                return;
            }
            Health::Silent(n) if n >= STUCK_AFTER => "hangs",
            Health::None if self.seen => {
                self.missing += 1;
                if self.missing < CRASHED_AFTER {
                    return;
                }
                "has crashed"
            }
            _ => return,
        };
        let mut before = lock(&REVIVALS);
        before.retain(|t| t.elapsed() < REVIVALS_WITHIN);
        if before.len() >= MOST_REVIVALS || REVIVING.swap(true, Ordering::Relaxed) {
            return;
        }
        before.push(Instant::now());
        log(&format!("[Window] The studio's page {why}. Starting the browser again."));
        lock(&p.app.core).revive();
        // Asking nicely does not work with a page like that. The browser is the program's own, with nothing of
        // the user's in it.
        // SAFETY: the handle is closed again; a process that is gone makes these fail.
        unsafe {
            let browser = OpenProcess(PROCESS_TERMINATE, 0, id);
            if !browser.is_null() {
                TerminateProcess(browser, 1);
                CloseHandle(browser);
            }
        }
    }
}

fn close_window() {
    let end = Instant::now() + Duration::from_secs(8);
    let mut asked = false;
    while Instant::now() < end {
        let Some((window, id)) = studio_window() else {
            let starting = !asked && WATCHED.load(Ordering::Relaxed) && now_ms() - STARTED.load(Ordering::Relaxed) < 4000;
            if !starting && !browser_runs() {
                return;
            }
            // Asked to close while the browser is still starting: its window is on its way.
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        asked = true;
        // SAFETY: the handle is closed again; a window or process that is gone makes these fail.
        unsafe {
            let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, id);
            PostMessageW(window, WM_CLOSE, 0, 0);
            if !process.is_null() {
                WaitForSingleObject(process, 3000);
                CloseHandle(process);
            }
        }
    }
}
