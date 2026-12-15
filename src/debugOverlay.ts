// [DEBUG-tap] Temporary on-device tap log. Delete this file and its imports when done.
const lines: string[] = [];
let panel: HTMLDivElement | null = null;
const t0 = performance.now();

function desc(el: Element | null): string {
  if (!el) return "null";
  const h = el as HTMLElement;
  const cls = typeof h.className === "string" && h.className ? "." + h.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
  const txt = (h.innerText || "").trim().slice(0, 14).replace(/\s+/g, " ");
  const dis = (h as HTMLButtonElement).disabled ? "[disabled]" : "";
  return `${el.tagName.toLowerCase()}${cls}${dis}${txt ? ` "${txt}"` : ""}`;
}

export function dbg(msg: string) {
  const t = ((performance.now() - t0) / 1000).toFixed(1);
  lines.push(`${t} ${msg}`);
  if (lines.length > 14) lines.shift();
  if (panel) panel.textContent = lines.join("\n");
}

export function installDebugOverlay() {
  panel = document.createElement("div");
  panel.setAttribute("aria-hidden", "true");
  Object.assign(panel.style, {
    position: "fixed", top: "env(safe-area-inset-top)", left: "0", right: "0", zIndex: "2147483647",
    pointerEvents: "none", background: "rgba(0,0,0,0.75)", color: "#0f0", font: "10px/1.25 monospace",
    whiteSpace: "pre-wrap", padding: "4px", maxHeight: "40vh", overflow: "hidden",
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);
  (window as unknown as { __dbg: typeof dbg }).__dbg = dbg;
  const btn = (e: Event) => (e.target as Element | null)?.closest?.("button") ?? null;
  for (const type of ["touchstart", "touchend", "touchcancel", "pointerdown", "pointercancel", "click"]) {
    document.addEventListener(type, (e) => {
      const p = (e as TouchEvent).changedTouches?.[0] ?? (e as PointerEvent);
      const x = Math.round(p.clientX ?? -1), y = Math.round(p.clientY ?? -1);
      const top = x >= 0 ? document.elementFromPoint(x, y) : null;
      const b = btn(e);
      dbg(`${type}@${x},${y} tgt=${desc(b ?? (e.target as Element))}${top && top !== e.target ? ` top=${desc(top)}` : ""}${e.defaultPrevented ? " PREVENTED" : ""}`);
    }, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => dbg(`visibility=${document.visibilityState}`));
}
