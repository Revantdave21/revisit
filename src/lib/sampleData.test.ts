import { describe, expect, it } from 'vitest';
import { createEmptyState, createSampleState } from './sampleData';
import { addDays } from './dates';
import { parseAppState } from './validation';
import { buildIcs } from './ics';

// 2026-03-02 is a Monday, so it is one of the Mon–Sat study days in settings.
const MONDAY = '2026-03-02';

function sessionsOn(date: string, state: ReturnType<typeof createSampleState>) {
  return state.sessions.filter((session) => session.date === date);
}

describe('createEmptyState', () => {
  it('returns a valid, empty state with sensible defaults', () => {
    const state = createEmptyState(MONDAY);
    expect(state).toEqual({
      version: 1,
      topics: [],
      sessions: [],
      checkIns: [],
      settings: {
        name: 'there',
        examLabel: 'End-semester exams',
        dailyMinutes: 90,
        startTime: '09:00',
        studyDays: [1, 2, 3, 4, 5, 6],
      },
    });
    const parsed = parseAppState(state);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.state).toEqual(state);
  });

  it('accepts a custom name', () => {
    expect(createEmptyState(MONDAY, 'Asha').settings.name).toBe('Asha');
  });
});

describe('createSampleState', () => {
  it('contains the five expected topics with stable ids and exam dates', () => {
    const state = createSampleState(MONDAY);
    expect(state.version).toBe(1);
    expect(state.topics).toHaveLength(5);
    expect(state.topics.map((topic) => topic.id)).toEqual([
      'topic_os_deadlock',
      'topic_dbms_norm',
      'topic_dsa_graphs',
      'topic_cn_tcp',
      'topic_os_paging',
    ]);
    expect(state.topics.map((topic) => topic.name)).toEqual([
      'Deadlock & scheduling',
      'Normalization & transactions',
      'Graphs: shortest paths',
      'TCP congestion control',
      'Virtual memory & paging',
    ]);
    expect(state.topics.map((topic) => topic.subject)).toEqual([
      'Operating Systems',
      'DBMS',
      'DSA',
      'Computer Networks',
      'Operating Systems',
    ]);
    expect(state.topics.map((topic) => [topic.difficulty, topic.confidence])).toEqual([
      [5, 2],
      [4, 2],
      [5, 1],
      [3, 3],
      [4, 3],
    ]);
    expect(state.topics.map((topic) => topic.examDate)).toEqual([
      addDays(MONDAY, 9),
      addDays(MONDAY, 12),
      addDays(MONDAY, 16),
      addDays(MONDAY, 21),
      addDays(MONDAY, 27),
    ]);
    for (const topic of state.topics) {
      expect(topic.createdAt).toBe(`${MONDAY}T08:00:00.000Z`);
    }
    expect(state.settings).toEqual({
      name: 'Revant',
      examLabel: 'End-semester exams',
      dailyMinutes: 90,
      startTime: '09:00',
      studyDays: [1, 2, 3, 4, 5, 6],
    });
    expect(state.checkIns).toEqual([]);
  });

  it('round-trips through validation with all unknown fields absent', () => {
    const state = createSampleState(MONDAY);
    const parsed = parseAppState(JSON.parse(JSON.stringify(state)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.state).toEqual(state);
  });

  it('has unique topic and session ids', () => {
    const state = createSampleState(MONDAY);
    const topicIds = state.topics.map((topic) => topic.id);
    const sessionIds = state.sessions.map((session) => session.id);
    expect(new Set(topicIds).size).toBe(topicIds.length);
    expect(new Set(sessionIds).size).toBe(sessionIds.length);
    for (const session of state.sessions) {
      expect(topicIds).toContain(session.topicId);
    }
  });

  it('keeps a small, fully completed history in the past', () => {
    const state = createSampleState(MONDAY);
    const history = state.sessions.filter((session) => session.date < MONDAY);
    const upcoming = state.sessions.filter((session) => session.date >= MONDAY);

    expect(history.length).toBeGreaterThanOrEqual(3);
    expect(history.length).toBeLessThanOrEqual(8);
    for (const session of history) {
      expect(session.completed).toBe(true);
      expect(session.completedAt).toBeTruthy();
      expect(session.actualMinutes).toBeGreaterThan(0);
    }
    expect(history.some((session) => session.topicId === 'topic_cn_tcp' &&
      session.kind === 'learn' && session.recall === 'nailed')).toBe(true);
    expect(
      history.filter(
        (session) =>
          session.topicId === 'topic_cn_tcp' &&
          session.kind === 'revisit' &&
          session.recall === 'nailed',
      ),
    ).toHaveLength(3);

    for (const session of upcoming) {
      expect(session.completed).toBe(false);
      expect(session.date >= MONDAY).toBe(true);
    }
  });

  it('schedules at least 2 sessions today for medium energy', () => {
    const state = createSampleState(MONDAY, 'medium');
    const today = sessionsOn(MONDAY, state);
    expect(today.length).toBeGreaterThanOrEqual(2);

    // Medium blocks are 25 minutes at 09:00, 09:30, 10:00 ...
    expect(today.map((session) => session.duration)).toEqual(today.map(() => 25));
    expect(today[0].startMinute).toBe(9 * 60);
    expect(today.map((session) => session.topicId)).toEqual(
      expect.arrayContaining(['topic_dsa_graphs', 'topic_os_deadlock']),
    );

    // Overdue revisit comes first, then new learns.
    const deadlock = today.find((session) => session.topicId === 'topic_os_deadlock');
    expect(deadlock).toMatchObject({ kind: 'revisit', pass: 2, completed: false });
    expect(today.some((session) => session.kind === 'learn')).toBe(true);
  });

  it('defaults to medium energy', () => {
    expect(createSampleState(MONDAY)).toEqual(createSampleState(MONDAY, 'medium'));
  });

  it('adapts to light and deep energy levels', () => {
    const light = createSampleState(MONDAY, 'light');
    const deep = createSampleState(MONDAY, 'deep');
    expect(sessionsOn(MONDAY, light).length).toBeGreaterThanOrEqual(2);
    expect(sessionsOn(MONDAY, deep).length).toBeGreaterThanOrEqual(2);
    for (const session of sessionsOn(MONDAY, light)) expect(session.duration).toBe(15);
    for (const session of sessionsOn(MONDAY, deep)) expect(session.duration).toBe(35);
  });

  it('is deterministic and does not depend on the clock', () => {
    const a = createSampleState(MONDAY, 'medium');
    const b = createSampleState(MONDAY, 'medium');
    expect(a).toEqual(b);
    expect(Object.keys(a.sessions[0])).toEqual(Object.keys(b.sessions[0]));
  });

  it('works for any non-Sunday start date', () => {
    for (const today of ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-07', '2026-04-01']) {
      const state = createSampleState(today);
      const todaySessions = sessionsOn(today, state);
      expect(todaySessions.length).toBeGreaterThanOrEqual(2);
      expect(parseAppState(state).ok).toBe(true);
    }
  });

  it('produces a valid upcoming ICS calendar from the sample', () => {
    const state = createSampleState(MONDAY);
    const ics = buildIcs(
      state.sessions,
      state.topics,
      state.settings,
      MONDAY,
      new Date(Date.UTC(2026, 2, 2, 8, 0, 0)),
    );
    const events = ics.match(/BEGIN:VEVENT/g) ?? [];
    const expectedUpcoming = state.sessions.filter(
      (session) => !session.completed && session.date >= MONDAY,
    );
    expect(events.length).toBe(expectedUpcoming.length);
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(ics.endsWith('\r\n')).toBe(true);
  });
});
