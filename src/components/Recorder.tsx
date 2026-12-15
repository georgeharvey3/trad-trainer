import { useEffect, useMemo, useRef, useState } from "react";
import { isRecordingSupported, TuneRecorder, type Recording } from "../lib/recorder";
import { useDeleteRecording, useRecordingUrl, useSaveRecording } from "../hooks/useRecording";
import type { Tune } from "../lib/types";
import { fmtDuration } from "../lib/format";
import { Sheet } from "./ui";
import { PauseIcon, PlayIcon, StopIcon } from "./Icons";
import { copy } from "../copy";
import { setAudioSessionType } from "../lib/audioSession";

interface CommonProps {
  /** Why recording is off right now ("Stop the metronome first"), or null. */
  blockedReason?: string | null;
  /** Called when recording starts, so the parent can stop the metronome. */
  onRecordingStart?: () => void;
  /** Called when recording state changes, so the parent can lock other controls. */
  onRecordingChange?: (recording: boolean) => void;
}

/**
 * "saved": the tune exists; a take uploads straight away. `onSaved` runs after.
 * "draft": a new tune; the take is held and handed up, to upload once the tune is made.
 */
type Props =
  | ({ mode: "saved"; tune: Tune; onSaved?: (rec: Recording) => void; big?: boolean } & CommonProps)
  | ({ mode: "draft"; draft: Recording | null; onDraftChange: (rec: Recording | null) => void } & CommonProps);

function errorText(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  if (/denied|not allowed|permission/i.test(msg)) return copy.recorder.micBlocked;
  return fallback;
}

