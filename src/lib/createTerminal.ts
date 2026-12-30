import { Terminal, type ITerminalInitOnlyOptions, type ITerminalOptions } from "@xterm/xterm";

// Ctrl+click (Cmd+click on macOS) opens links; a plain click stays free for selecting text.
export function openLinkOnModifier(openUrl: (url: string) => void) {
  return (ev: MouseEvent, url: string) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    openUrl(url);
  };
}

// Claude opens links on Ctrl+click too, and would open each one a second time. While the mouse is
// over a link of ours, such a click is not reported to the program.
export function linkClicks() {
  let over = false, held = false;
  return {
    hover: () => { over = true; },
    leave: () => { over = false; },
    // Whether what the terminal is about to send to the program is such a click.
    ours: (data: string): boolean => {
      const report = /^\x1b\[<(\d+);\d+;\d+([Mm])$/.exec(data);
      if (!report) return false;
      if (report[1] === "16" && report[2] === "M") held = over; // 16: left button with Ctrl
      const ours = held;
      if (report[2] === "m") held = false;
      return ours;
    },
  };
}
export type LinkClicks = ReturnType<typeof linkClicks>;

export function createTerminal(options: ITerminalOptions & ITerminalInitOnlyOptions, openUrl: (url: string) => void, links = linkClicks()): Terminal {
  // Without a linkHandler xterm asks with confirm() and then calls window.open(), which does
  // nothing in the webview. This covers OSC 8 links, including file:// ones; WebLinksAddon covers plain URLs.
  return new Terminal({ ...options, linkHandler: { allowNonHttpProtocols: true, activate: openLinkOnModifier(openUrl), hover: links.hover, leave: links.leave } });
}

// Calls back when the program in the terminal asks for the user's attention: the bell, or one of
// the desktop-notification sequences (OSC 9, 99, 777).
export function onAttention(term: Terminal, callback: () => void): void {
  term.onBell(callback);
  // OSC 9;<number> is ConEmu's namespace (progress, cwd, ...), not a notification.
  term.parser.registerOscHandler(9, data => { if (!/^\d+(;|$)/.test(data)) callback(); return true; });
  term.parser.registerOscHandler(99, data => { if (!/(^|:)p=(\?|close|alive)(:|$)/.test(data.split(";", 1)[0])) callback(); return true; });
  term.parser.registerOscHandler(777, data => { if (data.startsWith("notify")) callback(); return true; });
}
