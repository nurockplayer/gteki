import { takesWalkKey } from "../explorer/inputGuard.ts";

export function mountCatActionsHud(host: HTMLElement, search: string, actions: {
  onMeow(): void;
  onSit(seated: boolean): void;
}) {
  if (new URLSearchParams(search).get("next") !== "1") return null;

  const element = document.createElement("div");
  element.className = "cat-verbs cat-actions";
  element.hidden = true;
  const events = new AbortController();
  const { signal } = events;
  let seated = false, toggle = false;
  const shift = new Set<string>();
  let bubble: HTMLElement | undefined;
  let timer: number | undefined;

  function button(verb: string, shortcut: string, en: string, ja: string, click: () => void) {
    const control = document.createElement("button");
    control.type = "button";
    control.dataset.verb = verb;
    control.title = shortcut;
    control.setAttribute("aria-keyshortcuts", shortcut);
    for (const [lang, text] of [["en", en], ["ja", ja]] as const) {
      const label = document.createElement("span");
      label.className = "cat-verb-short";
      label.lang = lang;
      label.textContent = text;
      control.append(label);
    }
    control.addEventListener("click", (event) => {
      if (event.detail > 0) control.blur();
      click();
    }, { signal });
    element.append(control);
    return control;
  }

  function clearBubble() {
    window.clearTimeout(timer);
    bubble?.remove();
    bubble = undefined;
  }
  const meow = () => {
    if (element.hidden) return;
    actions.onMeow();
    clearBubble();
    bubble = document.createElement("div");
    bubble.className = "cat-meow-bubble";
    bubble.hidden = true;
    bubble.textContent = document.documentElement.lang.startsWith("en") ? "Meow♪" : "にゃー♪";
    host.append(bubble);
    timer = window.setTimeout(clearBubble, 1600);
  };
  const sit = (value: boolean) => {
    if (value === seated) return;
    seated = value;
    loaf.setAttribute("aria-pressed", String(seated));
    actions.onSit(seated);
  };
  const zoomFeedback = () => dash.setAttribute("aria-pressed", String(toggle || shift.size > 0));
  button("meow", "M", "🐾 Meow", "🐾 にゃー", meow);
  const loaf = button("loaf", "C", "🐱 Loaf", "🐱 すわる", () => sit(!seated));
  const dash = button("zoomies", "Shift", "⚡ Dash", "⚡ ダッシュ", () => { toggle = !toggle; zoomFeedback(); });
  loaf.setAttribute("aria-pressed", "false");
  zoomFeedback();
  host.append(element);

  window.addEventListener("keydown", (event) => {
    if (element.hidden || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!takesWalkKey(event.target as HTMLElement | null, event.code) && !element.contains(event.target as Node)) return;
    if (event.code === "KeyM") meow();
    if (event.code === "KeyC") sit(!seated);
    if (!dash.disabled && (event.code === "ShiftLeft" || event.code === "ShiftRight")) {
      shift.add(event.code);
      zoomFeedback();
    }
  }, { signal });
  window.addEventListener("keyup", (event) => {
    if (shift.delete(event.code)) zoomFeedback();
  }, { signal });
  window.addEventListener("blur", () => { shift.clear(); zoomFeedback(); }, { signal });

  return {
    element, meow,
    get seated() { return seated; },
    get zooming() { return toggle || shift.size > 0; },
    setActive(active: boolean, canZoom: boolean) {
      if (element.hidden === !active && dash.disabled === !canZoom) return;
      element.hidden = !active;
      dash.disabled = !canZoom;
      if (!active) { sit(false); clearBubble(); }
      if (!canZoom) { shift.clear(); toggle = false; zoomFeedback(); }
    },
    walk() { sit(false); },
    positionBubble(x: number, y: number, visible: boolean) {
      if (!bubble) return;
      bubble.hidden = !visible;
      bubble.style.left = `${x}px`;
      bubble.style.top = `${y}px`;
    },
    dispose() {
      events.abort();
      clearBubble();
      element.remove();
    },
  };
}
