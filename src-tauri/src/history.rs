// Search in what was said in past sessions.

use crate::SessionInfo;
use grep_regex::RegexMatcherBuilder;
use grep_searcher::{sinks::Bytes, SearcherBuilder};
use regex::{Regex, RegexBuilder};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Said {
    pub role: String,    // "user" | "assistant"
    pub snippet: String, // one line around the match
    pub ranges: Vec<(usize, usize)>, // UTF-16 offsets into `snippet`
    pub count: usize,    // matching messages in the session
}

#[derive(Debug, Clone, Serialize)]
pub struct HistoryHit {
    pub session: SessionInfo,
    #[serde(flatten)]
    pub said: Said,
}

// Role and text of a transcript line somebody wrote; None for tool calls, results and metadata.
pub fn message_text(line: &Value) -> Option<(String, String)> {
    let str_at = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).map(str::to_string);
    match line.get("type")?.as_str()? {
        "user" => crate::user_prompt_text(line).map(|t| ("user".into(), t)),
        "assistant" => {
            let parts: Vec<String> = line.get("message")?.get("content")?.as_array()?.iter()
                .filter(|p| p.get("type").and_then(|t| t.as_str()) == Some("text"))
                .filter_map(|p| str_at(p, "text")).collect();
            (!parts.is_empty()).then(|| ("assistant".into(), parts.join("\n")))
        }
        // Codex
        "event_msg" => crate::codex_message(line.get("payload")?).map(|(role, text)| (role.into(), text)),
        _ => None,
    }
}

const SNIPPET_BEFORE: usize = 50;
const SNIPPET_CHARS: usize = 180;

// One line of `text` around the first matching word, with every match in it marked.
fn snippet(text: &str, matcher: &Regex) -> (String, Vec<(usize, usize)>) {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let first = matcher.find(&line).map_or(0, |m| line[..m.start()].chars().count());
    let from = first.saturating_sub(SNIPPET_BEFORE);
    let mut cut: String = line.chars().skip(from).take(SNIPPET_CHARS).collect();
    if from > 0 { cut.insert(0, '…'); }
    if line.chars().count() > from + SNIPPET_CHARS { cut.push('…'); }
    let utf16 = |s: &str| s.encode_utf16().count();
    let ranges = matcher.find_iter(&cut).map(|m| { let start = utf16(&cut[..m.start()]); (start, start + utf16(m.as_str())) }).collect();
    (cut, ranges)
}

fn any_word(words: &[String]) -> Option<Regex> {
    let pattern = words.iter().map(|w| regex::escape(w)).collect::<Vec<_>>().join("|");
    RegexBuilder::new(&pattern).case_insensitive(true).build().ok()
}

struct Tally { last: Option<(String, String)>, count: usize }
impl Tally {
    fn add(&mut self, message: (String, String), words: &[String]) {
        let lower = message.1.to_lowercase();
        if words.iter().all(|w| lower.contains(w.as_str())) { self.last = Some(message); self.count += 1; }
    }
    fn finish(self, words: &[String]) -> Option<Said> {
        let (role, text) = self.last?;
        let (snippet, ranges) = snippet(&text, &any_word(words)?);
        Some(Said { role, snippet, ranges, count: self.count })
    }
}

// The last message containing every word, in any order and case.
pub fn search_transcript(path: &Path, words: &[String], cancelled: &AtomicBool) -> Option<Said> {
    // Parsing every line is slow; a raw scan for the longest word leaves few to parse. The word is
    // looked for the way JSON writes it.
    let longest = words.iter().max_by_key(|w| w.len())?;
    let quoted = serde_json::to_string(longest).ok()?;
    let matcher = RegexMatcherBuilder::new().case_insensitive(true).fixed_strings(true).build(&quoted[1..quoted.len() - 1]).ok()?;
    let mut tally = Tally { last: None, count: 0 };
    // `Bytes` fails without line numbers.
    let _ = SearcherBuilder::new().line_number(true).build().search_path(&matcher, path, Bytes(|_, line| {
        if cancelled.load(Ordering::Relaxed) { return Ok(false); }
        if let Some(message) = serde_json::from_slice::<Value>(line).ok().as_ref().and_then(message_text) { tally.add(message, words); }
        Ok(true)
    }));
    tally.finish(words)
}

