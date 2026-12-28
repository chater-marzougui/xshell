// Saving a file edited in the viewer: exactly the text, in the file's own encoding and line endings.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const CHANGED: &str = "changed"; // the page asks the user which version to keep
const DELETED: &str = "deleted";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Encoding { Utf8, Utf8Bom, Utf16Le, Utf16Be }

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Eol { Lf, Crlf, Mixed }

// `lossy`: bytes had to be replaced, so writing the text back would not give the same file.
#[derive(Debug, Clone, PartialEq)]
pub struct Decoded { pub text: String, pub encoding: Encoding, pub lossy: bool, pub eol: Eol }

pub fn decode(bytes: &[u8]) -> Option<Decoded> {
    let utf8 = |rest: &[u8]| { let text = String::from_utf8_lossy(rest); (matches!(text, std::borrow::Cow::Owned(_)), text.into_owned()) };
    let utf16 = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<_> = rest.chunks_exact(2).map(|c| unit([c[0], c[1]])).collect();
        match String::from_utf16(&units) {
            Ok(text) => (rest.len() % 2 != 0, text),
            Err(_) => (true, String::from_utf16_lossy(&units)),
        }
    };
    let (encoding, (lossy, text)) = match bytes {
        [0xFF, 0xFE, rest @ ..] => (Encoding::Utf16Le, utf16(rest, u16::from_le_bytes)),
        [0xFE, 0xFF, rest @ ..] => (Encoding::Utf16Be, utf16(rest, u16::from_be_bytes)),
        [0xEF, 0xBB, 0xBF, rest @ ..] => (Encoding::Utf8Bom, utf8(rest)),
        _ if bytes.iter().take(8000).any(|b| *b == 0) => return None,
        _ => (Encoding::Utf8, utf8(bytes)),
    };
    let (crlf, lf) = line_breaks(&text);
    // A lone CR counts as mixed: an editor turns it into a line break, so the user has to be told.
    let eol = if text.matches('\r').count() > crlf || (crlf > 0 && lf > 0) { Eol::Mixed } else if crlf > 0 { Eol::Crlf } else { Eol::Lf };
    Some(Decoded { text, encoding, lossy, eol })
}

// How many CRLF, and how many LF on their own.
fn line_breaks(text: &str) -> (usize, usize) {
    let crlf = text.matches("\r\n").count();
    (crlf, text.matches('\n').count() - crlf)
}

fn encode(text: &str, like: &Decoded) -> Vec<u8> {
    let (crlf, lf) = line_breaks(&like.text);
    let text = text.replace("\r\n", "\n");
    let text = if crlf > lf { text.replace('\n', "\r\n") } else { text };
    let utf16 = |bom: [u8; 2], unit: fn(u16) -> [u8; 2]| bom.into_iter().chain(text.encode_utf16().flat_map(unit)).collect();
    match like.encoding {
        Encoding::Utf8 => text.into_bytes(),
        Encoding::Utf8Bom => [b"\xEF\xBB\xBF", text.as_bytes()].concat(),
        Encoding::Utf16Le => utf16([0xFF, 0xFE], u16::to_le_bytes),
        Encoding::Utf16Be => utf16([0xFE, 0xFF], u16::to_be_bytes),
    }
}

pub fn version_of(meta: &Metadata) -> String {
    let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    format!("{modified}-{}", meta.len())
}

pub fn editable(path: &Path, decoded: &Decoded) -> bool {
    !decoded.lossy && fs::metadata(path).is_ok_and(|meta| !meta.permissions().readonly())
}

// What saving needs of an open file, so tests can let it fail halfway.
trait Disk: Read + Write + Seek { fn set_len(&mut self, len: u64) -> io::Result<()>; }
impl Disk for File { fn set_len(&mut self, len: u64) -> io::Result<()> { File::set_len(self, len) } }

