//! Small things several parts need: the clock, the log, and work that runs later.
use std::collections::BinaryHeap;
use std::fs::File;
use std::io::Write;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// A panic in one connection must not take the subtitles of the others down with it.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Threads here only wait and copy text, so they get a small stack.
pub fn spawn(name: &str, f: impl FnOnce() + Send + 'static) {
    let started = std::thread::Builder::new().name(name.into()).stack_size(512 * 1024).spawn(f);
    if let Err(err) = started {
        log(&format!("[Threads] Could not start {name}: {err}"));
    }
}

// ---- log -----------------------------------------------------------------------------------

static LOG_FILE: OnceLock<Mutex<File>> = OnceLock::new();

/// From here on the log goes to this file, because a windowed program has no console.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn log_to(path: &std::path::Path) {
    if let Ok(file) = File::create(path) {
        let _ = LOG_FILE.set(Mutex::new(file));
    }
}

/// Never pass a key, a password or what somebody said to this.
pub fn log(line: &str) {
    match LOG_FILE.get() {
        Some(file) => drop(writeln!(lock(file), "{line}")),
        None => drop(writeln!(std::io::stdout(), "{line}")),
    }
}

// ---- later ---------------------------------------------------------------------------------

struct Due {
    at: Instant,
    order: u64,
    run: Box<dyn FnOnce() + Send>,
}
impl PartialEq for Due {
    fn eq(&self, o: &Self) -> bool {
        self.order == o.order
    }
}
impl Eq for Due {}
impl PartialOrd for Due {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Due {
    // The soonest is the greatest, so it is on top of the heap.
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        o.at.cmp(&self.at).then(o.order.cmp(&self.order))
    }
}

/// One thread that sleeps until the next piece of work is due. With nothing to do it never wakes.
#[derive(Default)]
struct Later {
    queue: Mutex<(BinaryHeap<Due>, u64)>,
    changed: Condvar,
}

pub fn after(wait: Duration, run: impl FnOnce() + Send + 'static) {
    static LATER: OnceLock<Arc<Later>> = OnceLock::new();
    let later = LATER.get_or_init(|| {
        let later = Arc::new(Later::default());
        let mine = later.clone();
        spawn("later", move || work(&mine));
        later
    });
    let mut q = lock(&later.queue);
    q.1 += 1;
    let order = q.1;
    q.0.push(Due { at: Instant::now() + wait, order, run: Box::new(run) });
    drop(q);
    later.changed.notify_one();
}

fn work(later: &Later) {
    let mut q = lock(&later.queue);
    loop {
        let now = Instant::now();
        match q.0.peek().map(|d| d.at) {
            Some(at) if at <= now => {
                let due = q.0.pop().unwrap();
                drop(q);
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(due.run));
                q = lock(&later.queue);
            }
            Some(at) => q = later.changed.wait_timeout(q, at - now).unwrap_or_else(|e| e.into_inner()).0,
            None => q = later.changed.wait(q).unwrap_or_else(|e| e.into_inner()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_runs_in_the_order_it_is_due() {
        let seen = Arc::new(Mutex::new(vec![]));
        for (ms, n) in [(60, 3), (5, 1), (30, 2)] {
            let seen = seen.clone();
            after(Duration::from_millis(ms), move || lock(&seen).push(n));
        }
        std::thread::sleep(Duration::from_millis(150));
        assert_eq!(*lock(&seen), [1, 2, 3]);
    }
}
