// Programs that a closed tab left running, such as a dev server an agent started. Closing a
// terminal ends what is attached to it, but agents run commands in a hidden console of their own.
//
// Everything started in a tab inherits a mark in its environment. That holds where the chain of
// parent processes breaks (Git Bash) and after xshell was restarted.

use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use tauri::Manager;

pub const MARK: &str = "XSHELL_TAB";

// Agents end by themselves, or are a service shared by several tabs.
pub const AGENTS: [&str; 5] = ["claude", "codex", "cursor-agent", "opencode", "agy"];
const SHELLS: [&str; 10] = ["bash", "sh", "zsh", "fish", "cmd", "powershell", "pwsh", "conhost", "openconsole", "env"];

#[derive(Debug, Clone, Default)]
struct Proc { pid: u32, parent: Option<u32>, name: String, tab: Option<String>, cwd: String }

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Leftover { tab: String, names: Vec<String>, ports: Vec<u16>, folder: String }

// The mark includes the app, so that a test build does not touch the tabs of the installed one.
pub fn mark(app: &tauri::AppHandle, tab: &str) -> String { format!("{}:{tab}", app.config().identifier) }

pub fn base(name: &str) -> String { name.to_lowercase().trim_end_matches(".exe").to_string() }

// Marked programs that may be stopped. Not: anything with a window (an editor opened from the
// tab), agents, and whatever those started.
fn stoppable(all: &[Proc], windowed: &HashSet<u32>) -> Vec<(u32, String)> {
    let by_pid: HashMap<u32, &Proc> = all.iter().map(|p| (p.pid, p)).collect();
    all.iter().filter_map(|p| {
        let tab = p.tab.clone()?;
        // Bounded: reused pids can form a cycle.
        let mut line = std::iter::successors(Some(p), |p| by_pid.get(&p.parent?).copied().filter(|q| q.tab.as_ref() == Some(&tab))).take(32);
        let spared = line.any(|q| windowed.contains(&q.pid) || AGENTS.contains(&base(&q.name).as_str()));
        (!spared).then_some((p.pid, tab))
    }).collect()
}

fn describe(all: &[Proc], windowed: &HashSet<u32>, ports: &HashMap<u32, Vec<u16>>, open: &HashSet<String>) -> Vec<Leftover> {
    let by_pid: HashMap<u32, &Proc> = all.iter().map(|p| (p.pid, p)).collect();
    let mut tabs: BTreeMap<String, Vec<&Proc>> = BTreeMap::new();
    for (pid, tab) in stoppable(all, windowed) {
        let p = by_pid[&pid];
        if !open.contains(&tab) && !SHELLS.contains(&base(&p.name).as_str()) { tabs.entry(tab).or_default().push(p); }
    }
    tabs.into_iter().map(|(tab, procs)| {
        // The servers say it best; without one, whatever is there.
        let servers: Vec<&Proc> = procs.iter().copied().filter(|p| ports.contains_key(&p.pid)).collect();
        let shown = if servers.is_empty() { procs } else { servers };
        let mut names: Vec<String> = shown.iter().map(|p| base(&p.name)).collect();
        names.sort(); names.dedup();
        let mut open_ports: Vec<u16> = shown.iter().filter_map(|p| ports.get(&p.pid)).flatten().copied().collect();
        open_ports.sort(); open_ports.dedup();
        Leftover { tab, names, ports: open_ports, folder: shown[0].cwd.clone() }
    }).collect()
}

fn processes(prefix: &str) -> Vec<Proc> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let Ok(mut system) = System::new() else { return vec![] };
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_environ(UpdateKind::Always).with_cwd(UpdateKind::Always));
    let own = std::process::id();
    system.processes().iter().filter(|(pid, _)| pid.as_u32() != own).map(|(pid, p)| Proc {
        pid: pid.as_u32(),
        parent: p.parent().map(|p| p.as_u32()),
        name: p.name().to_string_lossy().into_owned(),
        tab: p.environ().iter().find_map(|e| Some(e.to_str()?.strip_prefix(MARK)?.strip_prefix('=')?.strip_prefix(prefix)?.to_string())),
        cwd: p.cwd().map(|c| c.to_string_lossy().into_owned()).unwrap_or_default(),
    }).collect()
}

// For sleep.rs. `ours`: it has the mark of the tab.
pub fn with_start(mark: &str) -> Vec<crate::sleep::Proc> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let Ok(mut system) = System::new() else { return vec![] };
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_environ(UpdateKind::Always));
    let marked = format!("{MARK}={mark}");
    system.processes().iter().map(|(pid, p)| crate::sleep::Proc {
        pid: pid.as_u32(), parent: p.parent().map(|p| p.as_u32()), name: p.name().to_string_lossy().into_owned(), start: p.start_time(),
        ours: p.environ().iter().any(|e| e.to_str() == Some(marked.as_str())),
    }).collect()
}

fn listening() -> HashMap<u32, Vec<u16>> {
    let mut ports: HashMap<u32, Vec<u16>> = HashMap::new();
    for l in listeners::get_all().into_iter().flatten().filter(|l| l.protocol == listeners::Protocol::TCP) {
        ports.entry(l.process.pid).or_default().push(l.socket.port());
    }
    ports
}

