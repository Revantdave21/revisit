import { useMemo } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  Clock,
  Download,
  Play,
  Plus,
  Settings,
} from 'lucide-react';
import type { AppState, Session, Topic, View } from '../types';
import {
  addDays,
  formatLongDate,
  formatMinutes,
  formatShortDate,
  formatTime,
  parseDateId,
} from '../lib/dates';
import { DEFAULT_HORIZON_DAYS } from '../lib/engine';
import {
  KindChip,
  RecallBadge,
  SubjectPill,
  buildSubjectColors,
  cx,
  passLabel,
  pluralize,
} from './ui';

interface PlanViewProps {
  state: AppState;
  today: string;
  onExportIcs: () => void;
  onAddTopic: () => void;
  onOpenSettings: () => void;
  onStartRecall: (sessionId: string) => void;
  onNavigate: (view: View) => void;
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function planDayTitle(dayId: string, today: string): string {
  const date = parseDateId(dayId);
  const short = `${WEEKDAYS_SHORT[date.getDay()]}, ${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
  if (dayId === today) return `Today \u00b7 ${short}`;
  if (dayId === addDays(today, 1)) return `Tomorrow \u00b7 ${short}`;
  return short;
}

export function PlanView({
  state,
  today,
  onExportIcs,
  onAddTopic,
  onOpenSettings,
  onStartRecall,
  onNavigate,
}: PlanViewProps) {
  const { topics, sessions } = state;
  const subjectColors = useMemo(() => buildSubjectColors(topics), [topics]);
  const topicById = useMemo(() => {
    const map = new Map<string, Topic>();
    for (const topic of topics) map.set(topic.id, topic);
    return map;
  }, [topics]);

  const activeTopics = useMemo(() => topics.filter((topic) => !topic.archived), [topics]);
  /* The engine horizon is inclusive: today through today + DEFAULT_HORIZON_DAYS. */
  const dayIds = useMemo(
    () => Array.from({ length: DEFAULT_HORIZON_DAYS + 1 }, (_, index) => addDays(today, index)),
    [today],
  );
  const lastDay = dayIds[dayIds.length - 1];

  const daysWithSessions = useMemo(() => {
    const inRange = sessions
      .filter(
        (session) =>
          session.date >= today &&
          session.date <= lastDay &&
          topicById.has(session.topicId),
      )
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
        return a.id.localeCompare(b.id);
      });
    const grouped = new Map<string, Session[]>();
    for (const session of inRange) {
      const list = grouped.get(session.date);
      if (list) list.push(session);
      else grouped.set(session.date, [session]);
    }
    return dayIds
      .filter((dayId) => grouped.has(dayId))
      .map((dayId) => ({ dayId, sessions: grouped.get(dayId) ?? [] }));
  }, [sessions, today, lastDay, dayIds, topicById]);

  const totalSessions = daysWithSessions.reduce((sum, day) => sum + day.sessions.length, 0);
  const totalMinutes = daysWithSessions.reduce(
    (sum, day) => sum + day.sessions.reduce((inner, session) => inner + session.duration, 0),
    0,
  );
  const hasToday = daysWithSessions.some((day) => day.dayId === today);

  return (
    <div className="view plan-view">
      <header className="view-head plan-head">
        <div>
          <p className="eyebrow">Two-week outlook</p>
          <h1 className="display-title">
            Your next <em>two weeks</em>
          </h1>
          <p className="view-sub">
            Interleaved sittings, spaced just before you&rsquo;d forget. Finished check-ins stay
            put; the rest quietly reshuffles as you go.
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={onExportIcs}>
          <Download size={17} aria-hidden="true" />
          Export .ics
        </button>
      </header>

      {totalSessions === 0 ? (
        <section className="plan-empty" aria-labelledby="plan-empty-title">
          <span className="plan-empty-icon" aria-hidden="true">
            <CalendarRange size={26} />
          </span>
          <h2 id="plan-empty-title" className="plan-empty-title">
            {activeTopics.length === 0
              ? 'Nothing planned yet.'
              : 'No sittings in the next two weeks.'}
          </h2>
          {activeTopics.length === 0 ? (
            <p className="plan-empty-copy">
              Add your first topic and Revisit will lay out the next two weeks of spaced recall
              around your exam dates and study rhythm.
            </p>
          ) : (
            <p className="plan-empty-copy">
              Your active topics have exam dates that may be too close or already past for the
              spacing rhythm to fit. Try a later exam date, or adjust your study days and daily
              minutes in Settings.
            </p>
          )}
          <div className="plan-empty-actions">
            <button type="button" className="btn btn-terracotta" onClick={onAddTopic}>
              <Plus size={17} aria-hidden="true" />
              Add topic
            </button>
            <button type="button" className="btn btn-outline" onClick={onOpenSettings}>
              <Settings size={16} aria-hidden="true" />
              Open settings
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="plan-summary" aria-label="Plan summary">
            <span className="plan-summary-chip">
              <CalendarDays size={15} aria-hidden="true" />
              {totalSessions} {pluralize(totalSessions, 'sitting')} planned
            </span>
            <span className="plan-summary-chip">
              <Clock size={15} aria-hidden="true" />
              {formatMinutes(totalMinutes)} of focus
            </span>
            <span className="plan-summary-chip plan-summary-range">
              {formatShortDate(today, today)} &ndash; {formatShortDate(lastDay, today)}
            </span>
          </div>

          <div className="plan-days">
            {!hasToday && (
              <section className="plan-rest" aria-labelledby="plan-rest-title">
                <span className="plan-rest-icon" aria-hidden="true">
                  <Check size={17} />
                </span>
                <div className="plan-rest-copy">
                  <h2 id="plan-rest-title" className="plan-rest-title">
                    Today is clear &mdash; no sittings scheduled.
                  </h2>
                  <p>
                    {daysWithSessions[0]
                      ? `Your next sitting is ${planDayTitle(daysWithSessions[0].dayId, today)} at ${formatTime(daysWithSessions[0].sessions[0].startMinute)}. Want more practice today? Adjust your study days or daily minutes in Settings.`
                      : 'Adjust your study days or daily minutes in Settings.'}
                  </p>
                </div>
                <div className="plan-rest-actions">
                  <button type="button" className="btn btn-soft btn-sm" onClick={onOpenSettings}>
                    <Settings size={15} aria-hidden="true" />
                    Settings
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onAddTopic}>
                    <Plus size={15} aria-hidden="true" />
                    Add topic
                  </button>
                </div>
              </section>
            )}

            {daysWithSessions.map(({ dayId, sessions: daySessions }) => {
              const dayDone = daySessions.filter((session) => session.completed).length;
              const dayMinutes = daySessions.reduce((sum, session) => sum + session.duration, 0);
              const isToday = dayId === today;
              return (
                <section
                  key={dayId}
                  className={cx('plan-day', isToday && 'is-today')}
                  aria-labelledby={`plan-day-${dayId}`}
                >
                  <header className="plan-day-head">
                    <div className="plan-day-title-wrap">
                      <h2 id={`plan-day-${dayId}`} className="plan-day-title">
                        {planDayTitle(dayId, today)}
                      </h2>
                      <span className="plan-day-long">{formatLongDate(dayId)}</span>
                    </div>
                    <div className="plan-day-meta">
                      <span>
                        {daySessions.length} {pluralize(daySessions.length, 'session')}
                      </span>
                      <span className="plan-day-meta-dot" aria-hidden="true" />
                      <span>{formatMinutes(dayMinutes)}</span>
                      {dayDone > 0 && (
                        <>
                          <span className="plan-day-meta-dot" aria-hidden="true" />
                          <span className="plan-day-done">
                            {dayDone} done
                          </span>
                        </>
                      )}
                    </div>
                  </header>

                  <ul className="plan-rows">
                    {daySessions.map((session) => {
                      const topic = topicById.get(session.topicId);
                      if (!topic) return null;
                      const canStart = isToday && !session.completed;
                      return (
                        <li
                          key={session.id}
                          className={cx(
                            'plan-row',
                            session.completed && 'is-done',
                            canStart && 'is-actionable',
                          )}
                        >
                          <div className="plan-row-time">
                            <span className="plan-row-start">{formatTime(session.startMinute)}</span>
                            <span className="plan-row-dur">{session.duration} min</span>
                          </div>
                          <div className="plan-row-main">
                            <div className="plan-row-chips">
                              <KindChip session={session} />
                              <span className="plan-row-pass">
                                {session.kind === 'learn'
                                  ? 'First learn'
                                  : session.pass === 0
                                    ? 'Repair pass'
                                    : `Pass ${session.pass} of 4`}
                              </span>
                            </div>
                            <p className="plan-row-topic">{topic.name}</p>
                            <div className="plan-row-meta">
                              <SubjectPill subject={topic.subject} colors={subjectColors} />
                              <span className="plan-row-dur-inline">
                                {session.duration} min &middot; {passLabel(session)}
                              </span>
                            </div>
                          </div>
                          <div className="plan-row-action">
                            {session.completed ? (
                              <div className="plan-row-done">
                                <span className="done-check" aria-hidden="true">
                                  <Check size={12} strokeWidth={3.2} />
                                </span>
                                <RecallBadge recall={session.recall} />
                              </div>
                            ) : canStart ? (
                              <button
                                type="button"
                                className="btn btn-terracotta btn-sm"
                                onClick={() => onStartRecall(session.id)}
                              >
                                <Play size={14} fill="currentColor" aria-hidden="true" />
                                Start recall
                              </button>
                            ) : (
                              <span className="plan-row-waiting">Planned</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>

          <div className="plan-foot">
            <p className="plan-note">
              Study days &amp; daily minutes can be changed in{' '}
              <button type="button" className="link-btn" onClick={onOpenSettings}>
                Settings
              </button>
              .
            </p>
            <button type="button" className="link-btn" onClick={() => onNavigate('topics')}>
              Manage topics
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
