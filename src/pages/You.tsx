import { useEffect, useMemo, useRef, useState } from "react";
import { useReviews, useTunes } from "../hooks/useTunes";
import { useSettings, useUpdateSettings } from "../hooks/useSettings";
import { useAuth } from "../auth/AuthProvider";
import { biggestGains, dayCounts, heatmap, streak } from "../lib/progress";
import { todayStr } from "../lib/dates";
import { TUNE_TYPES, type Settings, type Tune } from "../lib/types";
import { Stepper, Switch } from "../components/ui";
import { CheckIcon, DownIcon, DownloadIcon } from "../components/Icons";
import { copy } from "../copy";
import { clearProblems, loadProblems, PROBLEMS_EVENT, problemsText } from "../lib/tapLog";

/** Progress first, then the few settings there are. */
export function You() {
  const settingsQ = useSettings();
  return (
    <>
      <header className="mast" style={{ margin: "0 calc(-1 * var(--space-md))" }}>
        <span className="mast-title">{copy.you.title}</span>
      </header>
      <Progress />
      {settingsQ.data ? <SettingsForm initial={settingsQ.data} /> : <div className="sk mt-lg" style={{ height: 240 }} />}
      <ProblemLog />
    </>
  );
}

function Progress() {
  const reviewsQ = useReviews();
  const tunesQ = useTunes();
  const reviews = useMemo(() => reviewsQ.data ?? [], [reviewsQ.data]);
  const tunes = useMemo(() => tunesQ.data ?? [], [tunesQ.data]);
  const days = useMemo(() => dayCounts(reviews), [reviews]);
  const cols = useMemo(() => heatmap(days), [days]);
  const gains = useMemo(() => biggestGains(reviews, tunes), [reviews, tunes]);
  const daysPlayed = cols.flat().filter((c) => c.count > 0).length;

  return (
    <div className="stack gap-lg pt-md">
      <div className="stats3">
        <div>
          <div className="stat-big" style={{ color: "var(--color-accent)" }}>
            {streak(days)}
          </div>
          <div className="small">{copy.you.streak}</div>
        </div>
        <div>
          <div className="stat-big">{tunes.filter((t: Tune) => t.stage !== "learning").length}</div>
          <div className="small">{copy.you.inRotation}</div>
        </div>
        <div>
          <div className="stat-big">{tunes.filter((t: Tune) => t.stage === "learning").length}</div>
          <div className="small">{copy.you.learning}</div>
        </div>
      </div>

      <section aria-label={copy.you.weeks}>
        <div className="hrow between" style={{ marginBottom: 10 }}>
          <span className="eyebrow">{copy.you.weeks}</span>
          <span className="small num">{copy.you.daysOf(daysPlayed)}</span>
        </div>
        <div className="heat" role="img" aria-label={copy.you.practised(daysPlayed)}>
          {cols.flat().map((c) => (
            <i
              key={c.date}
              title={copy.you.dayCell(c.date, c.count)}
              className={`${c.level ? `l${c.level}` : ""}${c.isToday ? " today" : ""}${c.isFuture ? " future" : ""}`}
            />
          ))}
        </div>
        <div className="heat-key mt-xs" aria-hidden="true">
          {copy.you.fewer}
          <i style={{ background: "var(--color-paper-3)" }} />
          <i className="l1" style={{ background: "oklch(80% 0.06 155)" }} />
          <i className="l2" style={{ background: "oklch(62% 0.09 155)" }} />
          <i style={{ background: "var(--color-accent)" }} />
          {copy.you.more}
        </div>
      </section>

      <section aria-label={copy.you.gains}>
        <div className="sect" style={{ paddingTop: 0 }}>
          <span className="eyebrow">{copy.you.gains}</span>
        </div>
        {gains.length ? (
          gains.map((g) => (
            <div key={g.tune.id} className="row compact">
              <div className="row-main">
                <div className="row-title" style={{ fontSize: "1rem" }}>
                  {g.tune.title}
                </div>
                <div className="row-sub num">
                  {copy.you.gainRange(g.from, g.to)}
                </div>
              </div>
              <span className="mono" style={{ fontWeight: 600, color: "var(--color-accent)" }}>
                +{g.gain}
              </span>
            </div>
          ))
        ) : (
          <p className="small mt-sm">{copy.you.noGains}</p>
        )}
      </section>
    </div>
  );
}

const COMMON_TYPES = ["Reel", "Jig", "Hornpipe", "Polka"];

