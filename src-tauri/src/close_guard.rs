// Why: with a close listener in the page, Tauri leaves closing to the page, so a frozen page could
// never be closed. The page answers each request at once; silence destroys the window from here.
use std::sync::Mutex;
use std::time::Duration;

const WAIT: Duration = Duration::from_secs(5);

/// Requests and answers, counted: the n-th answer belongs to the n-th request.
#[derive(Default)]
struct Requests { asked: u64, answered: u64 }

impl Requests {
    fn answer(&mut self) { self.answered = self.asked.min(self.answered + 1); }
}

static REQUESTS: Mutex<Requests> = Mutex::new(Requests { asked: 0, answered: 0 });

/// Counts a request now, and calls `give_up` after `wait` if it is still unanswered.
fn watch(requests: &'static Mutex<Requests>, wait: Duration, give_up: impl FnOnce() + Send + 'static) -> std::thread::JoinHandle<()> {
    let request = { let mut r = requests.lock().unwrap(); r.asked += 1; r.asked };
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        if requests.lock().unwrap().answered < request { give_up(); }
    })
}

pub fn close_requested(window: &tauri::Window) {
    let window = window.clone();
    watch(&REQUESTS, WAIT, move || { let _ = window.destroy(); });
}

#[tauri::command]
pub fn close_answered() {
    REQUESTS.lock().unwrap().answer();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{atomic::{AtomicBool, Ordering}, Arc};

    fn requests() -> &'static Mutex<Requests> { Box::leak(Box::default()) }

    fn timer(requests: &'static Mutex<Requests>) -> (std::thread::JoinHandle<()>, Arc<AtomicBool>) {
        let closed = Arc::new(AtomicBool::new(false));
        let flag = closed.clone();
        (watch(requests, Duration::from_millis(200), move || flag.store(true, Ordering::SeqCst)), closed)
    }

    #[test]
    fn an_answered_request_leaves_the_window_open() {
        let r = requests();
        let (handle, closed) = timer(r);
        r.lock().unwrap().answer();
        handle.join().unwrap();
        assert!(!closed.load(Ordering::SeqCst));
    }

    #[test]
    fn an_unanswered_request_closes_the_window() {
        let (handle, closed) = timer(requests());
        handle.join().unwrap();
        assert!(closed.load(Ordering::SeqCst));
    }

    #[test]
    fn an_answer_to_the_first_request_does_not_count_for_the_second() {
        let r = requests();
        let (first, first_closed) = timer(r);
        let (second, second_closed) = timer(r);
        r.lock().unwrap().answer();
        first.join().unwrap();
        second.join().unwrap();
        assert!(!first_closed.load(Ordering::SeqCst));
        assert!(second_closed.load(Ordering::SeqCst));
    }

    #[test]
    fn an_answer_nobody_asked_for_is_not_saved_up() {
        let r = requests();
        r.lock().unwrap().answer();
        let (handle, closed) = timer(r);
        handle.join().unwrap();
        assert!(closed.load(Ordering::SeqCst));
    }
}