// Takes the room before writing and cuts the rest after it: when either is refused, the least is lost.
fn replace(file: &mut impl Disk, old: &[u8], new: &[u8]) -> io::Result<()> {
    if new.len() > old.len() { file.set_len(new.len() as u64)?; }
    file.rewind()?;
    file.write_all(new)?;
    if new.len() < old.len() { file.set_len(new.len() as u64)?; }
    file.flush()
}

// After a failed write. Reads the file again to know whether the old content is really there.
fn restore(file: &mut impl Disk, old: &[u8]) -> bool {
    let _ = file.set_len(old.len() as u64);
    let _ = file.rewind().and_then(|_| file.write_all(old));
    let mut now = Vec::new();
    file.rewind().and_then(|_| file.read_to_end(&mut now)).is_ok() && now == old
}

// Sets the time of the change itself: the one the system gives moves in steps, and two changes within
// a step would look the same. The later try is for disks that only count in steps of two seconds.
fn stamp(file: &File, base: &str) -> io::Result<String> {
    let now = SystemTime::now();
    for time in [now, now + Duration::from_secs(2)] {
        let _ = file.set_modified(time);
        let version = version_of(&file.metadata()?);
        if version != base { file.sync_all()?; return Ok(version); }
    }
    Err(io::Error::other("This change can't be told apart from the last one. Try again."))
}

// While the file is open for saving, nobody else can write, replace or delete it (Windows only).
fn exclusive() -> OpenOptions {
    let mut options = OpenOptions::new();
    options.read(true).write(true);
    #[cfg(windows)]
    { use std::os::windows::fs::OpenOptionsExt; options.share_mode(1); } // FILE_SHARE_READ
    options
}

fn message(error: io::Error) -> String {
    // Sharing violation, lock violation, open as a memory map.
    if cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33 | 1224)) { return "Another program is using this file. Try again.".into(); }
    error.to_string()
}

// The file as it was read is gone, which is a change too.
fn gone_is_changed(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::NotFound { CHANGED.into() } else { message(error) }
}

fn create(path: &Path, text: &str) -> Result<String, String> {
    let mut file = exclusive().create_new(true).open(path).map_err(|e| if e.kind() == io::ErrorKind::AlreadyExists { CHANGED.into() } else { message(e) })?;
    let written = file.write_all(text.replace("\r\n", "\n").as_bytes()).and_then(|_| stamp(&file, DELETED));
    written.map_err(|e| { drop(file); let _ = fs::remove_file(path); message(e) })
}

// `before_write` runs before the last check; tests change the file there.
fn save_with(path: &Path, text: &str, base: &str, before_write: impl FnOnce()) -> Result<String, String> {
    // One save at a time, so that the second of two sees the version of the first.
    static SAVING: Mutex<()> = Mutex::new(());
    let _saving = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    if base == DELETED { return create(path, text); }

    let meta = fs::metadata(path).map_err(gone_is_changed)?;
    if version_of(&meta) != base { return Err(CHANGED.into()); }
    if !meta.is_file() { return Err("Not a file".into()); }
    if meta.permissions().readonly() { return Err("This file is read-only.".into()); }
    if meta.len() > crate::search::MAX_VIEW_BYTES { return Err("This file is too large to edit here.".into()); }

    let mut file = exclusive().open(path).map_err(gone_is_changed)?;
    let mut old = Vec::new();
    file.read_to_end(&mut old).map_err(message)?;
    let decoded = decode(&old).ok_or("This is not a text file.")?;
    if decoded.lossy { return Err("This file has characters that can't be read, so saving would damage it.".into()); }
    let new = encode(text, &decoded);

    before_write();
    // By path, not through `file`: another file may have been put in its place.
    let on_disk = || fs::metadata(path).map(|meta| version_of(&meta)).map_err(gone_is_changed);
    if on_disk()? != base { return Err(CHANGED.into()); }
    match replace(&mut file, &old, &new).and_then(|_| stamp(&file, base)) {
        Ok(version) if on_disk()? == version => Ok(version),
        Ok(_) => Err(CHANGED.into()),
        Err(e) if restore(&mut file, &old) => {
            // The same content is the same version, so the next try is not refused.
            if let Ok(time) = meta.modified() { let _ = file.set_modified(time); }
            Err(message(e))
        }
        Err(e) => Err(format!("Saving stopped halfway and damaged the file. Copy your text to a safe place. ({})", message(e))),
    }
}