pub fn search_opencode(conn: &rusqlite::Connection, words: &[String]) -> Vec<(String, Said)> {
    let Ok(mut stmt) = conn.prepare("SELECT p.session_id, m.data, p.data FROM part p JOIN message m ON m.id = p.message_id ORDER BY p.time_created") else { return vec![] };
    let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))) else { return vec![] };
    let mut sessions: HashMap<String, Tally> = HashMap::new();
    for (session, message, part) in rows.flatten() {
        let (Ok(message), Ok(part)) = (serde_json::from_str::<Value>(&message), serde_json::from_str::<Value>(&part)) else { continue };
        if part.get("type").and_then(|t| t.as_str()) != Some("text") || part.get("synthetic").and_then(|s| s.as_bool()) == Some(true) { continue; }
        let (Some(role), Some(text)) = (message.get("role").and_then(|r| r.as_str()), part.get("text").and_then(|t| t.as_str())) else { continue };
        sessions.entry(session).or_insert(Tally { last: None, count: 0 }).add((role.into(), text.into()), words);
    }
    sessions.into_iter().filter_map(|(id, t)| Some((id, t.finish(words)?))).collect()
}

// Runs `work` over `items` on all cores, keeping what it returns.
fn parallel<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> Option<R> + Sync) -> Vec<R> {
    let next = AtomicUsize::new(0);
    let out = Mutex::new(vec![]);
    std::thread::scope(|scope| {
        for _ in 0..std::thread::available_parallelism().map_or(4, |n| n.get()) {
            scope.spawn(|| while let Some(item) = items.get(next.fetch_add(1, Ordering::Relaxed)) {
                if let Some(r) = work(item) { out.lock().unwrap().push(r); }
            });
        }
    });
    out.into_inner().unwrap()
}

fn search_all(words: &[String], cancelled: &AtomicBool) -> Vec<HistoryHit> {
    let is_jsonl = |p: &PathBuf| p.extension().map_or(false, |e| e == "jsonl");
    let children = |dir: PathBuf| std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path());
    let claude: Vec<PathBuf> = crate::get_claude_projects_dir().into_iter().flat_map(children).flat_map(children).filter(is_jsonl).collect();
    let mut hits = parallel(&claude, |path| {
        let said = search_transcript(path, words, cancelled)?;
        let project = crate::project_cwd(path.parent()?)?;
        Some(HistoryHit { session: crate::parse_session(path, &crate::folder_name(&project), &project)?, said })
    });
    let names = crate::codex_session_names();
    hits.extend(parallel(&crate::codex_rollout_files(), |path| {
        let said = search_transcript(path, words, cancelled)?;
        Some(HistoryHit { session: crate::parse_codex_session(path, &names)?, said })
    }));
    if let Some(conn) = crate::opencode_open_db() {
        let mut said: HashMap<String, Said> = search_opencode(&conn, words).into_iter().collect();
        if !said.is_empty() {
            hits.extend(crate::parse_opencode_sessions().into_iter().filter_map(|session| Some(HistoryHit { said: said.remove(&session.id)?, session })));
        }
    }
    hits.sort_by(|a, b| b.session.timestamp.cmp(&a.session.timestamp));
    hits
}

// Claude, Codex and opencode. Cursor and Antigravity store messages in undocumented formats.
#[tauri::command]
pub async fn search_history(query: String) -> Result<Vec<HistoryHit>, String> {
    crate::search::latest_only("history".into(), move |cancelled| {
        let words = words(&query);
        if words.is_empty() || cancelled.load(Ordering::Relaxed) { return vec![]; }
        search_all(&words, cancelled)
    }).await
}

