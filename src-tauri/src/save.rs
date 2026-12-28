// Saving a file edited in the viewer: exactly the text, in the file's own encoding and line endings.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const CHANGED: &str = "changed"; // the page asks the user which version to keep
const DELETED: &str = "deleted";

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Encoding { Utf8, Utf8Bom, Utf16Le, Utf16Be }

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Eol { Lf, Crlf, Mixed }

// What a deleted file looked like, to create it again the same way.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Format { pub encoding: Encoding, pub eol: Eol }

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
        // UTF-32: shown as before, but not ours to write.
        [0xFF, 0xFE, 0, 0, ..] => (Encoding::Utf16Le, (true, utf16(&bytes[2..], u16::from_le_bytes).1)),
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

// The ending for the whole file: a mixed one gets the more common.
fn is_crlf(text: &str) -> bool { let (crlf, lf) = line_breaks(text); crlf > lf }

fn encode(text: &str, encoding: Encoding, crlf: bool) -> Result<Vec<u8>, String> {
    let text = text.replace("\r\n", "\n");
    let text = if crlf { text.replace('\n', "\r\n") } else { text };
    let utf16 = |bom: [u8; 2], unit: fn(u16) -> [u8; 2]| bom.into_iter().chain(text.encode_utf16().flat_map(unit)).collect();
    let bytes: Vec<u8> = match encoding {
        Encoding::Utf8 => text.into_bytes(),
        Encoding::Utf8Bom => [b"\xEF\xBB\xBF", text.as_bytes()].concat(),
        Encoding::Utf16Le => utf16([0xFF, 0xFE], u16::to_le_bytes),
        Encoding::Utf16Be => utf16([0xFE, 0xFF], u16::to_be_bytes),
    };
    // It could not be opened again.
    if bytes.len() as u64 > crate::search::MAX_VIEW_BYTES { return Err("This text is too large to save here. The limit is 2 MB.".into()); }
    Ok(bytes)
}

pub fn version_of(meta: &Metadata) -> String {
    let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    format!("{modified}-{}", meta.len())
}

pub const READ_ONLY: &str = "read-only"; // the page knows it by this name

// Why a file can't be edited, for the user.
pub fn not_editable(meta: &Metadata, decoded: &Decoded) -> Option<&'static str> {
    if decoded.lossy { Some("characters that can't be read") }
    else if meta.len() > crate::search::MAX_VIEW_BYTES { Some("too large") }
    else if meta.permissions().readonly() { Some(READ_ONLY) }
    else { None }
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

// Gives the file a time after `base`, so no time comes back. `put` sets it and says what the disk kept:
// the later try is for disks that only count in steps of two seconds.
fn set_later(now: SystemTime, base: Option<SystemTime>, mut put: impl FnMut(SystemTime) -> io::Result<SystemTime>) -> io::Result<()> {
    let Some(base) = base else { return put(now).map(drop) };
    if put(now.max(base + Duration::from_micros(1)))? <= base { put(base + Duration::from_secs(2))?; }
    Ok(())
}

