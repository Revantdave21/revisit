import { useMemo } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  Coffee,
  Layers,
  Leaf,
  Play,
  Plus,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { AppState, Energy, Session, Topic, View } from '../types';
import {
  dayOfWeek,
  diffDays,
  formatLongDate,
  formatMinutes,
  formatShortDate,
  formatTime,
  getWeekDays,
  parseDateId,
} from '../lib/dates';
import { getBlockCount, getBlockDuration, getStudyStats } from '../lib/engine';
import {
  ENERGY_HINTS,
  ENERGY_LABELS,
  ENERGY_ORDER,
  KindChip,
  ProgressBar,
  RecallBadge,
  SubjectPill,
  buildSubjectColors,
  colorForSubject,
  cx,
  examCountdown,
  greetingForHour,
  kindTone,
  passMeta,
  revisitProgress,
  sessionTimeRange,
} from './ui';

interface TodayViewProps {
  state: AppState;
  energy: Energy;
  today: string;
  now: Date;
  onEnergyChange: (energy: Energy) => void;
  onStartRecall: (sessionId: string) => void;
  onAddTopic: () => void;
  onTrySample: () => void;
  onOpenSettings: () => void;
  onNavigate: (view: View) => void;
}

const ENERGY_ICONS: Record<Energy, LucideIcon> = {
  light: Leaf,
  medium: Coffee,
  deep: Zap,
};

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

function byTime(a: Session, b: Session): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
  return a.id.localeCompare(b.id);
}

