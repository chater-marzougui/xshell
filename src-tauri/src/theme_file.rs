// Writes a color theme where the user chose to export it. Nothing but a small .json file.
use std::path::Path;

const MAX_BYTES: usize = 64 * 1024; // as MAX_FILE in ThemeSettings.tsx

#[tauri::command(async)]
pub fn save_theme_file(path: String, content: String) -> Result<(), String> {
    let path = Path::new(&path);
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("json")) { return Err("A theme is saved as a .json file.".into()); }
    if content.len() > MAX_BYTES { return Err("That theme is too big to save.".into()); }
    std::fs::write(path, content).map_err(|e| format!("Could not save the theme: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_only_a_small_json_file() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
        save_theme_file(at("a & é.JSON"), "{}".into()).unwrap();
        assert_eq!(std::fs::read_to_string(at("a & é.JSON")).unwrap(), "{}");
        for name in ["a.txt", "json", ".json", "a.json.exe"] {
            assert!(save_theme_file(at(name), "{}".into()).is_err(), "{name}");
            assert!(!dir.path().join(name).exists(), "{name}");
        }
        assert!(save_theme_file(at("big.json"), "x".repeat(MAX_BYTES + 1)).is_err());
        assert!(!dir.path().join("big.json").exists());
    }
}
