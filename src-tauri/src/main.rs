#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = xshell_lib::team_command() { std::process::exit(code); }
    if let Some(code) = xshell_lib::show_command() { std::process::exit(code); }
    xshell_lib::wait_for_previous();
    xshell_lib::run()
}
