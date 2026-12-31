// Whether the agent of an idle tab can be ended for now, to be resumed when the tab is opened. The
// page knows whether it is idle (src/lib/idleSleep.ts); this looks for what would be lost: a command
// that still runs, a subagent, something planned for later, a phone that is connected.

use crate::leftovers::{base, AGENTS};
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

// Helpers such as MCP servers start with the agent; what comes later is work.
const HELPERS_S: u64 = 60;
const COMMAND_SHELLS: [&str; 6] = ["bash", "sh", "zsh", "fish", "powershell", "pwsh"];

#[derive(Debug, Clone)]
pub struct Proc { pub pid: u32, pub parent: Option<u32>, pub name: String, pub start: u64, pub ours: bool }

// From a program up to the first one that has no parent here. A parent is older than its child:
// the ids of ended programs are given out again.
fn line<'a>(by_pid: &'a HashMap<u32, &'a Proc>, pid: u32) -> impl Iterator<Item = &'a Proc> {
    std::iter::successors(by_pid.get(&pid).copied(), |p| by_pid.get(&p.parent?).copied().filter(|q| q.start <= p.start)).take(32)
}

fn agent_under(all: &[Proc], shell: u32) -> Option<u32> {
    let by_pid: HashMap<u32, &Proc> = all.iter().map(|p| (p.pid, p)).collect();
    let depth = |p: &Proc| line(&by_pid, p.pid).position(|q| q.pid == shell).filter(|d| *d > 0);
    let under: Vec<(usize, &Proc)> = all.iter().filter(|p| base(&p.name) != "conhost").filter_map(|p| Some((depth(p)?, p))).collect();
    under.iter().filter(|(_, p)| AGENTS.contains(&base(&p.name).as_str())).min_by_key(|(d, _)| *d)
        .or_else(|| under.iter().min_by_key(|(d, p)| (*d, p.start))).map(|(_, p)| p.pid)
}

// The names of what runs besides the agent and its helpers.
fn work(all: &[Proc], shell: u32, agent: u32) -> Vec<String> {
    let by_pid: HashMap<u32, &Proc> = all.iter().map(|p| (p.pid, p)).collect();
    let Some(started) = by_pid.get(&agent).map(|p| p.start) else { return vec![] };
    let above: Vec<u32> = line(&by_pid, agent).map(|p| p.pid).collect(); // the agent, its shell and what is between
    let found: Vec<&Proc> = all.iter().filter(|p| {
        if above.contains(&p.pid) || base(&p.name) == "conhost" { return false; }
        let up: Vec<&Proc> = line(&by_pid, p.pid).collect();
        let below = up.iter().position(|q| q.pid == agent || q.pid == shell);
        if below.is_none() && !p.ours { return false; }
        // What the agent itself started, for this one.
        let top = base(&up[below.unwrap_or(up.len()) - 1].name);
        let top_start = up[below.unwrap_or(up.len()) - 1].start;
        !AGENTS.contains(&top.as_str()) && (COMMAND_SHELLS.contains(&top.as_str()) || top_start > started + HELPERS_S)
    }).collect();
    let is_shell = |p: &&&Proc| COMMAND_SHELLS.contains(&base(&p.name).as_str()) || base(&p.name) == "cmd";
    let named: Vec<&&Proc> = found.iter().filter(|p| !is_shell(p)).collect();
    let mut names: Vec<String> = if named.is_empty() { found.iter().map(|p| base(&p.name)).collect() } else { named.iter().map(|p| base(&p.name)).collect() };
    names.sort();
    names.dedup();
    names
}

// Claude Code keeps these in the program: `since` is when it started.
fn planned(transcript: &str, since: &str) -> bool {
    let (mut jobs, mut wakes) = (0, false);
    for line in transcript.lines().filter(|l| l.contains("\"CronCreate\"") || l.contains("\"CronDelete\"") || l.contains("\"ScheduleWakeup\"")) {
        let Ok(line) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        if line["timestamp"].as_str().is_none_or(|at| at < since) { continue; }
        for used in line["message"]["content"].as_array().into_iter().flatten().filter(|c| c["type"] == "tool_use") {
            match used["name"].as_str() {
                Some("CronCreate") => jobs += 1,
                Some("CronDelete") => jobs -= 1,
                Some("ScheduleWakeup") => wakes = used["input"]["stop"] != true,
                _ => {}
            }
        }
    }
    jobs > 0 || wakes
}

// Written to within `quiet`: the chat itself or one of its subagents.
fn just_written(transcript: &Path, quiet: Duration) -> bool {
    let fresh = |p: &Path| p.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age < quiet);
    fresh(transcript) || std::fs::read_dir(transcript.with_extension("").join("subagents")).into_iter().flatten().flatten().any(|f| fresh(&f.path()))
}

