// Agents change the look of xshell through files, which every agent can write: look.json tells
// what there is, change.json is what the agent wants, result.json is the answer. The page checks
// and applies (src/lib/look.ts); only what it knows about the look can change. A skill tells
// agents how, installed only when the user allows it.

use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_BYTES: u64 = 1024 * 1024;
const SETTLE: Duration = Duration::from_secs(2); // an agent may still be writing
const GUIDE: &str = include_str!("agent-look.md");
const SKILL: &str = "xshell-look";

// The temporary folder is open to agents in a sandbox.
fn folder(app: &tauri::AppHandle) -> PathBuf { std::env::temp_dir().join("xshell-look").join(&app.config().identifier) }

pub(crate) fn write(dir: &Path, name: &str, content: &str) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let part = dir.join(format!("{name}.part"));
    std::fs::write(&part, content).and_then(|_| std::fs::rename(&part, dir.join(name))).map_err(|e| e.to_string())
}

// PowerShell's `>` writes UTF-16.
pub(crate) fn text_of(bytes: &[u8]) -> String {
    match bytes {
        [0xff, 0xfe, rest @ ..] => String::from_utf16_lossy(&rest.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect::<Vec<_>>()),
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

// The change that waits, once. One that is not complete JSON gets some time to become it.
fn take(dir: &Path, settle: Duration) -> Option<String> {
    let path = dir.join("change.json");
    let meta = std::fs::symlink_metadata(&path).ok()?;
    if !meta.is_file() { return None; }
    let text = if meta.len() > MAX_BYTES { "This file is larger than 1 MB".to_string() } else { text_of(&std::fs::read(&path).ok()?) };
    let fresh = meta.modified().ok().and_then(|t| t.elapsed().ok()).map_or(true, |age| age < settle);
    if fresh && serde_json::from_str::<serde_json::Value>(&text).is_err() { return None; }
    let _ = std::fs::remove_file(dir.join("result.json"));
    std::fs::remove_file(&path).ok()?;
    Some(if text.trim().is_empty() { "(empty)".into() } else { text })
}

fn starts_like(ext: &str, bytes: &[u8]) -> bool {
    match ext {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
        "gif" => bytes.starts_with(b"GIF8"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        "svg" => bytes[..bytes.len().min(4096)].windows(4).any(|w| w == b"<svg"),
        _ => false,
    }
}

// Copies a picture into the app's own folder, by its content, so the same one is there once.
fn keep(dir: &Path, path: &str) -> Result<String, String> {
    let file = Path::new(path);
    // Asking for a file on another computer would send it the user's sign-in.
    if path.starts_with("\\\\") || path.starts_with("//") { return Err("Pictures on the network can't be used".into()); }
    if !file.is_absolute() { return Err("The path must be a full one".into()); }
    if file.starts_with(dir) && file.is_file() { return Ok(path.to_string()); }
    let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let bytes = crate::preview::read_limited(file)?;
    if !starts_like(&ext, &bytes) { return Err("Not a PNG, JPG, WebP, GIF or SVG picture".into()); }
    let kept = dir.join(format!("{:x}.{ext}", md5::compute(&bytes)));
    if !kept.is_file() { std::fs::create_dir_all(dir).and_then(|_| std::fs::write(&kept, bytes)).map_err(|e| e.to_string())?; }
    Ok(kept.to_string_lossy().into_owned())
}

// Claude Code reads ~/.claude/skills, Codex ~/.agents/skills, opencode both.
fn skill_files(home: &Path) -> Vec<PathBuf> {
    let has = |name: &str| home.join(name).is_dir();
    let mut roots = vec![];
    if has(".claude") { roots.push(".claude"); }
    if has(".codex") || has(".agents") || roots.is_empty() { roots.push(".agents"); }
    roots.iter().map(|r| home.join(r).join("skills").join(SKILL).join("SKILL.md")).collect()
}

fn set_skill(home: &Path, dir: &Path, on: bool) -> Result<(), String> {
    let text = GUIDE.replace("\r\n", "\n").replace("{DIR}", &dir.to_string_lossy());
    for file in skill_files(home) {
        let parent = file.parent().unwrap();
        if on {
            if std::fs::read_to_string(&file).is_ok_and(|now| now == text) { continue; }
            std::fs::create_dir_all(parent).and_then(|_| std::fs::write(&file, &text)).map_err(|e| format!("{}: {e}", file.display()))?;
        } else if file.is_file() {
            std::fs::remove_file(&file).map_err(|e| format!("{}: {e}", file.display()))?;
            let _ = std::fs::remove_dir(parent); // only when nothing else is in it
        }
    }
    if on { return write(dir, "README.md", &text); }
    for name in ["README.md", "look.json", "change.json", "result.json"] { let _ = std::fs::remove_file(dir.join(name)); }
    Ok(())
}

#[tauri::command(async)]
pub fn publish_look(app: tauri::AppHandle, content: String) -> Result<(), String> { write(&folder(&app), "look.json", &content) }
#[tauri::command(async)]
pub fn answer_look(app: tauri::AppHandle, content: String) -> Result<(), String> { write(&folder(&app), "result.json", &content) }
#[tauri::command(async)]
pub fn take_look_change(app: tauri::AppHandle) -> Option<String> { take(&folder(&app), SETTLE) }
#[tauri::command(async)]
pub fn keep_picture(app: tauri::AppHandle, path: String) -> Result<String, String> {
    use tauri::Manager;
    keep(&app.path().app_data_dir().map_err(|e| e.to_string())?.join("pictures"), &path)
}
// Gives the path of the instructions, for agents without skills.
#[tauri::command(async)]
pub fn set_look_skill(app: tauri::AppHandle, on: bool) -> Result<String, String> {
    let dir = folder(&app);
    set_skill(&dirs::home_dir().ok_or("No home folder")?, &dir, on)?;
    Ok(dir.join("README.md").to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_change_is_taken_once_and_clears_the_last_answer() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(take(d.path(), SETTLE), None);
        fs::write(d.path().join("result.json"), "old").unwrap();
        fs::write(d.path().join("change.json"), "\u{feff}{\"a\":\"é\"}").unwrap();
        assert_eq!(take(d.path(), SETTLE).unwrap(), "{\"a\":\"é\"}");
        assert!(!d.path().join("result.json").exists());
        assert_eq!(take(d.path(), SETTLE), None);
        let wide: Vec<u8> = [0xff, 0xfe].into_iter().chain("{\"b\":\"é\"}".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        fs::write(d.path().join("change.json"), wide).unwrap();
        assert_eq!(take(d.path(), SETTLE).unwrap(), "{\"b\":\"é\"}");
    }

    #[test]
    fn a_half_written_change_waits_and_a_broken_one_is_given_in_the_end() {
        let d = tempfile::tempdir().unwrap();
        for text in ["{\"a\":", ""] {
            fs::write(d.path().join("change.json"), text).unwrap();
            assert_eq!(take(d.path(), Duration::from_secs(60)), None);
            assert!(take(d.path(), Duration::ZERO).is_some());
        }
        fs::write(d.path().join("change.json"), vec![b' '; MAX_BYTES as usize + 1]).unwrap();
        assert!(take(d.path(), Duration::ZERO).unwrap().contains("larger"));
    }

    #[test]
    fn a_picture_is_kept_once_and_only_pictures_are() {
        let (d, own) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let put = |name: &str, bytes: &[u8]| { let p = d.path().join(name); fs::write(&p, bytes).unwrap(); p.to_string_lossy().into_owned() };
        let svg = put("a.svg", b"<?xml version=\"1.0\"?><svg/>");
        let kept = keep(own.path(), &svg).unwrap();
        fs::remove_file(&svg).unwrap();
        assert!(Path::new(&kept).is_file() && kept.ends_with(".svg"));
        assert_eq!(keep(own.path(), &put("b.svg", b"<?xml version=\"1.0\"?><svg/>")).unwrap(), kept);
        assert_eq!(keep(own.path(), &kept).unwrap(), kept, "one that is kept already");
        assert_eq!(fs::read_dir(own.path()).unwrap().count(), 1);
        for bad in [put("key.png", b"secret"), put("id_rsa", b"\x89PNG\r\n\x1a\n"), "a.svg".into(), "\\\\host\\share\\a.png".into(), "//host/a.png".into(), d.path().join("no.png").to_string_lossy().into_owned()] {
            assert!(keep(own.path(), &bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_skill_is_put_where_the_users_agents_look_and_removed_again() {
        let (home, dir) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        fs::create_dir_all(home.path().join(".claude/skills/other")).unwrap();
        fs::create_dir(home.path().join(".codex")).unwrap();
        set_skill(home.path(), dir.path(), true).unwrap();
        let files = [".claude", ".agents"].map(|r| home.path().join(r).join("skills/xshell-look/SKILL.md"));
        for f in &files {
            let text = fs::read_to_string(f).unwrap();
            assert!(text.starts_with("---\nname: xshell-look\ndescription: "));
            assert!(text.contains(&*dir.path().to_string_lossy()) && !text.contains("{DIR}"));
        }
        assert!(dir.path().join("README.md").is_file());
        set_skill(home.path(), dir.path(), false).unwrap();
        assert!(files.iter().all(|f| !f.parent().unwrap().exists()));
        assert!(home.path().join(".claude/skills/other").is_dir() && !dir.path().join("README.md").exists());
    }
}