export function TodayView({
  state,
  energy,
  today,
  now,
  onEnergyChange,
  onStartRecall,
  onAddTopic,
  onTrySample,
  onOpenSettings,
  onNavigate,
}: TodayViewProps) {
  const { topics, sessions, settings } = state;
  const subjectColors = useMemo(() => buildSubjectColors(topics), [topics]);
  const topicById = useMemo(() => {
    const map = new Map<string, Topic>();
    for (const topic of topics) map.set(topic.id, topic);
    return map;
  }, [topics]);

  const activeTopics = useMemo(() => topics.filter((topic) => !topic.archived), [topics]);

  const todaySessions = useMemo(
    () =>
      sessions
        .filter((session) => session.date === today && topicById.has(session.topicId))
        .sort(byTime),
    [sessions, today, topicById],
  );

  const nextSession = todaySessions.find((session) => !session.completed) ?? null;

  const nextAfterToday = useMemo(
    () =>
      sessions
        .filter(
          (session) =>
            session.date > today && !session.completed && topicById.has(session.topicId),
        )
        .sort(byTime)[0] ?? null,
    [sessions, today, topicById],
  );

  const stats = useMemo(() => getStudyStats(sessions, today), [sessions, today]);

  const upcomingExams = useMemo(
    () =>
      activeTopics
        .filter((topic) => diffDays(today, topic.examDate) >= 0)
        .sort((a, b) => {
          if (a.examDate !== b.examDate) return a.examDate < b.examDate ? -1 : 1;
          return a.name.localeCompare(b.name);
        })
        .slice(0, 4),
    [activeTopics, today],
  );

  const weekDays = useMemo(() => getWeekDays(today, 1), [today]);
  const weekStart = weekDays[0];
  const weekEnd = weekDays[6];

  const weekSessions = useMemo(
    () =>
      sessions
        .filter(
          (session) =>
            session.date >= weekStart &&
            session.date <= weekEnd &&
            topicById.has(session.topicId),
        )
        .sort(byTime),
    [sessions, weekStart, weekEnd, topicById],
  );
  const weekDone = weekSessions.filter((session) => session.completed).length;
  const weekTotal = weekSessions.length;

  const interleave = useMemo(() => {
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const session of weekSessions) {
      const topic = topicById.get(session.topicId);
      if (!topic) continue;
      if (!counts.has(topic.subject)) order.push(topic.subject);
      counts.set(topic.subject, (counts.get(topic.subject) ?? 0) + 1);
    }
    return order.map((subject) => ({ subject, count: counts.get(subject) ?? 0 }));
  }, [weekSessions, topicById]);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const greeting = greetingForHour(now.getHours());
  const displayName = settings.name.trim() || 'there';
  const blockDuration = getBlockDuration(energy);
  const blockCount = getBlockCount(settings.dailyMinutes, energy);
  const doneToday = todaySessions.filter((session) => session.completed).length;

  /* ---------------- Empty plan: no active topics ---------------- */
  if (activeTopics.length === 0) {
    return (
      <div className="view today-view">
        <header className="view-head today-head">
          <div>
            <p className="eyebrow">
              {greeting}, {displayName}
            </p>
            <h1 className="display-title">
              Let&rsquo;s make it <em>stick.</em>
            </h1>
          </div>
          <div className="date-pill">
            <CalendarDays size={16} aria-hidden="true" />
            <span>{formatLongDate(today)}</span>
          </div>
        </header>

        <section className="empty-plan" aria-labelledby="empty-plan-title">
          <div className="empty-plan-art" aria-hidden="true">
            <div className="empty-plan-card empty-plan-card-c" />
            <div className="empty-plan-card empty-plan-card-b" />
            <div className="empty-plan-card empty-plan-card-a">
              <span className="empty-plan-line empty-plan-line-lg" />
              <span className="empty-plan-line" />
              <span className="empty-plan-line empty-plan-line-sm" />
              <span className="empty-plan-stamp">
                <Sparkles size={20} />
              </span>
            </div>
          </div>
          <p className="eyebrow">A fresh notebook</p>
          <h2 id="empty-plan-title" className="empty-plan-title">
            Your plan starts with <em>one topic.</em>
          </h2>
          <p className="empty-plan-copy">
            Add a subject, its exam date and how confident you feel today. Revisit maps the next two
            weeks into short, interleaved recall sittings &mdash; and reshuffles them after every
            check-in.
          </p>
          <div className="empty-plan-actions">
            <button type="button" className="btn btn-terracotta btn-lg" onClick={onAddTopic}>
              <Plus size={18} aria-hidden="true" />
              Add your first topic
            </button>
            <button type="button" className="btn btn-outline btn-lg" onClick={onTrySample}>
              Try sample plan
            </button>
          </div>
          <ol className="empty-plan-steps">
            <li>
              <span className="step-num">01</span>
              <span>
                <strong>Learn it once</strong>
                <small>A focused first pass on the topic.</small>
              </span>
            </li>
            <li>
              <span className="step-num">02</span>
              <span>
                <strong>Revisit three times</strong>
                <small>Spaced just before you&rsquo;d forget.</small>
              </span>
            </li>
            <li>
              <span className="step-num">03</span>
              <span>
                <strong>Check in after each</strong>
                <small>Shaky or blank adds a repair sitting.</small>
              </span>
            </li>
          </ol>
        </section>
      </div>
    );
  }

  const nextTopic = nextSession ? topicById.get(nextSession.topicId) ?? null : null;
  const nextAfterTopic = nextAfterToday ? topicById.get(nextAfterToday.topicId) ?? null : null;
  const nextAfterExam = nextAfterTopic ? examCountdown(nextAfterTopic.examDate, today) : null;

  return (
    <div className="view today-view">
      <header className="view-head today-head">
        <div>
          <p className="eyebrow">
            {greeting}, {displayName}
          </p>
          <h1 className="display-title">
            Let&rsquo;s make it <em>stick.</em>
          </h1>
        </div>
        <div className="date-pill">
          <CalendarDays size={16} aria-hidden="true" />
          <span>{formatLongDate(today)}</span>
        </div>
      </header>

      <div className="today-grid">
        <div className="today-main">
          {/* ---------------- Next up / all clear ---------------- */}
          {nextSession && nextTopic ? (
            <section className="hero-card" aria-labelledby="next-up-title">
              <div className="hero-pattern" aria-hidden="true" />
              <div className="hero-top">
                <span className="hero-kicker">
                  <span className="hero-kicker-dot" aria-hidden="true" />
                  Next up
                </span>
                <span className="hero-progress">
                  {doneToday} of {todaySessions.length} done today
                </span>
              </div>

              <div className="hero-body">
                <div className="hero-copy">
                  <div className="hero-chips">
                    <KindChip session={nextSession} onDark />
                    <span className="hero-pass">{passMeta(nextSession)}</span>
                  </div>
                  <h2 id="next-up-title" className="hero-topic">
                    {nextTopic.name}
                  </h2>
                  <div className="hero-meta">
                    <SubjectPill subject={nextTopic.subject} colors={subjectColors} onDark />
                    <span className="hero-meta-item">
                      <Clock size={14} aria-hidden="true" />
                      {formatTime(nextSession.startMinute)} &ndash;{' '}
                      {sessionTimeRange(nextSession)}
                    </span>
                    <span className="hero-meta-item">
                      <Timer size={14} aria-hidden="true" />
                      {nextSession.duration} min
                    </span>
                  </div>
                  <div className="hero-exam-row">
                    {(() => {
                      const countdown = examCountdown(nextTopic.examDate, today);
                      return (
                        <span
                          className={cx(
                            'hero-exam',
                            countdown.passed && 'is-passed',
                            countdown.soon && 'is-soon',
                          )}
                        >
                          <Target size={14} aria-hidden="true" />
                          {countdown.passed
                            ? `Exam was ${formatShortDate(nextTopic.examDate, today)}`
                            : countdown.daysLeft === 0
                              ? 'Exam is today — keep it light and steady'
                              : `${nextTopic.subject} exam ${countdown.text}`}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                <div className="hero-dial" aria-hidden="true">
                  <div className="hero-dial-inner">
                    <span className="hero-dial-num">{nextSession.duration}</span>
                    <span className="hero-dial-unit">min focus</span>
                    <span className="hero-dial-rule" />
                    <div className="hero-dial-steps">
                      {[1, 2, 3, 4].map((step) => {
                        const activeStep =
                          nextSession.kind === 'learn' ? 1 : nextSession.pass;
                        const isRepair = nextSession.kind === 'revisit' && nextSession.pass === 0;
                        return (
                          <span
                            key={step}
                            className={cx(
                              'hero-dial-step',
                              !isRepair && step < activeStep && 'is-past',
                              !isRepair && step === activeStep && 'is-now',
                            )}
                          >
                            {!isRepair && step < activeStep ? (
                              <Check size={11} strokeWidth={3} />
                            ) : (
                              step
                            )}
                          </span>
                        );
                      })}
                    </div>
                    <span className="hero-dial-caption">
                      {kindTone(nextSession) === 'repair'
                        ? 'Repair sitting'
                        : nextSession.kind === 'learn'
                          ? 'First pass'
                          : `Revisit ${nextSession.pass}`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="hero-energy">
                <div className="hero-energy-head">
                  <span className="hero-energy-label">Energy right now</span>
                  <span className="hero-energy-hint">
                    {blockDuration} min blocks &middot; {blockCount}{' '}
                    {blockCount === 1 ? 'block' : 'blocks'} today &middot; {ENERGY_HINTS[energy]}
                  </span>
                </div>
                <div
                  className="segmented segmented-dark"
                  role="group"
                  aria-label="Energy mode"
                >
                  {ENERGY_ORDER.map((option) => {
                    const Icon = ENERGY_ICONS[option];
                    const active = energy === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        className={cx('segmented-btn', active && 'is-active')}
                        aria-pressed={active}
                        onClick={() => onEnergyChange(option)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        {ENERGY_LABELS[option]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="hero-cta-row">
                <button
                  type="button"
                  className="btn btn-terracotta btn-lg hero-cta"
                  onClick={() => onStartRecall(nextSession.id)}
                >
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                  Start recall
                </button>
                <span className="hero-cta-note">
                  <Timer size={14} aria-hidden="true" />
                  60-second check-in, then it adapts your plan.
                </span>
              </div>
            </section>
          ) : (
            <section className="allclear-card" aria-labelledby="allclear-title">
              <div className="allclear-head">
                <span className="allclear-check" aria-hidden="true">
                  <Check size={22} strokeWidth={2.6} />
                </span>
                <div>
                  <p className="eyebrow">All done for today</p>
                  <h2 id="allclear-title" className="allclear-title">
                    You&rsquo;re clear for today.
                  </h2>
                </div>
              </div>
              <p className="allclear-copy">
                {todaySessions.length > 0
                  ? `${doneToday} ${doneToday === 1 ? 'sitting' : 'sittings'} logged. Let the day settle — your next recall is already lined up.`
                  : 'Nothing is scheduled for today. Enjoy the breathing room, or adjust your rhythm if you want to study.'}
              </p>

              {nextAfterToday && nextAfterTopic && nextAfterExam ? (
                <div className="allclear-next">
                  <div className="allclear-next-head">
                    <span className="eyebrow">Next planned session</span>
                    <span className="allclear-next-date">
                      {formatShortDate(nextAfterToday.date, today)} &middot;{' '}
                      {formatTime(nextAfterToday.startMinute)}
                    </span>
                  </div>
                  <div className="allclear-next-body">
                    <div>
                      <div className="allclear-next-chips">
                        <KindChip session={nextAfterToday} />
                        <span className="muted-small">{passMeta(nextAfterToday)}</span>
                      </div>
                      <p className="allclear-next-topic">{nextAfterTopic.name}</p>
                      <div className="allclear-next-meta">
                        <SubjectPill subject={nextAfterTopic.subject} colors={subjectColors} />
                        <span className="muted-small">
                          {nextAfterToday.duration} min &middot; {nextAfterExam.text}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-soft"
                      onClick={() => onNavigate('plan')}
                    >
                      See the plan
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="allclear-next allclear-next-empty">
                  <p className="muted-small">
                    Nothing else is planned in the next two weeks. Add another topic or extend your
                    study rhythm to fill the gap.
                  </p>
                  <div className="allclear-next-actions">
                    <button type="button" className="btn btn-soft btn-sm" onClick={onAddTopic}>
                      <Plus size={15} aria-hidden="true" />
                      Add a topic
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={onOpenSettings}
                    >
                      Open settings
                    </button>
                  </div>
                </div>
              )}

              <div className="allclear-energy">
                <span className="hero-energy-label">Energy right now</span>
                <div
                  className="segmented segmented-soft"
                  role="group"
                  aria-label="Energy mode"
                >
                  {ENERGY_ORDER.map((option) => {
                    const Icon = ENERGY_ICONS[option];
                    const active = energy === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        className={cx('segmented-btn', active && 'is-active')}
                        aria-pressed={active}
                        onClick={() => onEnergyChange(option)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        {ENERGY_LABELS[option]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* ---------------- Today's rhythm ---------------- */}
          {todaySessions.length > 0 && (
            <section className="card rhythm-card" aria-labelledby="rhythm-title">
              <div className="card-head">
                <div>
                  <h2 id="rhythm-title" className="card-title">
                    Today&rsquo;s rhythm
                  </h2>
                  <p className="card-sub">Short sits, alternating subjects, all before the day runs out.</p>
                </div>
                <span className="card-meta">
                  {doneToday} of {todaySessions.length} done
                </span>
              </div>

              <ol className="rhythm-list">
                {todaySessions.map((session) => {
                  const topic = topicById.get(session.topicId);
                  if (!topic) return null;
                  const isNext = nextSession?.id === session.id;
                  const isPastDue =
                    !session.completed &&
                    session.startMinute + session.duration < nowMinutes;
                  return (
                    <li
                      key={session.id}
                      className={cx(
                        'rhythm-row',
                        session.completed && 'is-done',
                        isNext && !isPastDue && 'is-next',
                        isPastDue && 'is-past-due',
                      )}
                    >
                      <div className="rhythm-time">
                        <span className="rhythm-time-main">{formatTime(session.startMinute)}</span>
                        <span className="rhythm-time-dur">{session.duration} min</span>
                      </div>
                      <div className="rhythm-rail" aria-hidden="true">
                        <span className="rhythm-node">
                          {session.completed ? <Check size={11} strokeWidth={3.2} /> : null}
                        </span>
                      </div>
                      <div className="rhythm-body">
                        <div className="rhythm-top">
                          <KindChip session={session} />
                          <span className="rhythm-pass">{passMeta(session)}</span>
                          {isPastDue && <span className="late-tag">Past its slot</span>}
                          {isNext && !isPastDue && <span className="next-tag">Up next</span>}
                        </div>
                        <p className="rhythm-topic">{topic.name}</p>
                        <div className="rhythm-meta">
                          <SubjectPill subject={topic.subject} colors={subjectColors} />
                        </div>
                      </div>
                      <div className="rhythm-action">
                        {session.completed ? (
                          <div className="rhythm-done">
                            <RecallBadge recall={session.recall} />
                            {typeof session.actualMinutes === 'number' && (
                              <span className="rhythm-spent">
                                {session.actualMinutes} min
                              </span>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            className={cx(
                              'btn btn-sm',
                              isNext ? 'btn-terracotta' : 'btn-soft',
                            )}
                            onClick={() => onStartRecall(session.id)}
                          >
                            <Play size={14} fill="currentColor" aria-hidden="true" />
                            Start recall
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {/* ---------------- This week ---------------- */}
          <section className="card week-card" aria-labelledby="week-title">
            <div className="card-head">
              <div>
                <h2 id="week-title" className="card-title">
                  This week
                </h2>
                <p className="card-sub">
                  {formatShortDate(weekStart, today)} &ndash; {formatShortDate(weekEnd, today)}
                </p>
              </div>
              <span className="card-meta">
                {weekDone} of {weekTotal} {weekTotal === 1 ? 'session' : 'sessions'} done
              </span>
            </div>

            <div className="week-strip">
              {weekDays.map((dayId) => {
                const daySessions = weekSessions.filter((session) => session.date === dayId);
                const dayDone = daySessions.filter((session) => session.completed).length;
                const isToday = dayId === today;
                const isPast = dayId < today;
                const date = parseDateId(dayId);
                return (
                  <div
                    key={dayId}
                    className={cx(
                      'week-day',
                      isToday && 'is-today',
                      isPast && 'is-past',
                      daySessions.length === 0 && 'is-free',
                    )}
                    aria-label={`${formatLongDate(dayId)}: ${dayDone} of ${daySessions.length} sessions done${isToday ? ' (today)' : ''}`}
                  >
                    <span className="week-day-name" aria-hidden="true">
                      {WEEKDAY_INITIALS[dayOfWeek(dayId)]}
                    </span>
                    <span className="week-day-num" aria-hidden="true">
                      {date.getDate()}
                    </span>
                    <span className="week-day-dots" aria-hidden="true">
                      {daySessions.length === 0 ? (
                        <span className="week-dot week-dot-free" />
                      ) : (
                        daySessions.slice(0, 5).map((session) => (
                          <span
                            key={session.id}
                            className={cx(
                              'week-dot',
                              session.completed ? 'is-done' : 'is-todo',
                              session.kind === 'learn' && !session.completed && 'is-learn',
                              session.pass === 0 && !session.completed && 'is-repair',
                            )}
                          />
                        ))
                      )}
                    </span>
                    <span className="week-day-count" aria-hidden="true">
                      {daySessions.length > 0 ? `${dayDone}/${daySessions.length}` : '\u00a0'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="week-caption">
              <span>
                <strong>{weekDone}</strong> of <strong>{weekTotal}</strong>{' '}
                {weekTotal === 1 ? 'session' : 'sessions'} done this week
              </span>
              <ProgressBar
                value={weekTotal === 0 ? 0 : (weekDone / weekTotal) * 100}
                tone="forest"
                label="Weekly sessions completed"
              />
            </div>
          </section>
        </div>

        {/* ---------------- Right rail ---------------- */}
        <aside className="today-rail" aria-label="Study overview">
          <section className="stat-grid" aria-label="Study stats">
            <div className="stat-tile">
              <span className="stat-icon" aria-hidden="true">
                <Check size={16} />
              </span>
              <span className="stat-value">{stats.sessionsCompleted}</span>
              <span className="stat-label">Sessions done</span>
            </div>
            <div className="stat-tile">
              <span className="stat-icon" aria-hidden="true">
                <TrendingUp size={16} />
              </span>
              <span className="stat-value">
                {stats.recallRate === null ? '\u2014' : `${stats.recallRate}%`}
              </span>
              <span className="stat-label">Recall rate</span>
            </div>
            <div className="stat-tile">
              <span className="stat-icon" aria-hidden="true">
                <Timer size={16} />
              </span>
              <span className="stat-value">{formatMinutes(stats.totalMinutes)}</span>
              <span className="stat-label">Focus time</span>
            </div>
            <div className="stat-tile">
              <span className="stat-icon" aria-hidden="true">
                <CalendarDays size={16} />
              </span>
              <span className="stat-value">{stats.activeDays}</span>
              <span className="stat-label">Active days</span>
            </div>
          </section>

          <section className="card rail-card" aria-labelledby="exams-title">
            <div className="card-head card-head-tight">
              <h2 id="exams-title" className="card-title card-title-sm">
                Upcoming exams
              </h2>
            </div>
            {upcomingExams.length === 0 ? (
              <p className="rail-empty">
                No exams ahead yet. Add a topic with an exam date and it will show up here.
              </p>
            ) : (
              <ul className="exam-list">
                {upcomingExams.map((topic) => {
                  const countdown = examCountdown(topic.examDate, today);
                  const progress = revisitProgress(topic.id, sessions);
                  const color = colorForSubject(topic.subject, subjectColors);
                  return (
                    <li key={topic.id} className="exam-item">
                      <div className="exam-item-top">
                        <span className="exam-subject">
                          <span
                            className="subject-dot"
                            style={{ background: color }}
                            aria-hidden="true"
                          />
                          {topic.subject}
                        </span>
                        <span
                          className={cx(
                            'exam-days',
                            countdown.soon && 'is-soon',
                            countdown.passed && 'is-passed',
                          )}
                        >
                          {countdown.text}
                        </span>
                      </div>
                      <p className="exam-name">{topic.name}</p>
                      <div className="exam-foot">
                        <ProgressBar
                          value={progress.percent}
                          tone={countdown.soon ? 'terracotta' : 'forest'}
                          label={`${topic.name}: ${progress.done} of ${progress.target} revisits done`}
                        />
                        <span className="exam-progress-text">
                          {progress.done}/{progress.target} revisits
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="interleave-card" aria-labelledby="interleave-title">
            <div className="interleave-head">
              <span className="interleave-icon" aria-hidden="true">
                <Layers size={17} />
              </span>
              <h2 id="interleave-title" className="card-title card-title-sm">
                Interleaving
              </h2>
            </div>
            {interleave.length > 0 ? (
              <ul className="interleave-list">
                {interleave.map(({ subject, count }) => (
                  <li key={subject}>
                    <span
                      className="subject-dot"
                      style={{ background: colorForSubject(subject, subjectColors) }}
                      aria-hidden="true"
                    />
                    <span className="interleave-subject">{subject}</span>
                    <span className="interleave-count">
                      {count} {count === 1 ? 'sitting' : 'sittings'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rail-empty rail-empty-tight">
                No sittings planned this week yet.
              </p>
            )}
            <p className="interleave-note">
              Switching subjects forces your brain to retrieve, not just repeat.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
