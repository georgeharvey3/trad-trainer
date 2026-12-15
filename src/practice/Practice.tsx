/**
 * Practice in music-stand mode. The phone sits on a stand a metre away while
 * both hands hold the instrument, so the screen is big type and few taps:
 *
 *   count-in → playing → Done → "How did it go?" → between tunes → … → summary
 *
 * Grades are hidden while playing so none is hit by accident. Keys 1–4 grade,
 * and Space, Enter, PageDown or → (what page-turner pedals send) press the one
 * big button on screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GRADE_TIMEOUT_MS, useGradeTune, useTunes, useUndoGrade, useUpdateTune, useLibraryTune, type GradeOutcome } from "../hooks/useTunes";
import { useSettings } from "../hooks/useSettings";
import { useSession } from "../hooks/useSession";
import { useMetronome } from "../hooks/useMetronome";
import { dueTunes, pickNext, recordResult, skipTune, slotsLeft, undoResult } from "../lib/session";
import { metronome } from "../lib/metronome";
import { backIn, summarize } from "../lib/progress";
import { targetTempo } from "../lib/srs";
import { formatKey } from "../lib/library";
import { tuneAbc } from "../lib/abc";
import { abcPlayback } from "../lib/abcPlayback";
import type { Grade, Session, Settings, Tune } from "../lib/types";
import type { PracticeOptions } from "../nav";
import { useNav } from "../nav";
import { copy } from "../copy";
import { Sheet } from "../components/ui";
import { writeErrorText } from "../lib/dbErrors";
import { TapButton } from "../components/TapButton";
import { note, reportProblem } from "../lib/tapLog";
import { useWakeLock } from "../hooks/useWakeLock";
import { AbcPlayer } from "../components/AbcPlayer";
import { AbcScore } from "../components/AbcScore";
import { ReferencePlayer } from "../components/ReferencePlayer";
import { Recorder } from "../components/Recorder";
import { CloseIcon, NotesIcon, PauseIcon, PlayIcon, VideoIcon } from "../components/Icons";

type Phase = "next" | "countin" | "playing" | "grading" | "summary";
type Tool = "notes" | "video" | "record" | null;

const PEDAL_KEYS = new Set([" ", "Enter", "PageDown", "ArrowRight"]);

export function Practice({ opts, onClose }: { opts: PracticeOptions; onClose: () => void }) {
  const tunesQ = useTunes();
  const settingsQ = useSettings();
  const settings = settingsQ.data;
  const tunes = useMemo(() => tunesQ.data ?? [], [tunesQ.data]);

  if (!settings || tunesQ.isLoading) {
    return (
      <div className="stand" role="dialog" aria-modal="true" aria-label={copy.practice.practice}>
        <div className="center-note">{copy.app.loading}</div>
      </div>
    );
  }
  return <PracticeRun tunes={tunes} settings={settings} opts={opts} onClose={onClose} />;
}

function PracticeRun({ tunes, settings, opts, onClose }: { tunes: Tune[]; settings: Settings; opts: PracticeOptions; onClose: () => void }) {
  const [session, setSession] = useSession();
  const gradeTune = useGradeTune();
  const undoGrade = useUndoGrade();
  const updateTune = useUpdateTune();
  const metro = useMetronome();
  const nav = useNav();
  useWakeLock(settings.keepAwake);

  const single = opts.tuneId ?? null;
  const next = useCallback(
    (s: Session, exclude: string | null) => (single ? null : pickNext(tunes, s, settings, exclude)),
    [single, tunes, settings],
  );

  const [currentId, setCurrentId] = useState<string | null>(() => single ?? next(session, null)?.id ?? null);
  const [rawPhase, setPhase] = useState<Phase>(() => (currentId ? (settings.countIn ? "countin" : "playing") : "summary"));
  const [last, setLast] = useState<GradeOutcome | null>(null);
  const [lastTitle, setLastTitle] = useState("");
  const [tool, setTool] = useState<Tool>(null);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const tune = tunes.find((t) => t.id === currentId) ?? null;
  const sitting = useRef<string[]>([]);

  useEffect(() => () => metro.stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Count-in: one bar of clicks (two for tunes with two beats a bar). It ends
  // on the first beat after the count, and the click plays on without a break.
  const countTotal = tune ? (tune.beats <= 2 ? tune.beats * 2 : tune.beats) : 4;
  const counted = rawPhase === "countin" && metro.running ? metro.count : 0;
  // Adjusting state while rendering (not in an effect): React re-renders at once.
  if (rawPhase === "countin" && counted > countTotal) setPhase("playing");
  const phase: Phase = rawPhase === "countin" && counted > countTotal ? "playing" : rawPhase;

  // The click runs through the count-in and on into playing without a break,
  // and stops everywhere else. The tempo follows nudges via setBpm.
  const clickOn = !!tune && (rawPhase === "countin" || rawPhase === "playing") && !paused && !recording;
  useEffect(() => {
    if (clickOn && tune) {
      if (!metronome.running) metro.start(tune.tempo, tune.beats);
    } else {
      metro.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clickOn, tune?.id]);

  function begin() {
    setPaused(false);
    setPhase(settings.countIn ? "countin" : "playing");
  }

  function done() {
    setGradeError(null);
    metro.stop();
    abcPlayback.stop();
    setTool(null);
    setPhase("grading");
  }

  async function grade(g: Grade) {
    if (!tune) return;
    if (busy) {
      note(`grade ${g} skipped busy=true`);
      return;
    }
    setBusy(true);
    setGradeError(null);
    const started = Date.now();
    note(`grade ${g} start`);
    try {
      // A last guard: the buttons must come back even if a request ignores
      // its timeout.
      const outcome = await Promise.race([
        gradeTune(tune, g, settings),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("TimeoutError: grade did not finish")), GRADE_TIMEOUT_MS + 2000),
        ),
      ]);
      const took = Date.now() - started;
      note(`grade ${g} saved in ${took}ms`);
      if (took > 3000) reportProblem("grade-slow", `grade ${g} took ${took}ms`);
      const s = recordResult(session, outcome);
      setSession(s);
      sitting.current.push(tune.id);
      setLast(outcome);
      setLastTitle(tune.title);
      const n = next(s, tune.id);
      setCurrentId(n?.id ?? null);
      setPhase(n ? "next" : "summary");
    } catch (err) {
      reportProblem("grade-failed", `grade ${g} after ${Date.now() - started}ms: ${(err as { message?: string } | null)?.message ?? JSON.stringify(err)}`);
      const timedOut = /TimeoutError|AbortError/.test((err as { message?: string } | null)?.message ?? "");
      setGradeError(timedOut ? copy.practice.gradeTimedOut : writeErrorText(err, copy.practice.gradeFailed));
    } finally {
      setBusy(false);
    }
  }

  function skip() {
    if (!tune) return;
    metro.stop();
    const s = skipTune(session, tune.id);
    setSession(s);
    setLast(null);
    const n = next(s, tune.id);
    setCurrentId(n?.id ?? null);
    setPhase(n ? "next" : "summary");
  }

  async function undo() {
    if (!last) return;
    const outcome = last;
    setLast(null);
    setSession(undoResult(session, outcome.tuneId));
    sitting.current = sitting.current.filter((id) => id !== outcome.tuneId);
    setCurrentId(outcome.tuneId);
    setPhase("next");
    await undoGrade(outcome);
  }

  function nudge(d: number) {
    if (!tune) return;
    const target = targetTempo(settings.targets, tune.type);
    const tempo = Math.min(Math.max(target, tune.tempo), Math.max(30, tune.tempo + d));
    updateTune.mutate({ id: tune.id, patch: { tempo } });
    metro.setBpm(tempo);
  }

  // Keyboard and pedals.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tool || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (phase === "grading" && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        void grade(copy.grades[Number(e.key) - 1].g);
      } else if (PEDAL_KEYS.has(e.key) && !(target && target.tagName === "BUTTON" && (e.key === " " || e.key === "Enter"))) {
        if (phase === "playing") {
          e.preventDefault();
          done();
        } else if (phase === "next") {
          e.preventDefault();
          begin();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // "Tune 5 of 7": graded today, plus what's left of today's set.
  const position = session.done.length + (tune && !session.done.includes(tune.id) ? 1 : 0);
  const remaining = Math.min(slotsLeft(session, settings), dueTunes(tunes, session).length);
  const total = single ? 1 : Math.max(position, session.done.length + remaining);

  const pips = (
    <div className="stand-pips">
      <div className="pips" aria-hidden="true">
        {session.results.map((r) => (
          <div key={r.tuneId} className={`pip ${r.grade}`} />
        ))}
        {Array.from({ length: Math.max(0, total - session.results.length) }, (_, i) => (
          <div key={i} className={`pip${i === 0 && phase !== "summary" ? " now" : ""}`} />
        ))}
      </div>
    </div>
  );

  const top = (right: ReactNode) => (
    <div className="stand-top">
      <div className="side">
        <button className="icon-btn ghost" aria-label={copy.practice.leave} disabled={recording} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <span className="eyebrow ink num" aria-live="polite">
        {phase === "summary" ? copy.practice.session : single ? copy.practice.oneTune : copy.practice.position(position, total)}
      </span>
      <div className="side end">{right}</div>
    </div>
  );

  // ---------------------------------------------------------------- summary
  if (phase === "summary" || !tune) {
    return (
      <div className="stand" role="dialog" aria-modal="true" aria-label={copy.practice.sessionDone}>
        {top(null)}
        <Summary session={session} tunes={tunes} single={!!single} onClose={onClose} onLearn={(id) => { onClose(); nav.openLearning(id); }} />
      </div>
    );
  }

  const target = targetTempo(settings.targets, tune.type);
  const atTarget = tune.tempo >= target;
  const keyText = tune.libraryTuneId ? <LibraryKey id={tune.libraryTuneId} /> : null;

  // ---------------------------------------------------------------- between tunes
  if (phase === "next") {
    return (
      <div className="stand" role="dialog" aria-modal="true" aria-label={copy.practice.nextTune}>
        {top(null)}
        {!single && pips}
        <div className="stand-body">
          {last && (
            <div
              className="shelf"
              style={{
                borderColor: `var(--color-${last.grade}-border)`,
                background: `var(--color-${last.grade}-tint)`,
                color: `var(--color-${last.grade})`,
              }}
              role="status"
            >
              <span className={`tag g-${last.grade}`}>{copy.gradeLabel[last.grade]}</span>
              <div className="grow">
                <div style={{ fontWeight: 600, color: "var(--color-ink)" }}>{lastTitle}</div>
                <div className="small num" style={{ color: "inherit" }}>
                  {last.tempoBefore === last.tempoAfter ? copy.practice.held(last.tempoAfter) : copy.practice.moved(last.tempoBefore, last.tempoAfter)} · {backIn(last.due)}
                </div>
              </div>
              <button className="btn btn-quiet btn-sm" style={{ color: "inherit" }} onClick={undo}>
                {copy.practice.undo}
              </button>
            </div>
          )}
          <div className="stack gap-xs" style={{ marginTop: "min(72px, 8vh)" }}>
            <span className="eyebrow accent">{copy.practice.upNext}</span>
            <h1 className="display" style={{ fontSize: "2.875rem" }}>
              {tune.title}
            </h1>
            <div className="hrow gap-xs" style={{ flexWrap: "wrap" }}>
              <span className="tag neutral">{tune.type}</span>
              {keyText && <span className="tag neutral">{keyText}</span>}
              <span className="mono" style={{ fontWeight: 600 }}>
                {tune.tempo} {copy.common.bpm}
              </span>
            </div>
          </div>
          <div className="stack gap-xs push pt-lg">
            <TapButton tapName="begin" className="done-btn" onTap={begin}>
              {settings.countIn ? (
                <>
                  {copy.practice.countMeIn} <span className="hint-keys">{Array.from({ length: Math.min(4, countTotal) }, (_, i) => i + 1).join(" ")}</span>
                </>
              ) : (
                copy.practice.start
              )}
            </TapButton>
            {!single && (
              <button className="btn btn-quiet btn-block" onClick={skip}>
                {copy.practice.skipToday}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- count-in
  if (phase === "countin") {
    const shown = Math.min(Math.max(counted, 1), countTotal);
    const beatInBar = ((shown - 1) % tune.beats) + 1;
    return (
      <div className="stand" role="dialog" aria-modal="true" aria-label={copy.practice.countIn}>
        {top(null)}
        <div className="stand-body center" style={{ alignItems: "center" }}>
          <div className="h2 mt-xl" style={{ fontSize: "1.625rem" }}>
            {tune.title}
          </div>
          <div className="small mt-xs">
            {tune.type} · {tune.tempo} {copy.common.bpm}
          </div>
          <div className="countin mt-lg" aria-live="assertive">
            {counted === 0 ? "·" : beatInBar}
          </div>
          <div className="beatbar mt-lg" style={{ width: "100%" }} aria-hidden="true">
            {Array.from({ length: tune.beats }, (_, i) => (
              <i key={i} className={counted > 0 && i < beatInBar ? "on" : i === 0 ? "first" : ""} />
            ))}
          </div>
          {metro.silent && (
            <p className="small mt-sm" role="status">
              {copy.practice.noSound}
            </p>
          )}
          <button className="btn btn-quiet push" onClick={() => setPhase("next")}>
            {copy.common.cancel}
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- playing (+ grading sheet)
  const beatIdx = metro.beat?.idx ?? -1;
  const beatbar = (
    <div className="beatbar" aria-hidden="true">
      {Array.from({ length: tune.beats }, (_, i) => (
        <i key={i} className={i === beatIdx ? "on" : i === 0 ? "first" : ""} />
      ))}
    </div>
  );
  const nudges = (
    <>
      <button className="big-ctl" aria-label={copy.practice.slower} onClick={() => nudge(-2)} disabled={tune.tempo <= 30}>
        −2
      </button>
      <button className="big-ctl" aria-label={copy.practice.faster} onClick={() => nudge(2)} disabled={atTarget}>
        +2
      </button>
    </>
  );

  return (
    <div className={`stand${tune.libraryTuneId ? " has-score" : ""}`} role="dialog" aria-modal="true" aria-label={copy.practice.playing(tune.title)}>
      {top(
        !single ? (
          <button className="btn btn-quiet" onClick={skip} disabled={recording}>
            {copy.practice.skip}
          </button>
        ) : null,
      )}
      {!single && pips}

      <div className="stand-body stand-portrait">
        <div className="eyebrow accent">
          {tune.type}
          {keyText && <> · {keyText}</>}
        </div>
        <h1 className="display" style={{ fontSize: "2.125rem", marginTop: 4 }}>
          {tune.title}
        </h1>
        <div className="mt-lg">{beatbar}</div>
        <div className="hrow between mt-md" style={{ alignItems: "flex-end" }}>
          <div className="bpm-xl" aria-label={copy.practice.bpmLabel(tune.tempo)}>
            {tune.tempo}
          </div>
          <div className="stack gap-2xs" style={{ alignItems: "flex-end", paddingBottom: 12 }}>
            <span className="eyebrow">{copy.common.bpm}</span>
            <span className="small num">{atTarget ? copy.practice.atTarget : copy.practice.target(target)}</span>
          </div>
        </div>
        <div className={`bar mt-sm${atTarget ? " at-target" : ""}`}>
          <i style={{ width: `${Math.min(100, (tune.tempo / target) * 100)}%` }} />
        </div>
        <div className="ctl3 mt-md">
          <button className="big-ctl" aria-label={copy.practice.slower} onClick={() => nudge(-2)} disabled={tune.tempo <= 30}>
            −2
          </button>
          <button
            className="big-ctl"
            aria-label={paused ? copy.practice.startClick : copy.practice.pauseClick}
            disabled={recording}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <PlayIcon size={22} /> : <PauseIcon size={22} />}
          </button>
          <button className="big-ctl" aria-label={copy.practice.faster} onClick={() => nudge(2)} disabled={atTarget}>
            +2
          </button>
        </div>
        <div className="tools3 mt-sm">
          <button className="btn btn-secondary btn-sm" disabled={!tune.libraryTuneId} onClick={() => setTool("notes")}>
            <NotesIcon />
            {copy.practice.notes}
          </button>
          <button className="btn btn-secondary btn-sm" disabled={!tune.referenceUrl} onClick={() => setTool("video")}>
            <VideoIcon />
            {copy.practice.video}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setTool("record")}>
            <span className="rec-dot" />
            {recording ? copy.practice.recording : copy.practice.record}
          </button>
        </div>
        {metro.silent && (
          <p className="small center mt-sm" role="status">
            {copy.practice.noSound}
          </p>
        )}
        <div className="push pt-lg">
          <TapButton tapName="done" className="done-btn" onTap={done} disabled={recording}>
            {copy.practice.done}
          </TapButton>
        </div>
      </div>

      {tune.libraryTuneId && (
        <div className="stand-land">
          <div className="stand-rail">
            <div className="h2" style={{ fontSize: "1.25rem" }}>
              {tune.title}
            </div>
            <div className="hrow gap-xs" style={{ alignItems: "baseline" }}>
              <span className="bpm-xl">{tune.tempo}</span>
              <span className="eyebrow">{copy.common.bpm}</span>
            </div>
            {beatbar}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{nudges}</div>
            <TapButton tapName="done:landscape" className="done-btn push" onTap={done} disabled={recording}>
              {copy.practice.done}
            </TapButton>
          </div>
          <div className="stand-score">
            <LandscapeScore id={tune.libraryTuneId} tune={tune} />
          </div>
        </div>
      )}

      {tool === "notes" && tune.libraryTuneId && (
        <Sheet label={copy.common.sheetMusic} onClose={() => setTool(null)}>
          <div className="h2 pb-md">{copy.common.sheetMusic}</div>
          <AbcPlayer
            libraryTuneId={tune.libraryTuneId}
            type={tune.type}
            beats={tune.beats}
            tempo={tune.tempo}
            disabled={recording}
            onPlay={() => metro.stop()}
          />
        </Sheet>
      )}
      {tool === "video" && tune.referenceUrl && (
        <Sheet label={copy.common.referenceVideo} onClose={() => setTool(null)}>
          <div className="h2 pb-md">{copy.common.referenceVideo}</div>
          <ReferencePlayer url={tune.referenceUrl} onPlay={() => setPaused(true)} />
        </Sheet>
      )}
      {tool === "record" && (
        <Sheet label={copy.recorder.record} onClose={() => !recording && setTool(null)}>
          <div className="h2 pb-md">{copy.common.yourTake}</div>
          <Recorder
            mode="saved"
            tune={tune}
            onRecordingStart={() => {
              setPaused(true);
              abcPlayback.stop();
            }}
            onRecordingChange={setRecording}
          />
        </Sheet>
      )}

      {phase === "grading" && (
        <Sheet label={copy.practice.howDidItGo(tune.title)} onClose={() => begin()}>
          <h2 className="h2">{copy.practice.howDidItGo(tune.title)}</h2>
          {gradeError && (
            <div className="banner error mt-sm" role="alert">
              {gradeError}
            </div>
          )}
          <div className="stack gap-xs mt-md" aria-busy={busy}>
            {copy.grades.map(({ g, label, line }, i) => (
              <TapButton key={g} tapName={`grade:${g}`} className={`gopt g-${g}`} disabled={busy} onTap={() => void grade(g)}>
                <span className="gkey" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="grow">
                  <b>{label}</b>
                  <span className="gopt-line">{line}</span>
                </span>
              </TapButton>
            ))}
          </div>
          <div className="hrow between mt-xs">
            <TapButton tapName="play-again" className="btn btn-quiet" onTap={begin}>
              {copy.practice.playAgain}
            </TapButton>
            {!single && (
              <button className="btn btn-quiet" onClick={skip}>
                {copy.practice.skipToday}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function LibraryKey({ id }: { id: string }) {
  const q = useLibraryTune(id);
  return q.data ? <>{formatKey(q.data.key)}</> : null;
}

function LandscapeScore({ id, tune }: { id: string; tune: Tune }) {
  const q = useLibraryTune(id);
  const abc = useMemo(
    () => (q.data?.abc ? tuneAbc({ ...q.data, abc: q.data.abc }, tune.tempo, tune.beats) : null),
    [q.data, tune.tempo, tune.beats],
  );
  if (!abc) return <div className="abc-status">{q.isError ? copy.abcPlayer.loadFailed : copy.abcPlayer.loading}</div>;
  return <AbcScore abc={abc} label={copy.common.sheetMusicOf(tune.title)} />;
}

function Summary({
  session,
  tunes,
  single,
  onClose,
  onLearn,
}: {
  session: Session;
  tunes: Tune[];
  single: boolean;
  onClose: () => void;
  onLearn: (id: string) => void;
}) {
  const s = summarize(session.results);
  const best = s.best ? tunes.find((t) => t.id === s.best!.tuneId) : null;
  const learning = tunes.find((t) => t.stage === "learning");
  const order: Grade[] = ["again", "hard", "good", "easy"];
  const cols = order.filter((g) => s.byGrade[g] > 0);

  return (
    <div className="stand-body">
      <div className="asterism mt-lg" aria-hidden="true">
        * * *
      </div>
      <h1 className="display center mt-sm" style={{ fontSize: "2.375rem" }}>
        {s.count ? copy.practice.sessionDone : copy.practice.nothingToPlay}
      </h1>
      {s.count > 0 && (
        <>
          <div className="stats2 mt-lg">
            <div>
              <div className="stat-big" style={{ color: s.totalGain >= 0 ? "var(--color-accent)" : "var(--color-again)" }}>
                {s.totalGain > 0 ? "+" : ""}
                {s.totalGain}
              </div>
              <div className="small">{s.totalGain >= 0 ? copy.practice.gained : copy.practice.changed}</div>
            </div>
            <div>
              <div className="stat-big">{best ? `+${s.best!.tempoAfter - s.best!.tempoBefore}` : "–"}</div>
              <div className="small">{best ? copy.practice.best(best.title) : copy.practice.noGains}</div>
            </div>
          </div>
          <div className="mt-md">
            <span className="eyebrow">{copy.practice.howItWent}</span>
            <div className="gradesplit mt-sm" style={{ gridTemplateColumns: cols.map((g) => `${s.byGrade[g]}fr`).join(" ") }}>
              {cols.map((g) => (
                <i key={g} style={{ background: `var(--color-${g}-border)` }} />
              ))}
            </div>
            <div className="gradesplit mt-xs" style={{ gridTemplateColumns: cols.map((g) => `${s.byGrade[g]}fr`).join(" "), fontSize: 12, fontWeight: 600 }}>
              {cols.map((g) => (
                <span key={g} style={{ color: `var(--color-${g})`, whiteSpace: "nowrap" }}>
                  {s.byGrade[g]} {copy.gradeLabel[g]}
                </span>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="stack gap-sm push pt-lg">
        {learning && !single && (
          <button className="btn btn-primary btn-block btn-lg" onClick={() => onLearn(learning.id)}>
            {copy.practice.learn(learning.title)}
          </button>
        )}
        <button className={`btn btn-block ${learning && !single ? "btn-quiet" : "btn-primary btn-lg"}`} onClick={onClose}>
          {single ? copy.practice.done : copy.practice.finish}
        </button>
      </div>
    </div>
  );
}