#[cfg(windows)]
fn windowed() -> HashSet<u32> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
    unsafe extern "system" fn each(window: HWND, found: LPARAM) -> BOOL {
        let mut pid = 0;
        if IsWindowVisible(window).as_bool() {
            GetWindowThreadProcessId(window, Some(&mut pid));
            (*(found.0 as *mut HashSet<u32>)).insert(pid);
        }
        true.into()
    }
    let mut found = HashSet::new();
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut found as *mut _ as isize)) };
    found
}
#[cfg(not(windows))]
fn windowed() -> HashSet<u32> { HashSet::new() }

fn list(prefix: &str, open: &HashSet<String>) -> Vec<Leftover> {
    let all = processes(prefix);
    if all.iter().all(|p| p.tab.is_none()) { return vec![]; }
    describe(&all, &windowed(), &listening(), open)
}

fn stop(mark: &str) {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    // Again if needed: a watcher may start its server anew while it is being stopped.
    for _ in 0..5 {
        let pids: Vec<Pid> = stoppable(&processes(mark), &windowed()).into_iter().filter(|(_, rest)| rest.is_empty()).map(|(pid, _)| Pid::from_u32(pid)).collect();
        if pids.is_empty() { return; }
        if let Ok(mut system) = System::new() {
            system.refresh_processes_specifics(ProcessesToUpdate::Some(&pids), true, ProcessRefreshKind::nothing());
            for pid in &pids { if let Some(p) = system.process(*pid) { p.kill(); } }
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
}

#[tauri::command(async)]
pub fn list_leftovers(app: tauri::AppHandle, open_tabs: Vec<String>) -> Vec<Leftover> {
    list(&mark(&app, ""), &open_tabs.into_iter().collect())
}

#[tauri::command(async)]
pub fn stop_leftovers(app: tauri::AppHandle, tab: String) -> Result<(), String> {
    if tab.is_empty() || app.state::<crate::AppState>().terminals.lock().unwrap().contains_key(&tab) { return Err("This tab is still open.".into()); }
    stop(&mark(&app, &tab));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, parent: u32, name: &str, tab: &str) -> Proc {
        Proc { pid, parent: Some(parent), name: name.into(), tab: (!tab.is_empty()).then(|| tab.into()), cwd: String::new() }
    }

    #[test]
    fn programs_with_a_window_and_agents_are_left_alone() {
        let all = [
            p(1, 0, "node.exe", "a"), p(2, 1, "esbuild.exe", "a"),
            p(10, 0, "Code.exe", "a"), p(11, 10, "Code.exe", "a"), p(12, 11, "node.exe", "a"),
            p(20, 0, "codex.exe", "a"), p(21, 20, "node.exe", "a"),
            p(30, 0, "node.exe", ""), p(31, 0, "node.exe", "b"),
        ];
        assert_eq!(stoppable(&all, &HashSet::from([10])), [(1, "a"), (2, "a"), (31, "b")].map(|(pid, t)| (pid, t.to_string())));
    }

    #[test]
    fn reused_process_ids_do_not_hang() {
        assert_eq!(stoppable(&[p(1, 2, "node", "a"), p(2, 1, "node", "a")], &HashSet::new()).len(), 2);
    }

    #[test]
    fn a_tab_is_described_by_its_servers() {
        let all = [p(1, 0, "bash.exe", "a"), p(2, 1, "node.exe", "a"), Proc { cwd: "C:\\work\\shop".into(), ..p(3, 2, "node.exe", "a") }, p(4, 0, "bash.exe", "b"), p(5, 0, "tsc", "c"), p(6, 0, "node", "open")];
        let ports = HashMap::from([(3, vec![5173u16])]);
        assert_eq!(describe(&all, &HashSet::new(), &ports, &HashSet::from(["open".to_string()])), [
            Leftover { tab: "a".into(), names: vec!["node".into()], ports: vec![5173], folder: "C:\\work\\shop".into() },
            Leftover { tab: "c".into(), names: vec!["tsc".into()], ports: vec![], folder: "".into() },
        ]);
    }

    #[cfg(windows)]
    #[test]
    fn a_server_in_a_hidden_console_is_found_and_stopped() {
        use std::os::windows::process::CommandExt;
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let script = format!("$l=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,{port});$l.Start();Start-Sleep 60");
        // Copied, because shells themselves are not reported.
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("devserver.exe");
        std::fs::copy("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", &exe).unwrap();
        let mut child = std::process::Command::new(&exe).args(["-NoProfile", "-Command", &script])
            .env(MARK, "test.app:tab-1").creation_flags(0x0800_0000).spawn().unwrap();
        let find = || list("test.app:", &HashSet::new());
        let mut found = vec![];
        for _ in 0..40 {
            found = find();
            if found.iter().any(|l| !l.ports.is_empty()) { break; }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        let others = list("other.app:", &HashSet::new());
        let open = list("test.app:", &HashSet::from(["tab-1".to_string()]));
        stop("test.app:tab-1");
        let ended = (0..20).any(|_| { std::thread::sleep(std::time::Duration::from_millis(100)); child.try_wait().unwrap().is_some() });
        let _ = child.kill();
        assert_eq!(found.iter().map(|l| (l.tab.as_str(), l.names.join(","), l.ports.clone())).collect::<Vec<_>>(), [("tab-1", "devserver".to_string(), vec![port])]);
        assert!(others.is_empty() && open.is_empty());
        assert!(ended && find().is_empty());
    }
}
