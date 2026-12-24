export function bindStoreLook(
  canvas: HTMLCanvasElement, turn: (dx: number, dy: number) => void, zoomBy: (factor: number) => void,
  onDrag: (active: boolean) => void, reset: () => void, stepPixels: () => number,
): () => void {
  // Look around: drag (mouse, pen, one finger), pinch or wheel to zoom, arrow keys and +/- when focused.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const spread = () => { const [a, b] = [...pointers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    onDrag(true); pinch = spread();
    canvas.style.cursor = "grabbing";
  };
  const onMove = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    prev.x = e.clientX; prev.y = e.clientY;
    if (pointers.size >= 2) {
      const s = spread();
      if (pinch > 0 && s > 0) zoomBy(pinch / s);
      pinch = s;
      return;
    }
    turn(dx, dy);
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    canvas.releasePointerCapture?.(e.pointerId);
    pinch = spread();
    if (!pointers.size) { onDrag(false); canvas.style.cursor = "grab"; }
  };
  const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012))); };
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const px = stepPixels();
    switch (e.key) {
      case "ArrowLeft": turn(px, 0); break;
      case "ArrowRight": turn(-px, 0); break;
      case "ArrowUp": turn(0, px); break;
      case "ArrowDown": turn(0, -px); break;
      case "+": case "=": zoomBy(0.88); break;
      case "-": case "_": zoomBy(1 / 0.88); break;
      case "Home": reset(); break;
      default: return;
    }
    e.preventDefault();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKey);
  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("keydown", onKey);
  };
}