pub fn words(query: &str) -> Vec<String> { query.split_whitespace().map(str::to_lowercase).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn transcript(lines: &[serde_json::Value]) -> tempfile::NamedTempFile {
        let f = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(f.path(), lines.iter().map(|l| format!("{l}\n")).collect::<String>()).unwrap();
        f
    }
    fn user(t: &str) -> serde_json::Value { json!({"type": "user", "message": {"role": "user", "content": t}}) }
    fn assistant(t: &str) -> serde_json::Value { json!({"type": "assistant", "message": {"role": "assistant", "content": [{"type": "thinking", "thinking": "secret"}, {"type": "text", "text": t}]}}) }
    fn find(f: &tempfile::NamedTempFile, q: &str) -> Option<Said> { search_transcript(f.path(), &words(q), &AtomicBool::new(false)) }

    #[test]
    fn finds_words_in_any_order_and_case() {
        let f = transcript(&[user("Please fix the LOGIN bug"), assistant("Done")]);
        let said = find(&f, "bug login").unwrap();
        assert_eq!((said.role.as_str(), said.snippet.as_str(), said.count), ("user", "Please fix the LOGIN bug", 1));
        assert_eq!(said.ranges, [(15, 20), (21, 24)]);
        assert!(find(&f, "login page").is_none());
    }

    #[test]
    fn shows_the_latest_message_and_counts_all() {
        let f = transcript(&[user("token one"), assistant("token two"), user("other")]);
        let said = find(&f, "token").unwrap();
        assert_eq!((said.role.as_str(), said.snippet.as_str(), said.count), ("assistant", "token two", 2));
    }

    #[test]
    fn only_what_was_written_counts() {
        let f = transcript(&[
            json!({"type": "user", "toolUseResult": {}, "message": {"content": [{"type": "tool_result", "content": "needle"}]}}),
            json!({"type": "assistant", "message": {"content": [{"type": "tool_use", "input": {"command": "needle"}}]}}),
            json!({"type": "user", "isMeta": true, "message": {"content": "needle"}}),
            json!({"type": "user", "cwd": "C:\\needle", "message": {"content": "hello"}}),
            assistant("nothing"),
        ]);
        assert!(find(&f, "needle").is_none());
        assert!(find(&f, "secret").is_none());
    }

    #[test]
    fn reads_codex_transcripts() {
        let f = transcript(&[
            json!({"type": "event_msg", "payload": {"type": "user_message", "message": "rename the widget"}}),
            json!({"type": "event_msg", "payload": {"type": "agent_message", "message": "Widget renamed"}}),
            json!({"type": "response_item", "payload": {"type": "function_call", "arguments": "widget"}}),
        ]);
        let said = find(&f, "widget").unwrap();
        assert_eq!((said.role.as_str(), said.count), ("assistant", 2));
    }

    #[test]
    fn reads_the_new_codex_transcripts() {
        let item = |kind: &str, part: &str, t: &str| json!({"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": kind, "content": [{"type": part, "text": t}]}}});
        let f = transcript(&[item("UserMessage", "text", "rename the widget"), item("AgentMessage", "Text", "Widget renamed"), item("CommandExecution", "text", "widget")]);
        let said = find(&f, "widget").unwrap();
        assert_eq!((said.role.as_str(), said.count), ("assistant", 2));
    }

    #[test]
    fn matches_text_that_json_escapes() {
        let f = transcript(&[user("see C:\\dev\\app and say \"hi\" to José")]);
        assert!(find(&f, "c:\\dev\\app").is_some());
        assert!(find(&f, "\"hi\"").is_some());
        assert!(find(&f, "josé").is_some());
    }

    #[test]
    fn long_messages_are_cut_around_the_match() {
        let f = transcript(&[user(&format!("{}\n\n  the needle 😀 {}", "é ".repeat(500), "z ".repeat(500)))]);
        let said = find(&f, "needle").unwrap();
        assert!(said.snippet.chars().count() <= 200, "{}", said.snippet.chars().count());
        let (s, e) = said.ranges[0];
        assert_eq!(String::from_utf16_lossy(&said.snippet.encode_utf16().collect::<Vec<_>>()[s..e]), "needle");
        assert!(!said.snippet.contains('\n'));
    }

    #[test]
    fn reads_opencode_messages() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(r#"
            CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            INSERT INTO message VALUES ('m1','s1',1,'{"role":"user"}'), ('m2','s1',2,'{"role":"assistant"}'), ('m3','s2',3,'{"role":"user"}');
            INSERT INTO part VALUES ('p1','m1','s1',1,'{"type":"text","text":"Fix 100% of bugs"}'), ('p2','m2','s1',2,'{"type":"tool","text":"bugs"}'), ('p3','m3','s2',3,'{"type":"text","text":"hello"}');
        "#).unwrap();
        let hits = search_opencode(&conn, &words("bugs 100%"));
        assert_eq!(hits.len(), 1);
        assert_eq!((hits[0].0.as_str(), hits[0].1.role.as_str(), hits[0].1.count), ("s1", "user", 1));
        assert!(search_opencode(&conn, &words("1000")).is_empty());
    }

    // cargo test --release history::tests::bench -- --ignored --nocapture   (prints counts only)
    #[test]
    #[ignore]
    fn bench() {
        for q in ["zzz_not_there", "error", "fix login"] {
            let t = std::time::Instant::now();
            let n = search_all(&words(q), &AtomicBool::new(false)).len();
            println!("{q:?}: {n} sessions in {:?}", t.elapsed());
        }
    }
}
