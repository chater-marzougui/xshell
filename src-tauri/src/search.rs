// File names, text search and file reading for the explorer panel.

use grep_matcher::{LineTerminator, Matcher};
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::{sinks::Bytes, BinaryDetection, SearcherBuilder};
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::{WalkBuilder, WalkState};
use nucleo_matcher::pattern::{AtomKind, CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher as FuzzyMatcher, Utf32Str};
use crate::save::{decode, not_editable, version_of, Encoding, Eol};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;

#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub rel: String, // relative to the root, always with `/`
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NameHit {
    pub path: String,
    pub name: String,
    pub rel: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
pub struct TextQuery {
    pub text: String,
    pub match_case: bool,
    pub whole_word: bool,
    pub regex: bool,
    pub include_ignored: bool,
    // Comma-separated globs, as in VS Code: `*.md`, `src`, `./docs/**`, `*.{ts,tsx}`.
    pub include: String,
    pub exclude: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct LineMatch {
    pub line: u64,
    pub text: String,
    pub ranges: Vec<(usize, usize)>, // UTF-16 offsets into `text`, as JavaScript counts
}

#[derive(Debug, Clone, Serialize)]
pub struct FileMatches {
    pub path: String,
    pub rel: String,
    pub matches: Vec<LineMatch>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileView {
    // `eol` and `encoding` go back to save_file, when the file was deleted meanwhile.
    Text { text: String, version: String, editable: bool, reason: Option<&'static str>, eol: Eol, encoding: Encoding },
    Image { version: String },
    Document { size: u64, version: String },
    Binary { size: u64, version: String },
    TooLarge { size: u64, version: String },
    // The flag changes no version.
    Unchanged { #[serde(rename = "readOnly")] read_only: bool },
    Missing,
}

pub const MAX_MATCHES: usize = 10_000;
pub const MAX_VIEW_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_ENTRIES: usize = 200_000;
// Lines longer than this (minified code) are cut to a window around the first match.
const MAX_LINE_BYTES: usize = 400;
const CONTEXT_BEFORE_MATCH: usize = 100;

// Skipped even when a project has no .gitignore for them.
const DEFAULT_EXCLUDES: &[&str] = &["node_modules", "bower_components", "__pycache__", ".venv"];
const FLUSH_INTERVAL: Duration = Duration::from_millis(50);

fn walker(root: &Path, include_ignored: bool, exclude: Option<Gitignore>) -> WalkBuilder {
    let mut builder = WalkBuilder::new(root);
    let root = root.to_path_buf();
    builder
        .standard_filters(!include_ignored)
        .hidden(false)
        .require_git(false)
        .follow_links(false)
        .filter_entry(move |e| {
            if e.depth() == 0 { return true; }
            let is_dir = e.file_type().map_or(false, |t| t.is_dir());
            if e.file_name() == ".git" { return false; }
            if is_dir && !include_ignored && DEFAULT_EXCLUDES.iter().any(|d| e.file_name() == *d) { return false; }
            !exclude.as_ref().map_or(false, |x| x.matched(e.path().strip_prefix(&root).unwrap_or(e.path()), is_dir).is_ignore())
        });
    builder
}

const CASE_INSENSITIVE_FILES: bool = cfg!(any(windows, target_os = "macos"));

// Split at commas, except inside `{a,b}`.
fn split_patterns(patterns: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut depth = 0;
    for c in patterns.chars() {
        match c {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        if c == ',' && depth <= 0 { out.push(String::new()); } else { out.last_mut().unwrap().push(c); }
    }
    out.into_iter().map(|p| p.trim().replace('\\', "/")).filter(|p| !p.is_empty()).collect()
}

// VS Code's rules: a pattern matches at any depth, and a folder covers everything in it;
// `./` ties it to the root. None when there are no patterns.
fn globs(patterns: &str) -> Result<Option<Gitignore>, String> {
    let patterns = split_patterns(patterns);
    if patterns.is_empty() { return Ok(None); }
    let mut builder = GitignoreBuilder::new("");
    builder.case_insensitive(CASE_INSENSITIVE_FILES).map_err(|e| e.to_string())?;
    for p in patterns {
        let line = match p.strip_prefix("./").or(p.strip_prefix('/')) {
            Some(rooted) => format!("/{rooted}"),
            None => format!("**/{p}"),
        };
        builder.add_line(None, &line).map_err(|e| e.to_string())?;
    }
    builder.build().map(Some).map_err(|e| e.to_string())
}

fn relative(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

pub fn list_entries(root: &Path, include_ignored: bool) -> Vec<Entry> {
    walker(root, include_ignored, None).build().flatten()
        .filter(|e| e.depth() > 0)
        .take(MAX_ENTRIES)
        .map(|e| Entry { rel: relative(root, e.path()), is_dir: e.file_type().map_or(false, |t| t.is_dir()) })
        .collect()
}

pub fn fuzzy(root: &Path, entries: &[Entry], query: &str, files_only: bool, limit: usize) -> Vec<NameHit> {
    let pattern = Pattern::new(query.trim(), CaseMatching::Ignore, Normalization::Smart, AtomKind::Fuzzy);
    let mut matcher = FuzzyMatcher::new(Config::DEFAULT.match_paths());
    let mut buf = Vec::new();
    let mut hits: Vec<(bool, u32, &Entry, &str)> = entries.iter()
        .filter(|e| !(files_only && e.is_dir))
        .filter_map(|e| {
            let name = e.rel.rsplit('/').next().unwrap_or(&e.rel);
            let score = pattern.score(Utf32Str::new(&e.rel, &mut buf), &mut matcher)?;
            let in_name = pattern.score(Utf32Str::new(name, &mut buf), &mut matcher);
            Some((in_name.is_some(), in_name.unwrap_or(score), e, name))
        })
        .collect();
    // A match in the file name beats one spread over the path; shorter paths break ties.
    hits.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)).then_with(|| a.2.rel.len().cmp(&b.2.rel.len())).then_with(|| a.2.rel.cmp(&b.2.rel)));
    hits.into_iter().take(limit)
        .map(|(_, _, e, name)| NameHit { path: root.join(&e.rel).to_string_lossy().replace('/', std::path::MAIN_SEPARATOR_STR), name: name.into(), rel: e.rel.clone(), is_dir: e.is_dir })
        .collect()
}

fn utf16_len(bytes: &[u8]) -> usize {
    String::from_utf8_lossy(bytes).encode_utf16().count()
}

fn line_match(matcher: &RegexMatcher, line: u64, bytes: &[u8]) -> Option<LineMatch> {
    let end = bytes.iter().rposition(|b| !matches!(b, b'\n' | b'\r')).map_or(0, |i| i + 1);
    let mut text = &bytes[..end];
    let mut found: Vec<(usize, usize)> = Vec::new();
    let _ = matcher.find_iter(text, |m| {
        if !m.is_empty() { found.push((m.start(), m.end())); }
        true
    });
    let first = found.first()?.0;
    if text.len() > MAX_LINE_BYTES {
        let is_boundary = |i: &usize| text.get(*i).map_or(true, |b| b & 0xC0 != 0x80);
        let from = (first.saturating_sub(CONTEXT_BEFORE_MATCH)..=first).find(is_boundary)?;
        let to = (from..=(from + MAX_LINE_BYTES).min(text.len())).rev().find(is_boundary)?;
        found = found.into_iter().filter(|(s, _)| *s < to).map(|(s, e)| (s - from, e.min(to) - from)).collect();
        text = &text[from..to];
    }
    let ranges = found.into_iter().map(|(s, e)| { let start = utf16_len(&text[..s]); (start, start + utf16_len(&text[s..e])) }).collect();
    Some(LineMatch { line, text: String::from_utf8_lossy(text).into_owned(), ranges })
}

// Calls `on_files` with results as they are found, in no particular order. Returns whether results were cut off at MAX_MATCHES.
pub fn search_text(root: &Path, query: &TextQuery, cancelled: &AtomicBool, on_files: impl Fn(Vec<FileMatches>) + Sync) -> Result<bool, String> {
    if query.text.is_empty() { return Ok(false); }
    let matcher = RegexMatcherBuilder::new()
        .case_insensitive(!query.match_case)
        .word(query.whole_word)
        .fixed_strings(!query.regex)
        .crlf(true)
        .build(&query.text)
        .map_err(|e| e.to_string())?;
    let include = globs(&query.include)?;
    let exclude = globs(&query.exclude)?;
    let total = AtomicUsize::new(0);
    let truncated = AtomicBool::new(false);
    // Found but not sent yet, and when the last batch went out. The first result goes out at once.
    let pending: Mutex<(Vec<FileMatches>, Option<Instant>)> = Mutex::new((Vec::new(), None));
    walker(root, query.include_ignored, exclude).build_parallel().run(|| {
        let (matcher, total, truncated, pending, include, on_files) = (matcher.clone(), &total, &truncated, &pending, &include, &on_files);
        let mut searcher = SearcherBuilder::new().line_terminator(LineTerminator::crlf()).binary_detection(BinaryDetection::quit(0)).line_number(true).build();
        Box::new(move |entry| {
            let stop = || cancelled.load(Ordering::Relaxed) || truncated.load(Ordering::Relaxed);
            if stop() { return WalkState::Quit; }
            let Ok(entry) = entry else { return WalkState::Continue };
            if !entry.file_type().map_or(false, |t| t.is_file()) { return WalkState::Continue; }
            let rel = relative(root, entry.path());
            if include.as_ref().map_or(false, |i| !i.matched_path_or_any_parents(&rel, false).is_ignore()) { return WalkState::Continue; }
            let mut matches = Vec::new();
            // An unreadable file just has no results.
            let _ = searcher.search_path(&matcher, entry.path(), Bytes(|line, bytes| {
                if stop() { return Ok(false); }
                let Some(m) = line_match(&matcher, line, bytes) else { return Ok(true) };
                if total.fetch_add(1, Ordering::Relaxed) >= MAX_MATCHES { truncated.store(true, Ordering::Relaxed); return Ok(false); }
                matches.push(m);
                Ok(true)
            }));
            if !matches.is_empty() {
                let mut pending = pending.lock().unwrap();
                pending.0.push(FileMatches { path: entry.path().to_string_lossy().into_owned(), rel, matches });
                if pending.1.map_or(true, |sent| sent.elapsed() >= FLUSH_INTERVAL) {
                    pending.1 = Some(Instant::now());
                    on_files(std::mem::take(&mut pending.0));
                }
            }
            WalkState::Continue
        })
    });
    let rest = pending.into_inner().unwrap().0;
    if !rest.is_empty() { on_files(rest); }
    Ok(truncated.into_inner())
}

// `known` is the version the caller already shows; the content is only sent when it differs.
pub fn read_view(path: &Path, known: Option<&str>) -> Result<FileView, String> {
    match read_known(path, known) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(FileView::Missing),
        view => view.map_err(|e| e.to_string()),
    }
}

fn read_known(path: &Path, known: Option<&str>) -> std::io::Result<FileView> {
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() { return Err(std::io::Error::other("Not a file")); }
    let size = meta.len();
    let version = version_of(&meta);
    if known == Some(version.as_str()) { return Ok(FileView::Unchanged { read_only: meta.permissions().readonly() }); }
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "ico" | "pdf") {
        return Ok(if size > MAX_IMAGE_BYTES { FileView::TooLarge { size, version } } else if ext == "pdf" { FileView::Document { size, version } } else { FileView::Image { version } });
    }
    // An SVG is shown as a picture, from its text.
    if size > if ext == "svg" { MAX_IMAGE_BYTES } else { MAX_VIEW_BYTES } { return Ok(FileView::TooLarge { size, version }); }
    Ok(match decode(&std::fs::read(path)?) {
        Some(decoded) => {
            let reason = not_editable(&meta, &decoded);
            FileView::Text { editable: reason.is_none(), reason, eol: decoded.eol, encoding: decoded.encoding, text: decoded.text, version }
        }
        None => FileView::Binary { size, version },
    })
}

// Turn a path printed in a terminal into a real file. Relative paths start at `root`; a bare or
// partial path is accepted when exactly one project file ends with it.
pub fn resolve_path(root: &Path, entries: &dyn Fn() -> Arc<Vec<Entry>>, printed: &str) -> Option<String> {
    let file = |p: std::path::PathBuf| p.is_file().then(|| p.to_string_lossy().replace('/', std::path::MAIN_SEPARATOR_STR));
    if let Some(rest) = printed.strip_prefix("~/").or(printed.strip_prefix("~\\")) { return file(dirs::home_dir()?.join(rest)); }
    // Git Bash writes C:\dir as /c/dir.
    let bytes = printed.as_bytes();
    if cfg!(windows) && bytes.len() > 3 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b'/' {
        return file(format!("{}:{}", bytes[1] as char, &printed[2..]).into());
    }
    let rel = printed.replace('\\', "/");
    let rel = rel.strip_prefix("./").unwrap_or(&rel);
    if let Some(found) = file(root.join(rel)) { return Some(found); }
    if Path::new(printed).is_absolute() || rel.starts_with("..") { return None; }
    if let Some(found) = rel.strip_prefix("a/").or(rel.strip_prefix("b/")).and_then(|r| file(root.join(r))) { return Some(found); }
    let suffix = format!("/{rel}");
    let entries = entries();
    let mut matches = entries.iter().filter(|e| !e.is_dir && e.rel.ends_with(&suffix));
    match (matches.next(), matches.next()) {
        (Some(only), None) => file(root.join(&only.rel)),
        _ => None,
    }
}

// ── Commands ───────────────────────────────────────────────────────────

pub async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())
}

