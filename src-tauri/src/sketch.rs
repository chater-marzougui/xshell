// Sketches drawn beside a terminal: one folder per project under the app's data directory, so
// nothing is added to the project itself.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, PartialEq)]
pub struct Sketch { pub name: String, pub path: String }

#[derive(Debug, Serialize, PartialEq)]
pub struct Loaded { pub version: String, pub content: String }

const EXT: &str = "excalidraw";
const MAX_NAME_CHARS: usize = 60;

// Named after the project folder for whoever looks inside; the hash tells equal names apart.
fn project_dir(base: &Path, root: &str) -> PathBuf {
    let root = root.trim_end_matches(['/', '\\']);
    let key = if cfg!(windows) { root.replace('\\', "/").to_lowercase() } else { root.to_string() };
    let hash = format!("{:x}", md5::compute(key));
    base.join(format!("{}-{}", clean_name(&crate::folder_name(root)), &hash[..8]))
}

fn clean_name(name: &str) -> String {
    let spaced: String = name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let short: String = spaced.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_NAME_CHARS).collect();
    short.trim_matches(['.', ' ']).to_string()
}

// Paths come back from the page; only `<base>/<project>/<name>.excalidraw` is touched.
fn checked(base: &Path, path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    let inside = p.parent().and_then(|d| d.parent()) == Some(base);
    let plain = !p.components().any(|c| matches!(c, std::path::Component::ParentDir));
    if inside && plain && p.extension().map_or(false, |e| e == EXT) { Ok(p) } else { Err("Not a sketch".into()) }
}

fn version(p: &Path) -> Option<String> {
    let meta = std::fs::metadata(p).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(format!("{}-{}", modified.as_nanos(), meta.len()))
}

// Most recently changed first.
pub fn list(base: &Path, root: &str) -> Vec<Sketch> {
    let mut found: Vec<_> = std::fs::read_dir(project_dir(base, root)).into_iter().flatten().flatten()
        .filter(|e| e.path().extension().map_or(false, |x| x == EXT))
        .map(|e| (e.metadata().and_then(|m| m.modified()).ok(), e.path())).collect();
    found.sort_by(|a, b| b.cmp(a));
    found.into_iter().filter_map(|(_, p)| Some(Sketch { name: p.file_stem()?.to_string_lossy().into_owned(), path: p.to_string_lossy().into_owned() })).collect()
}

// Path for a new sketch. The file appears with the first save.
pub fn unused(base: &Path, root: &str) -> String {
    let dir = project_dir(base, root);
    (1..).map(|n| dir.join(format!("Sketch {n}.{EXT}"))).find(|p| !p.exists()).unwrap().to_string_lossy().into_owned()
}

// None when there is no file yet, or when it is still the `known` version.
pub fn load(base: &Path, path: &str, known: Option<&str>) -> Result<Option<Loaded>, String> {
    let p = checked(base, path)?;
    let Some(version) = version(&p) else { return Ok(None) };
    if known == Some(version.as_str()) { return Ok(None); }
    let content = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    Ok(Some(Loaded { version, content }))
}

pub fn save(base: &Path, path: &str, content: &str) -> Result<String, String> {
    let p = checked(base, path)?;
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    // Written beside it and swapped in, so a crash cannot leave half a sketch.
    let part = p.with_extension("part");
    std::fs::write(&part, content).and_then(|_| std::fs::rename(&part, &p)).map_err(|e| e.to_string())?;
    version(&p).ok_or_else(|| "The sketch was not saved".into())
}

pub fn rename(base: &Path, path: &str, name: &str) -> Result<String, String> {
    let from = checked(base, path)?;
    let name = clean_name(name);
    if name.is_empty() { return Err("Enter a name".into()); }
    let to = from.with_file_name(format!("{name}.{EXT}"));
    if to == from { return Ok(path.to_string()); }
    let case_only = to.to_string_lossy().to_lowercase() == from.to_string_lossy().to_lowercase();
    if to.exists() && !case_only { return Err(format!("There is already a sketch called \"{name}\"")); }
    if from.exists() { std::fs::rename(&from, &to).map_err(|e| e.to_string())?; }
    Ok(to.to_string_lossy().into_owned())
}

pub fn delete(base: &Path, path: &str) -> Result<(), String> {
    let p = checked(base, path)?;
    if p.exists() { std::fs::remove_file(p).map_err(|e| e.to_string())?; }
    Ok(())
}

