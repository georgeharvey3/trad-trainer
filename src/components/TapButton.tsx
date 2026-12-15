import { useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes, type PointerEvent } from "react";
import { note, reportProblem } from "../lib/tapLog";

/** A finger may drift this far between press and lift and still count as a tap. */
const SLOP_PX = 30;
/** A press that has done nothing after this long is logged as a problem. */
const WATCH_MS = 1500;
/** After a tap fires on lift, the browser's own click follows: ignore clicks for this long. */
const GHOST_MS = 700;

let ghostUntil = 0;
let ghostGuard = false;

/**
 * A tap fired on lift has already done its work, and the screen may have
 * changed under the finger. The click that iOS sends after it would then land
 * on whatever is there now. Swallow every click for a moment after a lift.
 */
function installGhostGuard() {
  if (ghostGuard) return;
  ghostGuard = true;
  document.addEventListener(
    "click",
    (e) => {
      // detail 0 is a keyboard or pedal "click", never a ghost.
      if (Date.now() < ghostUntil && e.detail !== 0) {
        e.stopPropagation();
        e.preventDefault();
        note("ghost click swallowed");
      }
    },
    { capture: true },
  );
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  /** Names the button in the problem log, e.g. "grade:good". */
  tapName: string;
  onTap: () => void;
};

/**
 * A button for the practice screen that answers every tap. iOS sometimes
 * drops the click that should follow a touch: when the finger moves a little
 * on a sheet that scrolls, or for reasons we have not seen yet. So this fires
 * on the lift of the finger (pointerup), not only on the click. Keyboards and
 * pedals still come through the click. A press that does nothing is logged
 * (see lib/tapLog).
 */
export function TapButton({ tapName, onTap, disabled, ...rest }: Props) {
  const action = useRef(onTap);
  useLayoutEffect(() => {
    action.current = onTap;
  });
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const watch = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedAt = useRef(0);

  useEffect(() => {
    installGhostGuard();
    return () => {
      if (watch.current) clearTimeout(watch.current);
    };
  }, []);

  const stopWatch = () => {
    if (watch.current) clearTimeout(watch.current);
    watch.current = null;
  };

  const fire = (via: string) => {
    stopWatch();
    if (Date.now() - firedAt.current < GHOST_MS) return;
    firedAt.current = Date.now();
    note(`tap ${tapName} via ${via}`);
    action.current();
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    stopWatch();
    const wasDisabled = !!disabled;
    watch.current = setTimeout(() => {
      watch.current = null;
      reportProblem("tap-did-nothing", `${tapName}: pressed, nothing happened within ${WATCH_MS}ms${wasDisabled ? " (button was disabled)" : ""}`);
    }, WATCH_MS);
  };

  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || disabled) return;
    const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    if (moved > SLOP_PX) {
      stopWatch();
      note(`tap ${tapName} scroll moved=${Math.round(moved)}px`);
      return;
    }
    ghostUntil = Date.now() + GHOST_MS;
    fire("lift");
  };

  const onPointerCancel = () => {
    press.current = null;
    // The browser took the touch (often for a scroll). The watch stays on: if
    // no click follows, the press is logged.
    note(`tap ${tapName} pointercancel`);
  };

  return (
    <button
      {...rest}
      type="button"
      data-tap={tapName}
      disabled={disabled}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={() => fire("click")}
    />
  );
}
