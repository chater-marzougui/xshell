// Reads transcripts that agents keep appending to. They grow to hundreds of megabytes and are
// polled every few seconds, so only what was added since the last time is read.

use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub trait FromLines: Default {
    fn line(&mut self, json: &Value);
}

// Enough to notice that a file was replaced rather than continued.
const CHECK_BYTES: usize = 256;

#[derive(Default)]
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

// One entry per file, each with its own lock: a large file does not hold up the others.
pub struct Tails<T>(Mutex<HashMap<PathBuf, Arc<Mutex<Tail<T>>>>>);

impl<T: FromLines> Tails<T> {
    pub fn new() -> Self { Tails(Mutex::new(HashMap::new())) }
    pub fn read<R>(&self, path: &Path, use_state: impl FnOnce(&T) -> R) -> Option<R> {
        let tail = self.0.lock().unwrap().entry(path.to_path_buf()).or_default().clone();
        let mut tail = tail.lock().unwrap();
        if tail.update(path).is_err() {
            self.0.lock().unwrap().remove(path); // deleted
            return None;
        }
        Some(use_state(&tail.state))
    }
}
