// `xshell-team`, the command with which the agent that leads a team reaches it. It is this program
// started with --team. It puts a request in a folder that only its tab was told about and waits for
// the answer next to it; the page decides (src/lib/teamWork.ts). No port is opened.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const FOLDER: &str = "XSHELL_TEAM";
const GUIDE: &str = include_str!("agent-team.md");
const MAX_BYTES: u64 = 1024 * 1024;
const WAIT: Duration = Duration::from_secs(20);
// Claude Code would otherwise ask the user before each use.
pub const ALLOWED: [&str; 2] = ["Bash(xshell-team:*)", "PowerShell(xshell-team:*)"];

static FOLDERS: Mutex<Vec<(String, PathBuf)>> = Mutex::new(Vec::new()); // by tab

#[derive(Debug, Serialize, Deserialize, PartialEq)]
struct Asked { command: String, agent: String, text: String }
#[derive(Debug, Serialize, PartialEq)]
pub struct Request { tab: String, id: String, #[serde(flatten)] asked: Asked }
#[derive(Debug, Serialize, Deserialize)]
struct Answer { ok: bool, text: String }

// ── The command ──────────────────────────────────────────────────────

fn parse(args: &[String], read_file: impl Fn(&str) -> Result<String, String>, stdin: impl FnOnce() -> String) -> Result<Asked, String> {
    let command = args.first().map_or("help", |c| c.as_str());
    let agent = args.get(1).cloned().unwrap_or_default();
    let asked = |text: String| Asked { command: command.into(), agent: agent.clone(), text };
    match command {
        "list" => return Ok(asked(String::new())),
        "send" | "new" | "read" | "open" => {}
        _ => return Err(format!("There is no `{command}`. See: xshell-team help")),
    }
    if agent.is_empty() { return Err(format!("Which agent? Use: xshell-team {command} <agent>. The names are in: xshell-team list")); }
    let rest = args.get(2..).unwrap_or(&[]);
    if matches!(command, "read" | "open") {
        return if rest.is_empty() { Ok(asked(String::new())) } else { Err(format!("`{command}` takes only the agent's name")) };
    }
    let text = match rest {
        [flag, path] if flag == "--file" => read_file(path)?,
        [flag] if flag == "--file" => return Err("Which file?".into()),
        [dash] if dash == "-" => stdin(),
        [] if command == "send" => stdin(),
        _ => rest.join(" "),
    };
    if text.trim().is_empty() && (command == "send" || !rest.is_empty()) { return Err("The text is empty. Nothing was sent.".into()); }
    Ok(asked(text))
}

fn ask(dir: &Path, asked: &Asked, wait: Duration) -> Result<Answer, String> {
    const GONE: &str = "xshell did not answer, nothing was done. This tab leads no team, or xshell is closed. Tell the user.";
    if !dir.is_dir() { return Err(GONE.into()); }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let (request, answer) = (dir.join(format!("{id}.request.json")), dir.join(format!("{id}.answer.json")));
    crate::look::write(dir, &format!("{id}.request.json"), &serde_json::to_string(asked).unwrap())?;
    let mut started = Instant::now();
    let mut taken = false;
    loop {
        if let Ok(text) = std::fs::read_to_string(&answer) {
            let _ = std::fs::remove_file(&answer);
            return serde_json::from_str(&text).map_err(|e| e.to_string());
        }
        if started.elapsed() >= wait {
            // Taken back, so that it is not carried out after this said it was not.
            if !taken && std::fs::remove_file(&request).is_ok() { return Err(GONE.into()); }
            if taken { return Err("xshell took the request but did not answer. See what happened with: xshell-team list".into()); }
            taken = true;
            started = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn run(args: &[String]) -> Result<Answer, String> {
    if matches!(args.first().map(String::as_str), None | Some("help" | "--help" | "-h")) { return Ok(Answer { ok: true, text: GUIDE.replace("\r\n", "\n") }); }
    let asked = parse(args,
        |path| std::fs::metadata(path).and_then(|m| if m.len() > MAX_BYTES { Err(std::io::Error::other("larger than 1 MB")) } else { std::fs::read(path) })
            .map(|b| crate::look::text_of(&b)).map_err(|e| format!("{path}: {e}")),
        || { let mut bytes = vec![]; let _ = std::io::Read::read_to_end(&mut std::io::Read::take(std::io::stdin(), MAX_BYTES), &mut bytes); crate::look::text_of(&bytes) })?;
    let dir = std::env::var_os(FOLDER).ok_or("This works only for an agent in a tab of xshell.")?;
    ask(Path::new(&dir), &asked, WAIT)
}

// A program with a window has no console of its own, so what is typed by hand would get no answer.
pub fn say(text: &str) {
    #[cfg(windows)]
    let _ = unsafe { windows::Win32::System::Console::AttachConsole(windows::Win32::System::Console::ATTACH_PARENT_PROCESS) };
    let _ = std::io::Write::write_all(&mut std::io::stdout(), format!("{text}\n").as_bytes());
}

// The exit code when this program was started as the command.
pub fn command() -> Option<i32> {
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    if args.first().map(String::as_str) != Some("--team") { return None; }
    let answer = run(&args[1..]).unwrap_or_else(|text| Answer { ok: false, text });
    say(answer.text.trim_end());
    Some(if answer.ok { 0 } else { 1 })
}

// ── The app ──────────────────────────────────────────────────────────

// `shared`: see show.rs.
fn shims(program: &str, shared: &str) -> [(&'static str, String); 4] {
    let sh = |path: &str| path.replace('\\', "/").replace('\'', "'\\''");
    let cmd = |path: &str| path.replace('%', "%%");
    let (sh, all) = (sh(program), sh(shared));
    [
        // Git Bash would change arguments that look like paths.
        ("xshell-team", format!("#!/bin/sh\nexport MSYS2_ARG_CONV_EXCL='*'\nexec '{sh}' --team \"$@\"\n")),
        ("xshell-team.cmd", format!("@\"{}\" --team %*\r\n", cmd(program))),
        // Without MSYS2_ARG_CONV_EXCL: these are paths.
        ("xshell-show", format!("#!/bin/sh\nexec '{sh}' --show '{all}' \"$@\"\n")),
        ("xshell-show.cmd", format!("@\"{}\" --show \"{}\" %*\r\n", cmd(program), cmd(shared))),
    ]
}

fn install(bin: &Path, program: &str, shared: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(bin)?;
    for (name, text) in shims(program, shared) {
        if name.ends_with(".cmd") && !cfg!(windows) { continue; }
        let file = bin.join(name);
        if std::fs::read_to_string(&file).is_ok_and(|now| now == text) { continue; }
        std::fs::write(&file, text)?;
        #[cfg(unix)]
        std::fs::set_permissions(&file, std::os::unix::fs::PermissionsExt::from_mode(0o755))?;
    }
    Ok(())
}

fn folder_for(root: &Path, tab: &str) -> std::io::Result<PathBuf> {
    let mut folders = FOLDERS.lock().unwrap();
    if let Some(at) = folders.iter().position(|(t, _)| t == tab) { let _ = std::fs::remove_dir_all(folders.swap_remove(at).1); }
    let dir = root.join(uuid::Uuid::new_v4().simple().to_string());
    std::fs::create_dir_all(&dir)?;
    folders.push((tab.into(), dir.clone()));
    Ok(dir)
}

// What a tab needs for the commands: every one, as its agent can be made the leader later. `tab`
// is None when what runs in it can't be told apart from other tabs.
pub fn env(app: &tauri::AppHandle, tab: Option<&str>, path: Option<&std::ffi::OsStr>) -> Vec<(&'static str, std::ffi::OsString)> {
    use tauri::Manager;
    let root = std::env::temp_dir().join("xshell-team").join(&app.config().identifier);
    // Left by the last run.
    static CLEAN: std::sync::Once = std::sync::Once::new();
    CLEAN.call_once(|| { let _ = std::fs::remove_dir_all(&root); });
    let ready = || -> Result<_, String> {
        let bin = app.path().app_data_dir().map_err(|e| e.to_string())?.join("bin");
        install(&bin, &std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy(), &crate::show::shared(app).to_string_lossy()).map_err(|e| e.to_string())?;
        let all = std::env::join_paths(std::iter::once(bin).chain(path.into_iter().flat_map(std::env::split_paths))).map_err(|e| e.to_string())?;
        let mut env = vec![("PATH", all)];
        if let Some(tab) = tab { env.push((FOLDER, folder_for(&root, tab).map_err(|e| e.to_string())?.into_os_string())); }
        Ok(env)
    };
    ready().unwrap_or_default()
}

pub fn closed(tab: &str) {
    let mut folders = FOLDERS.lock().unwrap();
    if let Some(at) = folders.iter().position(|(t, _)| t == tab) { let _ = std::fs::remove_dir_all(folders.swap_remove(at).1); }
}

fn take(tab: &str, dir: &Path) -> Vec<Request> {
    let mut found: Vec<_> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        let id = name.strip_suffix(".request.json").filter(|id| id.chars().all(|c| c.is_ascii_alphanumeric()))?.to_string();
        let meta = std::fs::symlink_metadata(entry.path()).ok().filter(|m| m.is_file())?;
        let text = (meta.len() <= MAX_BYTES * 2).then(|| std::fs::read_to_string(entry.path()).ok()).flatten();
        std::fs::remove_file(entry.path()).ok()?; // else its sender has taken it back
        Some((meta.modified().ok(), Request { tab: tab.into(), id, asked: serde_json::from_str(&text?).ok()? }))
    }).collect();
    found.sort_by_key(|f| f.0);
    found.into_iter().map(|f| f.1).collect()
}

pub fn folders() -> Vec<(String, PathBuf)> { FOLDERS.lock().unwrap().clone() }

#[tauri::command(async)]
pub fn take_team_requests() -> Vec<Request> {
    folders().iter().flat_map(|(tab, dir)| take(tab, dir)).collect()
}

#[tauri::command(async)]
pub fn answer_team_request(tab: String, id: String, ok: bool, text: String) -> Result<(), String> {
    if !id.chars().all(|c| c.is_ascii_alphanumeric()) { return Err("Not an id".into()); }
    let dir = FOLDERS.lock().unwrap().iter().find(|(t, _)| *t == tab).map(|(_, d)| d.clone()).ok_or("The tab is closed")?;
    crate::look::write(&dir, &format!("{id}.answer.json"), &serde_json::to_string(&Answer { ok, text }).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(args: &[&str], stdin: &str) -> Result<(String, String, String), String> {
        parse(&args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), |p| if p == "a.md" { Ok("from a file".into()) } else { Err("no".into()) }, || stdin.into()).map(|a| (a.command, a.agent, a.text))
    }
    fn is(command: &str, agent: &str, text: &str) -> Result<(String, String, String), String> { Ok((command.into(), agent.into(), text.into())) }

    #[test]
    fn text_comes_from_the_arguments_a_file_or_the_input() {
        assert_eq!(parsed(&["send", "shop", "fix", "it"], "ignored"), is("send", "shop", "fix it"));
        assert_eq!(parsed(&["send", "shop"], "a\nb é"), is("send", "shop", "a\nb é"));
        assert_eq!(parsed(&["send", "shop", "-"], "x"), is("send", "shop", "x"));
        assert_eq!(parsed(&["send", "shop", "--file", "a.md"], ""), is("send", "shop", "from a file"));
        assert_eq!(parsed(&["list"], ""), is("list", "", ""));
        assert_eq!(parsed(&["read", "shop"], ""), is("read", "shop", ""));
        // Never waits for input nobody gives.
        assert_eq!(parse(&["new".into(), "shop".into()], |_| Err("".into()), || panic!("read the input")).unwrap().text, "");
        assert_eq!(parsed(&["new", "shop", "start"], ""), is("new", "shop", "start"));
        for bad in [&["send"][..], &["send", "shop", " "], &["send", "shop", "--file"], &["send", "shop", "--file", "none"], &["new", "shop", "-"], &["read", "shop", "x"], &["stop", "shop"]] { assert!(parsed(bad, " \n").is_err(), "{bad:?}"); }
    }

    #[test]
    fn a_request_is_taken_once_and_answered() {
        let d = tempfile::tempdir().unwrap();
        let asked = Asked { command: "send".into(), agent: "shop".into(), text: "héllo".into() };
        std::thread::scope(|s| {
            let answer = s.spawn(|| ask(d.path(), &asked, Duration::from_secs(10)).unwrap());
            let got = loop { let got = take("t", d.path()); if !got.is_empty() { break got; } std::thread::sleep(Duration::from_millis(5)); };
            assert_eq!((got.len(), got[0].tab.as_str(), got[0].asked.text.as_str()), (1, "t", "héllo"));
            assert!(take("t", d.path()).is_empty());
            crate::look::write(d.path(), &format!("{}.answer.json", got[0].id), "{\"ok\":true,\"text\":\"Sent\"}").unwrap();
            assert_eq!(answer.join().unwrap().text, "Sent");
        });
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_request_nobody_takes_is_taken_back() {
        let d = tempfile::tempdir().unwrap();
        let asked = Asked { command: "list".into(), agent: "".into(), text: "".into() };
        assert!(ask(d.path(), &asked, Duration::from_millis(80)).unwrap_err().contains("nothing was done"));
        assert!(take("t", d.path()).is_empty());
        assert!(ask(&d.path().join("closed"), &asked, Duration::from_secs(9)).is_err());
    }

    #[test]
    fn broken_requests_are_dropped() {
        let d = tempfile::tempdir().unwrap();
        for (name, text) in [("a1.request.json", "{ nope"), ("a-b.request.json", "{}"), ("a2.answer.json", "{}")] { std::fs::write(d.path().join(name), text).unwrap(); }
        assert!(take("t", d.path()).is_empty());
        assert!(!d.path().join("a1.request.json").exists());
    }

    #[test]
    fn each_start_of_a_tab_gets_a_folder_of_its_own() {
        let d = tempfile::tempdir().unwrap();
        let first = folder_for(d.path(), "team-test").unwrap();
        let second = folder_for(d.path(), "team-test").unwrap();
        assert!(first != second && !first.exists() && second.is_dir());
        closed("team-test");
        assert!(!second.exists());
    }

    #[test]
    fn the_command_can_be_run_from_a_path_with_spaces_and_quotes() {
        let [(_, sh), (_, cmd), (_, show_sh), (_, show_cmd)] = shims(r"C:\Program Files\it's 100%\x.exe", r"C:\a b\100%");
        assert!(sh.contains(r"exec 'C:/Program Files/it'\''s 100%/x.exe' --team"));
        assert!(cmd.contains(r#"@"C:\Program Files\it's 100%%\x.exe" --team %*"#));
        assert!(show_sh.contains(r"x.exe' --show 'C:/a b/100%' "));
        assert!(show_cmd.contains(r#"x.exe" --show "C:\a b\100%%" %*"#));
    }
}
