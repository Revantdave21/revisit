import { useMemo, useState } from 'react';
import { Clock, LibraryBig, Timer, TrendingUp } from 'lucide-react';
import type { AppState, Recall, Topic } from '../types';
import {
  formatMinutes,
  formatShortDate,
  formatTime,
  parseDateId,
} from '../lib/dates';
import { getStudyStats } from '../lib/engine';
import {
  RECALL_LABELS,
  RECALL_ORDER,
  RecallBadge,
  SubjectPill,
  buildSubjectColors,
  cx,
  passLabel,
} from './ui';

interface LibraryViewProps {
  state: AppState;
  today: string;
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

type RecallFilter = 'all' | Recall;

interface LibraryEntry {
  id: string;
  date: string;
  startMinute: number;
  recall: Recall | undefined;
  minutes: number;
  topic: Topic;
  label: string;
}

export function LibraryView({ state, today }: LibraryViewProps) {
  const { topics, sessions } = state;
  const [subject, setSubject] = useState<string>('all');
  const [recall, setRecall] = useState<RecallFilter>('all');

  const subjectColors = useMemo(() => buildSubjectColors(topics), [topics]);
  const stats = useMemo(() => getStudyStats(sessions, today), [sessions, today]);

  const entries = useMemo<LibraryEntry[]>(() => {
    const topicById = new Map<string, Topic>();
    for (const topic of topics) topicById.set(topic.id, topic);
    const list: LibraryEntry[] = [];
    for (const session of sessions) {
      if (!session.completed) continue;
      const topic = topicById.get(session.topicId);
      if (!topic) continue;
      list.push({
        id: session.id,
        date: session.date,
        startMinute: session.startMinute,
        recall: session.recall,
        minutes: session.actualMinutes ?? session.duration,
        topic,
        label: passLabel(session),
      });
    }
    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.startMinute !== b.startMinute) return b.startMinute - a.startMinute;
      return a.id.localeCompare(b.id);
    });
  }, [sessions, topics]);

  const subjects = useMemo(() => {
    const list: string[] = [];
    for (const entry of entries) {
      if (!list.includes(entry.topic.subject)) list.push(entry.topic.subject);
    }
    return list.sort((a, b) => a.localeCompare(b));
  }, [entries]);

  const activeSubject = subject === 'all' || subjects.includes(subject) ? subject : 'all';

  const filtered = useMemo(
    () =>
      entries.filter((entry) => {
        if (activeSubject !== 'all' && entry.topic.subject !== activeSubject) return false;
        if (recall !== 'all' && entry.recall !== recall) return false;
        return true;
      }),
    [entries, activeSubject, recall],
  );

  const recallCounts = useMemo(() => {
    const counts: Record<Recall, number> = { nailed: 0, shaky: 0, again: 0 };
    for (const entry of entries) {
      if (activeSubject !== 'all' && entry.topic.subject !== activeSubject) continue;
      if (entry.recall) counts[entry.recall] += 1;
    }
    return counts;
  }, [entries, activeSubject]);

  const subjectScopedTotal = useMemo(
    () =>
      entries.filter(
        (entry) => activeSubject === 'all' || entry.topic.subject === activeSubject,
      ).length,
    [entries, activeSubject],
  );

  return (
    <div className="view library-view">
      <header className="view-head library-head">
        <div>
          <p className="eyebrow">Check-in history</p>
          <h1 className="display-title">
            Your recall <em>library</em>
          </h1>
          <p className="view-sub">
            Every logged check-in, newest first. Look for patterns &mdash; the topics you marked
            Shaky or Again are exactly where the next repair sitting goes.
          </p>
        </div>
      </header>

      <section className="library-summary" aria-label="Recall summary">
        <div className="library-chip">
          <span className="library-chip-icon" aria-hidden="true">
            <LibraryBig size={17} />
          </span>
          <span className="library-chip-body">
            <strong>{stats.sessionsCompleted}</strong>
            <small>{stats.sessionsCompleted === 1 ? 'session logged' : 'sessions logged'}</small>
          </span>
        </div>
        <div className="library-chip">
          <span className="library-chip-icon" aria-hidden="true">
            <TrendingUp size={17} />
          </span>
          <span className="library-chip-body">
            <strong>{stats.recallRate === null ? '\u2014' : `${stats.recallRate}%`}</strong>
            <small>recall rate</small>
          </span>
        </div>
        <div className="library-chip">
          <span className="library-chip-icon" aria-hidden="true">
            <Timer size={17} />
          </span>
          <span className="library-chip-body">
            <strong>{formatMinutes(stats.totalMinutes)}</strong>
            <small>focus time</small>
          </span>
        </div>
      </section>

      {entries.length === 0 ? (
        <section className="library-empty" aria-labelledby="library-empty-title">
          <span className="library-empty-icon" aria-hidden="true">
            <LibraryBig size={26} />
          </span>
          <h2 id="library-empty-title" className="library-empty-title">
            Your library is waiting for its first check-in.
          </h2>
          <p className="library-empty-copy">
            Finish a recall sitting from Today and rate how it came back. Each entry lands here
            with the recall, the minutes spent and the repair revisit it triggered.
          </p>
        </section>
      ) : (
        <>
          <div className="library-filters">
            <label className="select-field">
              <span className="select-label">Subject</span>
              <select
                className="select-input"
                value={activeSubject}
                onChange={(event) => setSubject(event.target.value)}
                aria-label="Filter by subject"
              >
                <option value="all">All subjects</option>
                {subjects.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>

            <div className="pill-filter" role="group" aria-label="Filter by recall">
              <button
                type="button"
                className={cx('pill-filter-btn', recall === 'all' && 'is-active')}
                aria-pressed={recall === 'all'}
                onClick={() => setRecall('all')}
              >
                All
                <span className="pill-count">{subjectScopedTotal}</span>
              </button>
              {RECALL_ORDER.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={cx(
                    'pill-filter-btn',
                    `pill-${option}`,
                    recall === option && 'is-active',
                  )}
                  aria-pressed={recall === option}
                  onClick={() => setRecall(option)}
                >
                  {RECALL_LABELS[option]}
                  <span className="pill-count">{recallCounts[option]}</span>
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="library-none">
              <p>No logged sessions match these filters.</p>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => {
                  setSubject('all');
                  setRecall('all');
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <ul className="library-list">
              {filtered.map((entry) => {
                const date = parseDateId(entry.date);
                const short = formatShortDate(entry.date, today);
                const absolute = `${WEEKDAYS_SHORT[date.getDay()]}, ${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
                const when = short === absolute ? short : `${short} \u00b7 ${absolute}`;
                return (
                  <li key={entry.id} className="library-row">
                    <div className="library-date" aria-hidden="true">
                      <span className="library-date-day">{date.getDate()}</span>
                      <span className="library-date-month">
                        {MONTHS_SHORT[date.getMonth()]}
                      </span>
                    </div>
                    <div className="library-row-main">
                      <div className="library-row-top">
                        <RecallBadge recall={entry.recall} />
                        <span className="library-row-when">
                          {when} &middot; {formatTime(entry.startMinute)}
                        </span>
                      </div>
                      <div className="library-row-title">
                        <h3 className="library-topic">{entry.topic.name}</h3>
                        <SubjectPill subject={entry.topic.subject} colors={subjectColors} />
                      </div>
                      <div className="library-row-meta">
                        <span className="library-pass">{entry.label}</span>
                        <span className="library-meta-dot" aria-hidden="true" />
                        <span className="library-minutes">
                          <Clock size={13} aria-hidden="true" />
                          {entry.minutes} min spent
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