// Sets the time of the change itself: the one the system gives moves in steps, and two changes within
// a step would look the same. Where that is not allowed the system's own time has to differ.
fn stamp(file: &File, base: Option<&Metadata>) -> io::Result<String> {
    set_later(SystemTime::now(), base.and_then(|meta| meta.modified().ok()), |time| { let _ = file.set_modified(time); file.metadata()?.modified() })?;
    let version = version_of(&file.metadata()?);
    if base.is_some_and(|meta| version_of(meta) == version) { return Err(io::Error::other("This change can't be told apart from the last one. Try again.")); }
    file.sync_all()?;
    Ok(version)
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

fn create(path: &Path, text: &str, format: Option<Format>) -> Result<String, String> {
    let Format { encoding, eol } = format.unwrap_or(Format { encoding: Encoding::Utf8, eol: Eol::Lf });
    let new = encode(text, encoding, match eol { Eol::Lf => false, Eol::Crlf => true, Eol::Mixed => is_crlf(text) })?;
    let mut file = exclusive().create_new(true).open(path).map_err(|e| if e.kind() == io::ErrorKind::AlreadyExists { CHANGED.into() } else { message(e) })?;
    let written = file.write_all(&new).and_then(|_| stamp(&file, None));
    written.map_err(|e| { drop(file); let _ = fs::remove_file(path); message(e) })
}

// `before_open` and `before_write` run between the checks; tests change the file there.
fn save_with(path: &Path, text: &str, base: &str, format: Option<Format>, before_open: impl FnOnce(), before_write: impl FnOnce()) -> Result<String, String> {
    // One save at a time, so that the second of two sees the version of the first.
    static SAVING: Mutex<()> = Mutex::new(());
    let _saving = SAVING.lock().unwrap_or_else(|e| e.into_inner());
    if base == DELETED { return create(path, text, format); }

    let meta = fs::metadata(path).map_err(gone_is_changed)?;
    if version_of(&meta) != base { return Err(CHANGED.into()); }
    if !meta.is_file() { return Err("Not a file".into()); }
    if meta.permissions().readonly() { return Err("This file is read-only.".into()); }
    if meta.len() > crate::search::MAX_VIEW_BYTES { return Err("This file is too large to edit here.".into()); }

    before_open();
    let mut file = exclusive().open(path).map_err(gone_is_changed)?;
    let mut old = Vec::new();
    file.read_to_end(&mut old).map_err(message)?;
    let decoded = decode(&old).ok_or("This is not a text file.")?;
    if decoded.lossy { return Err("This file has characters that can't be read, so saving would damage it.".into()); }
    let new = encode(text, decoded.encoding, is_crlf(&decoded.text))?;

    before_write();
    // By path, not through `file`: another file may have been put in its place.
    let on_disk = || fs::metadata(path).map(|meta| version_of(&meta)).map_err(gone_is_changed);
    if on_disk()? != base { return Err(CHANGED.into()); }
    match replace(&mut file, &old, &new).and_then(|_| stamp(&file, Some(&meta))) {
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
// `format` is for a deleted file only; without it that becomes UTF-8 with LF.
pub fn save(path: &Path, text: &str, base: &str, format: Option<Format>) -> Result<String, String> { save_with(path, text, base, format, || (), || ()) }

#[tauri::command]
pub async fn save_file(path: String, text: String, base: String, format: Option<Format>) -> Result<String, String> {
    crate::search::blocking(move || save(Path::new(&path), &text, &base, format)).await?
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
        let new = save(&f.path, text, &version(&f.path), None).unwrap();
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
            let shown = match crate::search::read_view(&f.path, None).unwrap() { crate::search::FileView::Text { text, version, .. } => { assert_eq!(version, super::version_of(&fs::metadata(&f.path).unwrap())); Some(text) } _ => None };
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
        assert_eq!(save(&f.path, "mine", &base, None), Err("changed".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"by the agent");
        fs::remove_file(&f.path).unwrap();
        assert_eq!(save(&f.path, "mine", &base, None), Err("changed".into()));
        assert!(!f.path.exists());
    }

    // Windows lets nobody else write while the file is open for saving; elsewhere the last check sees it.
    #[test]
    fn a_change_right_before_writing_is_never_overwritten() {
        let f = file(b"one");
        let mut agent = false;
        let result = save_with(&f.path, "mine", &version(&f.path), None, || (), || agent = fs::write(&f.path, "by the agent").is_ok());
        assert_eq!(agent, result == Err("changed".into()), "{result:?}");
        assert_eq!(fs::read(&f.path).unwrap(), if agent { &b"by the agent"[..] } else { b"mine" });
    }

    #[test]
    fn a_file_put_in_its_place_right_before_writing_is_never_overwritten() {
        let f = file(b"one");
        let other = f.path.with_extension("tmp");
        fs::write(&other, "by the agent").unwrap();
        let mut agent = false;
        let result = save_with(&f.path, "mine", &version(&f.path), None, || (), || agent = fs::rename(&other, &f.path).is_ok());
        assert_eq!(agent, result == Err("changed".into()), "{result:?}");
        assert_eq!(fs::read(&f.path).unwrap(), if agent { &b"by the agent"[..] } else { b"mine" });
    }

    #[test]
    fn saves_right_after_each_other_have_different_versions() {
        let f = file(b"0000");
        let mut seen = vec![version(&f.path)];
        for i in 0..200 {
            let new = save(&f.path, &format!("{i:04}"), seen.last().unwrap(), None).unwrap();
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
                let running: Vec<_> = (1..=8).map(|i| { let (path, base) = (&f.path, &base); s.spawn(move || (i, save(path, &format!("{i:04}"), base, None))) }).collect();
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
            let error = save(&f.path, "x", &version(&f.path), None).unwrap_err();
            assert!(error != "changed" && !error.is_empty());
            assert_eq!(fs::read(&f.path).unwrap(), bytes);
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(save(dir.path(), "x", &version(dir.path()), None).is_err());
    }

    #[test]
    fn read_only_and_lossy_files_are_not_editable() {
        let f = file(b"a");
        let (good, bad) = (decode(b"a").unwrap(), decode(b"caf\xe9").unwrap());
        let why = |decoded: &Decoded| not_editable(&fs::metadata(&f.path).unwrap(), decoded);
        assert_eq!((why(&good), why(&bad)), (None, Some("characters that can't be read")));
        let writable = fs::metadata(&f.path).unwrap().permissions();
        let mut locked = writable.clone();
        locked.set_readonly(true);
        fs::set_permissions(&f.path, locked).unwrap();
        assert_eq!(why(&good), Some(READ_ONLY));
        assert_eq!(save(&f.path, "x", &version(&f.path), None), Err("This file is read-only.".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"a");
        fs::set_permissions(&f.path, writable).unwrap();
    }

    #[test]
    fn a_deleted_file_is_created_again_but_never_over_another() {
        let f = file(b"a");
        assert_eq!(save(&f.path, "mine", "deleted", None), Err("changed".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"a");
        fs::remove_file(&f.path).unwrap();
        let new = save(&f.path, "é\r\nb\n", "deleted", None).unwrap();
        assert_eq!(fs::read(&f.path).unwrap(), "é\nb\n".as_bytes());
        assert_eq!(new, version(&f.path));
        save(&f.path, "again", &new, None).unwrap();
        assert!(save(&f.path.join("no").join("folder"), "x", "deleted", None).is_err_and(|e| e != "changed"));
    }

    #[test]
    fn a_deleted_file_comes_back_in_its_format() {
        let again = |before: &[u8], text: &str| {
            let f = file(before);
            let Decoded { encoding, eol, .. } = decode(before).unwrap();
            fs::remove_file(&f.path).unwrap();
            let new = save(&f.path, text, "deleted", Some(Format { encoding, eol })).unwrap();
            assert_eq!(new, version(&f.path));
            fs::read(&f.path).unwrap()
        };
        assert_eq!(again(&bom("a\r\n"), "é\nb\n"), bom("é\r\nb\r\n"));
        assert_eq!(again(&le("a\r\n"), "é 😀\n"), le("é 😀\r\n"));
        assert_eq!(again(&be("a\n"), "é\r\n"), be("é\n"));
        // Mixed: the text decides, as nothing else is left to count.
        assert_eq!(again(b"a\r\nb\n", "a\r\nb\r\nc\n"), b"a\r\nb\r\nc\r\n");
        assert_eq!(again(b"a\r\nb\n", "a\nb\n"), b"a\nb\n");
        assert_eq!(again(b"a\r\nb\n", "a\r\nb\n"), b"a\nb\n");
    }

    #[test]
    fn the_format_only_counts_for_a_deleted_file() {
        let f = file(b"a\r\n");
        save(&f.path, "b\n", &version(&f.path), Some(Format { encoding: Encoding::Utf16Le, eol: Eol::Lf })).unwrap();
        assert_eq!(fs::read(&f.path).unwrap(), b"b\r\n");
    }

    #[test]
    fn the_page_names_a_format() {
        for (name, encoding) in [("utf8", Encoding::Utf8), ("utf8bom", Encoding::Utf8Bom), ("utf16le", Encoding::Utf16Le), ("utf16be", Encoding::Utf16Be)] {
            let json = format!(r#"{{"encoding":"{name}","eol":"crlf"}}"#);
            let format = Format { encoding, eol: Eol::Crlf };
            assert_eq!(serde_json::from_str::<Format>(&json).unwrap(), format);
            assert_eq!(serde_json::to_string(&format).unwrap(), json);
        }
    }

    #[test]
    fn a_change_between_the_first_check_and_opening_is_never_overwritten() {
        let f = file(b"one");
        let result = save_with(&f.path, "mine", &version(&f.path), None, || fs::write(&f.path, "by the agent").unwrap(), || ());
        assert_eq!(result, Err("changed".into()));
        assert_eq!(fs::read(&f.path).unwrap(), b"by the agent");
    }

    #[test]
    fn utf32_is_not_editable() {
        let bytes = b"\xFF\xFE\0\0a\0\0\0";
        let f = file(bytes);
        assert!(not_editable(&fs::metadata(&f.path).unwrap(), &decode(bytes).unwrap()).is_some());
        assert!(save(&f.path, "x", &version(&f.path), None).is_err());
        assert_eq!(fs::read(&f.path).unwrap(), bytes);
    }

    #[test]
    fn times_never_repeat_on_a_disk_with_steps_of_two_seconds() {
        let at = |ms: u64| UNIX_EPOCH + Duration::from_millis(ms);
        let mut stored = at(10_000);
        for now in [10_100, 10_200, 10_300, 11_900, 12_100, 30_000, 30_001] {
            let base = stored;
            set_later(at(now), Some(base), |time| {
                let ms = time.duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
                stored = at(ms - ms % 2000);
                Ok(stored)
            }).unwrap();
            assert!(stored > base, "{stored:?} after {base:?}");
        }
    }

    #[test]
    fn a_save_is_later_than_a_file_from_the_future() {
        let f = file(b"0000");
        let future = SystemTime::now() + Duration::from_secs(3600);
        File::options().write(true).open(&f.path).unwrap().set_modified(future).unwrap();
        save(&f.path, "1111", &version(&f.path), None).unwrap();
        assert!(fs::metadata(&f.path).unwrap().modified().unwrap() > future);
    }

    #[test]
    fn a_text_too_large_to_open_again_is_not_saved() {
        let max = crate::search::MAX_VIEW_BYTES as usize;
        let f = file(b"a\r\n");
        let base = version(&f.path);
        // Fits as it is, not with CRLF.
        for text in ["b".repeat(max + 1), "\n".repeat(max / 2 + 1)] {
            assert_eq!(save(&f.path, &text, &base, None), Err("This text is too large to save here. The limit is 2 MB.".into()));
            assert_eq!(fs::read(&f.path).unwrap(), b"a\r\n");
            assert_eq!(version(&f.path), base);
        }
        save(&f.path, &"b".repeat(max), &base, None).unwrap();
        fs::remove_file(&f.path).unwrap();
        assert!(save(&f.path, &"b".repeat(max + 1), "deleted", None).is_err_and(|e| e.contains("too large")));
        assert!(!f.path.exists());
    }

    #[test]
    fn the_file_is_written_in_place() {
        let f = file(b"a");
        let link = f.path.with_extension("link");
        fs::hard_link(&f.path, &link).unwrap();
        save(&f.path, "b", &version(&f.path), None).unwrap();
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
            let error = save(&f.path, text, &base, None).unwrap_err();
            assert_eq!(error, "Another program is using this file. Try again.");
            other.unlock().unwrap();
            assert_eq!(fs::read(&f.path).unwrap(), b"locked content");
            assert_eq!(version(&f.path), base);
            save(&f.path, text, &base, None).unwrap();
            assert_eq!(fs::read_to_string(&f.path).unwrap(), text);
        }
    }

    #[test]
    fn the_command_saves() {
        let f = file(b"a\r\n");
        let run = |base: String| tauri::async_runtime::block_on(save_file(f.path.to_string_lossy().into_owned(), "é\n".into(), base, None));
        let base = version(&f.path);
        assert_eq!(run(base.clone()), Ok(version(&f.path)));
        assert_eq!(fs::read(&f.path).unwrap(), "é\r\n".as_bytes());
        assert_eq!(run(base), Err("changed".into()));
    }
}
