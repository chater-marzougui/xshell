// "Open in editor": which code editors are installed, and starting one on a file.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Serialize)]
pub struct Editor { pub id: String, pub name: String }

// The command is what the editor puts on PATH; the folder and exe are its Windows install.
struct Known { id: &'static str, name: &'static str, command: &'static str, folder: &'static str, exe: &'static str }

const KNOWN: [Known; 4] = [
    Known { id: "vscode", name: "VS Code", command: "code", folder: "Microsoft VS Code", exe: "Code.exe" },
    Known { id: "cursor", name: "Cursor", command: "cursor", folder: "cursor", exe: "Cursor.exe" },
    Known { id: "windsurf", name: "Windsurf", command: "windsurf", folder: "Windsurf", exe: "Windsurf.exe" },
    Known { id: "vscodium", name: "VSCodium", command: "codium", folder: "VSCodium", exe: "VSCodium.exe" },
];

// The program itself, not the .cmd file on PATH: that one needs a shell, which would read `&` in a file name.
#[cfg(any(windows, test))]
fn find_windows(known: &Known, local: Option<&Path>, program_files: Option<&Path>, path: &[PathBuf]) -> Option<PathBuf> {
    let installed = [local.map(|dir| dir.join("Programs")), program_files.map(Path::to_path_buf)];
    installed.into_iter().flatten().map(|dir| dir.join(known.folder).join(known.exe)).find(|exe| exe.is_file()).or_else(|| {
        // The .cmd file is in bin, or in resources\app\bin. A relative entry would look in whatever folder we are in.
        path.iter().filter(|dir| dir.is_absolute() && dir.join(format!("{}.cmd", known.command)).is_file())
            .flat_map(|dir| dir.ancestors().skip(1).take(3)).map(|dir| dir.join(known.exe)).find(|exe| exe.is_file())
    })
}

#[cfg(any(not(windows), test))]
fn find_command(command: &str, path: &[PathBuf]) -> Option<PathBuf> {
    path.iter().filter(|dir| dir.is_absolute()).map(|dir| dir.join(command)).find(|file| file.is_file())
}

fn find(known: &Known) -> Option<PathBuf> {
    let path: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    #[cfg(windows)]
    {
        let folder = |name| std::env::var_os(name).map(PathBuf::from);
        find_windows(known, folder("LOCALAPPDATA").as_deref(), folder("ProgramFiles").as_deref(), &path)
    }
    #[cfg(not(windows))]
    { find_command(known.command, &path) }
}

fn prepare(editor: &str, path: &str, line: Option<u32>, find: impl Fn(&Known) -> Option<PathBuf>) -> Result<Command, String> {
    let known = KNOWN.iter().find(|k| k.id == editor).ok_or_else(|| format!("Unknown editor: {editor}"))?;
    let target = Path::new(path);
    if !target.is_absolute() || !target.exists() { return Err(format!("No such file or folder: {path}")); }
    let program = find(known).ok_or_else(|| format!("{} was not found", known.name))?;
    let mut command = Command::new(program);
    if target.is_file() { command.arg("--goto").arg(match line { Some(line) => format!("{path}:{line}"), None => path.to_string() }); }
    else { command.arg(path); }
    // With it set, an Electron program runs as plain Node and opens no window.
    command.env_remove("ELECTRON_RUN_AS_NODE").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); } // CREATE_NO_WINDOW
    Ok(command)
}

#[tauri::command(async)]
pub fn list_editors() -> Vec<Editor> {
    KNOWN.iter().filter(|k| find(k).is_some()).map(|k| Editor { id: k.id.into(), name: k.name.into() }).collect()
}