// ── Drawings by an agent ──
// An agent draws on a sketch by writing a file in a temporary folder: every agent can write
// files, and sandboxes usually allow that folder.

#[derive(Debug, Serialize, PartialEq)]
pub struct Drawing { pub kind: String, pub version: String, pub content: String }

// Path without extension; agents add .mmd (Mermaid) or .json (shapes).
pub fn drawing_stem(dir: &Path, sketch: &str) -> PathBuf {
    let hash = format!("{:x}", md5::compute(sketch));
    dir.join(&hash[..12])
}

// The newest drawing for a sketch, unless it was accepted already.
pub fn read_drawing(dir: &Path, sketch: &str) -> Option<Drawing> {
    let stem = drawing_stem(dir, sketch);
    let modified = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).ok();
    let (_, kind) = ["mmd", "json"].iter().filter_map(|k| Some((modified(&stem.with_extension(k))?, k))).max()?;
    let path = stem.with_extension(kind);
    let version = version(&path)?;
    if std::fs::read_to_string(stem.with_extension("seen")).map_or(false, |seen| seen == version) { return None; }
    Some(Drawing { kind: kind.to_string(), version, content: std::fs::read_to_string(&path).ok()? })
}

pub fn accept_drawing(dir: &Path, sketch: &str, version: &str) {
    let _ = std::fs::write(drawing_stem(dir, sketch).with_extension("seen"), version);
}

pub fn drawing_dir() -> PathBuf { std::env::temp_dir().join("xshell-draw") }

#[tauri::command]
pub async fn sketch_drawing_stem(path: String) -> Result<String, String> {
    std::fs::create_dir_all(drawing_dir()).map_err(|e| e.to_string())?;
    Ok(drawing_stem(&drawing_dir(), &path).to_string_lossy().into_owned())
}
#[tauri::command]
pub async fn read_sketch_drawing(path: String) -> Option<Drawing> { read_drawing(&drawing_dir(), &path) }
#[tauri::command]
pub async fn accept_sketch_drawing(path: String, version: String) { accept_drawing(&drawing_dir(), &path, &version) }
// Puts a diagram file on a sketch the way an agent would.
#[tauri::command]
pub async fn draw_on_sketch(path: String, kind: String, content: String) -> Result<(), String> {
    std::fs::create_dir_all(drawing_dir()).map_err(|e| e.to_string())?;
    let kind = if kind == "mmd" { "mmd" } else { "json" };
    std::fs::write(drawing_stem(&drawing_dir(), &path).with_extension(kind), content).map_err(|e| e.to_string())
}

fn base(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("sketches"))
}

