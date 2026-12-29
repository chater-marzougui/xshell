// Reads transcripts that agents keep appending to. They grow to hundreds of megabytes and are
// polled every few seconds, so only what was added since the last time is read. How far each was
// read is kept in a file, so that a start of the app does not read them all again.

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

pub trait FromLines: Default + Serialize + DeserializeOwned {
    fn line(&mut self, json: &Value);
}

// Enough to notice that a file was replaced rather than continued.
const CHECK_BYTES: usize = 256;

#[derive(Default, Serialize, Deserialize)]
pub struct Tail<T> {
    offset: u64,
    last: Vec<u8>, // the bytes before `offset`
    pub state: T,
}

impl<T: FromLines> Tail<T> {
    pub fn update(&mut self, path: &Path) -> std::io::Result<()> {
        let mut file = std::fs::File::open(path)?;
        let len = file.metadata()?.len();
        if self.offset > 0 {
            let mut before = vec![0; self.last.len()];
            let same = len >= self.offset
                && file.seek(SeekFrom::Start(self.offset - self.last.len() as u64)).is_ok()
                && file.read_exact(&mut before).is_ok()
                && before == self.last;
            if !same { *self = Self::default(); }
        }
        if len == self.offset { return Ok(()); }
        file.seek(SeekFrom::Start(self.offset))?;
        let mut reader = BufReader::with_capacity(256 * 1024, file);
        let mut line = vec![];
        loop {
            line.clear();
            if reader.read_until(b'\n', &mut line)? == 0 { return Ok(()); }
            let json = serde_json::from_slice::<Value>(&line);
            // The last line may still be being written: it is read again next time.
            if !line.ends_with(b"\n") && json.is_err() { return Ok(()); }
            if let Ok(json) = json { self.state.line(&json); }
            self.offset += line.len() as u64;
            self.last.extend_from_slice(&line[line.len().saturating_sub(CHECK_BYTES)..]);
            let extra = self.last.len().saturating_sub(CHECK_BYTES);
            self.last.drain(..extra);
        }
    }
}

// From build.rs: changes with the code that reads transcripts, whose results are then not valid.
const VERSION: &str = env!("CHATS_VERSION");

type Shared<T> = Arc<Mutex<Tail<T>>>;
// One entry per file, each with its own lock: a large file does not hold up the others.
pub struct Tails<T> { tails: Mutex<HashMap<PathBuf, Shared<T>>>, file: Option<PathBuf>, changed: AtomicBool }

impl<T: FromLines> Tails<T> {
    pub fn open(file: Option<PathBuf>) -> Self { Self::open_version(file, VERSION) }
    fn open_version(file: Option<PathBuf>, version: &str) -> Self {
        let saved = file.as_ref().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<(String, Vec<(PathBuf, Tail<T>)>)>(&b).ok());
        let tails = saved.filter(|(v, _)| v == version).map(|(_, tails)| tails).unwrap_or_default();
        Tails { tails: Mutex::new(tails.into_iter().map(|(p, t)| (p, Arc::new(Mutex::new(t)))).collect()), file, changed: AtomicBool::new(false) }
    }
    pub fn read<R>(&self, path: &Path, use_state: impl FnOnce(&T) -> R) -> Option<R> {
        let tail = self.tails.lock().unwrap().entry(path.to_path_buf()).or_default().clone();
        let mut tail = tail.lock().unwrap();
        let before = tail.offset;
        if tail.update(path).is_err() {
            self.tails.lock().unwrap().remove(path); // deleted
            return None;
        }
        if tail.offset != before { self.changed.store(true, Ordering::Relaxed); }
        Some(use_state(&tail.state))
    }
    pub fn save(&self) {
        let Some(file) = &self.file else { return };
        if !self.changed.swap(false, Ordering::Relaxed) { return; }
        let tails: Vec<_> = self.tails.lock().unwrap().iter().map(|(p, t)| (p.clone(), t.clone())).collect();
        let mut parts = vec![];
        for (path, tail) in tails {
            if !path.is_file() { continue; }
            // One at a time, so that a list never waits for all of them.
            if let Ok(part) = serde_json::to_string(&(&path, &*tail.lock().unwrap())) { parts.push(part); }
        }
        let text = format!("[{},[{}]]", serde_json::json!(VERSION), parts.join(","));
        let part = file.with_extension("part");
        if let Some(dir) = file.parent() { let _ = std::fs::create_dir_all(dir); }
        if std::fs::write(&part, text).and_then(|_| std::fs::rename(&part, file)).is_err() { self.changed.store(true, Ordering::Relaxed); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[derive(Default, Clone, Serialize, Deserialize, PartialEq, Debug)]
    struct Seen(Vec<i64>);
    impl FromLines for Seen { fn line(&mut self, json: &Value) { self.0.push(json.as_i64().unwrap()); } }

    #[test]
    fn a_start_goes_on_where_the_last_one_stopped() {
        let d = tempfile::tempdir().unwrap();
        let (chat, gone, file) = (d.path().join("é.jsonl"), d.path().join("gone.jsonl"), d.path().join("cache").join("chats.json"));
        std::fs::write(&chat, "1\n2\n").unwrap();
        std::fs::write(&gone, "1\n").unwrap();
        let first = Tails::<Seen>::open(Some(file.clone()));
        first.save();
        assert!(!file.exists(), "nothing was read yet");
        assert_eq!(first.read(&chat, Clone::clone), Some(Seen(vec![1, 2])));
        first.read(&gone, |_| ());
        std::fs::remove_file(&gone).unwrap();
        first.save();

        // Lines read before are not read again: what stands there now would show.
        let mut text = std::fs::read_to_string(&file).unwrap();
        assert!(!text.contains("gone.jsonl"));
        text = text.replace("[1,2]", "[7,8]");
        std::fs::write(&file, &text).unwrap();
        std::fs::OpenOptions::new().append(true).open(&chat).unwrap().write_all(b"3\n").unwrap();
        let second = Tails::<Seen>::open(Some(file.clone()));
        assert_eq!(second.read(&chat, Clone::clone), Some(Seen(vec![7, 8, 3])));

        // A replaced chat, another version of the code or a broken file: from the start.
        std::fs::write(&chat, "9\n9\n9\n9\n").unwrap();
        assert_eq!(Tails::<Seen>::open(Some(file.clone())).read(&chat, Clone::clone), Some(Seen(vec![9; 4])));
        std::fs::write(&chat, "1\n2\n").unwrap();
        assert_eq!(Tails::<Seen>::open_version(Some(file.clone()), "other").read(&chat, Clone::clone), Some(Seen(vec![1, 2])));
        std::fs::write(&file, "{ broken").unwrap();
        assert_eq!(Tails::<Seen>::open(Some(file)).read(&chat, Clone::clone), Some(Seen(vec![1, 2])));
    }
}