type NameIndex = Mutex<HashMap<(String, bool), Arc<Vec<Entry>>>>;

// The in-memory file list of a project, read from disk on first use or when `refresh` is set.
fn indexed(root: &str, include_ignored: bool, refresh: bool) -> Arc<Vec<Entry>> {
    static INDEX: OnceLock<NameIndex> = OnceLock::new();
    let index = INDEX.get_or_init(Default::default);
    let key = (root.to_string(), include_ignored);
    if let Some(cached) = index.lock().unwrap().get(&key).filter(|_| !refresh) { return cached.clone(); }
    let entries = Arc::new(list_entries(Path::new(root), include_ignored));
    let mut index = index.lock().unwrap();
    if index.len() >= 8 { index.clear(); } // a handful of open projects at most
    index.insert(key, entries.clone());
    entries
}

// Callers set `refresh` when a search starts, not per keystroke.
#[tauri::command]
pub async fn find_files(root: String, query: String, files_only: bool, include_ignored: bool, refresh: bool, limit: usize) -> Result<Vec<NameHit>, String> {
    blocking(move || fuzzy(Path::new(&root), &indexed(&root, include_ignored, refresh), &query, files_only, limit)).await
}

#[tauri::command]
pub async fn resolve_paths(root: String, printed: Vec<String>) -> Result<Vec<Option<String>>, String> {
    blocking(move || printed.iter().map(|p| resolve_path(Path::new(&root), &|| indexed(&root, false, false), p)).collect()).await
}

