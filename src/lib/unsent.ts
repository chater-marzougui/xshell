// Whether a terminal's program has text that the user typed but did not send. No agent tells, so it
// is followed from the keys. When unsure it says yes: a prompt then waits rather than mixing with
// what the user writes.

const KEYS = new RegExp([
  "\\x1b\\[200~([\\s\\S]*?)\\x1b\\[201~", // 1: pasted
  "\\x1b\\[M[\\s\\S]{3}", // mouse
  "\\x1b(?:\\]|P)[\\s\\S]*?(?:\\x07|\\x1b\\\\)", // the terminal's own answers
  "(\\x1b\\[13;\\d+u|\\x1b\\r|\\n)", // 2: a new line in the prompt
  "(\\x1b(?:\\[|O)[AB]|[\\x12\\x19])", // 3: brings up earlier text: Up, Down, Ctrl+R, Ctrl+Y
  "(\\x1b(?:\\[|O)[CDHF]|\\x1b\\[[\\d;]+[CDHF])", // 4: moves in the text
  "\\x1b(?:\\[|O)[<>=?\\d;]*[ -/]*[@-~]", // other keys and answers
  "([\\r\\x03])", // 5: sent, or cleared
  "([\\x7f\\b])", // 6: erased
  "[\\x00-\\x1f]",
].join("|"), "gu");

export class Unsent {
  private count = 0;
  private last = "";
  private sure = true; // `count` is what Backspace would have to erase
  get any(): boolean { return this.count > 0; }

  // `answering`: the program asks something, and keys choose an answer.
  typed(data: string, answering = false): void {
    if (answering) return;
    let at = 0;
    const text = (piece: string) => { if (piece) { this.count += [...piece].length; this.last = piece.slice(-1); } };
    for (const m of data.matchAll(KEYS)) {
      text(data.slice(at, m.index));
      at = m.index + m[0].length;
      const [, pasted, newLine, recalled, moved, done, erased] = m;
      if (pasted !== undefined) text(pasted);
      else if (newLine || (done === "\r" && this.last === "\\")) { this.count++; this.last = ""; } // agents take \ and Enter for a new line
      else if (recalled) { this.count++; this.sure = false; }
      else if (moved) this.sure = false;
      else if (done) { this.count = 0; this.sure = true; this.last = ""; }
      else if (erased) { this.last = ""; if (this.sure && this.count) this.count--; }
    }
    text(data.slice(at));
    if (!this.count) this.sure = true;
  }
}