// Writes `text` over the version `base` of the file and returns the new version. "changed" when the file is no longer `base`.
pub fn save(path: &Path, text: &str, base: &str) -> Result<String, String> { save_with(path, text, base, || ()) }

#[tauri::command]
pub async fn save_file(path: String, text: String, base: String) -> Result<String, String> {
    crate::search::blocking(move || save(Path::new(&path), &text, &base)).await?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::{Cursor, Read, Seek, SeekFrom, Write};
    use std::path::PathBuf;

    struct Temp { _dir: tempfile::TempDir, path: PathBuf }
    fn file(bytes: &[u8]) -> Temp {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a b & é.txt");
        fs::write(&path, bytes).unwrap();
        Temp { _dir: dir, path }
    }
    fn version(path: &Path) -> String { version_of(&fs::metadata(path).unwrap()) }
    // What the file holds after saving `text` over `before`.
    fn saved(before: &[u8], text: &str) -> Vec<u8> {
        let f = file(before);
        let new = save(&f.path, text, &version(&f.path)).unwrap();
        assert_eq!(new, version(&f.path), "the version that is returned is the one on disk");
        fs::read(&f.path).unwrap()
    }
    fn utf16(text: &str, bom: [u8; 2], unit: fn(u16) -> [u8; 2]) -> Vec<u8> { bom.into_iter().chain(text.encode_utf16().flat_map(unit)).collect() }
    fn le(text: &str) -> Vec<u8> { utf16(text, [0xFF, 0xFE], u16::to_le_bytes) }
    fn be(text: &str) -> Vec<u8> { utf16(text, [0xFE, 0xFF], u16::to_be_bytes) }
    fn bom(text: &str) -> Vec<u8> { [b"\xEF\xBB\xBF", text.as_bytes()].concat() }

    #[test]
    fn decode_knows_the_encoding() {
        let text = "é 😀\n";
        for (bytes, encoding) in [(text.as_bytes().to_vec(), Encoding::Utf8), (bom(text), Encoding::Utf8Bom), (le(text), Encoding::Utf16Le), (be(text), Encoding::Utf16Be)] {
            assert_eq!(decode(&bytes), Some(Decoded { text: text.into(), encoding, lossy: false, eol: Eol::Lf }));
        }
        assert_eq!(decode(b"a\0b"), None);
        assert_eq!(decode(b"").unwrap().text, "");
    }

    #[test]
    fn decode_says_when_bytes_were_replaced() {
        let lossy = |bytes: &[u8]| decode(bytes).unwrap().lossy;
        assert!(lossy(b"caf\xe9"), "Latin-1");
        assert!(lossy(b"\xEF\xBB\xBFcaf\xe9"));
        assert!(lossy(&[le("a"), vec![b'b']].concat()), "half a character at the end");
        assert!(lossy(&[be("a"), vec![0xD8, 0x00]].concat()), "half a pair");
        assert!(!lossy("a real \u{FFFD}".as_bytes()));
        assert!(!lossy(&le("a real \u{FFFD}")));
    }

    #[test]
    fn decode_shows_what_the_viewer_shows() {
        for bytes in [b"plain\r\n".to_vec(), bom("x"), le("x\n"), be("é"), b"caf\xe9".to_vec(), [le("a"), vec![b'b']].concat(), b"a\0b".to_vec()] {
            let f = file(&bytes);
            let shown = match crate::search::read_view(&f.path, None).unwrap() { crate::search::FileView::Text { text, version } => { assert_eq!(version, super::version_of(&fs::metadata(&f.path).unwrap())); Some(text) } _ => None };
            assert_eq!(decode(&bytes).map(|d| d.text), shown);
        }
    }

    #[test]
    fn line_endings_are_recognised() {
        let eol = |text: &str| decode(text.as_bytes()).unwrap().eol;
        assert_eq!([eol(""), eol("a"), eol("a\nb"), eol("a\r\nb\r\n"), eol("a\r\nb\n")], [Eol::Lf, Eol::Lf, Eol::Lf, Eol::Crlf, Eol::Mixed]);
        // An editor turns a lone CR into a line break, so the user has to be told.
        assert_eq!([eol("a\rb"), eol("a\rb\n"), eol("a\r\r\nb")], [Eol::Mixed; 3]);
        assert_eq!(serde_json::to_string(&[Eol::Lf, Eol::Crlf, Eol::Mixed]).unwrap(), r#"["lf","crlf","mixed"]"#);
    }

    #[test]
    fn line_endings_stay_whatever_the_editor_sends() {
        for text in ["é1\n2\n\n", "é1\r\n2\r\n\r\n", "é1\r\n2\n\r\n"] {
            assert_eq!(saved(b"a\r\nb\r\n", text), "é1\r\n2\r\n\r\n".as_bytes());
            assert_eq!(saved(b"a\nb\n", text), "é1\n2\n\n".as_bytes());
            assert_eq!(saved(b"no line break", text), "é1\n2\n\n".as_bytes());
        }
    }

    #[test]
    fn a_mixed_file_gets_the_more_common_ending() {
        assert_eq!(saved(b"a\r\nb\r\nc\n", "a\nb\nc\n"), b"a\r\nb\r\nc\r\n");
        assert_eq!(saved(b"a\r\nb\nc\n", "a\nb\nc\n"), b"a\nb\nc\n");
        assert_eq!(saved(b"a\r\nb\n", "a\r\nb\n"), b"a\nb\n");
    }

    #[test]
    fn the_last_line_break_is_as_in_the_text() {
        assert_eq!(saved(b"a\r\n", "a"), b"a");
        assert_eq!(saved(b"a\r\nb", "a\nb"), b"a\r\nb");
        assert_eq!(saved(b"a", "a\n"), b"a\n");
        assert_eq!(saved(b"a\n", ""), b"");
    }

    #[test]
    fn encoding_and_byte_order_mark_stay() {
        assert_eq!(saved(&bom("a\r\n"), "é 😀\n"), bom("é 😀\r\n"));
        assert_eq!(saved(&le("a\r\n"), "é 😀\n"), le("é 😀\r\n"));
        assert_eq!(saved(&be("a\n"), "é 😀\r\n"), be("é 😀\n"));
        assert_eq!(saved("à".as_bytes(), "é 😀"), "é 😀".as_bytes(), "no mark is added");
        assert_eq!(saved(&le(""), "x"), le("x"));
    }

    #[test]
    fn a_shorter_text_leaves_nothing_behind() {
        let long = "0123456789\n".repeat(20_000);
        assert_eq!(saved(long.as_bytes(), "short\n"), b"short\n");
        assert_eq!(saved(b"short\n", &long), long.as_bytes());
    }

    #[test]
    fn a_file_changed_meanwhile_is_left_alone() {
        let f = file(b"one");
        let base = version(&f.path);
        fs::write(&f.path, "by the agent").unwrap();
        assert_eq!(save(&f.path, "mine", &base), Err("changed".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"by the agent");
        fs::remove_file(&f.path).unwrap();
        assert_eq!(save(&f.path, "mine", &base), Err("changed".into()));
        assert!(!f.path.exists());
    }

    // Windows lets nobody else write while the file is open for saving; elsewhere the last check sees it.
    #[test]
    fn a_change_right_before_writing_is_never_overwritten() {
        let f = file(b"one");
        let mut agent = false;
        let result = save_with(&f.path, "mine", &version(&f.path), || agent = fs::write(&f.path, "by the agent").is_ok());
        assert_eq!(agent, result == Err("changed".into()), "{result:?}");
        assert_eq!(fs::read(&f.path).unwrap(), if agent { &b"by the agent"[..] } else { b"mine" });
    }

    #[test]
    fn a_file_put_in_its_place_right_before_writing_is_never_overwritten() {
        let f = file(b"one");
        let other = f.path.with_extension("tmp");
        fs::write(&other, "by the agent").unwrap();
        let mut agent = false;
        let result = save_with(&f.path, "mine", &version(&f.path), || agent = fs::rename(&other, &f.path).is_ok());
        assert_eq!(agent, result == Err("changed".into()), "{result:?}");
        assert_eq!(fs::read(&f.path).unwrap(), if agent { &b"by the agent"[..] } else { b"mine" });
    }

    #[test]
    fn saves_right_after_each_other_have_different_versions() {
        let f = file(b"0000");
        let mut seen = vec![version(&f.path)];
        for i in 0..200 {
            let new = save(&f.path, &format!("{i:04}"), seen.last().unwrap()).unwrap();
            assert!(!seen.contains(&new));
            assert_eq!(new, version(&f.path));
            seen.push(new);
        }
    }

    #[test]
    fn of_saves_at_the_same_moment_one_wins() {
        for _ in 0..20 {
            let f = file(b"0000");
            let base = version(&f.path);
            let results: Vec<_> = std::thread::scope(|s| {
                let running: Vec<_> = (1..=8).map(|i| { let (path, base) = (&f.path, &base); s.spawn(move || (i, save(path, &format!("{i:04}"), base))) }).collect();
                running.into_iter().map(|t| t.join().unwrap()).collect()
            });
            let won: Vec<_> = results.iter().filter(|(_, r)| r.is_ok()).collect();
            assert_eq!(won.len(), 1, "{results:?}");
            assert!(results.iter().all(|(_, r)| r.is_ok() || *r == Err("changed".into())), "{results:?}");
            assert_eq!(fs::read_to_string(&f.path).unwrap(), format!("{:04}", won[0].0));
        }
    }

    #[test]
    fn files_that_cannot_be_kept_exact_are_refused() {
        let big = vec![b'a'; crate::search::MAX_VIEW_BYTES as usize + 1];
        for bytes in [b"caf\xe9".to_vec(), [le("a"), vec![b'b']].concat(), b"a\0b".to_vec(), big] {
            let f = file(&bytes);
            let error = save(&f.path, "x", &version(&f.path)).unwrap_err();
            assert!(error != "changed" && !error.is_empty());
            assert_eq!(fs::read(&f.path).unwrap(), bytes);
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(save(dir.path(), "x", &version(dir.path())).is_err());
    }

    #[test]
    fn read_only_and_lossy_files_are_not_editable() {
        let f = file(b"a");
        let (good, bad) = (decode(b"a").unwrap(), decode(b"caf\xe9").unwrap());
        assert!(editable(&f.path, &good));
        assert!(!editable(&f.path, &bad));
        let writable = fs::metadata(&f.path).unwrap().permissions();
        let mut locked = writable.clone();
        locked.set_readonly(true);
        fs::set_permissions(&f.path, locked).unwrap();
        assert!(!editable(&f.path, &good));
        assert_eq!(save(&f.path, "x", &version(&f.path)), Err("This file is read-only.".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"a");
        fs::set_permissions(&f.path, writable).unwrap();
        assert!(!editable(&f.path.with_extension("gone"), &good));
    }

    #[test]
    fn a_deleted_file_is_created_again_but_never_over_another() {
        let f = file(b"a");
        assert_eq!(save(&f.path, "mine", "deleted"), Err("changed".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"a");
        fs::remove_file(&f.path).unwrap();
        let new = save(&f.path, "é\r\nb\n", "deleted").unwrap();
        assert_eq!(fs::read(&f.path).unwrap(), "é\nb\n".as_bytes());
        assert_eq!(new, version(&f.path));
        save(&f.path, "again", &new).unwrap();
        assert!(save(&f.path.join("no").join("folder"), "x", "deleted").is_err_and(|e| e != "changed"));
    }

    #[test]
    fn the_file_is_written_in_place() {
        let f = file(b"a");
        let link = f.path.with_extension("link");
        fs::hard_link(&f.path, &link).unwrap();
        save(&f.path, "b", &version(&f.path)).unwrap();
        assert_eq!(fs::read(&link).unwrap(), b"b");
    }

    // Fails after `room` written bytes, or when made shorter. `room` comes back once, for the repair.
    struct Broken { data: Cursor<Vec<u8>>, room: usize, shorten: bool, repairable: bool }
    impl Read for Broken { fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> { self.data.read(buf) } }
    impl Seek for Broken { fn seek(&mut self, to: SeekFrom) -> io::Result<u64> { self.data.seek(to) } }
    impl Write for Broken {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            if self.room == 0 { if self.repairable { self.room = usize::MAX; } return Err(io::Error::other("disk full")); }
            let n = self.data.write(&buf[..buf.len().min(self.room)])?;
            self.room -= n;
            Ok(n)
        }
        fn flush(&mut self) -> io::Result<()> { Ok(()) }
    }
    impl Disk for Broken {
        fn set_len(&mut self, len: u64) -> io::Result<()> {
            if !self.shorten && (len as usize) < self.data.get_ref().len() { self.shorten = true; return Err(io::Error::other("in use")); }
            self.data.get_mut().resize(len as usize, 0);
            Ok(())
        }
    }

    #[test]
    fn a_failed_write_puts_the_old_content_back() {
        let old = b"the old content";
        let broken = |room, shorten, repairable| Broken { data: Cursor::new(old.to_vec()), room, shorten, repairable };
        for (new, room, shorten) in [(&b"a much longer new content"[..], 5, true), (b"short", 3, true), (b"short", 100, false)] {
            let mut disk = broken(room, shorten, true);
            assert!(replace(&mut disk, old, new).is_err());
            assert!(restore(&mut disk, old));
            assert_eq!(disk.data.get_ref(), old);
        }
        // Nothing could be written at all: the old content was never touched.
        let mut disk = broken(0, true, false);
        assert!(replace(&mut disk, old, b"a much longer new content").is_err());
        assert!(restore(&mut disk, old));
        // Lost halfway: this must not pass as repaired.
        let mut disk = broken(3, true, false);
        assert!(replace(&mut disk, old, b"short").is_err());
        assert!(!restore(&mut disk, old));
    }

    #[cfg(windows)]
    #[test]
    fn a_save_that_fails_leaves_content_and_version() {
        for text in ["x", "a much longer text than before"] {
            let f = file(b"locked content");
            let base = version(&f.path);
            let other = fs::File::open(&f.path).unwrap();
            other.lock_shared().unwrap(); // others may read, not write
            let error = save(&f.path, text, &base).unwrap_err();
            assert_eq!(error, "Another program is using this file. Try again.");
            other.unlock().unwrap();
            assert_eq!(fs::read(&f.path).unwrap(), b"locked content");
            assert_eq!(version(&f.path), base);
            save(&f.path, text, &base).unwrap();
            assert_eq!(fs::read_to_string(&f.path).unwrap(), text);
        }
    }

    #[test]
    fn the_command_saves() {
        let f = file(b"a\r\n");
        let run = |base: String| tauri::async_runtime::block_on(save_file(f.path.to_string_lossy().into_owned(), "é\n".into(), base));
        let base = version(&f.path);
        assert_eq!(run(base.clone()), Ok(version(&f.path)));
        assert_eq!(fs::read(&f.path).unwrap(), "é\r\n".as_bytes());
        assert_eq!(run(base), Err("changed".into()));
    }
}
