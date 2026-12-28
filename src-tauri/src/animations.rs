// The user's own working animations, copied into the app's data folder so they stay when the
// chosen file moves. The page only ever names a file in that folder.

use std::io::Read;
use std::path::{Path, PathBuf};

const MAX_BYTES: u64 = 2 * 1024 * 1024;

fn extension(name: &str) -> Result<String, String> {
    let ext = Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ["gif", "png", "webp", "json"].contains(&ext.as_str()) { Ok(ext) } else { Err("Use a GIF, PNG, WebP or .json file".into()) }
}

fn starts_like(ext: &str, bytes: &[u8]) -> bool {
    match ext {
        "gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes).trim_ascii_start().starts_with(b"{"),
    }
}

// A regular file of a small enough size whose content fits its name.
fn checked(path: &Path, ext: &str) -> Result<Vec<u8>, String> {
    if !std::fs::metadata(path).map_err(|e| e.to_string())?.is_file() { return Err("Not a file".into()); }
    let mut bytes = Vec::new();
    std::fs::File::open(path).and_then(|f| f.take(MAX_BYTES + 1).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES { return Err("The file is larger than 2 MB".into()); }
    if !starts_like(ext, &bytes) { return Err(format!("This is not a .{ext} file")); }
    Ok(bytes)
}

fn inside(dir: &Path, file: &str) -> Result<(PathBuf, String), String> {
    if file.contains(['/', '\\', ':']) || file.contains("..") { return Err("Not an animation".into()); }
    Ok((dir.join(file), extension(file)?))
}

pub fn import(dir: &Path, path: &str) -> Result<String, String> {
    let ext = extension(path)?;
    let bytes = checked(Path::new(path), &ext)?;
    let file = format!("{}.{ext}", uuid::Uuid::new_v4());
    std::fs::create_dir_all(dir).and_then(|_| std::fs::write(dir.join(&file), bytes)).map_err(|e| e.to_string())?;
    Ok(file)
}

// A data URI, or the text of a .json drawing.
pub fn read(dir: &Path, file: &str) -> Result<String, String> {
    let (path, ext) = inside(dir, file)?;
    let bytes = checked(&path, &ext)?;
    if ext != "json" { return crate::read_image_base64(path.to_string_lossy().into_owned()); }
    let text = String::from_utf8(bytes).map_err(|_| "Not a text file".to_string())?;
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

pub fn delete(dir: &Path, file: &str) -> Result<(), String> {
    let (path, _) = inside(dir, file)?;
    if path.exists() { std::fs::remove_file(path).map_err(|e| e.to_string())?; }
    Ok(())
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("animations"))
}

#[tauri::command(async)]
pub fn import_animation(app: tauri::AppHandle, path: String) -> Result<String, String> { import(&folder(&app)?, &path) }
#[tauri::command(async)]
pub fn read_animation(app: tauri::AppHandle, file: String) -> Result<String, String> { read(&folder(&app)?, &file) }
#[tauri::command(async)]
pub fn delete_animation(app: tauri::AppHandle, file: String) -> Result<(), String> { delete(&folder(&app)?, &file) }

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn chosen(dir: &Path, name: &str, content: &[u8]) -> String {
        let path = dir.join(name);
        std::fs::write(&path, content).unwrap();
        path.to_string_lossy().into_owned()
    }
    fn dirs() -> (tempfile::TempDir, tempfile::TempDir) { (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap()) }

    #[test]
    fn copies_each_type_under_a_new_name_and_reads_it_back() {
        let (from, to) = dirs();
        let folder = to.path().join("animations");
        for (name, content, start) in [
            ("a.PNG", PNG, "data:image/png;base64,iVBOR"),
            ("b.gif", &b"GIF89a.."[..], "data:image/gif;base64,R0lGOD"),
            ("c.webp", &b"RIFF\x04\0\0\0WEBPVP8 "[..], "data:image/webp;base64,UklGR"),
            ("d.json", &b"\xef\xbb\xbf \n{\"frames\":[]}"[..], " \n{\"frames\":[]}"),
        ] {
            let file = import(&folder, &chosen(from.path(), name, content)).unwrap();
            let ext = name.rsplit('.').next().unwrap().to_lowercase();
            assert!(file.ends_with(&format!(".{ext}")) && !file.starts_with(&name[..2]), "{file}");
            assert!(read(&folder, &file).unwrap().starts_with(start), "{name}");
            delete(&folder, &file).unwrap();
            assert!(read(&folder, &file).is_err());
            delete(&folder, &file).unwrap();
        }
    }

    #[test]
    fn refuses_other_types_wrong_content_large_files_and_folders() {
        let (from, to) = dirs();
        let mut large = PNG.to_vec();
        large.resize(MAX_BYTES as usize + 1, 0);
        for (name, content) in [("a.svg", &b"<svg/>"[..]), ("b.exe", PNG), ("c", PNG), ("d.gif", PNG), ("e.png", &b"GIF89a"[..]), ("f.webp", &b"RIFF\0\0\0\0WAVE"[..]), ("g.json", &b"[1]"[..]), ("h.png", &large[..])] {
            assert!(import(to.path(), &chosen(from.path(), name, content)).is_err(), "{name}");
        }
        let folder = from.path().join("x.png");
        std::fs::create_dir(&folder).unwrap();
        assert!(import(to.path(), &folder.to_string_lossy()).is_err());
        assert!(import(to.path(), "nothing.png").is_err());
        assert_eq!(std::fs::read_dir(to.path()).unwrap().count(), 0);
        large.pop();
        assert!(import(to.path(), &chosen(from.path(), "i.png", &large)).is_ok(), "2 MB exactly");
    }

    #[test]
    fn only_bare_names_in_the_folder_are_read_or_deleted() {
        let (outside, _) = dirs();
        let folder = outside.path().join("animations");
        std::fs::create_dir(&folder).unwrap();
        let file = chosen(outside.path(), "keep.png", PNG);
        chosen(&folder, "in.png", PNG);
        chosen(&folder, "in.txt", PNG);
        for name in ["../keep.png", "..\\keep.png", file.as_str(), "C:keep.png", "in.png:stream", "a/in.png", "in.txt", "..", ""] {
            assert!(read(&folder, name).is_err(), "{name}");
            assert!(delete(&folder, name).is_err(), "{name}");
        }
        assert!(read(&folder, "in.png").is_ok());
        assert!(Path::new(&file).exists() && folder.join("in.txt").exists());
    }
}
