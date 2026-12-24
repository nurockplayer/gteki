import { strings } from "../i18n.ts";

/** Whether the site now serves a page with other entry scripts than the ones this tab was opened with. */
async function buildReplaced(): Promise<boolean> {
  try {
    const response = await fetch(location.href, { cache: "no-store" });
    if (!response.ok) return false;
    const html = await response.text();
    return [...document.querySelectorAll('script[type="module"][src]')].some(script => !html.includes(script.getAttribute("src")!));
  } catch {
    return false; // Offline: the caller's own message stands.
  }
}

function showNotice(reload: () => void): void {
  const t = strings(document.documentElement.lang === "en" ? "en" : "ja").staleBuild;
  document.querySelector(".stale-build")?.remove();
  // The caller has already said that its part could not be opened; this message replaces that one.
  document.querySelector(".toast.show")?.classList.remove("show");
  const notice = document.createElement("div");
  notice.className = "stale-build";
  notice.setAttribute("role", "alert");
  notice.popover = "manual";
  const text = document.createElement("span");
  text.textContent = t.message;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "stale-build-reload";
  button.textContent = t.reload;
  button.addEventListener("click", reload);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", t.close);
  close.addEventListener("click", () => notice.remove());
  notice.append(text, button, close);
  // Everything outside an open modal is inert, so the notice goes inside it, in the top layer either way.
  ([...document.querySelectorAll("dialog:modal")].at(-1) ?? document.body).append(notice);
  notice.showPopover();
}

/**
 * Every on-demand import() of a build goes through Vite's helper, which announces a failed one as `vite:preloadError`
 * on window. A deploy removes the old build's files, so ask whether this tab's build is still the one being served and,
 * if not, offer a reload (#2360). Nothing reloads until the visitor presses the button.
 */
export function watchStaleBuild(reload: () => void = () => location.reload()): () => void {
  const onError = () => void buildReplaced().then(replaced => { if (replaced) showNotice(reload); });
  window.addEventListener("vite:preloadError", onError);
  return () => window.removeEventListener("vite:preloadError", onError);
}
