import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Clock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppState, Session, Topic } from '../types';
import { formatShortDate, formatTime } from '../lib/dates';
import {
  Meter,
  ProgressBar,
  SubjectPill,
  buildSubjectColors,
  confidenceLabel,
  cx,
  difficultyLabel,
  examCountdown,
  pluralize,
  revisitProgress,
} from './ui';

interface TopicsViewProps {
  state: AppState;
  today: string;
  onAddTopic: () => void;
  onEditTopic: (topic: Topic) => void;
  onArchiveTopic: (topicId: string) => void;
  onRestoreTopic: (topicId: string) => void;
  onDeleteTopic: (topicId: string) => void;
  onTrySample: () => void;
}

function nextRevisitFor(topicId: string, sessions: Session[]): Session | null {
  const upcoming = sessions
    .filter((session) => session.topicId === topicId && !session.completed)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
      return a.id.localeCompare(b.id);
    });
  if (upcoming.length === 0) return null;
  return (
    upcoming.find((session) => session.kind === 'revisit') ?? upcoming[0]
  );
}

export function TopicsView({
  state,
  today,
  onAddTopic,
  onEditTopic,
  onArchiveTopic,
  onRestoreTopic,
  onDeleteTopic,
  onTrySample,
}: TopicsViewProps) {
  const { topics, sessions } = state;
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  const subjectColors = useMemo(() => buildSubjectColors(topics), [topics]);

  const activeTopics = useMemo(() => topics.filter((topic) => !topic.archived), [topics]);
  const archivedTopics = useMemo(() => topics.filter((topic) => topic.archived), [topics]);

  const subjects = useMemo(() => {
    const list: string[] = [];
    for (const topic of topics) {
      if (!list.includes(topic.subject)) list.push(topic.subject);
    }
    return list;
  }, [topics]);

  const filter = subjectFilter === 'all' || subjects.includes(subjectFilter) ? subjectFilter : 'all';

  const visibleActive = useMemo(
    () => activeTopics.filter((topic) => filter === 'all' || topic.subject === filter),
    [activeTopics, filter],
  );

  const grouped = useMemo(() => {
    const groups: Array<{ subject: string; topics: Topic[] }> = [];
    for (const subject of subjects) {
      const list = visibleActive
        .filter((topic) => topic.subject === subject)
        .sort((a, b) => {
          if (a.examDate !== b.examDate) return a.examDate < b.examDate ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
      if (list.length > 0) groups.push({ subject, topics: list });
    }
    return groups;
  }, [visibleActive, subjects]);

  const handleDelete = (topic: Topic) => {
    const confirmed = window.confirm(
      `Delete "${topic.name}"? Its sessions and check-ins will be removed from your plan. This cannot be undone.`,
    );
    if (confirmed) onDeleteTopic(topic.id);
  };

  const renderCard = (topic: Topic, archived: boolean) => {
    const countdown = examCountdown(topic.examDate, today);
    const next = nextRevisitFor(topic.id, sessions);
    const progress = revisitProgress(topic.id, sessions);
    return (
      <article
        key={topic.id}
        className={cx('topic-card', archived && 'is-archived')}
        aria-labelledby={`topic-${topic.id}`}
      >
        <div className="topic-card-top">
          <div className="topic-card-tags">
            <SubjectPill subject={topic.subject} colors={subjectColors} />
            {archived && <span className="archived-badge">Archived</span>}
          </div>
          <div className="topic-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label={`Edit ${topic.name}`}
              title="Edit topic"
              onClick={() => onEditTopic(topic)}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
            {archived ? (
              <button
                type="button"
                className="icon-btn"
                aria-label={`Restore ${topic.name}`}
                title="Restore topic"
                onClick={() => onRestoreTopic(topic.id)}
              >
                <ArchiveRestore size={16} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="icon-btn"
                aria-label={`Archive ${topic.name}`}
                title="Archive topic"
                onClick={() => onArchiveTopic(topic.id)}
              >
                <Archive size={16} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="icon-btn icon-btn-danger"
              aria-label={`Delete ${topic.name}`}
              title="Delete topic"
              onClick={() => handleDelete(topic)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        <h3 id={`topic-${topic.id}`} className="topic-name">
          {topic.name}
        </h3>

        <div className="topic-exam">
          <span className="topic-exam-date">
            <CalendarDays size={14} aria-hidden="true" />
            {formatShortDate(topic.examDate, today)}
          </span>
          <span className={cx('topic-exam-count', countdown.soon && 'is-soon', countdown.passed && 'is-passed')}>
            {countdown.text}
          </span>
        </div>

        <div className="topic-meters">
          <div className="topic-meter">
            <Meter label="Difficulty" value={topic.difficulty} tone="terra" />
            <span className="topic-meter-word">{difficultyLabel(topic.difficulty)}</span>
          </div>
          <div className="topic-meter">
            <Meter label="Confidence" value={topic.confidence} tone="forest" />
            <span className="topic-meter-word">{confidenceLabel(topic.confidence)}</span>
          </div>
        </div>

        <div className="topic-next">
          <span className="topic-next-label">
            <Clock size={14} aria-hidden="true" />
            Next revisit
          </span>
          <span className={cx('topic-next-value', !next && 'is-none')}>
            {next
              ? `${formatShortDate(next.date, today)} \u00b7 ${formatTime(next.startMinute)}`
              : 'No session planned'}
          </span>
        </div>

        <div className="topic-progress">
          <div className="topic-progress-head">
            <span>
              {progress.done} of {progress.target} revisits done
            </span>
            <span className="topic-progress-pct">{Math.round(progress.percent)}%</span>
          </div>
          <ProgressBar
            value={progress.percent}
            tone={archived ? 'sage' : 'forest'}
            label={`${topic.name}: ${progress.done} of ${progress.target} revisits done`}
          />
        </div>
      </article>
    );
  };

  return (
    <div className="view topics-view">
      <header className="view-head topics-head">
        <div>
          <p className="eyebrow">Syllabus</p>
          <h1 className="display-title">
            Your <em>topics</em>
          </h1>
          <p className="view-sub">
            Every topic carries its own exam date, difficulty and confidence. Check-ins tune the
            confidence; you stay in charge of the rest.
          </p>
        </div>
        <button type="button" className="btn btn-terracotta" onClick={onAddTopic}>
          <Plus size={17} aria-hidden="true" />
          Add topic
        </button>
      </header>

      {topics.length === 0 ? (
        <section className="topics-empty" aria-labelledby="topics-empty-title">
          <span className="topics-empty-icon" aria-hidden="true">
            <Sparkles size={24} />
          </span>
          <h2 id="topics-empty-title" className="topics-empty-title">
            No topics yet.
          </h2>
          <p className="topics-empty-copy">
            Start with one chapter you want to remember past exam day. Revisit will do the
            scheduling &mdash; spaced, interleaved and adjusted after every check-in.
          </p>
          <div className="topics-empty-actions">
            <button type="button" className="btn btn-terracotta" onClick={onAddTopic}>
              <Plus size={17} aria-hidden="true" />
              Add topic
            </button>
            <button type="button" className="btn btn-outline" onClick={onTrySample}>
              Try sample plan
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="filter-row" role="group" aria-label="Filter topics by subject">
            <button
              type="button"
              className={cx('filter-chip', filter === 'all' && 'is-active')}
              aria-pressed={filter === 'all'}
              onClick={() => setSubjectFilter('all')}
            >
              All
              <span className="filter-chip-count">{activeTopics.length}</span>
            </button>
            {subjects.map((subject) => {
              const count = activeTopics.filter((topic) => topic.subject === subject).length;
              return (
                <button
                  key={subject}
                  type="button"
                  className={cx('filter-chip', filter === subject && 'is-active')}
                  aria-pressed={filter === subject}
                  onClick={() => setSubjectFilter(subject)}
                >
                  {subject}
                  <span className="filter-chip-count">{count}</span>
                </button>
              );
            })}
          </div>

          {grouped.length === 0 ? (
            <div className="topics-none">
              <p>
                {activeTopics.length === 0
                  ? 'No active topics right now. Restore one from the archive below or add a new topic.'
                  : 'No active topics in this subject.'}
              </p>
              <button type="button" className="btn btn-soft btn-sm" onClick={onAddTopic}>
                <Plus size={15} aria-hidden="true" />
                Add topic
              </button>
            </div>
          ) : (
            <div className="topic-groups">
              {grouped.map((group) => (
                <section key={group.subject} className="topic-group" aria-label={group.subject}>
                  <header className="topic-group-head">
                    <h2 className="topic-group-title">{group.subject}</h2>
                    <span className="topic-group-count">
                      {group.topics.length} {pluralize(group.topics.length, 'topic')}
                    </span>
                    <span className="topic-group-rule" aria-hidden="true" />
                  </header>
                  <div className="topic-grid">
                    {group.topics.map((topic) => renderCard(topic, false))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {archivedTopics.length > 0 && (
            <section className="archived-section" aria-labelledby="archived-title">
              <button
                type="button"
                className="archived-toggle"
                aria-expanded={showArchived}
                aria-controls="archived-list"
                onClick={() => setShowArchived((value) => !value)}
              >
                <Archive size={16} aria-hidden="true" />
                <span id="archived-title">Archived topics</span>
                <span className="archived-count">{archivedTopics.length}</span>
                <span className="archived-chevron" aria-hidden="true">
                  {showArchived ? 'Hide' : 'Show'}
                </span>
              </button>
              {showArchived && (
                <div id="archived-list" className="topic-grid archived-grid">
                  {archivedTopics.map((topic) => renderCard(topic, true))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
