/**
 * A log for taps that do nothing. On iPhone the grade buttons have sometimes
 * stopped answering taps after a while of practice, and it has not been seen
 * on a computer. So the app keeps the last few dozen taps and grade steps in
 * memory (the trail), and when something goes wrong it saves a problem: what
 * went wrong, plus the trail that led to it. Problems stay on the device, in
 * localStorage, and the You tab can copy them out.
 */
import { metronome } from "./metronome";

const KEY = "tradTrainer:problems";
const TRAIL_SIZE = 60;
const MAX_PROBLEMS = 20;

export interface Problem {
  at: string;
  kind: string;
  detail: string;
  /** The state of the page when it happened. */
  state: string;
  trail: string[];
}

const trail: string[] = [];
const startedAt = Date.now();
let installed = false;

/** Add a line to the in-memory trail. Cheap: nothing is saved until a problem. */
export function note(line: string) {
  trail.push(`${((Date.now() - startedAt) / 1000).toFixed(1)}s ${line}`);
  if (trail.length > TRAIL_SIZE) trail.shift();
}

export function describe(el: Element | null | undefined): string {
  if (!el) return "none";
  const h = el as HTMLElement;
  const cls = typeof h.className === "string" && h.className ? "." + h.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
  const name = h.dataset?.tap ? `[${h.dataset.tap}]` : "";
  const off = (h as HTMLButtonElement).disabled ? "[disabled]" : "";
  return `${el.tagName.toLowerCase()}${cls}${name}${off}`;
}

function pageState(): string {
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone ?? matchMedia("(display-mode: standalone)").matches;
  return [
    `visibility=${document.visibilityState}`,
    `focus=${describe(document.activeElement)}`,
    `metronome=${metronome.running ? "running" : "stopped"}`,
    `standalone=${standalone}`,
    `ua=${navigator.userAgent}`,
  ].join(" ");
}

export function loadProblems(): Problem[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Problem[]) : [];
  } catch {
    return [];
  }
}

/** Save a problem with the trail that led to it. Never throws. */
export function reportProblem(kind: string, detail: string) {
  note(`PROBLEM ${kind}: ${detail}`);
  try {
    const problem: Problem = { at: new Date().toISOString(), kind, detail, state: pageState(), trail: [...trail] };
    const all = [...loadProblems(), problem].slice(-MAX_PROBLEMS);
    localStorage.setItem(KEY, JSON.stringify(all));
    window.dispatchEvent(new Event(KEY));
  } catch {
    /* the log must never break the app */
  }
}

export function clearProblems() {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(KEY));
  } catch {
    /* ignore */
  }
}

export const PROBLEMS_EVENT = KEY;

/** All problems as plain text, to paste into a bug report. */
export function problemsText(problems: Problem[] = loadProblems()): string {
  return problems
    .map((p) => [`## ${p.at} ${p.kind}`, p.detail, p.state, ...p.trail].join("\n"))
    .join("\n\n");
}

/**
 * Record every tap on the page into the trail, and save uncaught errors as
 * problems. Listens in the capture phase, passively: it sees taps before the
 * app does and cannot block them.
 */
export function installTapTrail() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  for (const type of ["pointerdown", "pointerup", "pointercancel", "touchcancel", "click"]) {
    document.addEventListener(
      type,
      (e) => {
        const p = (e as TouchEvent).changedTouches?.[0] ?? (e as PointerEvent);
        const x = Math.round(p.clientX ?? -1);
        const y = Math.round(p.clientY ?? -1);
        const target = (e.target as Element | null)?.closest?.("button") ?? (e.target as Element | null);
        const top = x >= 0 ? document.elementFromPoint(x, y) : null;
        const covered = top && target && !target.contains(top) ? ` under=${describe(top)}` : "";
        note(`${type} ${x},${y} ${describe(target)}${covered}`);
      },
      { capture: true, passive: true },
    );
  }
  document.addEventListener("visibilitychange", () => note(`visibility ${document.visibilityState}`));
  window.addEventListener("error", (e) => reportProblem("error", String(e.message)));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string } | undefined;
    reportProblem("unhandled-rejection", r?.message ?? JSON.stringify(r));
  });
}