// Runs `work` with a flag that turns true when another call with the same `id` starts.
pub async fn latest_only<T: Send + 'static>(id: String, work: impl FnOnce(&AtomicBool) -> T + Send + 'static) -> Result<T, String> {
    static RUNNING: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    let running = RUNNING.get_or_init(Default::default);
    let cancelled = Arc::new(AtomicBool::new(false));
    if let Some(previous) = running.lock().unwrap().insert(id.clone(), cancelled.clone()) { previous.store(true, Ordering::Relaxed); }
    let flag = cancelled.clone();
    let result = blocking(move || work(&flag)).await;
    let mut running = running.lock().unwrap();
    if running.get(&id).map_or(false, |current| Arc::ptr_eq(current, &cancelled)) { running.remove(&id); }
    result
}

#[tauri::command]
pub async fn find_text(search_id: String, root: String, query: TextQuery, on_files: Channel<Vec<FileMatches>>) -> Result<bool, String> {
    latest_only(search_id, move |cancelled| search_text(Path::new(&root), &query, cancelled, |files| { let _ = on_files.send(files); })).await?
}

#[tauri::command]
pub async fn view_file(path: String, known: Option<String>) -> Result<FileView, String> {
    blocking(move || read_view(Path::new(&path), known.as_deref())).await?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tree(files: &[(&str, &[u8])]) -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        for (rel, content) in files {
            let p = root.path().join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, content).unwrap();
        }
        root
    }
    fn rels(root: &tempfile::TempDir, ignored: bool) -> Vec<String> {
        let mut v: Vec<_> = list_entries(root.path(), ignored).into_iter().filter(|e| !e.is_dir).map(|e| e.rel).collect();
        v.sort();
        v
    }
    struct Found { files: Vec<FileMatches>, truncated: bool }
    fn run(root: &Path, q: &TextQuery, cancelled: &AtomicBool) -> Result<Found, String> {
        let files = Mutex::new(vec![]);
        let truncated = search_text(root, q, cancelled, |batch| files.lock().unwrap().extend(batch))?;
        let mut files = files.into_inner().unwrap();
        files.sort_by(|a, b| a.rel.cmp(&b.rel));
        Ok(Found { files, truncated })
    }
    fn find(root: &tempfile::TempDir, q: TextQuery) -> Found { run(root.path(), &q, &AtomicBool::new(false)).unwrap() }
    fn found(root: &tempfile::TempDir, q: TextQuery) -> Vec<String> { find(root, q).files.into_iter().map(|f| f.rel).collect() }
    fn q(text: &str) -> TextQuery { TextQuery { text: text.into(), ..Default::default() } }

    #[test]
    fn names_skip_gitignored_files_and_git_itself_unless_asked() {
        let t = tree(&[(".gitignore", b"node_modules/\n"), ("src/a.ts", b""), (".github/ci.yml", b""), ("node_modules/x/i.js", b""), (".git/HEAD", b"")]);
        assert_eq!(rels(&t, false), [".github/ci.yml", ".gitignore", "src/a.ts"]);
        assert_eq!(rels(&t, true), [".github/ci.yml", ".gitignore", "node_modules/x/i.js", "src/a.ts"]);
    }

    #[test]
    fn fuzzy_names_match_partial_letters_and_rank_the_file_name_first() {
        let e = |rel: &str| Entry { rel: rel.into(), is_dir: false };
        let entries = [e("terminal/tabs/readme.md"), e("src/components/TerminalTab.tsx"), e("src/App.css")];
        let hits = fuzzy(Path::new("/r"), &entries, "termtab", true, 10);
        assert_eq!(hits[0].rel, "src/components/TerminalTab.tsx");
        assert_eq!(hits[0].name, "TerminalTab.tsx");
        assert!(hits.iter().all(|h| h.rel != "src/App.css"));
    }

    #[test]
    fn folders_can_be_left_out_of_name_results() {
        let entries = [Entry { rel: "src".into(), is_dir: true }, Entry { rel: "src/src.rs".into(), is_dir: false }];
        assert_eq!(fuzzy(Path::new("/r"), &entries, "src", true, 10).len(), 1);
        assert_eq!(fuzzy(Path::new("/r"), &entries, "src", false, 10).len(), 2);
    }

    #[test]
    fn text_search_reports_line_and_ignores_case_by_default() {
        let t = tree(&[("b.txt", b"no\nHello world\n"), ("a.txt", b"hello hello\n")]);
        let r = find(&t, q("hello"));
        assert_eq!(r.files.iter().map(|f| f.rel.as_str()).collect::<Vec<_>>(), ["a.txt", "b.txt"]);
        assert_eq!(r.files[0].matches[0].ranges, [(0, 5), (6, 11)]);
        assert_eq!(r.files[1].matches[0], LineMatch { line: 2, text: "Hello world".into(), ranges: vec![(0, 5)] });
    }

    #[test]
    fn text_search_options() {
        let t = tree(&[("a.txt", b"Foo\nfoobar\nf.o\n"), ("out/x.txt", b"foo\n"), (".gitignore", b"out/\n")]);
        let lines = |q: TextQuery| find(&t, q).files.iter().filter(|f| f.rel == "a.txt").flat_map(|f| f.matches.iter().map(|m| m.line)).collect::<Vec<_>>();
        assert_eq!(lines(TextQuery { match_case: true, ..q("foo") }), [2]);
        assert_eq!(lines(TextQuery { whole_word: true, ..q("foo") }), [1]);
        assert_eq!(lines(q("f.o")), [3]);
        assert_eq!(lines(TextQuery { regex: true, ..q("f.o") }), [1, 2, 3]);
        assert_eq!(find(&t, TextQuery { include_ignored: true, ..q("foo") }).files.len(), 2);
    }

    #[test]
    fn invalid_regex_is_an_error_message() {
        let t = tree(&[]);
        assert!(run(t.path(), &TextQuery { regex: true, ..q("(") }, &AtomicBool::new(false)).is_err());
    }

    #[test]
    fn match_offsets_count_like_javascript() {
        let t = tree(&[("a.txt", "😀é hit\n".as_bytes())]);
        assert_eq!(find(&t, q("hit")).files[0].matches[0].ranges, [(4, 7)]);
    }

    #[test]
    fn a_minified_line_is_shortened_around_the_match() {
        let t = tree(&[("a.js", format!("{}NEEDLE{}", "é".repeat(50_000), "y".repeat(50_000)).as_bytes())]);
        let r = find(&t, q("NEEDLE"));
        let m = &r.files[0].matches[0];
        assert!(m.text.chars().count() <= 400, "{}", m.text.chars().count());
        let (s, e) = m.ranges[0];
        assert_eq!(String::from_utf16_lossy(&m.text.encode_utf16().collect::<Vec<_>>()[s..e]), "NEEDLE");
    }

    #[test]
    fn dependencies_are_skipped_without_a_gitignore() {
        let t = tree(&[("a.js", b"x"), ("node_modules/p/i.js", b"x"), ("pkg/node_modules/p/i.js", b"x"), ("py/__pycache__/m.txt", b"x")]);
        assert_eq!(found(&t, q("x")), ["a.js"]);
        assert_eq!(rels(&t, false), ["a.js"]);
        assert_eq!(found(&t, TextQuery { include_ignored: true, ..q("x") }).len(), 4);
    }

    #[test]
    fn exclude_patterns() {
        let t = tree(&[("a.md", b"x"), ("docs/b.md", b"x"), ("docs/c.ts", b"x"), ("src/docs/d.ts", b"x"), ("src/e.tsx", b"x")]);
        let without = |p: &str| found(&t, TextQuery { exclude: p.into(), ..q("x") });
        assert_eq!(without("*.md"), ["docs/c.ts", "src/docs/d.ts", "src/e.tsx"]);
        assert_eq!(without("*.md, docs"), ["src/e.tsx"]);
        assert_eq!(without("./docs"), ["a.md", "src/docs/d.ts", "src/e.tsx"]);
        assert_eq!(without("*.{md,ts}"), ["src/e.tsx"]);
        assert_eq!(without("src\\docs"), ["a.md", "docs/b.md", "docs/c.ts", "src/e.tsx"]);
        assert_eq!(without(" , ").len(), 5);
    }

    #[test]
    fn include_patterns_narrow_the_search_but_do_not_revive_ignored_files() {
        let t = tree(&[(".gitignore", b"gen/\n"), ("a.ts", b"x"), ("src/b.ts", b"x"), ("src/c.md", b"x"), ("src/gen/d.ts", b"x")]);
        let only = |p: &str| found(&t, TextQuery { include: p.into(), ..q("x") });
        assert_eq!(only("*.ts"), ["a.ts", "src/b.ts"]);
        assert_eq!(only("src"), ["src/b.ts", "src/c.md"]);
        assert_eq!(only("src/**/*.ts"), ["src/b.ts"]);
        assert_eq!(found(&t, TextQuery { include: "src".into(), exclude: "*.md".into(), ..q("x") }), ["src/b.ts"]);
    }

    #[test]
    fn patterns_ignore_case_where_file_names_do() {
        let t = tree(&[("src/a.ts", b"x"), ("b.MD", b"x")]);
        let expected: &[&str] = if CASE_INSENSITIVE_FILES { &["src/a.ts"] } else { &[] };
        assert_eq!(found(&t, TextQuery { include: "SRC".into(), exclude: "*.md".into(), ..q("x") }), expected);
    }

    #[test]
    fn a_broken_pattern_is_an_error_message() {
        let t = tree(&[("a", b"x")]);
        assert!(run(t.path(), &TextQuery { include: "{a".into(), ..q("x") }, &AtomicBool::new(false)).is_err());
    }

    #[test]
    fn end_of_line_matches_in_windows_files() {
        let t = tree(&[("a.txt", b"foo\r\nfoo bar\r\n")]);
        let r = find(&t, TextQuery { regex: true, ..q("foo$") });
        assert_eq!(r.files.iter().flat_map(|f| f.matches.iter().map(|m| m.line)).collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn results_arrive_while_the_search_is_running() {
        let names: Vec<String> = (0..300).map(|i| format!("{i}.txt")).collect();
        let t = tree(&names.iter().map(|n| (n.as_str(), &b"x"[..])).collect::<Vec<_>>());
        let (batches, stop) = (AtomicUsize::new(0), AtomicBool::new(false));
        let files = AtomicUsize::new(0);
        // Cancelling from the first batch only cuts the search short if it was still running.
        search_text(t.path(), &q("x"), &stop, |b| {
            batches.fetch_add(1, Ordering::Relaxed);
            files.fetch_add(b.len(), Ordering::Relaxed);
            stop.store(true, Ordering::Relaxed);
        }).unwrap();
        assert!(batches.into_inner() >= 1);
        assert!(files.into_inner() < 300);
    }

    #[test]
    fn huge_result_sets_are_cut_off_and_say_so() {
        let t = tree(&[("a.txt", "x\n".repeat(MAX_MATCHES * 2).as_bytes())]);
        let r = find(&t, q("x"));
        assert!(r.truncated);
        assert!(r.files[0].matches.len() <= MAX_MATCHES);
    }

    #[test]
    fn binary_files_are_not_searched_and_cancelled_searches_stop() {
        let t = tree(&[("a.bin", b"needle\0needle"), ("b.txt", b"needle")]);
        assert_eq!(find(&t, q("needle")).files.len(), 1);
        assert!(run(t.path(), &q("needle"), &AtomicBool::new(true)).unwrap().files.is_empty());
    }

    #[test]
    fn printed_paths_resolve_to_files() {
        let t = tree(&[("src/a.ts", b""), ("lib/a.ts", b""), ("src/deep/only.rs", b""), ("my dir/b.txt", b"")]);
        let entries = || Arc::new(list_entries(t.path(), false));
        let resolve = |p: &str| resolve_path(t.path(), &entries, p).map(|r| relative(t.path(), Path::new(&r)));
        let is = |p: &str, rel: &str| assert_eq!(resolve(p).as_deref(), Some(rel), "{p}");
        is("src/a.ts", "src/a.ts");
        is("./src/a.ts", "src/a.ts");
        is("src\\a.ts", "src/a.ts");
        is("my dir/b.txt", "my dir/b.txt");
        is(&t.path().join("src").join("a.ts").to_string_lossy(), "src/a.ts");
        is("only.rs", "src/deep/only.rs");
        is("deep/only.rs", "src/deep/only.rs");
        // git diff prefixes
        is("b/src/a.ts", "src/a.ts");
        assert_eq!(resolve("a.ts"), None, "ambiguous");
        assert_eq!(resolve("src"), None, "a folder");
        assert_eq!(resolve("nope.ts"), None);
        assert_eq!(resolve("nly.rs"), None, "not a whole name");
    }

    #[cfg(windows)]
    #[test]
    fn git_bash_paths_resolve() {
        let t = tree(&[("a.txt", b"")]);
        let p = t.path().join("a.txt").to_string_lossy().replace('\\', "/");
        let bash = format!("/{}{}", p[..1].to_lowercase(), &p[2..]);
        assert!(resolve_path(t.path(), &|| Arc::new(vec![]), &bash).is_some(), "{bash}");
    }

    #[test]
    fn views_text_image_binary_and_large_files() {
        let utf16: Vec<u8> = [0xFF, 0xFE].into_iter().chain("héllo".encode_utf16().flat_map(|u| u.to_le_bytes())).collect();
        let t = tree(&[("a.txt", "\u{feff}hi é".as_bytes()), ("ps.txt", &utf16), ("p.PNG", b"\x89PNG\0"), ("b.bin", b"a\0b"), ("big.txt", &vec![b'a'; MAX_VIEW_BYTES as usize + 1]), ("d.svg", b"<svg/>"), ("large.svg", &vec![b'a'; MAX_VIEW_BYTES as usize + 1]), ("d.PDF", b"%PDF-")]);
        let view = |n: &str| read_view(&t.path().join(n), None).unwrap();
        assert!(matches!(view("a.txt"), FileView::Text { text, .. } if text == "hi é"));
        assert!(matches!(view("ps.txt"), FileView::Text { text, .. } if text == "héllo"));
        assert!(matches!(view("p.PNG"), FileView::Image { .. }));
        assert!(matches!(view("d.svg"), FileView::Text { text, .. } if text == "<svg/>"));
        assert!(matches!(view("large.svg"), FileView::Text { .. }));
        assert!(matches!(view("d.PDF"), FileView::Document { size: 5, .. }));
        assert!(matches!(view("b.bin"), FileView::Binary { size: 3, .. }));
        assert!(matches!(view("big.txt"), FileView::TooLarge { .. }));
        // The page tells a deleted file from one that can't be read.
        assert_eq!(view("gone"), FileView::Missing);
        assert_eq!(view("gone/a.txt"), FileView::Missing);
        assert!(read_view(t.path(), None).is_err());
    }

    #[test]
    fn a_text_says_whether_and_how_it_can_be_edited() {
        use crate::save::{Encoding::*, Eol::*};
        let utf16: Vec<u8> = [0xFE, 0xFF].into_iter().chain("é\r\n".encode_utf16().flat_map(|u| u.to_be_bytes())).collect();
        let t = tree(&[("a.txt", "é\n".as_bytes()), ("bom.txt", b"\xEF\xBB\xBFa\r\nb\n"), ("be.txt", &utf16), ("latin.txt", b"caf\xe9"), ("locked.txt", b"a"), ("large.svg", &vec![b'a'; MAX_VIEW_BYTES as usize + 1])]);
        let locked = t.path().join("locked.txt");
        let mut rights = fs::metadata(&locked).unwrap().permissions();
        rights.set_readonly(true);
        fs::set_permissions(&locked, rights.clone()).unwrap();
        let view = |n: &str| match read_view(&t.path().join(n), None).unwrap() { FileView::Text { editable, reason, eol, encoding, .. } => { assert_eq!(editable, reason.is_none()); (reason, eol, encoding) }, other => panic!("{other:?}") };
        assert_eq!(view("a.txt"), (None, Lf, Utf8));
        assert_eq!(view("bom.txt"), (None, Mixed, Utf8Bom));
        assert_eq!(view("be.txt"), (None, Crlf, Utf16Be));
        assert_eq!(view("latin.txt").0, Some("characters that can't be read"));
        assert_eq!(view("locked.txt").0, Some("read-only"));
        // The flag changes no version, so it is told each time.
        let version = version_of(&fs::metadata(&locked).unwrap());
        assert_eq!(read_view(&locked, Some(&version)).unwrap(), FileView::Unchanged { read_only: true });
        assert_eq!(view("large.svg").0, Some("too large"), "shown, but can't be saved");
        #[allow(clippy::permissions_set_readonly_false)]
        rights.set_readonly(false);
        fs::set_permissions(&locked, rights).unwrap();
        assert_eq!(read_view(&locked, Some(&version)).unwrap(), FileView::Unchanged { read_only: false });
    }

    #[test]
    fn the_page_gets_the_names_it_knows() {
        let t = tree(&[("a.txt", b"\xEF\xBB\xBFa\r\n")]);
        let sent = serde_json::to_value(read_view(&t.path().join("a.txt"), None).unwrap()).unwrap();
        assert_eq!((&sent["kind"], &sent["editable"], &sent["eol"], &sent["encoding"]), (&"text".into(), &true.into(), &"crlf".into(), &"utf8bom".into()));
        assert_eq!(serde_json::to_value(FileView::Missing).unwrap()["kind"], "missing");
        assert_eq!(serde_json::to_value(FileView::Unchanged { read_only: true }).unwrap(), serde_json::json!({ "kind": "unchanged", "readOnly": true }));
    }

    #[test]
    fn an_unchanged_file_is_not_sent_again() {
        let t = tree(&[("a.txt", b"one")]);
        let p = t.path().join("a.txt");
        let FileView::Text { version, .. } = read_view(&p, None).unwrap() else { panic!("expected text") };
        assert_eq!(read_view(&p, Some(&version)).unwrap(), FileView::Unchanged { read_only: false });
        fs::write(&p, b"longer").unwrap();
        assert!(matches!(read_view(&p, Some(&version)).unwrap(), FileView::Text { .. }));
    }

    // BENCH_ROOT=<dir> cargo test --release bench -- --ignored --nocapture
    #[test]
    #[ignore]
    fn bench() {
        let root = std::path::PathBuf::from(std::env::var("BENCH_ROOT").unwrap());
        for ignored in [false, true] {
            let t = std::time::Instant::now();
            let entries = list_entries(&root, ignored);
            println!("ignored={ignored}: listed {} entries in {:?}", entries.len(), t.elapsed());
            let t = std::time::Instant::now();
            println!("  fuzzy: {} hits in {:?}", fuzzy(&root, &entries, "textfield", true, 100).len(), t.elapsed());
            for needle in ["zzz_not_there_zzz", "RenderBox"] {
                let t = std::time::Instant::now();
                let r = run(&root, &TextQuery { include_ignored: ignored, ..q(needle) }, &AtomicBool::new(false)).unwrap();
                println!("  text {needle:?}: {} files, truncated {} in {:?}", r.files.len(), r.truncated, t.elapsed());
                let (t, first) = (std::time::Instant::now(), OnceLock::new());
                let _ = search_text(&root, &TextQuery { include_ignored: ignored, ..q(needle) }, &AtomicBool::new(false), |_| { first.get_or_init(|| t.elapsed()); });
                println!("    first result after {:?}, all after {:?}", first.get(), t.elapsed());
            }
        }
    }
}