/// What would be lost, in words for the user. Empty when nothing is.
#[tauri::command(async)]
pub fn why_awake(app: tauri::AppHandle, state: tauri::State<'_, crate::AppState>, id: String, agent: String, session_id: String, project_path: String, quiet_seconds: u64) -> Vec<String> {
    let Some(shell) = state.terminals.lock().unwrap().get(&id).and_then(|t| t.pid) else { return vec!["It is not running.".into()] };
    let all = crate::leftovers::with_start(&crate::leftovers::mark(&app, &id));
    let Some(pid) = agent_under(&all, shell) else { return vec!["Its agent has ended, only the shell is open.".into()] };
    let mut why = vec![];
    let running = work(&all, shell, pid);
    if !running.is_empty() { why.push(format!("It still runs {}.", running.join(", "))); }
    if agent != "claude" { return why; }
    let Some(home) = dirs::home_dir().map(|h| h.join(".claude")) else { return why };
    let live = std::fs::read_to_string(home.join("sessions").join(format!("{pid}.json"))).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).unwrap_or_default();
    if live["bridgeSessionId"].is_string() { why.push("Remote control is on.".into()); }
    let chat = home.join("projects").join(crate::encode_project_name(&project_path)).join(format!("{session_id}.jsonl"));
    // A new chat has nothing to resume.
    if !chat.is_file() { why.push("Its chat is not saved yet.".into()); return why; }
    if just_written(&chat, Duration::from_secs(quiet_seconds)) { why.push("It, or one of its subagents, was active just now.".into()); }
    let since = all.iter().find(|p| p.pid == pid).map_or(String::new(), |p| crate::unix_ms_to_iso(p.start * 1000));
    if planned(&std::fs::read_to_string(&chat).unwrap_or_default(), &since) { why.push("It has planned work for later.".into()); }
    why
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, parent: u32, name: &str, start: u64) -> Proc { Proc { pid, parent: Some(parent), name: name.into(), start, ours: false } }

    #[test]
    fn helpers_that_came_with_the_agent_are_not_work() {
        let all = [
            p(1, 0, "powershell.exe", 100), p(2, 1, "claude.exe", 101), p(3, 1, "conhost.exe", 100),
            p(10, 2, "npx.exe", 103), p(11, 10, "node.exe", 104), p(12, 11, "chrome.exe", 5000), p(13, 2, "claude.exe", 4000), p(14, 13, "conhost.exe", 4000),
            p(50, 0, "node.exe", 9000),
        ];
        assert_eq!(agent_under(&all, 1), Some(2));
        assert_eq!(work(&all, 1, 2), Vec::<String>::new());
    }

    #[test]
    fn a_server_the_agent_started_is_work() {
        let mut all = vec![p(1, 0, "powershell.exe", 100), p(2, 1, "claude.exe", 101), p(20, 2, "bash.exe", 110), p(21, 20, "node.exe", 111)];
        assert_eq!(work(&all, 1, 2), ["node"], "also right after the start: agents run commands in a shell");
        all.truncate(3);
        assert_eq!(work(&all, 1, 2), ["bash"], "a loop in the shell itself");
        // Git Bash breaks the chain of parents, the mark of the tab stays.
        let broken = [all[0].clone(), all[1].clone(), Proc { ours: true, ..p(30, 777, "python.exe", 3000) }];
        assert_eq!(work(&broken, 1, 2), ["python"]);
    }

    #[test]
    fn an_agent_that_runs_under_node_is_found() {
        let all = [p(1, 0, "cmd.exe", 1), p(2, 1, "node.exe", 2), p(3, 2, "opencode.exe", 3)];
        assert_eq!(agent_under(&all, 1), Some(3));
        assert_eq!(work(&all, 1, 3), Vec::<String>::new());
        assert_eq!(agent_under(&all[..2], 1), Some(2));
        assert_eq!(agent_under(&all[..1], 1), None);
    }

    #[test]
    fn a_process_id_that_was_given_out_again_is_no_parent() {
        let all = [p(1, 0, "cmd.exe", 1000), p(2, 1, "claude.exe", 1001), p(3, 2, "node.exe", 5)];
        assert_eq!(work(&all, 1, 2), Vec::<String>::new());
    }

    #[test]
    fn a_subagent_that_writes_keeps_the_chat_awake() {
        let d = tempfile::tempdir().unwrap();
        let (chat, subs) = (d.path().join("s.jsonl"), d.path().join("s/subagents"));
        std::fs::create_dir_all(&subs).unwrap();
        let old = |p: &Path| std::fs::File::options().write(true).open(p).unwrap().set_modified(std::time::SystemTime::now() - Duration::from_secs(600)).unwrap();
        std::fs::write(&chat, "x").unwrap();
        assert!(just_written(&chat, Duration::from_secs(60)));
        old(&chat);
        assert!(!just_written(&chat, Duration::from_secs(60)));
        std::fs::write(subs.join("a.jsonl"), "x").unwrap();
        assert!(just_written(&chat, Duration::from_secs(60)));
    }

    fn used(tool: &str, input: &str, at: &str) -> String {
        format!("{{\"type\":\"assistant\",\"timestamp\":\"{at}\",\"message\":{{\"content\":[{{\"type\":\"tool_use\",\"name\":\"{tool}\",\"input\":{input}}}]}}}}\n")
    }

    #[test]
    fn a_plan_for_later_counts_until_it_is_taken_back() {
        let since = "2026-12-31T10:00:00";
        let cron = used("CronCreate", "{}", "2026-12-31T11:00:00.000Z");
        assert!(planned(&cron, since));
        assert!(!planned(&used("CronCreate", "{}", "2026-12-30T11:00:00.000Z"), since), "gone with the program that ran then");
        assert!(!planned(&(cron.clone() + &used("CronDelete", "{}", "2026-12-31T11:05:00.000Z")), since));
        assert!(planned(&(cron.clone() + &cron + &used("CronDelete", "{}", "2026-12-31T11:05:00.000Z")), since));
        let wake = used("ScheduleWakeup", "{\"delaySeconds\":60}", "2026-12-31T11:00:00.000Z");
        assert!(planned(&wake, since));
        assert!(!planned(&(wake + &used("ScheduleWakeup", "{\"stop\":true}", "2026-12-31T11:05:00.000Z")), since));
        assert!(!planned("{\"type\":\"user\",\"message\":\"use CronCreate\"}\nhalf a line", since));
    }
}
