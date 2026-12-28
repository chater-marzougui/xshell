export type ThemeKind = "dark" | "light";
type Ansi = "red" | "green" | "yellow" | "blue" | "magenta" | "cyan";
// Few enough colors to edit by hand; everything else in the app is made from them.
export interface Theme extends Record<Ansi, string> { id: string; name: string; kind: ThemeKind; background: string; foreground: string; accent: string }
