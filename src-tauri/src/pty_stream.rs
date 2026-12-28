// What a tab's terminal prints, on its way to the page, and how its program ended.

use portable_pty::Child;
use std::io::Read;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

const FLUSH_COALESCE: Duration = Duration::from_millis(4);
const FLUSH_MAX_IDLE: Duration = Duration::from_millis(50);
const READ_BUF: usize = 16 * 1024;
const MAX_PENDING: usize = 4 * 1024 * 1024;
const OVERFLOW_NOTICE: &[u8] = b"\x1bc\x1b[2m[xshell: dropped output due to backpressure]\x1b[0m\r\n";
// The console still draws the last output for a moment after the program has ended.
const LAST_OUTPUT_QUIET: Duration = Duration::from_millis(150);
const LAST_OUTPUT_MAX: Duration = Duration::from_secs(1);

#[derive(Default)]
struct Shared {
    pending: Vec<u8>,
    closed: bool,
    ended: Option<(i32, Instant)>,
}

/// One thread reads raw bytes, one waits for the program, and one sends: it lets a burst (such as a
/// full repaint) come together for a moment, so that the page gets whole frames and never half an
/// escape sequence. `on_data` returns whether the page still listens. `on_exit` is called once,
/// after the last output. The program is waited for, because on Windows the terminal stays open
/// after it; programs it left in the background may go on printing.
pub fn stream(mut reader: Box<dyn Read + Send>, mut child: Box<dyn Child + Send + Sync>, mut on_data: impl FnMut(Vec<u8>) -> bool + Send + 'static, on_exit: impl FnOnce(i32) + Send + 'static) {
    let shared = Arc::new((Mutex::new(Shared::default()), Condvar::new()));

    let s = shared.clone();
    std::thread::spawn(move || {
        let mut buf = vec![0u8; READ_BUF];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let pending = &mut s.0.lock().unwrap().pending;
                    // Slicing the backlog would cut an escape sequence: drop it all, reset and say so.
                    if pending.len() + n > MAX_PENDING { pending.clear(); pending.extend_from_slice(OVERFLOW_NOTICE); }
                    pending.extend_from_slice(&buf[..n]);
                    s.1.notify_one();
                }
            }
        }
        s.0.lock().unwrap().closed = true;
        s.1.notify_one();
    });

    let s = shared.clone();
    std::thread::spawn(move || {
        let code = child.wait().map_or(1, |status| status.exit_code() as i32);
        s.0.lock().unwrap().ended = Some((code, Instant::now()));
        s.1.notify_one();
    });

    std::thread::spawn(move || {
        let (lock, cv) = &*shared;
        let mut on_exit = Some(on_exit);
        let mut last_output = Instant::now();
        loop {
            {
                let mut g = lock.lock().unwrap();
                while g.pending.is_empty() {
                    if let Some((code, at)) = g.ended {
                        if g.closed || last_output.max(at).elapsed() >= LAST_OUTPUT_QUIET { if let Some(f) = on_exit.take() { f(code); } }
                        if g.closed { return; }
                    }
                    g = cv.wait_timeout(g, FLUSH_MAX_IDLE).unwrap().0;
                }
            }
            std::thread::sleep(FLUSH_COALESCE);
            let (chunk, ended) = { let mut g = lock.lock().unwrap(); (std::mem::take(&mut g.pending), g.ended) };
            last_output = Instant::now();
            if !chunk.is_empty() && !on_data(chunk) { return; }
            // A program in the background may never be quiet.
            if let Some((code, _)) = ended.filter(|(_, at)| at.elapsed() >= LAST_OUTPUT_MAX) { if let Some(f) = on_exit.take() { f(code); } }
        }
    });
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};
    use std::io::Write;
    use std::sync::mpsc::{channel, Receiver};

    enum Event { Data(String), Exit(i32) }

    // The master has to live on, as it does in a tab.
    fn run(line: &str) -> (Receiver<Event>, Box<dyn std::any::Any>) {
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = CommandBuilder::new("cmd.exe");
        cmd.args(["/d", "/c", line]);
        let child = pair.slave.spawn_command(cmd).unwrap();
        // The console asks where the cursor is before it goes on; a terminal answers.
        let mut writer = pair.master.take_writer().unwrap();
        writer.write_all(b"\x1b[1;1R").unwrap();
        let (tx, rx) = channel();
        let tx2 = tx.clone();
        stream(pair.master.try_clone_reader().unwrap(), child, move |d| tx.send(Event::Data(String::from_utf8_lossy(&d).into_owned())).is_ok(), move |c| { let _ = tx2.send(Event::Exit(c)); });
        (rx, Box::new((pair.master, writer)))
    }
    // (what was printed before the end was reported, exit code)
    fn end(rx: &Receiver<Event>, within: Duration) -> (String, Option<i32>) {
        let (start, mut text) = (Instant::now(), String::new());
        while let Some(left) = within.checked_sub(start.elapsed()) {
            match rx.recv_timeout(left) { Ok(Event::Data(d)) => text += &d, Ok(Event::Exit(c)) => return (text, Some(c)), Err(_) => break }
        }
        (text, None)
    }

    #[test]
    fn the_end_is_reported_with_its_code_after_the_last_output() {
        let (rx, _open) = run("echo last-words & exit 3");
        let (text, code) = end(&rx, Duration::from_secs(10));
        assert_eq!(code, Some(3), "{text}");
        assert!(text.contains("last-words"), "{text}");
    }

    #[test]
    fn a_program_left_in_the_background_does_not_hide_the_end() {
        let (rx, _open) = run("start /b ping -n 30 127.0.0.1 & exit 0");
        assert_eq!(end(&rx, Duration::from_secs(6)).1, Some(0));
    }
}
