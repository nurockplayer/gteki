import type { ClosestLike } from "../explorer/inputGuard.ts";
import type { Lang } from "../i18n.ts";

const tokyoDate = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Tokyo" });

export function photoModeEnabled(params: URLSearchParams): boolean {
  return params.get("next") === "1";
}

export function computePolaroidLayout(srcWidth: number, srcHeight: number) {
  const border = Math.max(1, Math.round(Math.min(srcWidth, srcHeight) * 0.045));
  const captionHeight = border * 3;
  return {
    width: srcWidth + border * 2,
    height: srcHeight + border + captionHeight,
    photoWidth: srcWidth,
    photoHeight: srcHeight,
    border,
    captionHeight,
  };
}

function postcardStation(stationKey: string) {
  switch (stationKey) {
    case "shinjuku": return { ja: "新宿駅", en: "Shinjuku Station", slug: stationKey };
    case "ikebukuro": return { ja: "池袋駅", en: "Ikebukuro Station", slug: stationKey };
    default: return { ja: "東京の駅", en: "Tokyo Rail Postcard", slug: "tokyo" };
  }
}

function dateStamp(date: Date): string {
  return tokyoDate.format(date).replaceAll("-", ".");
}

export function formatPostcardCaption(stationKey: string, lang: Lang, date: Date) {
  const { ja, en } = postcardStation(stationKey);
  return { title: lang === "ja" ? `${ja} · ${en}` : `${en} · ${ja}`, dateStamp: dateStamp(date) };
}

export function postcardFilename(stationKey: string, date: Date): string {
  return `gteki-${postcardStation(stationKey).slug}-${dateStamp(date).replaceAll(".", "")}.png`;
}

export function shouldHandlePhotoShortcut(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey"> & { target: unknown },
): boolean {
  return (event.key.toLowerCase() === "p" || event.key === "Escape") &&
    !event.ctrlKey && !event.metaKey && !event.altKey &&
    !(event.target as ClosestLike | null)?.closest?.("input, textarea, select, [contenteditable]");
}

export function composePolaroidDataUrl(sourceCanvas: HTMLCanvasElement, caption: string, date: Date): string | null {
  if (!sourceCanvas.width || !sourceCanvas.height) return null;
  const layout = computePolaroidLayout(sourceCanvas.width, sourceCanvas.height);
  const card = document.createElement("canvas");
  card.width = layout.width;
  card.height = layout.height;
  const ctx = card.getContext("2d");
  if (!ctx) return null;

  const { border, photoWidth, photoHeight, captionHeight } = layout;
  const stripTop = border + photoHeight;
  try {
    ctx.fillStyle = "#fffdf9";
    ctx.fillRect(0, 0, card.width, card.height);
    ctx.drawImage(sourceCanvas, border, border);
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#272d34";
    ctx.font = `600 ${Math.round(border * 0.95)}px system-ui, sans-serif`;
    ctx.fillText(caption, border, stripTop + captionHeight * 0.4, photoWidth - border * 2);
    ctx.fillStyle = "#62636b";
    ctx.font = `${Math.round(border * 0.65)}px ui-monospace, monospace`;
    ctx.fillText(dateStamp(date), border, stripTop + captionHeight * 0.73);
    ctx.globalAlpha = 0.38;
    ctx.textAlign = "right";
    ctx.font = `${border}px system-ui, sans-serif`;
    ctx.fillText("🐾", card.width - border, stripTop + captionHeight * 0.55);
    const png = card.toDataURL("image/png");
    return png === "data:," ? null : png;
  } catch (error) {
    if (error instanceof DOMException && (error.name === "SecurityError" || error.name === "InvalidStateError")) return null;
    throw error;
  }
}

export function mountPhotoMode(
  root: HTMLElement,
  captureCanvas: () => HTMLCanvasElement | null,
  station: () => { key: string; lang: Lang },
): void {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "photo-trigger";
  trigger.textContent = "📷";
  trigger.setAttribute("aria-label", "写真モード / Photo Mode (P)");
  trigger.setAttribute("aria-keyshortcuts", "P");

  const bar = document.createElement("div");
  bar.className = "photo-bar";
  bar.innerHTML = `
    <span class="photo-status" role="status"></span>
    <button type="button" class="primary">📸 撮影 / Snap</button>
    <button type="button">✕ 戻る / Exit</button>
  `;
  const snap = bar.querySelector<HTMLButtonElement>(".primary")!;
  const leave = bar.querySelector("button:last-child")!;
  const status = bar.querySelector(".photo-status")!;

  const preview = document.createElement("dialog");
  preview.className = "photo-preview";
  preview.setAttribute("aria-label", "ポストカード / Postcard");
  preview.innerHTML = `
    <img alt="">
    <div class="photo-preview-actions">
      <a download>保存 / Download</a>
      <button type="button">撮り直す / Retake</button>
    </div>
  `;
  const image = preview.querySelector("img")!;
  const download = preview.querySelector("a")!;
  const retake = preview.querySelector("button")!;

  function clearPreview(): void {
    preview.close();
    image.removeAttribute("src");
    download.removeAttribute("href");
  }

  function exit(): void {
    clearPreview();
    root.classList.remove("photo-mode");
    status.textContent = "";
    trigger.focus();
  }

  function enter(): void {
    root.classList.add("photo-mode");
    snap.focus();
  }

  trigger.addEventListener("click", enter);
  leave.addEventListener("click", exit);
  retake.addEventListener("click", () => {
    clearPreview();
    snap.focus();
  });
  preview.addEventListener("cancel", (event) => {
    event.preventDefault();
    exit();
  });
  snap.addEventListener("click", () => {
    const date = new Date();
    const { key, lang } = station();
    const caption = formatPostcardCaption(key, lang, date);
    const canvas = captureCanvas();
    const png = canvas && composePolaroidDataUrl(canvas, caption.title, date);
    status.textContent = png ? "" : "撮影できませんでした / Capture unavailable";
    if (!png) return;
    image.src = png;
    image.alt = `${caption.title} · ${caption.dateStamp}`;
    download.href = png;
    download.download = postcardFilename(key, date);
    preview.showModal();
  });

  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.isComposing || !shouldHandlePhotoShortcut(event)) return;
    if (event.key === "Escape") {
      if (!root.classList.contains("photo-mode")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      exit();
    } else if (trigger.getClientRects().length && !document.querySelector("dialog[open], [aria-modal=true]:not([hidden])")) {
      event.preventDefault();
      enter();
    }
  }, true);
  root.append(trigger, bar, preview);
}