export function Recorder(props: Props) {
  const { blockedReason = null, onRecordingStart, onRecordingChange } = props;
  const recorderRef = useRef<TuneRecorder>(new TuneRecorder());
  const [recording, setRecording] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = useSaveRecording();
  const del = useDeleteRecording();

  const savedPath = props.mode === "saved" ? props.tune.recordingPath : null;
  const { data: savedUrl } = useRecordingUrl(savedPath);
  const draftRec = props.mode === "draft" ? props.draft : null;
  const draftUrl = useMemo(() => (draftRec ? URL.createObjectURL(draftRec.blob) : null), [draftRec]);
  useEffect(() => () => {
    if (draftUrl) URL.revokeObjectURL(draftUrl);
  }, [draftUrl]);

  useEffect(() => {
    const r = recorderRef.current;
    return () => r.cancel();
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [recording]);

  const hasTake = props.mode === "saved" ? !!props.tune.recordingPath : !!props.draft;
  const playbackUrl = props.mode === "saved" ? savedUrl : draftUrl;
  const durationMs = props.mode === "saved" ? props.tune.recordingDurationMs : draftRec?.durationMs;

  function setLive(v: boolean) {
    setRecording(v);
    onRecordingChange?.(v);
  }

  async function start() {
    onRecordingStart?.();
    setError(null);
    try {
      await recorderRef.current.start();
      setStartedAt(Date.now());
      setNow(Date.now());
      setLive(true);
    } catch (err) {
      setError(errorText(err, copy.recorder.startFailed));
    }
  }

  async function stopAndSave() {
    try {
      const rec = await recorderRef.current.stop();
      setLive(false);
      if (props.mode === "draft") {
        props.onDraftChange(rec);
        return;
      }
      await save.mutateAsync({ tune: props.tune, recording: rec });
      props.onSaved?.(rec);
    } catch (err) {
      setLive(false);
      setError(errorText(err, copy.recorder.saveFailed));
    }
  }

  function discard() {
    recorderRef.current.cancel();
    setLive(false);
  }

  async function remove() {
    setConfirmDelete(false);
    if (props.mode === "draft") {
      props.onDraftChange(null);
      return;
    }
    try {
      await del.mutateAsync(props.tune);
    } catch (err) {
      setError(errorText(err, copy.recorder.deleteFailed));
    }
  }

  if (!isRecordingSupported()) {
    return (
      <div className="banner error" role="status">
        {copy.recorder.unsupported}
      </div>
    );
  }

  const big = props.mode === "saved" && props.big;

  if (recording) {
    return (
      <div className="rec live" role="group" aria-label={copy.recorder.recording}>
        <div className="hrow between">
          <span className="hrow gap-xs" style={{ fontWeight: 600, color: "var(--color-again)" }}>
            <span className="rec-dot" />
            {copy.recorder.recording}
          </span>
          <span className="rec-time" aria-live="off">
            {fmtDuration(now - startedAt)}
          </span>
        </div>
        <div className="hrow gap-sm">
          <button className="btn btn-primary grow" onClick={stopAndSave}>
            <StopIcon size={16} />
            {copy.recorder.stopSave}
          </button>
          <button className="btn btn-secondary" onClick={discard}>
            {copy.recorder.discard}
          </button>
        </div>
      </div>
    );
  }

  if (save.isPending) {
    return (
      <div className="rec" role="status">
        <span className="hrow gap-sm small">
          <span className="spinner" />
          {copy.recorder.saving}
        </span>
      </div>
    );
  }

  if (big) {
    return (
      <div className="stack gap-sm" style={{ alignItems: "center" }}>
        <button className="rec-big" aria-label={copy.recorder.start} disabled={!!blockedReason} onClick={start}>
          <span className="rec-dot" />
        </button>
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="stack gap-xs">
      {hasTake && playbackUrl ? (
        <TakePlayer url={playbackUrl} durationMs={durationMs ?? null} label={copy.common.yourTake} />
      ) : (
        <div className="rec" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <button
            className="icon-btn"
            aria-label={copy.recorder.start}
            style={{ borderColor: "var(--color-again-border)" }}
            disabled={!!blockedReason}
            onClick={start}
          >
            <span className="rec-dot" style={{ width: 14, height: 14 }} />
          </button>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>{copy.recorder.record}</div>
            {blockedReason && <div className="small">{blockedReason}</div>}
          </div>
        </div>
      )}
      {hasTake && (
        <div className="hrow gap-sm">
          <button className="btn btn-secondary btn-sm" disabled={!!blockedReason} onClick={start}>
            <span className="rec-dot" />
            {copy.recorder.recordAgain}
          </button>
          <span className="grow" />
          <button className="btn btn-text btn-sm" style={{ color: "var(--color-again)" }} onClick={() => setConfirmDelete(true)}>
            {props.mode === "draft" ? copy.recorder.discardTake : copy.recorder.deleteTake}
          </button>
        </div>
      )}
      {blockedReason && hasTake && <div className="small">{blockedReason}</div>}
      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
      {confirmDelete && (
        <Sheet label={copy.recorder.deleteTake} role="alertdialog" onClose={() => setConfirmDelete(false)}>
          <div className="h2">{copy.recorder.confirmDelete}</div>
          <p className="lede mt-xs">{copy.recorder.cantUndo}</p>
          <div className="stack gap-sm mt-lg">
            <button className="btn btn-secondary btn-block btn-lg" onClick={() => setConfirmDelete(false)}>
              {copy.common.keepIt}
            </button>
            <button className="btn btn-danger-fill btn-block" onClick={remove}>
              {copy.recorder.deleteTake}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/**
 * Start a take from the play button. On iPhone, a take could play with the
 * playhead moving but no sound until it was dragged. Two causes are likely:
 * the audio session is still in the mode from recording, or the first play
 * starts on a stale audio path. So we put the session in "playback" mode,
 * and we seek, as the drag did. Play itself runs in the tap, because iOS
 * only allows play from a tap.
 *
 * The seek goes 1 ms forward, because Safari can skip a seek to the time it
 * is already at. If the take has not loaded when the tap comes, we seek as
 * soon as it starts to play.
 */
function playTake(a: HTMLAudioElement) {
  setAudioSessionType("playback");
  const nudge = () => {
    a.currentTime = Math.min(a.currentTime + 0.001, Math.max(0, (a.duration || Infinity) - 0.05));
  };
  if (a.readyState >= HTMLMediaElement.HAVE_METADATA) nudge();
  else a.addEventListener("playing", nudge, { once: true });
  void a.play();
}

/** A take with our own play button and scrubber instead of the browser's audio bar. */
function TakePlayer({ url, durationMs, label }: { url: string; durationMs: number | null; label: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const total = (durationMs ?? 0) / 1000;

  return (
    <div className="rec">
      <div className="hrow between">
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span className="small num">{fmtDuration(durationMs)}</span>
      </div>
      <div className="hrow gap-sm">
        <button
          className="icon-btn solid"
          aria-label={playing ? copy.recorder.pause : copy.recorder.play}
          onClick={() => {
            const a = audioRef.current;
            if (!a) return;
            if (a.paused) playTake(a);
            else a.pause();
          }}
        >
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </button>
        <input
          className="scrub grow"
          type="range"
          min={0}
          max={Math.max(1, total)}
          step={0.1}
          value={pos}
          aria-label={copy.recorder.position}
          onChange={(e) => {
            const v = Number(e.target.value);
            setPos(v);
            if (audioRef.current) audioRef.current.currentTime = v;
          }}
        />
        <span className="small mono" style={{ width: 36, textAlign: "right" }}>
          {fmtDuration(pos * 1000)}
        </span>
      </div>
      <audio
        ref={audioRef}
        src={url}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
      />
    </div>
  );
}
