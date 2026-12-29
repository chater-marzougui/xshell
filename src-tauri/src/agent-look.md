---
name: xshell-look
description: Change how the xshell app looks when the user asks for it - icons, colors, names and background pictures of their projects, and the global theme, accent color, font and working animations. Use for requests such as "give my projects fitting icons", "make a sea theme for xshell" or "change the xshell font".
---

# Change the look of xshell

xshell is the desktop app that many terminals and agents run in. It applies changes from a file, live, and offers the user an Undo button.

Folder: `{DIR}`

1. Read `look.json` there: every project with its path and present look, the global look, and the themes, fonts and animations to choose from. If it is missing, xshell is not running or "Let agents change the look" is off in Settings → Appearance: tell the user.
2. Delete `result.json` if it is there.
3. Write `change.json` (UTF-8) with only what should change. Everything is optional; `null` means back to the default.
4. Wait up to 5 seconds for `result.json`: `{ "ok", "done", "problems" }`. Correct the problems and write a new `change.json` with only those. If no answer comes, the xshell window may be minimized: the change waits for it.

Change only what the user asked for. When you change many projects, look at what each one is (its README or package file) so that icons and colors fit, and make them easy to tell apart. Do not edit xshell's own settings file.

```json
{
  "projects": {
    "C:\\path\\of\\a project": {
      "name": "Shop",
      "icon": "🛒",
      "color": "#3498db",
      "opacity": 40,
      "background": { "picture": "C:\\full\\path\\bg.svg", "strength": 20 }
    },
    "*": { "opacity": 30 }
  },
  "global": {
    "theme": "night-owl",
    "followWindows": false, "lightTheme": "light-owl", "darkTheme": "night-owl",
    "accent": "#ff8800",
    "font": "fira-code",
    "animationsOff": ["pan"], "animationSpeed": 1,
    "projectLine": true, "projectStrength": 40,
    "terminalBackground": null, "fontSize": 14, "fontWeight": 400
  },
  "newThemes": [
    { "name": "Sea", "kind": "dark", "background": "#001122", "foreground": "#ddeeff", "accent": "#00aaff",
      "red": "#ff6b6b", "green": "#5fd38d", "yellow": "#ffd166", "blue": "#4dabf7", "magenta": "#d48cff", "cyan": "#3bc9db" }
  ],
  "newAnimations": [ { "file": "C:\\full\\path\\wave.json", "name": "Wave" } ]
}
```

## Projects

- The key is the project's path from `look.json`; `"*"` is every project. A project's own values win over `"*"`.
- `icon`: an emoji, 1 to 4 letters, or the full path of a picture (square looks best).
- `color`: of the icon and of the line on the project's tabs. `opacity`: 10 to 100; strong colors are tiring, so 25 to 50 is good.
- `background`: a picture over the project's terminals. `strength`: 5 to 60; 10 to 25 keeps text easy to read. Calm pictures with few details work best, about 1600 x 900. On a dark theme only parts lighter than the terminal show, on a light theme only darker ones.
- Pictures: PNG, JPG, WebP, GIF or SVG, at most 20 MB. You can write an SVG yourself; give it a `viewBox`. xshell keeps its own copy, so a temporary file is fine.

## Global

- `theme`, `lightTheme`, `darkTheme`, `font` and `animationsOff` take an id or a name from `look.json`, or the name of a theme in the same `newThemes`.
- `accent` replaces the accent color of any theme; use `null` for the theme's own.
- `projectLine`: the colored line on tabs. `projectStrength`: 10 to 100, for projects without an `opacity`.
- `terminalBackground`: a color, or `null` for the theme's. `fontSize` (8 to 32) is for new tabs. `fontWeight`: 100 to 700.
- A theme needs all the fields shown. Keep the contrast of `foreground` on `background` at 7:1 or more.

## Working animations

`newAnimations` takes a GIF, WebP, PNG (with `"frames"`: the number of pictures side by side) or a `.json` drawing, at most 2 MB. A drawing is drawn 18 pixels high, 9 rows look best:

```json
{ "colors": { "r": "#ff5555", "y": "#ffdd55" }, "frames": [["..r..", ".ryr.", "..r.."], [".r.r.", "..y..", ".r.r."]] }
```

Each letter is a color, `.` is empty. 1 to 24 frames of 1 to 32 rows and 1 to 64 columns, all of one size, 0.16 seconds each.
