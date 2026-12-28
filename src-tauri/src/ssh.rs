// Hosts from the user's SSH config, for the "SSH" list in the new-tab menu.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct SshHost { name: String, address: String }

// OpenSSH reads at most this many levels of Include.
const MAX_DEPTH: usize = 16;

#[derive(Default)]
struct Block { names: Vec<String>, host_name: String, user: String }

impl Block {
    fn finish(self, found: &mut Vec<SshHost>) {
        let address = match (self.user.as_str(), self.host_name.as_str()) {
            (_, "") => String::new(),
            ("", host) => host.to_string(),
            (user, host) => format!("{user}@{host}"),
        };
        for name in self.names {
            // The first block wins, as in ssh.
            if !found.iter().any(|h| h.name == name) { found.push(SshHost { name, address: address.clone() }); }
        }
    }
}

// The name is typed into a shell. Patterns such as `*.dev` are no hosts to connect to.
fn usable(name: &str) -> bool {
    !name.starts_with('-') && name.chars().all(|c| c.is_alphanumeric() || "._-@:+".contains(c))
}

fn words(text: &str) -> Vec<String> {
    text.split_whitespace().map(|w| w.trim_matches('"').to_string()).filter(|w| !w.is_empty()).collect()
}

// Files of an Include. Wildcards work in the file name only.
fn included(home: &Path, pattern: &str) -> Vec<PathBuf> {
    let path = match pattern.strip_prefix("~/") { Some(rest) => home.join(rest), None => home.join(".ssh").join(pattern) };
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !name.contains(['*', '?']) { return vec![path]; }
    let Ok(matcher) = regex::Regex::new(&format!("^{}$", regex::escape(&name).replace("\\*", ".*").replace("\\?", "."))) else { return vec![] };
    let mut files: Vec<PathBuf> = path.parent().and_then(|dir| std::fs::read_dir(dir).ok()).into_iter().flatten().flatten()
        .filter(|e| matcher.is_match(&e.file_name().to_string_lossy())).map(|e| e.path()).collect();
    files.sort();
    files
}

fn read(home: &Path, file: &Path, depth: usize, found: &mut Vec<SshHost>) {
    let Ok(text) = std::fs::read(file) else { return };
    let mut block = Block::default();
    for line in String::from_utf8_lossy(&text).lines() {
        let line = line.trim();
        let Some(split) = line.find(|c: char| c.is_whitespace() || c == '=') else { continue };
        let value = line[split..].trim_start_matches(|c: char| c.is_whitespace() || c == '=');
        match line[..split].to_lowercase().as_str() {
            "host" => {
                std::mem::take(&mut block).finish(found);
                block.names = words(value).into_iter().filter(|n| usable(n)).collect();
            }
            "match" => std::mem::take(&mut block).finish(found),
            "hostname" if block.host_name.is_empty() => block.host_name = value.trim_matches('"').to_string(),
            "user" if block.user.is_empty() => block.user = value.trim_matches('"').to_string(),
            "include" if depth < MAX_DEPTH => for file in words(value).iter().flat_map(|p| included(home, p)) { read(home, &file, depth + 1, found); },
            _ => {}
        }
    }
    block.finish(found);
}

fn hosts(home: &Path) -> Vec<SshHost> {
    let mut found = vec![];
    read(home, &home.join(".ssh").join("config"), 0, &mut found);
    found
}

#[tauri::command(async)]
pub fn list_ssh_hosts() -> Vec<SshHost> { dirs::home_dir().map(|h| hosts(&h)).unwrap_or_default() }

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn hosts_of(files: &[(&str, &str)]) -> Vec<(String, String)> {
        let home = tempfile::tempdir().unwrap();
        for (name, text) in files {
            let path = home.path().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        hosts(home.path()).into_iter().map(|h| (h.name, h.address)).collect()
    }
    fn pair(name: &str, address: &str) -> (String, String) { (name.into(), address.into()) }

    #[test]
    fn lists_hosts_with_their_address() {
        assert_eq!(hosts_of(&[(".ssh/config", "# mine\nHost web\n    HostName 10.0.0.1\r\n    User deploy\n\nhost=\"db\"\n  hostname = db.example.com\nHost bare\n")]),
            [pair("web", "deploy@10.0.0.1"), pair("db", "db.example.com"), pair("bare", "")]);
    }

    #[test]
    fn patterns_are_not_hosts() {
        assert_eq!(hosts_of(&[(".ssh/config", "Host *\n User x\nHost a b !c *.dev d?\n HostName h\nMatch host a\n User y\nHost a\n HostName other\n")]),
            [pair("a", "h"), pair("b", "h")]);
    }

    #[test]
    fn included_files_count_too() {
        assert_eq!(hosts_of(&[
            (".ssh/config", "Include conf.d/*.conf ~/more missing\nInclude config\nHost last\n"),
            (".ssh/conf.d/b.conf", "Host two\n"), (".ssh/conf.d/a.conf", "Host one\n"), (".ssh/conf.d/old.bak", "Host no\n"),
            ("more", "Host three\n"),
        ]).into_iter().map(|h| h.0).collect::<Vec<_>>(), ["one", "two", "three", "last"]);
    }

    #[test]
    fn names_a_shell_or_ssh_would_misread_are_left_out() {
        assert!(hosts_of(&[(".ssh/config", "Host -oProxyCommand=calc a;calc $(calc) a&b\n")]).is_empty());
    }

    #[test]
    fn no_config_no_hosts() { assert!(hosts_of(&[]).is_empty()); }
}
