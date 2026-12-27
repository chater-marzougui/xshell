// Holds something costly only while it can be seen. It is let go some time after hiding, so
// switching back and forth does not rebuild it each time.
export function whileVisible(on: () => void, off: () => void, delayMs: number) {
  let visible = false, enabled = true, held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hold = (want: boolean) => {
    clearTimeout(timer);
    if (want === held) return;
    held = want;
    (want ? on : off)();
  };
  return {
    shown(now: boolean) {
      visible = now;
      if (now) hold(enabled);
      else { clearTimeout(timer); timer = setTimeout(() => hold(false), delayMs); }
    },
    enable(now: boolean) {
      enabled = now;
      if (!now) hold(false);
      else if (visible) hold(true);
    },
    stop() { clearTimeout(timer); },
  };
}
