<div align="center">

<img src="src/assets/logo.png" alt="xshell" width="120" />

# xshell

**A tiny IDE for your AI CLI agents.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?labelColor=1a1a1a)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-7aa2f7?labelColor=1a1a1a)](https://github.com/xshell-sh/xshell/releases/latest)
[![Latest Release](https://img.shields.io/github/v/release/chater-marzougui/xshell?labelColor=1a1a1a&color=e0af68)](https://github.com/xshell-sh/xshell/releases/latest)
[![Built with Tauri](https://img.shields.io/badge/Built_with-Tauri_2-FFC131?logo=tauri&labelColor=1a1a1a)](https://tauri.app/)
[![Built with Rust](https://img.shields.io/badge/Built_with-Rust-DEA584?logo=rust&labelColor=1a1a1a)](https://www.rust-lang.org/)

</div>

> **This is a personal fork** of [xshell-sh/xshell](https://github.com/xshell-sh/xshell), based on its version 1.5.0. It keeps everything the original does and adds the features under [Added in this fork](#added-in-this-fork). It is used every day on Windows; the additions have not been tried on macOS or Linux.

> Independent project. Not affiliated with, endorsed by, or a product of Anthropic, OpenAI, Anysphere, Google, or any other agent vendor. xshell reads the session files written by the official agent CLIs (`claude`, `codex`, `cursor-agent`, `opencode`, `agy`) and spawns them as subprocesses. All product names, logos, and brands are trademarks of their respective owners.

## Preview

<p align="center">
  <img src="docs/app-demo.png" alt="xshell running a Claude Code session — project tabs, sidebar, terminal, and git panel side by side" width="100%">
</p>

<p align="center">
  🌐 <a href="https://xshell.sh"><strong>xshell.sh</strong></a>
</p>

## Why this exists

Open terminal. `cd` somewhere. Type `claude` — or `codex`, or `agy`. Repeat for every project, every day.

xshell skips that. All your agents, all your projects, all your past sessions, all the costs — one screen, one click.

## How it works

xshell reads the session files each agent CLI writes to disk (`~/.claude/`, `~/.codex/`, and so on) and spawns the official CLI when you start or resume a session. No API proxy, no telemetry, no replacement implementation. If an agent CLI works on your machine, xshell works.

## What you see

Every project on your machine that any of your agents has touched. Every session, sorted by what you opened last. Cost and token usage per session, per project, per day — wherever the agent records it.

The data is all on your disk already. xshell just shows it in one place.

## Supported agents

xshell auto-detects whichever of these agent CLIs are installed and lists their projects and sessions — no setup needed. Only the agents you actually have show up in the UI.

| Agent | Binary | Sessions read from | Extras |
| --- | --- | --- | --- |
| **Claude Code** | `claude` | `~/.claude/projects` | Cost, context %, rate limits, context tree |
| **Codex** | `codex` | `~/.codex/sessions` | Tokens, context %, rate limits, context tree |
| **Cursor** | `cursor-agent` | `~/.cursor/chats` | Context tree |
| **opencode** | `opencode` | opencode's local database | Tokens, context %, context tree |
| **Antigravity** | `agy` | `~/.gemini/antigravity-cli` | Context tree |

More agents are on the way — the registry is built to grow.

## Features

### From the original xshell

**Projects and sessions**
- Sidebar with every project your agents have touched: add, group into folders, reorder, give them an icon, color and name.
- Resume any past session with one click. Sort sessions into folders.
- Quick actions (`Ctrl+K`): jump to a tab, start a chat or open a shell.

**Terminals**
- Real terminals ([xterm.js](https://xtermjs.org) and native PTYs) for agents and plain shells: PowerShell, cmd, Git Bash and others.
- Split view: drag a tab onto another, up to 8 panes in a group.
- Zoom per tab, paste images, GPU rendering, light and dark theme.

**Beside the terminal**
- File list of the project.
- Git panel: changed files, stage, unstage, discard, history, and switching branches.
- Context tree: skills, agents, plugins, MCP servers, hooks, slash commands, memories and `CLAUDE.md`.

**Numbers**
- Cost, tokens, context and rate limits, per session, per project and per day, where the agent records them.

### Added in this fork

**Files**
- **File viewer** beside the terminal, with tabs, highlighted code and find in file. It follows the file while an agent changes it.
- **Edit and save** (`Ctrl+E`, `Ctrl+S`). Line endings and encoding stay as they were. If an agent changes the same file, you choose which version to keep. Nothing with unsaved text closes without asking.
- **Rendered or source** (`Ctrl+Shift+V`) for Markdown, HTML, SVG, CSV, Mermaid and Jupyter notebooks. PDFs open too. Scripts in previews are off.
- **Find files** by name (`Ctrl+Shift+P`) and **search text** (`Ctrl+Shift+F`) with match case, whole word, regular expressions, and files to include or leave out. Files in `.gitignore` are skipped unless you ask for them.
- **Open in an editor**: VS Code, Cursor, Windsurf or VSCodium, at the same line.

**Working with agents**
- **Add to the prompt** (`Ctrl+L`): a file, or only the selected lines. Or drag files into the terminal.
- **Clickable paths and links** in the terminal, with `Ctrl+click`.
- **Files agents make for you open beside the terminal**: Markdown, web pages, PDFs, pictures. Agents do it with the command `xshell-show <file>`, which works in plain shells too. Web pages with scripts open in the browser. Claude Code is told about the command when it starts, Codex and opencode through a skill in `~/.agents/skills`. Turn it off in Settings.
- **Search past chats** by what was said in them.
- **Sketch pad** (`Ctrl+Shift+D`): draw, or draw on an image, and hand it to the agent. Agents can draw back.
- **Tab groups**: right-click a tab to put it in a group with a name and a color. Click the name to fold the group; it then shows how many tabs it has and whether one needs you. Drag tabs in and out, or the whole group by its name.
- **Teams**: a tab group for work on several projects. Choose **New team…** in the menu next to **+**, then the projects and the chat each one goes on with. A panel shows what every agent does and last said, and you can write to any of them from there. A message is held back while you have unsent text in that tab.
- **Orchestrator**: a Claude Code or opencode chat of the team that hands out work. Choose it in **New team…**, with **Add** in the panel of a team you have, or with **Make orchestrator** in the right-click menu of a tab in a group. It lists the agents, sends them prompts, reads their answers and starts new conversations with the command `xshell-team`, and their answers come back to it as messages. Prompts are sent straight away or after your OK, wait while an agent works or you have unsent text there, and **Pause** holds everything. Only you answer permission questions, and you can still write to every agent yourself.
- **Team messages**: a small picture in the panel shows who talked to whom, in both directions and with you in it. Click it to read all messages in place of the terminal.
- **Handover**: lets an orchestrator take over work that exists already. Press **Hand over** in the team panel, say what exists and tick the older chats it may ask. It asks them, writes what it learned to `.agents/team-notes-<team>.md` in its own folder, with the source of each point, and hands out no work until you have checked the notes and pressed **Take over**. Older Claude Code and opencode chats are reopened in plan mode, and the panel warns when a project's changed files are not the same as before.
- **Live status** on each tab for Claude Code, Codex and opencode, with pixel animations while they work: flame, pan, potion, rocket, hammer, cup, Kamehameha, Rasengan and bars.
- **Windows notifications** when an agent finishes or needs you, with the start of its answer or question (Claude Code, Codex and opencode; questions only for Claude Code), and a **number on the taskbar icon**.
- **Idle agents sleep** to save memory. After an hour without work, an agent in a tab you are not looking at is ended, with its helper programs, and the tab shows a moon. Open the tab and the chat goes on. Agents that work, ask something, have unsent text, lead a team, planned work for later or still run a command stay awake. Choose the time, how many recent tabs stay awake and whether pinned tabs sleep in **Settings → Behavior**, or right-click a tab for **Sleep now** and **Always keep awake**.
- **The PC stays awake** while an agent works, and xshell **asks before closing**.

**Git**
- **Review changes piece by piece**: stage a single change, or add its lines to the prompt.
- **Commit, push and pull** from the panel. An agent can write the commit message.
- **"New commits, pull?"** when the remote has something new. Your uncommitted work is kept.
- **Several repositories** in one project folder.

**Updates (Windows)**
- **Settings → About → Install and restart** downloads the new version from this fork's releases, checks it against GitHub's checksum, and opens it with your tabs. The version before stays beside it as `xshell-previous.exe`. Where xshell may not write to its folder, as after the `.msi`, it opens the download page.

**Tabs and shells**
- **Run buttons** for each project: your own commands, and the scripts in `package.json`.
- **Rename and pin tabs.** Pinned tabs open again after a restart.
- **`Ctrl+Tab`** goes through the tabs in order, **`Alt+1` to `Alt+9`** go straight to one.
- **Connect with SSH** to the hosts in your `~/.ssh/config`.
- **Find in the terminal** (`F3`).
- **Leftover programs**: when a closed tab leaves a dev server running, xshell asks whether to stop it.
- **Change the shortcuts** in Settings → Shortcuts.

**Look**
- **15 color themes**: Dracula, Catppuccin, Tokyo Night, Nord, Gruvbox, Solarized, One Dark, Rosé Pine, Night Owl and more. Each colors the app, the terminal and the code.
- **Accent color**, and **follow Windows** between a light and a dark theme.
- **Make your own theme** with a live preview, and share it as a file.
- **Fonts** for terminals and code: 8 come with the app.
- **A background picture per project**, behind its terminals.
- **Project color on tabs**, so tabs of one project are easy to spot.
- **Working animations**: choose which ones play and how fast, or [add your own](#your-own-animation).
- **Let agents do it**: turn it on in Settings → Appearance, then ask in any chat: "give my projects fitting icons and colors" or "make me a sea theme". It can change all your projects, themes, colors, fonts and animations, and nothing else. You can undo it.

**Fixes and speed**
- Much less memory with many tabs open, and long chats load only what is new.
- Starts faster with many past chats, and checks less while the window is minimized (ideas from DinkoAbdic's work on the original).
- A tab shows when its program ended, and with which code.
- Safer opening of links, git paths with spaces and accents, titles of newer Codex sessions, and many smaller fixes.

Most additions can be turned off in Settings. Not every agent reports everything: Cursor and Antigravity have no live status, for example.

## Shortcuts

All of these except `Alt+1` to `Alt+9` can be changed or turned off.

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Quick actions |
| `Ctrl+Tab`, `Ctrl+Shift+Tab` | Next tab, previous tab |
| `Alt+1` to `Alt+9` | Go to a tab |
| `Ctrl+Shift+P` | Find files (`Ctrl+P` outside the terminal) |
| `Ctrl+Shift+F` | Search text |
| `Ctrl+Shift+D` | Open a sketch |
| `Ctrl+F` | Find in file |
| `F3` | Find in terminal |
| `Ctrl+L` | Add to the prompt |
| `Ctrl+E`, `Ctrl+S` | Edit the open file, save it |
| `Ctrl+Shift+V` | Switch between rendered and source |

## Your own animation

Settings → Appearance → Working animations → Add your own takes a GIF, a WebP, a PNG (one picture, or several side by side) or a `.json` drawing, up to 2 MB. It is drawn 18 pixels high and up to 40 wide.

A `.json` drawing is easy for an agent to make. Give it this example:

```json
{
  "colors": { "r": "#ff5555", "y": "#ffdd55" },
  "frames": [
    ["..r..", ".ryr.", "..r.."],
    [".r.r.", "..y..", ".r.r."]
  ]
}
```

- Each letter in `colors` is one color, written `#rgb` or `#rrggbb`. A `.` is an empty pixel.
- 1 to 24 frames, each 1 to 32 rows high and 1 to 64 pixels wide. All frames have the same size.
- 9 rows look best, like the built-in ones. A frame lasts 0.16 seconds.

## Install

**This fork**: download it from the [releases](https://github.com/chater-marzougui/xshell/releases/latest). Windows and Linux files are there, and only the Windows one is in daily use. A macOS file is not ready yet. It is not code-signed, so Windows shows a warning (*More info → Run anyway*), and it takes the place of an installed original xshell.

Or build it yourself with [Node.js](https://nodejs.org/), [Rust](https://rustup.rs/) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/):

```powershell
git clone https://github.com/chater-marzougui/xshell.git
cd xshell
npm install
npm run personal:build
```

The program is then `src-tauri/target/release/xshell-personal.exe` on Windows. The first build takes some minutes, later ones about one. It is never updated by the original, which can't replace it.

**The original**, without the additions, is on [xshell.sh](https://xshell.sh) and in its [releases](https://github.com/xshell-sh/xshell/releases/latest).

At least one [supported agent CLI](#supported-agents) must be installed and on `PATH`.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the development setup and project structure.

## License

[MIT](./LICENSE) © 2026 xshell Contributors

xshell is independent software. It reads the session files written by the official agent CLIs and runs them as subprocesses. All product names, logos, and brands are trademarks of their respective owners.