function SettingsForm({ initial }: { initial: Settings }) {
  const { user, signOut } = useAuth();
  const update = useUpdateSettings();
  const tunesQ = useTunes();
  const [local, setLocal] = useState<Settings>(initial);
  const [allTypes, setAllTypes] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function commit(next: Settings, section: string) {
    setLocal(next);
    update.mutate(next, {
      onSuccess: () => {
        setSaved(section);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setSaved(null), 2000);
      },
    });
  }

  function exportBackup() {
    const payload = { exportedAt: new Date().toISOString(), settings: local, tunes: tunesQ.data ?? [] };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    const name = `trad-trainer-backup-${todayStr()}.json`;
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    setExported(name);
  }

  const savedTick = (section: string) =>
    saved === section ? (
      <span className="hrow gap-2xs" role="status" style={{ fontSize: 12, fontWeight: 600, color: "var(--color-good)" }}>
        <CheckIcon size={14} />
        {copy.you.saved}
      </span>
    ) : update.isError && saved === null ? (
      <span className="err" style={{ fontSize: 12 }}>
        {copy.you.saveFailed}
      </span>
    ) : null;

  const types = allTypes ? TUNE_TYPES : TUNE_TYPES.filter((t) => COMMON_TYPES.includes(t));

  return (
    <div className="stack pt-lg pb-md">
      <section aria-label={copy.you.practiceSettings}>
        <div className="sect">
          <span className="eyebrow">{copy.you.practice}</span>
          {savedTick("practice")}
        </div>
        <div className="row">
          <div className="row-main">
            <div style={{ fontWeight: 600 }}>{copy.you.dailyLimit}</div>
          </div>
          <Stepper label={copy.you.dailyLimit} value={local.dailyCap} min={1} max={200} onChange={(v) => commit({ ...local, dailyCap: v }, "practice")} />
        </div>
        <div className="row">
          <div className="row-main">
            <div style={{ fontWeight: 600 }}>{copy.you.countIn}</div>
          </div>
          <Switch label={copy.you.countIn} checked={local.countIn} onChange={(v) => commit({ ...local, countIn: v }, "practice")} />
        </div>
        <div className="row">
          <div className="row-main">
            <div style={{ fontWeight: 600 }}>{copy.you.keepAwake}</div>
          </div>
          <Switch label={copy.you.keepAwake} checked={local.keepAwake} onChange={(v) => commit({ ...local, keepAwake: v }, "practice")} />
        </div>
      </section>

      <section aria-label={copy.you.targetTempos} className="mt-md">
        <div className="sect">
          <span className="eyebrow">{copy.you.targets}</span>
          {savedTick("targets")}
        </div>
        {types.map((t) => (
          <div key={t} className="row compact">
            <span className="grow" style={{ fontWeight: 500 }}>
              {t}
            </span>
            <Stepper
              label={copy.you.typeTarget(t)}
              value={local.targets[t] ?? 200}
              min={40}
              max={300}
              step={2}
              onChange={(v) => commit({ ...local, targets: { ...local.targets, [t]: v } }, "targets")}
            />
          </div>
        ))}
        <button className="row btn-text" style={{ justifyContent: "space-between", minHeight: 52, padding: 0, fontSize: "0.9375rem" }} onClick={() => setAllTypes(!allTypes)}>
          {allTypes ? copy.you.showFewer : copy.you.showMore(TUNE_TYPES.length - COMMON_TYPES.length)}
          <span style={{ transform: allTypes ? "rotate(180deg)" : undefined, display: "inline-flex" }}>
            <DownIcon size={16} />
          </span>
        </button>
      </section>

      <section aria-label={copy.you.account} className="mt-md">
        <div className="sect">
          <span className="eyebrow">{copy.you.account}</span>
        </div>
        <div className="row">
          <div className="row-main">
            <div className="row-sub" style={{ margin: 0 }}>
              {copy.you.signedInAs}
            </div>
            <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{user?.email}</div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => void signOut()}>
            {copy.you.signOut}
          </button>
        </div>
        <button className="row" onClick={exportBackup}>
          <span className="row-main">
            <span style={{ fontWeight: 600, display: "block" }}>{copy.you.backup}</span>
            <span className="row-sub" style={{ display: "block" }}>
              {copy.you.backupNote}
            </span>
          </span>
          <span style={{ color: "var(--color-muted)" }}>
            <DownloadIcon />
          </span>
        </button>
        {exported && (
          <div className="banner ok mt-sm" role="status">
            <CheckIcon />
            <span>
              {copy.you.backupSaved} <span className="mono">{exported}</span>
            </span>
          </div>
        )}
        <p className="small center mt-lg">Tunes and sheet music from The Session</p>
      </section>
    </div>
  );
}

/**
 * Problems the app logged on this device (see lib/tapLog), ready to copy
 * into a bug report. Hidden when there are none.
 */
function ProblemLog() {
  const [problems, setProblems] = useState(loadProblems);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const sync = () => setProblems(loadProblems());
    window.addEventListener(PROBLEMS_EVENT, sync);
    return () => window.removeEventListener(PROBLEMS_EVENT, sync);
  }, []);
  if (!problems.length) return null;

  async function copyLog() {
    try {
      await navigator.clipboard.writeText(problemsText(problems));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-label={copy.you.problems} className="pb-md">
      <div className="sect">
        <span className="eyebrow">{copy.you.problems}</span>
        {copied && (
          <span className="hrow gap-2xs" role="status" style={{ fontSize: 12, fontWeight: 600, color: "var(--color-good)" }}>
            <CheckIcon size={14} />
            {copy.you.logCopied}
          </span>
        )}
      </div>
      <div className="row">
        <div className="row-main">
          <div style={{ fontWeight: 600 }}>{copy.you.problemCount(problems.length)}</div>
        </div>
        <div className="hrow gap-xs">
          <button className="btn btn-secondary btn-sm" onClick={() => void copyLog()}>
            {copy.you.copyLog}
          </button>
          <button
            className="btn btn-quiet btn-sm"
            onClick={() => {
              clearProblems();
              setCopied(false);
            }}
          >
            {copy.you.clearLog}
          </button>
        </div>
      </div>
    </section>
  );
}
