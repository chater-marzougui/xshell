// How much context each model has, from opencode's copy of the models.dev catalog. That file is
// 7 MB and is asked about every few seconds, so it is read once, and again only when it changed.

use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

// Only what is needed: the whole catalog as JSON values takes 50 MB.
#[derive(Deserialize)]
struct Provider { #[serde(default)] models: HashMap<String, Model> }
#[derive(Deserialize)]
struct Model { #[serde(default)] limit: Option<Limit> }
#[derive(Deserialize)]
struct Limit { #[serde(default)] context: Option<serde_json::Number> }

pub type Limits = Arc<HashMap<String, u64>>; // by "provider/model"

#[derive(Default)]
pub struct Catalog(Mutex<Option<(PathBuf, SystemTime, u64, Limits)>>);

impl Catalog {
    pub fn limits(&self, file: &Path) -> Limits {
        let mut known = self.0.lock().unwrap();
        let Some((time, size)) = std::fs::metadata(file).ok().and_then(|m| Some((m.modified().ok()?, m.len()))) else { *known = None; return Limits::default() };
        if let Some((path, t, s, limits)) = &*known { if path == file && *t == time && *s == size { return limits.clone(); } }
        let limits = Arc::new(read(file));
        *known = Some((file.to_path_buf(), time, size, limits.clone()));
        limits
    }
}

fn read(file: &Path) -> HashMap<String, u64> {
    let Ok(text) = std::fs::read(file) else { return HashMap::new() };
    let providers: HashMap<String, Provider> = serde_json::from_slice(&text).unwrap_or_default();
    let mut limits = HashMap::new();
    for (provider, known) in providers {
        for (model, about) in known.models {
            if let Some(context) = about.limit.and_then(|l| l.context).and_then(|c| c.as_u64()) { limits.insert(format!("{provider}/{model}"), context); }
        }
    }
    limits
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_catalog_is_read_again_only_when_it_changed() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join("models.json");
        let write = |context: u64, at: u64| {
            std::fs::write(&file, format!(r#"{{"a":{{"name":"A","models":{{"m":{{"id":"m","limit":{{"context":{context},"output":5}}}},"n":{{}}}}}},"b":{{}}}}"#)).unwrap();
            std::fs::File::options().write(true).open(&file).unwrap().set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(at)).unwrap();
        };
        let catalog = Catalog::default();
        assert!(catalog.limits(&file).is_empty(), "there is none yet");
        write(100, 1000);
        assert_eq!(*catalog.limits(&file), HashMap::from([("a/m".to_string(), 100)]));
        write(200, 1000); // same size and time: shows whether it is read
        assert_eq!(catalog.limits(&file)["a/m"], 100);
        write(300, 2000);
        assert_eq!(catalog.limits(&file)["a/m"], 300);
        std::fs::remove_file(&file).unwrap();
        assert!(catalog.limits(&file).is_empty());
    }

    #[test]
    #[ignore = "looks at this computer's own catalog"]
    fn real_catalog() {
        let file = dirs::home_dir().unwrap().join(".cache/opencode/models.json");
        let json: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        let mut all = HashMap::new();
        for (p, provider) in json.as_object().unwrap() {
            for (m, model) in provider["models"].as_object().into_iter().flatten() { if let Some(c) = model["limit"]["context"].as_u64() { all.insert(format!("{p}/{m}"), c); } }
        }
        assert!(all.len() > 100);
        assert_eq!(read(&file), all);
        println!("{} models", all.len());
    }
}