#[tauri::command]
pub async fn list_sketches(app: tauri::AppHandle, root: String) -> Result<Vec<Sketch>, String> { Ok(list(&base(&app)?, &root)) }
#[tauri::command]
pub async fn new_sketch(app: tauri::AppHandle, root: String) -> Result<String, String> { Ok(unused(&base(&app)?, &root)) }
#[tauri::command]
pub async fn load_sketch(app: tauri::AppHandle, path: String, known: Option<String>) -> Result<Option<Loaded>, String> { load(&base(&app)?, &path, known.as_deref()) }
#[tauri::command]
pub async fn save_sketch(app: tauri::AppHandle, path: String, content: String) -> Result<String, String> { save(&base(&app)?, &path, &content) }
#[tauri::command]
pub async fn rename_sketch(app: tauri::AppHandle, path: String, name: String) -> Result<String, String> { rename(&base(&app)?, &path, &name) }
#[tauri::command]
pub async fn delete_sketch(app: tauri::AppHandle, path: String) -> Result<(), String> { delete(&base(&app)?, &path) }

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> tempfile::TempDir { tempfile::tempdir().unwrap() }
    fn names(b: &Path, root: &str) -> Vec<String> { list(b, root).into_iter().map(|s| s.name).collect() }

    #[test]
    fn sketches_belong_to_one_project() {
        let b = base();
        let p = unused(b.path(), "/dev/app");
        assert_eq!(names(b.path(), "/dev/app"), Vec::<String>::new(), "nothing is written before drawing");
        save(b.path(), &p, "{}").unwrap();
        assert_eq!(names(b.path(), "/dev/app"), ["Sketch 1"]);
        assert!(names(b.path(), "/other/app").is_empty(), "same folder name, other project");
        assert_eq!(names(b.path(), "/dev/app/"), ["Sketch 1"], "a trailing slash is the same project");
    }

    #[test]
    fn a_new_sketch_never_reuses_a_taken_name() {
        let b = base();
        let first = unused(b.path(), "/p");
        assert_eq!(unused(b.path(), "/p"), first, "an undrawn sketch is offered again");
        save(b.path(), &first, "{}").unwrap();
        assert!(unused(b.path(), "/p").ends_with("Sketch 2.excalidraw"));
    }

    #[test]
    fn loads_what_was_saved_and_only_when_it_changed() {
        let b = base();
        let p = unused(b.path(), "/p");
        assert_eq!(load(b.path(), &p, None), Ok(None));
        let v = save(b.path(), &p, "é").unwrap();
        assert_eq!(load(b.path(), &p, None), Ok(Some(Loaded { version: v.clone(), content: "é".into() })));
        assert_eq!(load(b.path(), &p, Some(&v)), Ok(None));
        let v2 = save(b.path(), &p, "longer").unwrap();
        assert_eq!(load(b.path(), &p, Some(&v)).unwrap().unwrap().version, v2);
    }

    #[test]
    fn renames_without_replacing_another_sketch() {
        let b = base();
        let one = unused(b.path(), "/p");
        save(b.path(), &one, "1").unwrap();
        let two = unused(b.path(), "/p");
        save(b.path(), &two, "2").unwrap();
        assert!(rename(b.path(), &one, "Sketch 2").is_err());
        assert!(rename(b.path(), &one, "  ").is_err());
        let moved = rename(b.path(), &one, " login: a/b flow? ").unwrap();
        assert!(moved.ends_with("login a b flow.excalidraw"), "{moved}");
        assert_eq!(load(b.path(), &moved, None).unwrap().unwrap().content, "1");
        assert_eq!(load(b.path(), &two, None).unwrap().unwrap().content, "2");
        assert_eq!(rename(b.path(), &moved, "login a b flow"), Ok(moved.clone()), "same name");
        // Not drawn on yet: only the name changes.
        let blank = unused(b.path(), "/p");
        assert!(rename(b.path(), &blank, "idea").unwrap().ends_with("idea.excalidraw"));
    }

    #[test]
    fn deletes() {
        let b = base();
        let p = unused(b.path(), "/p");
        delete(b.path(), &p).unwrap();
        save(b.path(), &p, "1").unwrap();
        delete(b.path(), &p).unwrap();
        assert!(names(b.path(), "/p").is_empty());
    }

    #[test]
    fn files_outside_the_sketch_folder_are_refused() {
        let b = base();
        let outside = tempfile::tempdir().unwrap();
        let file = outside.path().join("x.excalidraw");
        std::fs::write(&file, "keep").unwrap();
        let inside = unused(b.path(), "/p");
        let sneaky = Path::new(&inside).parent().unwrap().join("..").join("..").join("x.excalidraw");
        for p in [file.to_string_lossy(), sneaky.to_string_lossy(), inside.replace(".excalidraw", ".exe").into()] {
            assert!(save(b.path(), &p, "x").is_err(), "{p}");
            assert!(delete(b.path(), &p).is_err(), "{p}");
            assert!(load(b.path(), &p, None).is_err(), "{p}");
            assert!(rename(b.path(), &p, "y").is_err(), "{p}");
        }
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "keep");
    }

    #[test]
    fn an_agents_drawing_is_delivered_once_per_version() {
        let d = base();
        let stem = drawing_stem(d.path(), "/s/a.excalidraw");
        assert_eq!(read_drawing(d.path(), "/s/a.excalidraw"), None);
        std::fs::write(stem.with_extension("mmd"), "graph TD").unwrap();
        let first = read_drawing(d.path(), "/s/a.excalidraw").unwrap();
        assert_eq!((first.kind.as_str(), first.content.as_str()), ("mmd", "graph TD"));
        assert_eq!(read_drawing(d.path(), "/s/b.excalidraw"), None, "another sketch");
        accept_drawing(d.path(), "/s/a.excalidraw", &first.version);
        assert_eq!(read_drawing(d.path(), "/s/a.excalidraw"), None);
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(stem.with_extension("json"), "[]").unwrap();
        assert_eq!(read_drawing(d.path(), "/s/a.excalidraw").unwrap().kind, "json", "the newest file counts");
    }
}
