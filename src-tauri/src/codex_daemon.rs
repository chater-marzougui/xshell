// Codex keeps the process number of its background service in a file and trusts it. After a restart
// Windows may have given that number to another program, often one that may not be opened, and Codex
// then stops with "Access is denied". Such a file is put aside, and Codex starts a new service.

use std::path::Path;

fn put_aside_stale(dir: &Path, name_of: impl Fn(u32) -> Option<String>) {
    for name in ["daemon.pid", "daemon-updater.pid"] {
        let file = dir.join(name);
        let Ok(text) = std::fs::read_to_string(&file) else { continue };
        let Some(pid) = serde_json::from_str::<serde_json::Value>(&text).ok().and_then(|j| j.get("pid")?.as_u64()) else { continue };
        if name_of(pid as u32).is_some_and(|program| !program.to_lowercase().starts_with("codex")) { let _ = std::fs::rename(&file, dir.join(format!("{name}.stale"))); }
    }
}

pub fn repair() {
    let home = std::env::var_os("CODEX_HOME").map(Into::into).or_else(|| dirs::home_dir().map(|h| h.join(".codex")));
    let Some(dir) = home.map(|h: std::path::PathBuf| h.join("app-server-daemon")).filter(|d| d.is_dir()) else { return };
    let processes = std::cell::OnceCell::new();
    put_aside_stale(&dir, |pid| processes.get_or_init(crate::run::processes).iter().find(|(p, ..)| *p == pid).map(|(_, _, name)| name.clone()));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_number_that_belongs_to_another_program_is_put_aside() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
        let there = |name: &str| dir.path().join(name).exists();
        let name_of = |pid| match pid { 1 => Some("svchost.exe".to_string()), 2 => Some("codex.exe".to_string()), _ => None };
        write("daemon.pid", r#"{"pid":1,"processStartTime":"5"}"#);
        write("daemon-updater.pid", r#"{"pid":2}"#);
        put_aside_stale(dir.path(), name_of);
        assert!(!there("daemon.pid") && there("daemon.pid.stale") && there("daemon-updater.pid"));
        // Ended: Codex sees that itself.
        write("daemon.pid", r#"{"pid":3}"#);
        put_aside_stale(dir.path(), name_of);
        assert!(there("daemon.pid"));
        write("daemon.pid", "not json");
        put_aside_stale(dir.path(), name_of);
        assert!(there("daemon.pid"));
    }
}
