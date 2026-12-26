// Keep or undo a single change from a diff.

use std::io::Write;
use std::process::Stdio;

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HunkAction { Stage, Unstage, Undo, Redo }

// `patch` is a file header plus one hunk of `git diff`. git refuses it when the file no longer
// has those lines, so a stale view cannot damage newer edits.
pub fn apply_hunk(root: &str, patch: &str, action: HunkAction) -> Result<(), String> {
    let mut cmd = crate::git_cmd(root);
    cmd.args(["apply", "--whitespace=nowarn"]);
    match action {
        HunkAction::Stage => { cmd.arg("--cached"); }
        HunkAction::Unstage => { cmd.args(["--cached", "--reverse"]); }
        HunkAction::Undo => { cmd.arg("--reverse"); }
        HunkAction::Redo => {}
    }
    cmd.arg("-").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("git apply failed: {e}"))?;
    child.stdin.take().unwrap().write_all(patch.as_bytes()).map_err(|e| e.to_string())?;
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).trim().to_string()) }
}

#[tauri::command]
pub async fn git_apply_hunk(cwd: String, patch: String, action: HunkAction) -> Result<(), String> {
    crate::search::blocking(move || apply_hunk(&crate::git_root(&cwd), &patch, action)).await?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Repo(tempfile::TempDir);
    impl Repo {
        fn new(autocrlf: bool, content: &str) -> Repo {
            let r = Repo(tempfile::tempdir().unwrap());
            for args in [&["init", "-q"][..], &["config", "core.autocrlf", if autocrlf { "true" } else { "false" }], &["config", "user.name", "t"], &["config", "user.email", "t@example.com"]] { r.git(args); }
            r.write(content);
            r.git(&["add", "."]);
            r.git(&["commit", "-qm", "i"]);
            r
        }
        fn root(&self) -> String { self.0.path().to_string_lossy().into_owned() }
        fn write(&self, c: &str) { fs::write(self.0.path().join("a.txt"), c).unwrap(); }
        fn read(&self) -> String { fs::read_to_string(self.0.path().join("a.txt")).unwrap() }
        fn git(&self, args: &[&str]) -> String {
            let out = crate::git_cmd(&self.root()).args(args).output().unwrap();
            assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap()
        }
        fn hunk(&self, n: usize) -> String {
            let diff = self.git(&["diff"]);
            let at: Vec<usize> = diff.match_indices("\n@@").map(|(i, _)| i + 1).collect();
            format!("{}{}", &diff[..at[0]], &diff[at[n]..at.get(n + 1).copied().unwrap_or(diff.len())])
        }
    }
    fn lines(first: &str, last: &str, eol: &str) -> String {
        let mut v: Vec<String> = (1..=20).map(|i| format!("line {i}")).collect();
        v[0] = first.into();
        v[19] = last.into();
        v.join(eol) + eol
    }

    #[test]
    fn undo_reverts_one_change_and_redo_brings_it_back() {
        let r = Repo::new(false, &lines("a", "z", "\n"));
        r.write(&lines("A", "Z", "\n"));
        let second = r.hunk(1);
        apply_hunk(&r.root(), &second, HunkAction::Undo).unwrap();
        assert_eq!(r.read(), lines("A", "z", "\n"));
        apply_hunk(&r.root(), &second, HunkAction::Redo).unwrap();
        assert_eq!(r.read(), lines("A", "Z", "\n"));
    }

    #[test]
    fn stage_takes_one_change_and_unstage_returns_it() {
        let r = Repo::new(false, &lines("a", "z", "\n"));
        r.write(&lines("A", "Z", "\n"));
        let first = r.hunk(0);
        apply_hunk(&r.root(), &first, HunkAction::Stage).unwrap();
        assert_eq!(r.git(&["show", ":a.txt"]), lines("A", "z", "\n"));
        assert_eq!(r.read(), lines("A", "Z", "\n"));
        apply_hunk(&r.root(), &first, HunkAction::Unstage).unwrap();
        assert_eq!(r.git(&["show", ":a.txt"]), lines("a", "z", "\n"));
    }

    #[test]
    fn windows_line_endings_survive() {
        for autocrlf in [true, false] {
            let r = Repo::new(autocrlf, &lines("a", "z", "\r\n"));
            r.write(&lines("A", "Z", "\r\n"));
            apply_hunk(&r.root(), &r.hunk(1), HunkAction::Undo).unwrap();
            assert_eq!(r.read(), lines("A", "z", "\r\n"), "autocrlf={autocrlf}");
        }
    }

    #[test]
    fn a_change_that_moved_on_is_refused_and_nothing_is_touched() {
        let r = Repo::new(false, &lines("a", "z", "\n"));
        r.write(&lines("a", "Z", "\n"));
        let old = r.hunk(0);
        r.write(&lines("a", "edited again", "\n"));
        assert!(apply_hunk(&r.root(), &old, HunkAction::Undo).is_err());
        assert_eq!(r.read(), lines("a", "edited again", "\n"));
    }
}
