// `xshell-show`, the command with which an agent shows the user a file it made, beside its terminal
// instead of in another program. Like `xshell-team` it is this program, started with --show, and puts
// a request in the folder of its tab. Codex, which runs its commands in a service all its tabs share,
// and plain shells use a folder for all, and the page finds the tab by its project.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const NAME: &str = "xshell-show";
const ENDING: &str = ".show.json";
const WAIT: Duration = Duration::from_secs(5);
const LOOK: Duration = Duration::from_millis(400);
const HELP: &str = "xshell-show <file> [more files]\nShows files to the user, beside the terminal in xshell: Markdown, HTML, PDF, pictures, CSV, Mermaid, notebooks and any text.";
// Claude Code would otherwise ask the user before each use.
pub const ALLOWED: [&str; 2] = ["Bash(xshell-show:*)", "PowerShell(xshell-show:*)"];
// Goes through every shell as an argument, so without quotes and other special characters.
pub const RULE: &str = "You run in a tab of the xshell app. When you made a document, web page, PDF or picture for the user to look at, show it with this command: xshell-show FILE. It opens beside your terminal. Do that instead of opening a browser or another program, unless the user asks for one. Do not use it for source code or for files you only changed as part of the work.";
const SKILL: &str = "---\nname: xshell-show\ndescription: Show the user a file you made for them to look at (Markdown, HTML, PDF, picture, CSV), beside the terminal in the xshell app. Use it whenever you would open a browser or another program for that, or tell the user to open the file.\n---\n\nRun `xshell-show <file>`. Not for source code or files you only changed as part of the work.\n\nIf there is no such command, you do not run in xshell: tell the user where the file is.\n";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct Asked { path: String, cwd: String }
#[derive(Debug, Clone, Serialize, PartialEq)]
struct Shown { tab: Option<String>, #[serde(flatten)] asked: Asked }

#[derive(Debug, PartialEq)]
enum Place { Xshell, Browser }

// ── The command ──────────────────────────────────────────────────────

// The viewer in xshell runs no scripts: a page there could control the app.
fn has_scripts(html: &str) -> bool {
    regex::Regex::new(r#"(?i)<script|<[^>]*[\s"'/]on[a-z]+\s*=|<[^>]*javascript:"#).unwrap().is_match(html)
}

fn place_of(path: &Path) -> Result<Place, String> {
    let name = path.display();
    if !std::fs::metadata(path).map_err(|e| format!("{name}: {e}"))?.is_file() { return Err(format!("{name} is not a file")); }
    match path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default().as_str() {
        "pdf" | "png" | "jpg" | "jpeg" | "gif" | "webp" | "ico" => return Ok(Place::Xshell),
        "html" | "htm" => {
            let bytes = std::fs::read(path).map_err(|e| format!("{name}: {e}"))?;
            return Ok(if has_scripts(&crate::look::text_of(&bytes)) { Place::Browser } else { Place::Xshell });
        }
        _ => {}
    }
    let mut start = vec![];
    std::fs::File::open(path).and_then(|f| std::io::Read::read_to_end(&mut std::io::Read::take(f, 8192), &mut start)).map_err(|e| format!("{name}: {e}"))?;
    if start.contains(&0) && !start.starts_with(&[0xff, 0xfe]) { return Err(format!("xshell can't show {name}. Tell the user where it is, or open it with its own program.")); }
    Ok(Place::Xshell)
}

fn full_path(arg: &str, cwd: &Path) -> Result<PathBuf, String> {
    if arg.contains("://") { return Err("This is for files. Open an address in the browser.".into()); }
    if arg.starts_with("\\\\") || arg.starts_with("//") { return Err("Files on the network can't be shown".into()); }
    #[cfg(windows)]
    if let [b'/', drive, b'/', ..] = arg.as_bytes() {
        if drive.is_ascii_alphabetic() { return Ok(PathBuf::from(format!("{}:{}", drive.to_ascii_uppercase() as char, arg[2..].replace('/', "\\")))); }
    }
    let mut full = PathBuf::new();
    for part in cwd.join(arg).components() {
        match part { std::path::Component::ParentDir => { full.pop(); } std::path::Component::CurDir => {} part => full.push(part) }
    }
    Ok(full)
}

fn ask(dir: &Path, asked: &Asked, wait: Duration) -> Result<(), String> {
    const GONE: &str = "xshell did not answer, so nothing was shown. Tell the user where the file is.";
    if !dir.is_dir() { return Err(GONE.into()); }
    let name = format!("{}{ENDING}", uuid::Uuid::new_v4().simple());
    crate::look::write(dir, &name, &serde_json::to_string(asked).unwrap())?;
    let (request, started) = (dir.join(name), Instant::now());
    while request.exists() {
        // Taken back, so that it does not open after this said it did not.
        if started.elapsed() >= wait && std::fs::remove_file(&request).is_ok() { return Err(GONE.into()); }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(())
}

fn show(arg: &str, cwd: &Path, dir: &Path) -> Result<String, String> {
    let path = full_path(arg, cwd)?;
    let name = path.to_string_lossy().into_owned();
    if place_of(&path)? == Place::Browser {
        crate::preview::open_in_browser(name.clone())?;
        return Ok(format!("{name} has scripts, which don't run in xshell, so it is open in the browser."));
    }
    ask(dir, &Asked { path: name.clone(), cwd: cwd.to_string_lossy().into_owned() }, WAIT)?;
    Ok(format!("{name} is open beside the terminal."))
}

// The exit code when this program was started as the command: --show <folder for all> <files>.
pub fn command() -> Option<i32> {
    let mut args = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned());
    if args.next().as_deref() != Some("--show") { return None; }
    let shared = args.next().unwrap_or_default();
    let files: Vec<String> = args.collect();
    let dir = std::env::var_os(crate::team::FOLDER).map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or(shared.into());
    let cwd = std::env::current_dir().unwrap_or_default();
    let mut failed = false;
    let lines: Vec<String> = match files.first().map(String::as_str) {
        None | Some("help" | "--help" | "-h") => vec![HELP.into()],
        _ => files.iter().map(|f| show(f, &cwd, &dir).unwrap_or_else(|e| { failed = true; e })).collect(),
    };
    crate::team::say(&lines.join("\n"));
    Some(failed as i32)
}

// ── The app ──────────────────────────────────────────────────────────

pub fn shared(app: &tauri::AppHandle) -> PathBuf { std::env::temp_dir().join(NAME).join(&app.config().identifier) }

fn take(tab: Option<&str>, dir: &Path) -> Vec<Shown> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|entry| {
        if !entry.file_name().to_string_lossy().ends_with(ENDING) || !entry.file_type().ok()?.is_file() { return None; }
        let text = std::fs::read_to_string(entry.path());
        std::fs::remove_file(entry.path()).ok()?; // else its sender has taken it back
        Some(Shown { tab: tab.map(String::from), asked: serde_json::from_str(&text.ok()?).ok()? })
    }).collect()
}

