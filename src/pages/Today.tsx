import { useMemo } from "react";
import { useReviews, useTunes } from "../hooks/useTunes";
import { useSettings } from "../hooks/useSettings";
import { useSession } from "../hooks/useSession";
import { dueTunes, eligibleTunes, slotsLeft } from "../lib/session";
import { dayCounts, streak, typeBreakdown, weekStrip } from "../lib/progress";
import { getBarCount } from "../lib/barCount";
import { useNav } from "../nav";
import { Ring } from "../components/ui";
import { ChevronIcon, PlayIcon, PlusIcon } from "../components/Icons";
import type { Session, Settings, Tune } from "../lib/types";
import { copy } from "../copy";

function formatToday(): string {
  return new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

export function Today() {
  const tunesQ = useTunes();
  const settingsQ = useSettings();
  const reviewsQ = useReviews();
  const [session, setSession] = useSession();
  const nav = useNav();

  const tunes = useMemo(() => tunesQ.data ?? [], [tunesQ.data]);
  const settings = settingsQ.data;
  const days = useMemo(() => dayCounts(reviewsQ.data ?? []), [reviewsQ.data]);

  const header = (
    <header className="mast" style={{ margin: "0 calc(-1 * var(--space-md))" }}>
      <span className="wordmark">{copy.app.title}</span>
      <span className="mast-aside">{formatToday()}</span>
    </header>
  );

  if (tunesQ.isLoading || settingsQ.isLoading || !settings) {
    return (
      <>
        {header}
        <TodaySkeleton />
      </>
    );
  }
  if (tunesQ.isError) {
    return (
      <>
        {header}
        <div className="banner error mt-lg" role="alert">
          {copy.common.loadTunesFailed}
        </div>
      </>
    );
  }

  if (tunes.length === 0) {
    return (
      <>
        {header}
        <Welcome />
      </>
    );
  }

  const learning = tunes.filter((t) => t.stage === "learning");
  const due = dueTunes(tunes, session);
  const eligible = eligibleTunes(tunes, session, settings);
  const capped = eligible.length === 0 && due.length > 0;
  const week = weekStrip(days);
  const run = streak(days);

  return (
    <>
      {header}
      <div className="stack gap-lg pt-md pb-md">
        <section aria-label={copy.today.thisWeek}>
          <div className="hrow between" style={{ marginBottom: 10 }}>
            <span className="eyebrow">{copy.today.thisWeek}</span>
            {run > 1 && <span className="small" style={{ color: "var(--color-accent)", fontWeight: 600 }}>{copy.today.streak(run)}</span>}
          </div>
          <ol className="week" aria-label={copy.today.practisedThisWeek(week.filter((d) => d.played).length)} style={{ listStyle: "none" }}>
            {week.map((d) => (
              <li key={d.date} className="wd">
                <i className={`${d.played ? "yes" : ""}${d.isToday ? " today" : ""}${d.isFuture ? " future" : ""}`} />
                <span className={`eyebrow${d.isToday ? " ink" : ""}`}>{d.label}</span>
              </li>
            ))}
          </ol>
        </section>

        {eligible.length > 0 ? (
          <SetCard eligible={eligible} session={session} settings={settings} onStart={() => nav.startPractice()} />
        ) : capped ? (
          <LimitReached
            waiting={due.length}
            settings={settings}
            onOneMore={() => {
              const s = { ...session, extra: (session.extra || 0) + 1 };
              setSession(s);
              nav.startPractice();
            }}
          />
        ) : session.results.length > 0 ? (
          <DayDone session={session} />
        ) : (
          <NothingDue />
        )}

        <LearningShelf learning={learning} emphasise={eligible.length === 0 && !capped} />
      </div>
    </>
  );
}

function SetCard({ eligible, session, settings, onStart }: { eligible: Tune[]; session: Session; settings: Settings; onStart: () => void }) {
  const done = session.done.length;
  // The set is what you'll play today: what's left of the limit, from the queue.
  const left = Math.min(eligible.length, slotsLeft(session, settings));
  const set = eligible.slice(0, left);
  const total = done + left;
  return (
    <section className="set-card" aria-label={copy.today.set}>
      <div className="hrow between">
        <span className="eyebrow accent">{done ? copy.today.stillToPlay : copy.today.set}</span>
        <span className="small num">{copy.today.limit(settings.dailyCap)}</span>
      </div>
      <div>
        <h1 className="display" style={{ fontSize: "2.75rem" }}>
          {copy.today.tunes(left)}
        </h1>
        <div className="small mt-xs">{typeBreakdown(set)}</div>
      </div>
      {done > 0 && (
        <div>
          <div className="pips" aria-hidden="true">
            {session.results.map((r) => (
              <div key={r.tuneId} className={`pip ${r.grade}`} />
            ))}
            {Array.from({ length: Math.max(0, total - session.results.length) }, (_, i) => (
              <div key={`q${i}`} className="pip queued" />
            ))}
          </div>
          <div className="small num mt-xs">
            {copy.today.played(done, total)}
          </div>
        </div>
      )}
      <button className="btn btn-primary btn-block btn-lg" onClick={onStart}>
        <PlayIcon />
        {done ? copy.today.continue : copy.today.start}
      </button>
    </section>
  );
}

function LimitReached({ waiting, settings, onOneMore }: { waiting: number; settings: Settings; onOneMore: () => void }) {
  const nav = useNav();
  return (
    <section className="stack gap-sm center pt-md" aria-label={copy.today.limitReached}>
      <div className="asterism" aria-hidden="true">* * *</div>
      <h1 className="display">{copy.today.limitHeading(settings.dailyCap)}</h1>
      <p className="lede">{copy.today.waiting(waiting)}</p>
      <button className="btn btn-secondary btn-block mt-md" onClick={onOneMore}>
        {copy.today.oneMore}
      </button>
      <button className="link small mt-sm" onClick={() => nav.goTab("you")}>
        {copy.today.raiseLimit}
      </button>
    </section>
  );
}

function DayDone({ session }: { session: Session }) {
  return (
    <section className="stack gap-sm center pt-sm" aria-label={copy.today.allCaughtUp}>
      <div className="asterism" aria-hidden="true">* * *</div>
      <h1 className="display">{copy.today.allCaughtUp}</h1>
      <div className="pips mt-sm" aria-hidden="true">
        {session.results.map((r) => (
          <div key={r.tuneId} className={`pip ${r.grade}`} />
        ))}
      </div>
    </section>
  );
}

function NothingDue() {
  return (
    <section className="stack gap-2xs" aria-label={copy.today.review}>
      <span className="eyebrow">{copy.today.review}</span>
      <h1 className="h2">{copy.today.nothingDue}</h1>
    </section>
  );
}

function LearningShelf({ learning, emphasise }: { learning: Tune[]; emphasise: boolean }) {
  const nav = useNav();
  if (learning.length === 0) {
    return (
      <button className="shelf" onClick={() => nav.goTab("tunes", "find")}>
        <span style={{ color: "var(--color-accent)" }}>
          <PlusIcon size={22} />
        </span>
        <span className="grow">
          <span style={{ fontWeight: 600, display: "block" }}>{copy.today.startNew}</span>
        </span>
        <span style={{ color: "var(--color-muted)" }}>
          <ChevronIcon />
        </span>
      </button>
    );
  }

  if (emphasise) {
    const t = learning[0];
    const total = getBarCount(t.id);
    return (
      <section className="set-card" aria-label={copy.common.learning}>
        <span className="eyebrow accent">{copy.common.learning}</span>
        <div className="hrow gap-md">
          {total ? <Ring done={t.learntBars.length} total={total} /> : null}
          <div className="grow">
            <div className="h2">{t.title}</div>
            <div className="small">
              {t.type}
              {total ? ` · ${copy.common.barsLearnt(t.learntBars.length, total)}` : ""} · {t.tempo} {copy.common.bpm}
            </div>
          </div>
        </div>
        <button className="btn btn-primary btn-block btn-lg" onClick={() => nav.openLearning(t.id)}>
          {copy.common.keepLearning}
        </button>
      </section>
    );
  }

  return (
    <section aria-label={copy.common.learning}>
      <div className="sect" style={{ paddingTop: 0 }}>
        <span className="eyebrow">{copy.common.learning}</span>
        {learning.length > 2 && (
          <button className="link small" onClick={() => nav.goTab("tunes", "mine")}>
            {copy.today.seeAll(learning.length)}
          </button>
        )}
      </div>
      <div className="stack gap-xs mt-sm">
        {learning.slice(0, 2).map((t) => {
          const total = getBarCount(t.id);
          return (
            <div key={t.id} className="shelf">
              {total ? <Ring done={t.learntBars.length} total={total} /> : null}
              <div className="grow">
                <div className="row-title">{t.title}</div>
                <div className="row-sub">{total ? copy.common.barsLearnt(t.learntBars.length, total) : t.type}</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => nav.openLearning(t.id)}>
                {copy.today.continueLearning}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Welcome() {
  const nav = useNav();
  return (
    <div className="stack pt-lg" style={{ minHeight: "calc(100vh - 200px)" }}>
      <h1 className="display mt-xs">{copy.today.welcome}</h1>
      <div className="stack gap-sm push pt-lg">
        <button className="btn btn-primary btn-block btn-lg" onClick={() => nav.goTab("tunes", "find")}>
          {copy.common.browseLibrary}
        </button>
        <button className="btn btn-secondary btn-block" onClick={() => nav.editTune(null)}>
          {copy.common.addOwnTune}
        </button>
      </div>
    </div>
  );
}

function TodaySkeleton() {
  return (
    <div className="stack gap-md pt-md" aria-busy="true" aria-label={copy.app.loading}>
      <div className="sk" style={{ width: 80, height: 11 }} />
      <div className="week">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="wd">
            <i style={{ borderColor: "var(--color-paper-3)" }} />
          </div>
        ))}
      </div>
      <div className="sk" style={{ height: 210, borderRadius: 14 }} />
      <div className="sk" style={{ height: 80, borderRadius: 12 }} />
    </div>
  );
}
