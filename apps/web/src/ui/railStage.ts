/** One hidden landing per ride. Never destroy its GPU resources during a pending submit. */
export function prepareRailStage(steps: {
  load(): Promise<void>;
  walk(): Promise<void>;
  draw(): Promise<void>;
  dispose(): void;
}) {
  let cancelled = false, taken = false, released = false;
  const release = () => {
    if (!taken && !released) {
      released = true;
      steps.dispose();
    }
  };
  const ready = (async () => {
    await steps.load();
    if (!cancelled) await steps.walk();
    if (!cancelled) await steps.draw();
    return !cancelled;
  })().catch(error => {
    if (!cancelled) console.warn("[gteki] destination preparation failed", error);
    release();
    return false;
  });
  return {
    cancel() {
      cancelled = true;
      void ready.then(release);
    },
    async take() {
      if (!await ready || cancelled || taken) return false;
      taken = true;
      return true;
    },
  };
}