#[tauri::command(async)]
pub fn open_in_editor(editor: String, path: String, line: Option<u32>) -> Result<(), String> {
    let mut child = prepare(&editor, &path, line, find)?.spawn().map_err(|e| format!("The editor did not start: {e}"))?;
    // Without the wait an ended process stays listed outside Windows.
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(root: &Path, file: &str) -> PathBuf {
        let path = file.split('/').fold(root.to_path_buf(), |dir, part| dir.join(part));
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "").unwrap();
        path
    }
    fn known(id: &str) -> &'static Known { KNOWN.iter().find(|k| k.id == id).unwrap() }

    #[test]
    fn the_editors_are_listed_in_order() {
        assert_eq!(KNOWN.iter().map(|k| (k.id, k.name, k.command)).collect::<Vec<_>>(), [("vscode", "VS Code", "code"), ("cursor", "Cursor", "cursor"), ("windsurf", "Windsurf", "windsurf"), ("vscodium", "VSCodium", "codium")]);
    }

    #[test]
    fn windows_finds_the_program_in_each_place() {
        let dir = tempfile::tempdir().unwrap();
        let (local, files, tools) = (dir.path().join("local"), dir.path().join("files"), dir.path().join("tools"));
        let find = |path: &[PathBuf]| find_windows(known("vscode"), Some(&local), Some(&files), path);
        let path = [tools.join("bin")];
        assert_eq!(find(&path), None);
        touch(&tools, "bin/code.cmd");
        assert_eq!(find(&path), None, "the .cmd file is never started");
        let on_path = touch(&tools, "Code.exe");
        assert_eq!(find(&path), Some(on_path));
        let machine = touch(&files, "Microsoft VS Code/Code.exe");
        assert_eq!(find(&path), Some(machine));
        let user = touch(&local, "Programs/Microsoft VS Code/Code.exe");
        assert_eq!(find(&path), Some(user));
    }

    #[test]
    fn windows_looks_further_up_from_a_deep_bin_folder_and_ignores_relative_ones() {
        let dir = tempfile::tempdir().unwrap();
        touch(dir.path(), "cursor/resources/app/bin/cursor.cmd");
        // Cursor ships a code.cmd too; that must not count as VS Code.
        touch(dir.path(), "cursor/resources/app/bin/code.cmd");
        let exe = touch(dir.path(), "cursor/Cursor.exe");
        let path = [PathBuf::from(""), PathBuf::from("bin"), dir.path().join("cursor").join("resources").join("app").join("bin")];
        assert_eq!(find_windows(known("cursor"), None, None, &path), Some(exe));
        assert_eq!(find_windows(known("vscode"), None, None, &path), None);
    }

    #[test]
    fn elsewhere_the_command_is_looked_up_on_the_path() {
        let dir = tempfile::tempdir().unwrap();
        let codium = touch(dir.path(), "b/codium");
        let path = [dir.path().join("a"), dir.path().join("b")];
        assert_eq!(find_command("codium", &path), Some(codium));
        assert_eq!(find_command("code", &path), None);
    }

    fn started(editor: &str, path: &str, line: Option<u32>) -> Result<Command, String> { prepare(editor, path, line, |_| Some(PathBuf::from("editor-program"))) }
    fn args(command: &Command) -> Vec<String> { command.get_args().map(|a| a.to_string_lossy().into_owned()).collect() }

    #[test]
    fn arguments_for_a_file_a_line_and_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let file = touch(dir.path(), "a b & é/pré & co.ts").to_string_lossy().into_owned();
        let folder = dir.path().join("a b & é").to_string_lossy().into_owned();
        assert_eq!(args(&started("vscode", &file, None).unwrap()), ["--goto".to_string(), file.clone()]);
        assert_eq!(args(&started("vscode", &file, Some(12)).unwrap()), ["--goto".to_string(), format!("{file}:12")]);
        assert_eq!(args(&started("cursor", &folder, Some(12)).unwrap()), [folder]);
    }

    #[test]
    fn the_program_is_started_itself_and_as_an_editor() {
        let dir = tempfile::tempdir().unwrap();
        let command = started("windsurf", &dir.path().to_string_lossy(), None).unwrap();
        assert_eq!(command.get_program(), "editor-program");
        assert!(command.get_envs().any(|(key, value)| key == "ELECTRON_RUN_AS_NODE" && value.is_none()));
    }

    #[test]
    fn unknown_editors_and_missing_paths_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let here = dir.path().to_string_lossy().into_owned();
        assert!(started("notepad", &here, None).unwrap_err().contains("Unknown editor"));
        assert!(started("vscode", &dir.path().join("gone.ts").to_string_lossy(), None).unwrap_err().contains("gone.ts"));
        // "src" exists seen from the test's own folder.
        assert!(started("vscode", "src", None).is_err());
        assert_eq!(prepare("vscode", &here, None, |_| None).unwrap_err(), "VS Code was not found");
    }
}
