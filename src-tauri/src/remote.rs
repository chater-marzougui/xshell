// New commits on the remote, and the repositories of a project folder.

use serde::Serialize;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
pub struct News {
    branch: String,
    upstream: String,
    commit: String, // where the remote branch is, to tell news from what was already turned down
    ahead: u32,
    behind: u32,
    subjects: Vec<String>, // newest first
}

// `name` is the path inside the project, empty for the project folder itself.
#[derive(Debug, Clone, Serialize)]
pub struct Repo { path: String, name: String }

const CHECK_LIMIT: Duration = Duration::from_secs(30);
const PULL_LIMIT: Duration = Duration::from_secs(120);
const LOCAL_LIMIT: Duration = Duration::from_secs(60);
const SUBJECTS: &str = "-5";

const SCAN_DEPTH: usize = 3;
const SKIPPED: [&str; 8] = ["node_modules", "target", "dist", "build", "out", "vendor", "venv", "__pycache__"];

// Output of a command, or what it complained about. Ended when it takes longer than `limit`.
fn run(mut cmd: Command, limit: Duration) -> Result<String, String> {
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    // Not joined after a timeout: programs it started may keep the pipes open.
    fn read(pipe: Option<impl std::io::Read + Send + 'static>) -> std::thread::JoinHandle<String> {
        std::thread::spawn(move || {
            let mut bytes = vec![];
            if let Some(mut pipe) = pipe { let _ = pipe.read_to_end(&mut bytes); }
            String::from_utf8_lossy(&bytes).trim().to_string()
        })
    }
    let (out, err) = (read(child.stdout.take()), read(child.stderr.take()));
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? { break status; }
        if start.elapsed() > limit {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The remote did not answer in time.".into());
        }
        std::thread::sleep(Duration::from_millis(30));
    };
    let (out, err) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
    if status.success() { Ok(out) } else { Err(if err.is_empty() { out } else { err }) }
}

fn git(root: &str, args: &[&str], limit: Duration) -> Result<String, String> {
    let mut cmd = crate::git_cmd(root);
    cmd.args(args).env("GIT_TERMINAL_PROMPT", "0");
    run(cmd, limit)
}

// In the background, so it must not open a sign-in window.
fn check(root: &str) -> Result<Option<News>, String> {
    let Ok(upstream) = git(root, &["rev-parse", "--abbrev-ref", "@{u}"], LOCAL_LIMIT) else { return Ok(None) };
    let mut fetch = crate::git_cmd(root);
    fetch.args(["-c", "credential.interactive=false", "-c", "gc.auto=0", "-c", "maintenance.auto=false", "fetch", "--quiet"])
        .env("GIT_TERMINAL_PROMPT", "0").env("GCM_INTERACTIVE", "never");
    run(fetch, CHECK_LIMIT)?;
    let local = |args: &[&str]| git(root, args, LOCAL_LIMIT);
    let counts = local(&["rev-list", "--left-right", "--count", "HEAD...@{u}"])?;
    let mut counts = counts.split_whitespace().map(|n| n.parse::<u32>().unwrap_or(0));
    let (ahead, behind) = (counts.next().unwrap_or(0), counts.next().unwrap_or(0));
    if behind == 0 { return Ok(None); }
    Ok(Some(News {
        branch: local(&["rev-parse", "--abbrev-ref", "HEAD"])?,
        upstream, ahead, behind,
        commit: local(&["rev-parse", "@{u}"])?,
        subjects: local(&["log", SUBJECTS, "--format=%s", "HEAD..@{u}"])?.lines().map(String::from).collect(),
    }))
}

// Only moves the branch forward. Not `git pull`, which may rebase or merge depending on settings.
fn pull(root: &str) -> Result<(), String> {
    git(root, &["fetch", "--quiet"], PULL_LIMIT)?;
    let ahead = git(root, &["rev-list", "--count", "@{u}..HEAD"], LOCAL_LIMIT)?;
    let behind = git(root, &["rev-list", "--count", "HEAD..@{u}"], LOCAL_LIMIT)?;
    if ahead != "0" && behind != "0" {
        return Err("You and the remote both have new commits, so they must be merged or rebased first. Your agent can do that.".into());
    }
    git(root, &["merge", "--ff-only", "--quiet", "@{u}"], PULL_LIMIT).map(|_| ())
}

fn scan(dir: &std::path::Path, name: &str, depth: usize, found: &mut Vec<Repo>) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        // Links are not followed: they could lead round in circles.
        if !entry.file_type().map_or(false, |t| t.is_dir()) { continue; }
        let child = entry.file_name().to_string_lossy().into_owned();
        if child.starts_with('.') || SKIPPED.contains(&child.as_str()) { continue; }
        let (path, name) = (entry.path(), if name.is_empty() { child } else { format!("{name}/{child}") });
        // `.git` is a file in worktrees and submodules.
        if path.join(".git").exists() { found.push(Repo { path: path.to_string_lossy().into_owned(), name }); }
        else if depth > 1 { scan(&path, &name, depth - 1, found); }
    }
}

fn repositories(root: &str) -> Vec<Repo> {
    let mut found = vec![];
    if git(root, &["rev-parse", "--show-toplevel"], LOCAL_LIMIT).is_ok() { found.push(Repo { path: root.to_string(), name: String::new() }); }
    scan(std::path::Path::new(root), "", SCAN_DEPTH, &mut found);
    found.sort_by_key(|r| r.name.to_lowercase());
    found
}