// Not a timer of the page: those nearly stop while the window is minimized.
pub fn watch(app: tauri::AppHandle) {
    let all = shared(&app);
    let _ = std::fs::remove_dir_all(&all); // left by the last run
    let _ = std::fs::create_dir_all(&all);
    std::thread::spawn(move || loop {
        std::thread::sleep(LOOK);
        let mut found = take(None, &all);
        for (tab, dir) in crate::team::folders() { found.extend(take(Some(&tab), &dir)); }
        for shown in found { let _ = tauri::Emitter::emit(&app, "show-file", shown); }
    });
}

// Codex and opencode read ~/.agents/skills. Claude Code does not: it gets RULE when it starts.
fn set_skill(home: &Path, on: bool) -> Result<(), String> {
    let file = home.join(".agents").join("skills").join(NAME).join("SKILL.md");
    let parent = file.parent().unwrap();
    let said = |e: std::io::Error| format!("{}: {e}", file.display());
    if !on {
        if file.is_file() { std::fs::remove_file(&file).map_err(said)?; let _ = std::fs::remove_dir(parent); }
        return Ok(());
    }
    if ![".agents", ".codex", ".config/opencode"].iter().any(|d| home.join(d).is_dir()) { return Ok(()); }
    if std::fs::read_to_string(&file).is_ok_and(|now| now == SKILL) { return Ok(()); }
    std::fs::create_dir_all(parent).and_then(|_| std::fs::write(&file, SKILL)).map_err(said)
}

