// Updates xshell in place on Windows: downloads the program of a release of this fork, checks it
// against the checksum GitHub has for it, puts it where this one is and starts it. The one before
// is kept beside it.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const RELEASES: &str = "https://github.com/chater-marzougui/xshell/releases/download/";
const MAX_BYTES: u64 = 200 * 1024 * 1024;
const AFTER: &str = "--after";

fn exe_and_folder() -> Result<(PathBuf, PathBuf), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("No folder")?.to_path_buf();
    Ok((exe, dir))
}

fn writable(dir: &Path) -> bool {
    let probe = dir.join(format!("xshell-{}.tmp", std::process::id()));
    std::fs::write(&probe, b"").is_ok() && std::fs::remove_file(&probe).is_ok()
}

// Copies the program to `to` and tells how far it is. Nothing is left when it is not the right one.
fn save(mut from: impl Read, to: &Path, size: Option<u64>, sha256: &str, mut progress: impl FnMut(f64)) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let mut work = || -> Result<(), String> {
        let mut file = std::fs::File::create(to).map_err(|e| e.to_string())?;
        let (mut hash, mut done, mut buffer, mut told) = (Sha256::new(), 0u64, vec![0u8; 64 * 1024], 0.0);
        loop {
            let n = from.read(&mut buffer).map_err(|e| format!("The download stopped: {e}"))?;
            if n == 0 { break; }
            if done == 0 && !buffer.starts_with(b"MZ") { return Err("The download is not a program".into()); }
            done += n as u64;
            if done > MAX_BYTES { return Err("The download is too large".into()); }
            hash.update(&buffer[..n]);
            file.write_all(&buffer[..n]).map_err(|e| e.to_string())?;
            let part = size.map_or(0.0, |s| (done as f64 / s as f64).min(1.0));
            if part - told >= 0.01 { told = part; progress(part); }
        }
        file.sync_all().map_err(|e| e.to_string())?;
        let is: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !is.eq_ignore_ascii_case(sha256) { return Err("The download is damaged: its checksum is not the one on GitHub. Nothing was changed.".into()); }
        Ok(())
    };
    let result = work();
    if result.is_err() { let _ = std::fs::remove_file(to); }
    result
}

// Windows can keep a file locked for a moment, as when it is scanned.
fn rename(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut tries = 0;
    loop {
        match std::fs::rename(from, to) {
            Err(_) if tries < 20 && from.exists() => { tries += 1; std::thread::sleep(Duration::from_millis(100)); }
            result => return result,
        }
    }
}

// A program that runs can be renamed, not overwritten.
fn swap(exe: &Path, new: &Path, previous: &Path) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("The new version could not be put in place: {e}");
    rename(exe, previous).map_err(failed)?;
    rename(new, exe).map_err(|e| { let _ = rename(previous, exe); failed(e) })
}

#[tauri::command(async)]
pub fn can_update() -> bool {
    cfg!(all(windows, target_arch = "x86_64")) && exe_and_folder().is_ok_and(|(_, dir)| writable(&dir))
}

#[cfg(windows)]
#[tauri::command(async)]
pub fn install_update(url: String, sha256: String, on_progress: tauri::ipc::Channel<f64>) -> Result<(), String> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = ONE.try_lock().map_err(|_| "An update is being installed already")?;
    if !allowed(&url) { return Err("Not a release of xshell".into()); }
    let (exe, dir) = exe_and_folder()?;
    let new = dir.join("xshell-new.exe");
    let client = reqwest::blocking::Client::builder().tls_backend_native().user_agent("xshell")
        .connect_timeout(Duration::from_secs(20)).timeout(Duration::from_secs(30 * 60)).build().map_err(|e| e.to_string())?;
    let answer = client.get(&url).send().and_then(|a| a.error_for_status()).map_err(|e| format!("The download failed: {e}"))?;
    let size = answer.content_length();
    save(answer, &new, size, &sha256, |part| { let _ = on_progress.send(part); })?;
    swap(&exe, &new, &dir.join("xshell-previous.exe")).inspect_err(|_| { let _ = std::fs::remove_file(&new); })
}
#[cfg(not(windows))]
#[tauri::command(async)]
pub fn install_update(_url: String, _sha256: String, _on_progress: tauri::ipc::Channel<f64>) -> Result<(), String> { Err("Only on Windows".into()) }

