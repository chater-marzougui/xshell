// Run buttons: the scripts a project offers, and whether a tab's shell is busy running something.

use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Suggested { name: String, command: String }

// A script's name is typed into a shell, and package.json may come from a stranger.
// The first character too: "@x" is splatting in PowerShell and "-x" a flag.
fn plain(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_') && name.chars().all(|c| c.is_ascii_alphanumeric() || ":._-/@".contains(c))
}

// The package manager that the project's lock file belongs to.
fn runner(dir: &Path) -> &'static str {
    [("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("bun.lock", "bun"), ("bun.lockb", "bun")].into_iter()
        .find(|(lock, _)| dir.join(lock).exists()).map_or("npm", |(_, runner)| runner)
}

fn scripts(dir: &Path) -> Vec<Suggested> {
    let text = std::fs::read_to_string(dir.join("package.json")).unwrap_or_default();
    let Ok(package) = serde_json::from_str::<serde_json::Value>(text.trim_start_matches('\u{feff}')) else { return vec![] };
    let Some(scripts) = package.get("scripts").and_then(|s| s.as_object()) else { return vec![] };
    let runner = runner(dir);
    scripts.keys().filter(|name| plain(name)).map(|name| Suggested { name: name.clone(), command: format!("{runner} run {name}") }).collect()
}

fn base(name: &str) -> String { name.to_lowercase().trim_end_matches(".exe").to_string() }

fn busy(processes: &[(u32, Option<u32>, String)], shell: u32) -> bool {
    // conhost only draws a console.
    let children = |of: u32| processes.iter().filter(move |(_, parent, name)| *parent == Some(of) && base(name) != "conhost").collect::<Vec<_>>();
    let is_bash = |pid: u32| processes.iter().any(|(p, _, name)| *p == pid && base(name) == "bash");
    let mut found = children(shell);
    // Git for Windows' bin\bash.exe only starts the real bash.
    if let [only] = found[..] { if is_bash(shell) && base(&only.2) == "bash" { found = children(only.0); } }
    !found.is_empty()
}

pub fn processes() -> Vec<(u32, Option<u32>, String)> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut system) = System::new() else { return vec![] };
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    system.processes().iter().map(|(pid, p)| (pid.as_u32(), p.parent().map(|p| p.as_u32()), p.name().to_string_lossy().into_owned())).collect()
}

fn shell_of(state: &crate::AppState, id: &str) -> Option<u32> { state.terminals.lock().unwrap().get(id)?.pid }

#[tauri::command(async)]
pub fn list_project_scripts(project_path: String) -> Vec<Suggested> { scripts(Path::new(&project_path)) }

/// A program runs in the tab's shell.
#[tauri::command(async)]
pub fn terminal_is_busy(state: tauri::State<'_, crate::AppState>, id: String) -> bool {
    shell_of(&state, &id).is_some_and(|shell| busy(&processes(), shell))
}

/// The tab's shell has not ended. On Windows nothing else says so: the terminal stays open after it.
#[tauri::command(async)]
pub fn terminal_is_open(state: tauri::State<'_, crate::AppState>, id: String) -> bool {
    let own = std::process::id();
    // Its parent too: the number of an ended process is given out again.
    shell_of(&state, &id).is_some_and(|shell| processes().iter().any(|(pid, parent, _)| *pid == shell && *parent == Some(own)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (name, text) in files { std::fs::write(dir.path().join(name), text).unwrap(); }
        dir
    }
    fn found(dir: &tempfile::TempDir) -> Vec<(String, String)> { scripts(dir.path()).into_iter().map(|s| (s.name, s.command)).collect() }
    const PACKAGE: &str = r#"{"scripts":{"dev":"vite"}}"#;

    #[test]
    fn the_lock_file_names_the_runner() {
        for (lock, command) in [("pnpm-lock.yaml", "pnpm run dev"), ("yarn.lock", "yarn run dev"), ("bun.lock", "bun run dev"), ("bun.lockb", "bun run dev"), ("package-lock.json", "npm run dev")] {
            let dir = project(&[("package.json", PACKAGE), (lock, "")]);
            assert_eq!(found(&dir), [("dev".to_string(), command.to_string())], "{lock}");
        }
        assert_eq!(found(&project(&[("package.json", PACKAGE)]))[0].1, "npm run dev");
    }

    #[test]
    fn a_script_name_a_shell_could_read_as_more_is_left_out() {
        let dir = project(&[("package.json", r#"{"scripts":{"build:web.all_1/x-@y":"a","x & calc":"a","a;b":"a","$(id)":"a","two words":"a","q\"uote":"a","né":"a","":"a","n\nl":"a"}}"#)]);
        assert_eq!(found(&dir).into_iter().map(|s| s.0).collect::<Vec<_>>(), ["build:web.all_1/x-@y"]);
    }

    #[test]
    fn a_script_name_must_start_with_a_letter_a_digit_or_an_underscore() {
        // "@x" is splatting in PowerShell and "-x" a flag.
        let dir = project(&[("package.json", r#"{"scripts":{"@x":"a","-x":"a",":x":"a",".x":"a","/x":"a","_x":"a","1x":"a","x":"a"}}"#)]);
        let mut names: Vec<_> = found(&dir).into_iter().map(|s| s.0).collect();
        names.sort();
        assert_eq!(names, ["1x", "_x", "x"]);
    }

    #[test]
    fn a_missing_or_broken_package_file_gives_nothing() {
        assert!(found(&project(&[])).is_empty());
        for text in ["{", "[]", r#"{"scripts":[1]}"#, r#"{"name":"x"}"#] { assert!(found(&project(&[("package.json", text)])).is_empty(), "{text}"); }
        assert_eq!(found(&project(&[("package.json", "\u{feff}{\"scripts\":{\"dev\":\"vite\"}}")])).len(), 1); // Windows editors
    }

    // (pid, parent, name); the shell of the tab is 1.
    fn procs(list: &[(u32, u32, &str)]) -> bool {
        busy(&list.iter().map(|(pid, parent, name)| (*pid, Some(*parent), name.to_string())).collect::<Vec<_>>(), 1)
    }

    #[test]
    fn a_shell_is_busy_when_a_program_runs_in_it() {
        assert!(!procs(&[(1, 0, "powershell.exe"), (9, 7, "node.exe")])); // somebody else's
        assert!(procs(&[(1, 0, "powershell.exe"), (2, 1, "node.exe")]));
        assert!(!procs(&[(1, 0, "cmd.exe"), (2, 1, "conhost.exe")]));
    }

    #[test]
    fn git_bash_starts_the_real_bash_which_does_not_count() {
        assert!(!procs(&[(1, 0, "bash.exe"), (2, 1, "bash.exe"), (3, 1, "conhost.exe")]));
        assert!(procs(&[(1, 0, "bash.exe"), (2, 1, "bash.exe"), (3, 2, "npm.exe")]));
        assert!(procs(&[(1, 0, "bash.exe"), (2, 1, "bash.exe"), (3, 2, "bash.exe")])); // a bash script
        assert!(procs(&[(1, 0, "bash"), (2, 1, "sleep")]));
    }
}