#[tauri::command(async)]
pub fn set_show_skill(on: bool) -> Result<(), String> { set_skill(&dirs::home_dir().ok_or("No home folder")?, on) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_page_with_scripts_goes_to_the_browser_and_what_can_not_be_read_nowhere() {
        let d = tempfile::tempdir().unwrap();
        let put = |name: &str, bytes: &[u8]| { let p = d.path().join(name); fs::write(&p, bytes).unwrap(); place_of(&p) };
        assert_eq!(put("a.md", b"# hi <script>"), Ok(Place::Xshell));
        assert_eq!(put("plain.HTML", b"<h1>hi</h1><p>a description</p>"), Ok(Place::Xshell));
        assert_eq!(put("app.html", b"<h1>hi</h1>\n<SCRIPT src=a.js></SCRIPT>"), Ok(Place::Browser));
        assert_eq!(put("clicks.html", b"<button onclick=\"go()\">"), Ok(Place::Browser));
        assert_eq!(put("a.pdf", b"%PDF\0\0"), Ok(Place::Xshell));
        assert_eq!(put("a.png", b"\x89PNG\0\0"), Ok(Place::Xshell));
        assert_eq!(put("noending", b"text"), Ok(Place::Xshell));
        assert!(put("a.docx", b"PK\x03\x04\0\0").unwrap_err().contains("a.docx"));
        assert!(place_of(&d.path().join("gone.md")).is_err());
        assert!(place_of(d.path()).is_err());
    }

    #[test]
    fn paths_are_made_full_and_stay_on_this_computer() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join("sub")).unwrap();
        fs::write(d.path().join("a b.md"), "x").unwrap();
        assert_eq!(full_path("sub/../a b.md", d.path()).unwrap(), d.path().join("a b.md"));
        let full = d.path().join("a b.md");
        assert_eq!(full_path(&full.to_string_lossy(), Path::new("/")).unwrap(), full);
        assert!(full_path("//server/share/a.md", d.path()).is_err());
        assert!(full_path("http://localhost:3000", d.path()).unwrap_err().contains("browser"));
        // As Git Bash writes it.
        #[cfg(windows)]
        assert_eq!(full_path("/c/x/a.md", d.path()).unwrap(), PathBuf::from("C:\\x\\a.md"));
    }

    #[test]
    fn a_request_is_taken_once_with_its_tab() {
        let d = tempfile::tempdir().unwrap();
        let asked = Asked { path: "/p/é.md".into(), cwd: "/p".into() };
        std::thread::scope(|s| {
            let answer = s.spawn(|| ask(d.path(), &asked, Duration::from_secs(20)));
            let started = Instant::now();
            let mut found = vec![];
            while found.is_empty() && started.elapsed() < Duration::from_secs(10) { found = take(Some("t1"), d.path()); }
            assert_eq!(found, [Shown { tab: Some("t1".into()), asked: asked.clone() }]);
            assert_eq!(answer.join().unwrap(), Ok(()));
        });
        assert!(take(None, d.path()).is_empty());
    }

    #[test]
    fn without_xshell_nothing_is_left_behind() {
        let d = tempfile::tempdir().unwrap();
        let asked = Asked { path: "/p/a.md".into(), cwd: "/p".into() };
        assert!(ask(d.path(), &asked, Duration::from_millis(100)).unwrap_err().contains("xshell"));
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 0);
    }

    #[test]
    fn requests_of_a_team_are_left_alone() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("1.request.json"), "{}").unwrap();
        assert!(take(None, d.path()).is_empty());
        assert!(d.path().join("1.request.json").exists());
    }

    #[test]
    fn the_skill_is_for_the_agents_without_a_rule_at_the_start() {
        let home = tempfile::tempdir().unwrap();
        let file = home.path().join(".agents/skills/xshell-show/SKILL.md");
        fs::create_dir(home.path().join(".claude")).unwrap();
        set_skill(home.path(), true).unwrap();
        assert!(!file.exists(), "Claude Code is told when it starts");
        fs::create_dir(home.path().join(".codex")).unwrap();
        set_skill(home.path(), true).unwrap();
        assert!(fs::read_to_string(&file).unwrap().contains("xshell-show"));
        set_skill(home.path(), false).unwrap();
        assert!(!file.parent().unwrap().exists());
        assert!(home.path().join(".agents/skills").exists());
    }

    #[test]
    fn the_rule_survives_every_shell() {
        assert!(RULE.chars().all(|c| c.is_ascii_alphanumeric() || " .,:-".contains(c)), "{RULE}");
    }
}
