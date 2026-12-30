// What an agent last said or asks, for the notification about its tab.

use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

// Chats grow to hundreds of megabytes; the end is enough.
const TAIL_BYTES: u64 = 1024 * 1024;

fn end_of(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL_BYTES))).ok()?;
    let mut bytes = vec![];
    file.take(TAIL_BYTES).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

// The first line may be cut off; it is then not JSON. A subagent's lines are marked.
fn lines(text: &str) -> impl Iterator<Item = Value> + '_ {
    text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).filter(|l| l["isSidechain"] != true)
}

fn parts<'a>(line: &'a Value, kind: &'a str) -> impl Iterator<Item = &'a Value> {
    line["message"]["content"].as_array().into_iter().flatten().filter(move |p| p["type"] == kind)
}

// The text that ends the turn. None while the last thing is a prompt or a tool call: the answer is
// then not written yet, or there is none.
fn answer(text: &str) -> Option<String> {
    let mut last = None;
    for line in lines(text) {
        let said = crate::history::message_text(&line).filter(|(role, _)| role == "assistant");
        if said.is_some() || line["type"] == "user" || parts(&line, "tool_use").next().is_some() || crate::codex_message(&line["payload"]).is_some() {
            last = said.map(|(_, text)| text);
        }
    }
    last
}

// What was last asked of it, by the user or for them.
fn prompt(text: &str) -> Option<String> {
    lines(text).filter_map(|line| crate::history::message_text(&line)).filter(|(role, text)| role == "user" && !text.trim().is_empty()).last().map(|(_, text)| text)
}

// What Claude Code waits for: its one tool call without a result.
fn question(text: &str) -> Option<String> {
    let mut open: Vec<Value> = vec![];
    for line in lines(text) {
        if crate::user_prompt_text(&line).is_some() && line["type"] == "user" { open.clear(); }
        for done in parts(&line, "tool_result") { open.retain(|t| t["id"] != done["tool_use_id"]); }
        if line["type"] == "assistant" { open.extend(parts(&line, "tool_use").cloned()); }
    }
    let [tool] = open.as_slice() else { return None };
    let (name, input) = (tool["name"].as_str()?, &tool["input"]);
    Some(match name {
        "AskUserQuestion" => input["questions"][0]["question"].as_str()?.to_string(),
        "ExitPlanMode" => "The plan is ready for you to review".into(),
        _ => match ["command", "file_path", "url"].iter().find_map(|k| input[k].as_str()) {
            Some(what) => format!("Wants to use {name}: {what}"),
            None => format!("Wants to use {name}"),
        },
    })
}