#[tauri::command(async)]
pub fn git_check_remote(cwd: String) -> Result<Option<News>, String> { check(&cwd) }

#[tauri::command(async)]
pub fn git_pull(cwd: String) -> Result<(), String> { pull(&crate::git_root(&cwd)) }

#[tauri::command(async)]
pub fn list_git_repos(root: String) -> Vec<Repo> { repositories(&root) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = crate::git_cmd(&dir.to_string_lossy()).args(args).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }
    fn setup(dir: &Path) {
        for a in [["user.name", "t"], ["user.email", "t@example.com"], ["core.autocrlf", "false"], ["commit.gpgsign", "false"]] { git(dir, &["config", a[0], a[1]]); }
    }
    fn commit(dir: &Path, file: &str, text: &str) {
        std::fs::write(dir.join(file), text).unwrap();
        git(dir, &["add", "."]);
        git(dir, &["commit", "-qm", &format!("change {file}")]);
    }
    // Two computers sharing a remote. The second has pushed one commit more.
    fn behind() -> (tempfile::TempDir, String) {
        let t = tempfile::tempdir().unwrap();
        git(t.path(), &["init", "-q", "--bare", "-b", "main", "remote.git"]);
        let (here, other) = (t.path().join("here"), t.path().join("other"));
        git(t.path(), &["clone", "-q", "-c", "core.autocrlf=false", "remote.git", "here"]);
        setup(&here);
        git(&here, &["checkout", "-qB", "main"]);
        commit(&here, "a.txt", "1\n");
        git(&here, &["push", "-q", "-u", "origin", "main"]);
        git(t.path(), &["clone", "-q", "-c", "core.autocrlf=false", "remote.git", "other"]);
        setup(&other);
        commit(&other, "b.txt", "2\n");
        git(&other, &["push", "-q"]);
        let root = here.to_string_lossy().into_owned();
        (t, root)
    }

    #[test]
    fn new_commits_are_found_and_pulled() {
        let (t, here) = behind();
        let news = check(&here).unwrap().unwrap();
        assert_eq!((news.branch.as_str(), news.upstream.as_str(), news.ahead, news.behind, news.subjects.clone()), ("main", "origin/main", 0, 1, vec!["change b.txt".to_string()]));
        assert_eq!(news.commit, git(&t.path().join("other"), &["rev-parse", "HEAD"]));
        assert!(!t.path().join("here/b.txt").exists());
        pull(&here).unwrap();
        assert!(t.path().join("here/b.txt").exists());
        assert!(check(&here).unwrap().is_none());
    }

    #[test]
    fn uncommitted_work_is_kept() {
        let (t, here) = behind();
        std::fs::write(t.path().join("here/a.txt"), "mine\n").unwrap();
        pull(&here).unwrap();
        assert_eq!(std::fs::read_to_string(t.path().join("here/a.txt")).unwrap(), "mine\n");
        // A file the pull would replace: refused, and left as it was.
        commit(&t.path().join("other"), "a.txt", "theirs\n");
        git(&t.path().join("other"), &["push", "-q"]);
        assert!(pull(&here).is_err());
        assert_eq!(std::fs::read_to_string(t.path().join("here/a.txt")).unwrap(), "mine\n");
    }

    #[test]
    fn different_commits_on_both_sides_are_not_merged() {
        let (t, here) = behind();
        let dir = t.path().join("here");
        git(&dir, &["config", "pull.rebase", "true"]);
        commit(&dir, "c.txt", "3\n");
        let head = git(&dir, &["rev-parse", "HEAD"]);
        assert_eq!(check(&here).unwrap().map(|n| (n.ahead, n.behind)), Some((1, 1)));
        assert!(pull(&here).unwrap_err().contains("both"));
        assert_eq!(git(&dir, &["rev-parse", "HEAD"]), head);
    }

    #[test]
    fn nothing_to_compare_with_is_no_news() {
        let t = tempfile::tempdir().unwrap();
        git(t.path(), &["init", "-q", "-b", "main"]);
        setup(t.path());
        commit(t.path(), "a", "1");
        assert!(check(&t.path().to_string_lossy()).unwrap().is_none());
    }

    #[test]
    fn finds_repositories_inside_a_project() {
        let t = tempfile::tempdir().unwrap();
        for dir in ["web", "services/api", "services/api/nested", "node_modules/dep", ".hidden/x", "a/b/c/too-deep"] {
            std::fs::create_dir_all(t.path().join(dir)).unwrap();
            git(&t.path().join(dir), &["init", "-q"]);
        }
        std::fs::create_dir_all(t.path().join("docs")).unwrap();
        let names = |root: &Path| repositories(&root.to_string_lossy()).into_iter().map(|r| r.name).collect::<Vec<_>>();
        assert_eq!(names(t.path()), ["services/api", "web"]);
        git(t.path(), &["init", "-q"]);
        assert_eq!(names(t.path()), ["", "services/api", "web"]);
        // A folder inside a repository belongs to it.
        assert_eq!(names(&t.path().join("docs")), [""]);
        assert_eq!(names(&t.path().join("services")), ["", "api"]);
    }

    #[test]
    fn a_command_that_hangs_is_given_up() {
        let mut cmd = std::process::Command::new(if cfg!(windows) { "ping" } else { "sleep" });
        if cfg!(windows) { cmd.args(["-n", "30", "127.0.0.1"]); } else { cmd.arg("30"); }
        let start = Instant::now();
        assert!(run(cmd, Duration::from_millis(300)).is_err());
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