fn allowed(url: &str) -> bool {
    url.strip_prefix(RELEASES).is_some_and(|rest| rest.ends_with(".exe") && !rest.contains("..") && rest.chars().all(|c| c.is_ascii_alphanumeric() || "._-/".contains(c)))
}

// The new one waits until this one is gone: both use the same settings.
#[tauri::command]
pub fn restart_updated(app: tauri::AppHandle) -> Result<(), String> {
    let (exe, dir) = exe_and_folder()?;
    std::process::Command::new(exe).args([AFTER, &std::process::id().to_string()]).current_dir(dir).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

pub fn wait_for_previous() {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() != Some(AFTER) { return; }
    if let Some(pid) = args.next().and_then(|p| p.parse().ok()) { wait_for(pid, Duration::from_secs(15)); }
}

fn wait_for(pid: u32, longest: Duration) {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let (pid, start) = (Pid::from_u32(pid), Instant::now());
    let Ok(mut system) = System::new() else { return std::thread::sleep(longest.min(Duration::from_secs(2))) };
    while start.elapsed() < longest {
        system.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, ProcessRefreshKind::nothing());
        if system.process(pid).is_none() { return; }
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HELLO: &[u8] = b"MZ hello";
    fn sum(bytes: &[u8]) -> String { use sha2::Digest; sha2::Sha256::digest(bytes).iter().map(|b| format!("{b:02X}")).collect() }

    #[test]
    fn only_the_right_program_is_kept() {
        let d = tempfile::tempdir().unwrap();
        let to = d.path().join("new.exe");
        let mut seen = vec![];
        save(HELLO, &to, Some(8), &sum(HELLO), |p| seen.push(p)).unwrap();
        assert_eq!((std::fs::read(&to).unwrap().as_slice(), seen), (HELLO, vec![1.0]));
        assert!(save(HELLO, &to, None, &sum(b"MZ other"), |_| {}).unwrap_err().contains("checksum"));
        assert!(!to.exists());
        assert!(save(&b"<html>"[..], &to, None, &sum(b"<html>"), |_| {}).unwrap_err().contains("not a program"));
        assert!(save(&b""[..], &to, None, &sum(b"x"), |_| {}).is_err() && !to.exists());
        assert!(!to.exists());
    }

    #[test]
    fn the_one_before_is_kept_and_put_back_when_it_fails() {
        let d = tempfile::tempdir().unwrap();
        let [exe, new, previous] = ["xshell.exe", "xshell-new.exe", "xshell-previous.exe"].map(|n| d.path().join(n));
        for (f, t) in [(&exe, "1"), (&new, "2"), (&previous, "0")] { std::fs::write(f, t).unwrap(); }
        swap(&exe, &new, &previous).unwrap();
        assert_eq!((std::fs::read_to_string(&exe).unwrap(), std::fs::read_to_string(&previous).unwrap(), new.exists()), ("2".into(), "1".into(), false));
        assert!(swap(&exe, &new, &previous).is_err()); // nothing new
        assert_eq!(std::fs::read_to_string(&exe).unwrap(), "2");
    }

    #[test]
    fn only_programs_of_this_forks_releases_are_downloaded() {
        assert!(allowed("https://github.com/chater-marzougui/xshell/releases/download/v1.7.0/xshell_1.7.0_x64.exe"));
        for bad in ["https://github.com/other/xshell/releases/download/v1/x.exe", "http://github.com/chater-marzougui/xshell/releases/download/v1/x.exe",
            "https://github.com/chater-marzougui/xshell/releases/download/../../../../other/x.exe", "https://github.com/chater-marzougui/xshell/releases/download/v1/x.msi",
            "https://github.com/chater-marzougui/xshell/releases/download/v1/%2e%2e/x.exe"] { assert!(!allowed(bad), "{bad}"); }
    }

    #[test]
    fn it_waits_for_a_program_to_end_but_not_forever() {
        let start = Instant::now();
        wait_for(std::process::id(), Duration::from_millis(300));
        assert!(start.elapsed() >= Duration::from_millis(300));
        let mut gone = std::process::Command::new(if cfg!(windows) { "whoami" } else { "true" }).stdout(std::process::Stdio::null()).spawn().unwrap();
        let pid = gone.id();
        gone.wait().unwrap();
        drop(gone);
        let start = Instant::now();
        wait_for(pid, Duration::from_secs(20));
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