fn opencode_answer(conn: &rusqlite::Connection, session: &str) -> Option<String> {
    let mut stmt = conn.prepare("SELECT m.data, p.data FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id = ?1 ORDER BY p.time_created DESC LIMIT 20").ok()?;
    let rows = stmt.query_map([session], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok()?;
    for (message, part) in rows.flatten() {
        let (message, part) = (serde_json::from_str::<Value>(&message).ok()?, serde_json::from_str::<Value>(&part).ok()?);
        if message["role"] != "assistant" { return None; }
        if part["type"] == "text" { return part["text"].as_str().map(str::to_string); }
    }
    None
}

fn chat_end(agent: &str, session: &str, project: &str) -> Option<String> {
    match agent {
        "claude" => end_of(&crate::get_claude_projects_dir()?.join(crate::encode_project_name(project)).join(format!("{session}.jsonl"))),
        "codex" => end_of(&crate::codex_rollout_files().into_iter().find(|p| p.file_stem().is_some_and(|n| n.to_string_lossy().ends_with(session)))?),
        _ => None,
    }
}

#[tauri::command(async)]
pub fn last_prompt(agent: String, session_id: String, project_path: String) -> Option<String> {
    if session_id.is_empty() { return None; }
    prompt(&chat_end(&agent, &session_id, &project_path)?)
}

fn read(agent: &str, session: &str, project: &str, waiting: bool) -> Option<String> {
    match agent {
        "claude" => {
            let text = chat_end(agent, session, project)?;
            if waiting { question(&text) } else { answer(&text) }
        }
        "codex" if !waiting => answer(&chat_end(agent, session, project)?),
        "opencode" if !waiting => opencode_answer(&crate::opencode_open_db()?, session),
        _ => None, // Cursor and Antigravity store messages in undocumented formats
    }
}

// An agent can report that it is done a moment before its answer is in the file.
#[tauri::command(async)]
pub fn last_words(agent: String, session_id: String, project_path: String, waiting: bool) -> Option<String> {
    if session_id.is_empty() { return None; }
    (0..4).find_map(|attempt| {
        if attempt > 0 { std::thread::sleep(std::time::Duration::from_millis(250)); }
        read(&agent, &session_id, &project_path, waiting)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn chat(lines: &[Value]) -> String { lines.iter().map(|l| format!("{l}\n")).collect() }
    fn user(text: &str) -> Value { json!({"type":"user","message":{"role":"user","content":text}}) }
    fn said(text: &str) -> Value { json!({"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":text}]}}) }
    fn uses(id: &str, name: &str, input: Value) -> Value { json!({"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":id,"name":name,"input":input}]}}) }
    fn result(id: &str) -> Value { json!({"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":id,"content":"ok"}]}}) }

    #[test]
    fn the_answer_is_the_text_that_ends_the_turn() {
        let end = json!({"type":"system","subtype":"turn_duration"});
        let done = [user("fix it"), said("I'll look."), uses("1", "Bash", json!({"command":"ls"})), result("1"), said("Fixed."), end];
        assert_eq!(answer(&chat(&done)).as_deref(), Some("Fixed."));
        // Not written yet, or the user stopped it: an older text would be wrong.
        assert_eq!(answer(&chat(&done[..4])), None);
        assert_eq!(answer(&chat(&[said("Old."), user("[Request interrupted by user]")])), None);
        assert_eq!(answer(&chat(&[said("Old."), user("/clear")])), None);
        // A subagent's words are not the agent's.
        let mut side = said("From a subagent"); side["isSidechain"] = json!(true);
        assert_eq!(answer(&chat(&[user("go"), said("Main."), side])).as_deref(), Some("Main."));
        assert_eq!(answer("{ cut off\nnot json\n"), None);
    }

    #[test]
    fn the_last_prompt_is_what_was_typed() {
        let chat = chat(&[user("first"), said("ok"), user("second"), uses("1", "Bash", json!({"command":"ls"})), result("1"), said("done")]);
        assert_eq!(prompt(&chat).as_deref(), Some("second"));
        assert_eq!(prompt("{ cut off\n"), None);
    }

    #[test]
    fn codex_answers_are_read_too() {
        let event = |kind: &str, text: &str| json!({"type":"event_msg","payload":{"type":kind,"message":text}});
        let end = json!({"type":"event_msg","payload":{"type":"task_complete"}});
        assert_eq!(answer(&chat(&[event("user_message", "go"), event("agent_message", "Looking"), event("agent_message", "Done, 3 files."), end])).as_deref(), Some("Done, 3 files."));
        assert_eq!(answer(&chat(&[event("agent_message", "Old"), event("user_message", "go")])), None);
    }

    #[test]
    fn a_waiting_agent_shows_its_question() {
        let bash = uses("1", "Bash", json!({"command":"pytest e2e -q","description":"Run tests"}));
        assert_eq!(question(&chat(&[user("go"), bash.clone()])).as_deref(), Some("Wants to use Bash: pytest e2e -q"));
        assert_eq!(question(&chat(&[uses("1", "Edit", json!({"file_path":"C:\\a.ts"}))])).as_deref(), Some("Wants to use Edit: C:\\a.ts"));
        assert_eq!(question(&chat(&[uses("1", "AskUserQuestion", json!({"questions":[{"question":"Which one?"}]}))])).as_deref(), Some("Which one?"));
        assert_eq!(question(&chat(&[uses("1", "ExitPlanMode", json!({"plan":"..."}))])).as_deref(), Some("The plan is ready for you to review"));
        // Answered, or several at once and no way to tell which one it is about.
        assert_eq!(question(&chat(&[bash.clone(), result("1")])), None);
        assert_eq!(question(&chat(&[bash.clone(), uses("2", "Edit", json!({}))])), None);
        // Left behind by an earlier turn.
        assert_eq!(question(&chat(&[bash, user("[Request interrupted by user]"), said("ok")])), None);
    }

    #[test]
    fn only_the_end_of_a_large_chat_is_read() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join("c.jsonl");
        std::fs::write(&file, format!("{}{}", chat(&[user(&"é".repeat(TAIL_BYTES as usize))]), chat(&[said("End.")]))).unwrap();
        let text = end_of(&file).unwrap();
        assert!(text.len() as u64 <= TAIL_BYTES * 2);
        assert_eq!(answer(&text).as_deref(), Some("End."));
        assert_eq!(end_of(&d.path().join("none")), None);
    }

    #[test]
    fn opencode_answers_come_from_its_database() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(r#"
            CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            INSERT INTO message VALUES ('m1','s',1,'{"role":"user"}'),('m2','s',2,'{"role":"assistant"}'),('m3','t',3,'{"role":"user"}');
            INSERT INTO part VALUES ('p1','m1','s',1,'{"type":"text","text":"go"}'),('p2','m2','s',2,'{"type":"text","text":"All good."}'),('p3','m2','s',3,'{"type":"step-finish"}'),('p4','m3','t',4,'{"type":"text","text":"go"}');
        "#).unwrap();
        assert_eq!(opencode_answer(&conn, "s").as_deref(), Some("All good."));
        assert_eq!(opencode_answer(&conn, "t"), None);
        assert_eq!(opencode_answer(&conn, "none"), None);
    }
}
